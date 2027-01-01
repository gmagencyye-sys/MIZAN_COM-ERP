import { randomUUID } from "node:crypto";
import { assertInt64Range, safeAdd } from "../accounting/money-engine.js";
import { MizanApiError } from "../contracts/error-catalog.js";
import {
  addInventoryCostLayerInTx,
  assertOpenFiscalPeriodInTx,
  appendAudit,
  appendStateEvent,
  consumeInventoryCostLayersInTx,
  divideRoundHalfAway,
  getBaseCurrencyInTx,
  insertBalancedJournalEntryInTx,
  loadPostingMaps,
  lookupIdempotencyInTx,
  mapP2pPgError,
  normalizeIsoTs,
  pow10BigInt,
  resolveAccountChecked,
  saveIdempotencyInTx,
  syncWarehouseStockDeltaInTx,
} from "./pg-p2p-helpers.js";
import { withTenantAppTransaction, type PgSessionRunner } from "./pg-repository.js";
import type {
  MizanProductionOrdersPersistencePort,
  ProductionOrderLookupOptions,
  ProductionOrderRecord,
  ProductionOrderStatus,
} from "./production-orders-port.js";

type DbRow = Record<string, unknown>;
type ComponentRow = {
  component_item_id: string;
  required_qty_scaled: string;
  unit_scale: number;
  item_unit_scale: number;
  valuation_method: "fifo" | "wavg";
  track_batches: boolean;
  track_expiry: boolean;
  is_active: boolean;
};
type SetupRow = {
  finished_item_id: string;
  finished_item_name: string;
  output_qty_scaled: string;
  bom_unit_scale: number;
  finished_item_unit_scale: number;
  bom_is_active: boolean;
  finished_item_is_active: boolean;
  finished_track_batches: boolean;
  finished_track_expiry: boolean;
  warehouse_status: string;
};

function conflict(message: string, reason: string): MizanApiError {
  return new MizanApiError("CONFLICT", message, { conflict_reason: reason });
}

function nullableString(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function mapOrder(row: DbRow, includeCostMargin: boolean): ProductionOrderRecord {
  return {
    id: String(row["id"]),
    accounting_entity_id: String(row["accounting_entity_id"]),
    order_number: String(row["order_number"]),
    bom_header_id: String(row["bom_header_id"]),
    finished_item_id: String(row["finished_item_id"]),
    finished_item_name: String(row["finished_item_name"]),
    warehouse_id: String(row["warehouse_id"]),
    warehouse_code: String(row["warehouse_code"]),
    planned_qty_scaled: String(row["planned_qty_scaled"]),
    completed_qty_scaled: String(row["completed_qty_scaled"]),
    unit_scale: Number(row["unit_scale"]),
    status: String(row["status"]) as ProductionOrderStatus,
    released_at_utc: row["released_at_utc"] ? normalizeIsoTs(row["released_at_utc"]) : null,
    released_by_user_id: nullableString(row["released_by_user_id"]),
    completed_at_utc: row["completed_at_utc"] ? normalizeIsoTs(row["completed_at_utc"]) : null,
    completed_by_user_id: nullableString(row["completed_by_user_id"]),
    cancelled_at_utc: row["cancelled_at_utc"] ? normalizeIsoTs(row["cancelled_at_utc"]) : null,
    cancelled_by_user_id: nullableString(row["cancelled_by_user_id"]),
    cancel_reason: nullableString(row["cancel_reason"]),
    total_material_cost_minor: includeCostMargin ? nullableString(row["total_material_cost_minor"]) : null,
    currency_code: includeCostMargin ? nullableString(row["currency_code"]) : null,
    journal_entry_id: includeCostMargin ? nullableString(row["journal_entry_id"]) : null,
    created_at_utc: normalizeIsoTs(row["created_at_utc"]),
    updated_at_utc: row["updated_at_utc"] ? normalizeIsoTs(row["updated_at_utc"]) : null,
  };
}

export function redactStoredOrder(value: unknown, includeCostMargin: boolean): ProductionOrderRecord {
  const row = value as Record<string, unknown>;
  return {
    ...(row as unknown as ProductionOrderRecord),
    total_material_cost_minor: includeCostMargin ? nullableString(row["total_material_cost_minor"]) : null,
    currency_code: includeCostMargin ? nullableString(row["currency_code"]) : null,
    journal_entry_id: includeCostMargin ? nullableString(row["journal_entry_id"]) : null,
  };
}

function exactComponentQuantity(requiredQty: string, plannedQty: string, outputQty: string): bigint {
  const numerator = BigInt(requiredQty) * BigInt(plannedQty);
  const denominator = BigInt(outputQty);
  if (denominator <= 0n || numerator % denominator !== 0n) {
    throw conflict(
      "BOM component quantity is not exact at the component unit_scale; no rounding is permitted.",
      "PRODUCTION_COMPONENT_QUANTITY_INEXACT"
    );
  }
  const quantity = numerator / denominator;
  if (quantity <= 0n) {
    throw conflict("The BOM component quantity is below one unit precision tick.", "PRODUCTION_COMPONENT_QUANTITY_INEXACT");
  }
  return assertInt64Range(quantity);
}

async function lockIdempotency(tx: Parameters<typeof lookupIdempotencyInTx>[0], aeId: string, key: string): Promise<void> {
  await tx.query("SELECT pg_advisory_xact_lock(hashtext('m43_production_order_idem:' || $1 || ':' || $2))", [aeId, key]);
}

async function loadSetup(
  tx: Parameters<typeof lookupIdempotencyInTx>[0],
  aeId: string,
  bomId: string,
  warehouseId: string,
  orderUnitScale: number,
  plannedQty: string,
  allowInactive = false
): Promise<{ setup: SetupRow; components: readonly ComponentRow[] }> {
  const header = await tx.query<SetupRow>(
    `SELECT h.finished_item_id, finished.name AS finished_item_name,
            h.output_qty_scaled::text, h.unit_scale AS bom_unit_scale,
            finished_uom.unit_scale AS finished_item_unit_scale,
            h.is_active AS bom_is_active, finished.is_active AS finished_item_is_active,
            finished.track_batches AS finished_track_batches,
            finished.track_expiry AS finished_track_expiry,
            w.status AS warehouse_status
       FROM public.bom_headers h
       JOIN public.items finished
         ON finished.accounting_entity_id = h.accounting_entity_id AND finished.id = h.finished_item_id
       JOIN public.units_of_measure finished_uom
         ON finished_uom.accounting_entity_id = finished.accounting_entity_id AND finished_uom.id = finished.uom_id
       JOIN public.warehouses w
         ON w.accounting_entity_id = h.accounting_entity_id AND w.id = $3
      WHERE h.accounting_entity_id = $1 AND h.id = $2
      FOR SHARE OF h, finished, w`,
    [aeId, bomId, warehouseId]
  );
  const setup = header.rows[0];
  if (!setup) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "BOM or warehouse was not found in this accounting entity.");
  if (setup.warehouse_status !== "active") throw conflict("Production requires an active warehouse.", "PRODUCTION_WAREHOUSE_NOT_ACTIVE");
  if (!allowInactive && !setup.bom_is_active) throw conflict("Production requires an active BOM.", "PRODUCTION_BOM_NOT_ACTIVE");
  if (!allowInactive && !setup.finished_item_is_active) throw conflict("Production requires an active finished item.", "PRODUCTION_ITEM_NOT_ACTIVE");
  if (setup.bom_unit_scale !== orderUnitScale || setup.finished_item_unit_scale !== orderUnitScale) {
    throw conflict("Production order, BOM output and finished item unit_scale must match.", "PRODUCTION_UNIT_SCALE_MISMATCH");
  }
  if (setup.finished_track_batches || setup.finished_track_expiry) {
    throw conflict("Batch/expiry-tracked finished items are not supported by M43 production.", "PRODUCTION_BATCH_TRACKING_UNSUPPORTED");
  }
  const lineResult = await tx.query<ComponentRow>(
    `SELECT l.component_item_id, l.required_qty_scaled::text, l.unit_scale,
            u.unit_scale AS item_unit_scale, i.valuation_method,
            i.track_batches, i.track_expiry, i.is_active
       FROM public.bom_lines l
       JOIN public.items i
         ON i.accounting_entity_id = l.accounting_entity_id AND i.id = l.component_item_id
       JOIN public.units_of_measure u
         ON u.accounting_entity_id = i.accounting_entity_id AND u.id = i.uom_id
      WHERE l.accounting_entity_id = $1 AND l.bom_header_id = $2
      ORDER BY l.component_item_id, l.line_no
      FOR SHARE OF l, i`,
    [aeId, bomId]
  );
  if (lineResult.rows.length === 0) throw conflict("Production BOM has no component lines.", "PRODUCTION_BOM_EMPTY");
  for (const line of lineResult.rows) {
    if (!allowInactive && !line.is_active) throw conflict("Production requires active BOM component items.", "PRODUCTION_ITEM_NOT_ACTIVE");
    if (line.unit_scale !== line.item_unit_scale) {
      throw conflict("BOM component and item unit_scale differ.", "PRODUCTION_UNIT_SCALE_MISMATCH");
    }
    if (line.track_batches || line.track_expiry) {
      throw conflict("Batch/expiry-tracked raw materials are not supported by M43 production.", "PRODUCTION_BATCH_TRACKING_UNSUPPORTED");
    }
    exactComponentQuantity(line.required_qty_scaled, plannedQty, setup.output_qty_scaled);
  }
  return { setup, components: lineResult.rows };
}

function splitFinishedCost(quantity: bigint, unitScale: number, totalCost: bigint): { q1: bigint; c1: bigint; q2: bigint; c2: bigint } {
  if (quantity < 2n) throw conflict("Finished quantity cannot be represented by two positive FIFO layers at this unit_scale.", "PRODUCTION_FIFO_SPLIT_INEXACT");
  const scale = pow10BigInt(unitScale);
  const candidates = [scale < quantity ? scale : quantity - 1n, quantity / 2n, quantity / 3n, (quantity * 2n) / 3n, 1n, quantity - 1n]
    .filter((value, index, values) => value > 0n && value < quantity && values.indexOf(value) === index);
  const average = (totalCost * scale) / quantity;
  for (const q1 of candidates) {
    const q2 = quantity - q1;
    for (let offset1 = -12n; offset1 <= 12n; offset1++) {
      const c1 = average + offset1;
      if (c1 < 0n) continue;
      let cost1: bigint;
      try { cost1 = divideRoundHalfAway(q1 * c1, scale); } catch { continue; }
      const remainingCost = totalCost - cost1;
      if (remainingCost < 0n) continue;
      const ideal2 = (remainingCost * scale) / q2;
      for (let offset2 = -12n; offset2 <= 12n; offset2++) {
        const c2 = ideal2 + offset2;
        if (c2 < 0n) continue;
        try {
          if (cost1 + divideRoundHalfAway(q2 * c2, scale) === totalCost) {
            return { q1, c1: assertInt64Range(c1), q2, c2: assertInt64Range(c2) };
          }
        } catch { /* Try the next deterministic integer candidate. */ }
      }
    }
  }
  if (quantity > scale) {
    // A full unit-scale layer can carry the exact remaining minor-unit total.
    return { q1: quantity - scale, c1: 0n, q2: scale, c2: assertInt64Range(totalCost) };
  }
  const fallbackQ2 = quantity - 1n;
  const fallbackAverage = (totalCost * scale) / fallbackQ2;
  for (let offset = -2n; offset <= 2n; offset++) {
    const fallbackUnitCost = fallbackAverage + offset;
    if (fallbackUnitCost < 0n) continue;
    try {
      if (divideRoundHalfAway(fallbackQ2 * fallbackUnitCost, scale) === totalCost) {
        return { q1: 1n, c1: 0n, q2: fallbackQ2, c2: assertInt64Range(fallbackUnitCost) };
      }
    } catch { /* Try the next exact minor-unit candidate. */ }
  }
  throw conflict("Material cost cannot be split into two exact finished FIFO layers without changing minor units.", "PRODUCTION_FIFO_SPLIT_INEXACT");
}

async function loadOrder(tx: Parameters<typeof lookupIdempotencyInTx>[0], aeId: string, orderId: string): Promise<DbRow | null> {
  const result = await tx.query<DbRow>(
    `SELECT po.*, h.finished_item_id, finished.name AS finished_item_name, w.code AS warehouse_code,
            po.released_at_utc::text AS released_at_utc,
            po.completed_at_utc::text AS completed_at_utc,
            po.cancelled_at_utc::text AS cancelled_at_utc,
            po.created_at_utc::text AS created_at_utc,
            po.updated_at_utc::text AS updated_at_utc
       FROM public.production_orders po
       JOIN public.bom_headers h
         ON h.accounting_entity_id = po.accounting_entity_id AND h.id = po.bom_header_id
       JOIN public.items finished
         ON finished.accounting_entity_id = h.accounting_entity_id AND finished.id = h.finished_item_id
       JOIN public.warehouses w
         ON w.accounting_entity_id = po.accounting_entity_id AND w.id = po.warehouse_id
      WHERE po.accounting_entity_id = $1 AND po.id = $2`,
    [aeId, orderId]
  );
  return result.rows[0] ?? null;
}

function replayedOrder(cached: { readonly body: Record<string, unknown> }, includeCostMargin: boolean): ProductionOrderRecord | null {
  const data = cached.body["data"] as Record<string, unknown> | undefined;
  const order = data?.["production_order"];
  return order ? redactStoredOrder(order, includeCostMargin) : null;
}

export function createPgProductionOrdersPersistencePort(runner: PgSessionRunner): MizanProductionOrdersPersistencePort {
  return {
    async lookupOptions(aeId) {
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const [boms, warehouses] = await Promise.all([
          tx.query<ProductionOrderLookupOptions["boms"][number]>(
            `SELECT h.id, h.bom_code, h.finished_item_id, i.name AS finished_item_name,
                    h.output_qty_scaled::text, h.unit_scale
               FROM public.bom_headers h
               JOIN public.items i ON i.accounting_entity_id = h.accounting_entity_id AND i.id = h.finished_item_id
              WHERE h.accounting_entity_id = $1 AND h.is_active = true AND i.is_active = true
              ORDER BY h.bom_code, h.version_number DESC LIMIT 500`,
            [aeId]
          ),
          tx.query<ProductionOrderLookupOptions["warehouses"][number]>(
            `SELECT id, code, name FROM public.warehouses
              WHERE accounting_entity_id = $1 AND status = 'active'
              ORDER BY code LIMIT 500`,
            [aeId]
          ),
        ]);
        return { boms: boms.rows, warehouses: warehouses.rows };
      });
    },

    async list(aeId, filters, includeCostMargin) {
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const result = await tx.query<DbRow>(
          `SELECT po.*, h.finished_item_id, finished.name AS finished_item_name, w.code AS warehouse_code,
                  po.released_at_utc::text AS released_at_utc,
                  po.completed_at_utc::text AS completed_at_utc,
                  po.cancelled_at_utc::text AS cancelled_at_utc,
                  po.created_at_utc::text AS created_at_utc,
                  po.updated_at_utc::text AS updated_at_utc
             FROM public.production_orders po
             JOIN public.bom_headers h ON h.accounting_entity_id = po.accounting_entity_id AND h.id = po.bom_header_id
             JOIN public.items finished ON finished.accounting_entity_id = h.accounting_entity_id AND finished.id = h.finished_item_id
             JOIN public.warehouses w ON w.accounting_entity_id = po.accounting_entity_id AND w.id = po.warehouse_id
            WHERE po.accounting_entity_id = $1
              AND ($2::text IS NULL OR po.status = $2)
              AND ($3::text IS NULL OR po.order_number ILIKE '%' || $3 || '%' OR h.bom_code ILIKE '%' || $3 || '%' OR finished.name ILIKE '%' || $3 || '%')
            ORDER BY po.created_at_utc DESC, po.id DESC LIMIT 500`,
          [aeId, filters.status ?? null, filters.search ?? null]
        );
        return result.rows.map((row) => mapOrder(row, includeCostMargin));
      });
    },

    async get(aeId, orderId, includeCostMargin) {
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const row = await loadOrder(tx, aeId, orderId);
        return row ? mapOrder(row, includeCostMargin) : null;
      });
    },

    async create(params) {
      const { ctx, requestId, idempotencyKey, requestHash, payload, includeCostMargin } = params;
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          await lockIdempotency(tx, aeId, idempotencyKey);
          const cached = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (cached) {
            const replay = replayedOrder(cached, includeCostMargin);
            if (replay) return { created: false, production_order: replay };
          }
          await loadSetup(tx, aeId, payload.bom_header_id, payload.warehouse_id, payload.unit_scale, payload.planned_qty_scaled);
          const baseCurrency = await getBaseCurrencyInTx(tx, aeId);
          const id = randomUUID();
          const inserted = await tx.query<{ id: string }>(
            `INSERT INTO public.production_orders (
               id, accounting_entity_id, order_number, bom_header_id, warehouse_id,
               planned_qty_scaled, completed_qty_scaled, unit_scale, status, created_by_user_id,
               currency_code, updated_by_user_id, updated_at_utc
             ) VALUES ($1,$2,$3,$4,$5,$6::bigint,0,$7,'planned',$8,$9,$8,clock_timestamp())
             RETURNING id`,
            [id, aeId, payload.order_number, payload.bom_header_id, payload.warehouse_id, payload.planned_qty_scaled, payload.unit_scale, ctx.actor.user_id, baseCurrency.code]
          );
          const row = await loadOrder(tx, aeId, inserted.rows[0]!.id);
          if (!row) throw new Error("M43_CREATE_READBACK_FAILED");
          const production_order = mapOrder(row, true);
          await appendAudit(tx, {
            aeId, siteId: ctx.entity.site_id ?? null, actorUserId: ctx.actor.user_id, actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code, action: "production_order.created", entityTable: "production_orders",
            entityId: id, documentNumber: payload.order_number, summary: `Created production order ${payload.order_number}`, requestId,
          });
          const body = { ok: true, data: { production_order } };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, id, body, ctx.actor.user_id);
          return { created: true, production_order: redactStoredOrder(production_order, includeCostMargin) };
        }, ctx.actor.user_id);
      } catch (err) { mapP2pPgError(err); }
    },

    async update(params) {
      const { ctx, requestId, idempotencyKey, requestHash, orderId, payload, includeCostMargin } = params;
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          await lockIdempotency(tx, aeId, idempotencyKey);
          const cached = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (cached) { const replay = replayedOrder(cached, includeCostMargin); if (replay) return replay; }
          const currentRes = await tx.query<DbRow>(
            `SELECT * FROM public.production_orders WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, orderId]
          );
          const current = currentRes.rows[0];
          if (!current) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Production order not found.");
          if (current["status"] !== "planned") throw conflict("Only planned production orders can be edited.", "PRODUCTION_ORDER_NOT_EDITABLE");
          const nextQty = payload.planned_qty_scaled ?? String(current["planned_qty_scaled"]);
          const nextWarehouse = payload.warehouse_id ?? String(current["warehouse_id"]);
          const nextNumber = payload.order_number ?? String(current["order_number"]);
          await loadSetup(tx, aeId, String(current["bom_header_id"]), nextWarehouse, Number(current["unit_scale"]), nextQty);
          await tx.query(
            `UPDATE public.production_orders
                SET order_number = $3, warehouse_id = $4, planned_qty_scaled = $5::bigint,
                    updated_by_user_id = $6, updated_at_utc = clock_timestamp()
              WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, orderId, nextNumber, nextWarehouse, nextQty, ctx.actor.user_id]
          );
          const row = await loadOrder(tx, aeId, orderId);
          if (!row) throw new Error("M43_UPDATE_READBACK_FAILED");
          const production_order = mapOrder(row, true);
          await appendAudit(tx, {
            aeId, siteId: ctx.entity.site_id ?? null, actorUserId: ctx.actor.user_id, actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code, action: "production_order.updated", entityTable: "production_orders",
            entityId: orderId, documentNumber: nextNumber, summary: `Updated planned production order ${nextNumber}`, requestId,
          });
          const body = { ok: true, data: { production_order } };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, orderId, body, ctx.actor.user_id);
          return redactStoredOrder(production_order, includeCostMargin);
        }, ctx.actor.user_id);
      } catch (err) { mapP2pPgError(err); }
    },

    async release(params) {
      const { ctx, requestId, idempotencyKey, requestHash, orderId, includeCostMargin } = params;
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          await lockIdempotency(tx, aeId, idempotencyKey);
          const cached = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (cached) { const replay = replayedOrder(cached, includeCostMargin); if (replay) return replay; }
          const currentRes = await tx.query<DbRow>(
            `SELECT * FROM public.production_orders WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, orderId]
          );
          const current = currentRes.rows[0];
          if (!current) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Production order not found.");
          const secondReplay = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (secondReplay) { const replay = replayedOrder(secondReplay, includeCostMargin); if (replay) return replay; }
          if (current["status"] !== "planned") throw conflict("Only planned production orders can be released.", "PRODUCTION_ORDER_INVALID_TRANSITION");
          await loadSetup(tx, aeId, String(current["bom_header_id"]), String(current["warehouse_id"]), Number(current["unit_scale"]), String(current["planned_qty_scaled"]));
          await tx.query(
            `UPDATE public.production_orders
                SET status = 'released', released_at_utc = clock_timestamp(), released_by_user_id = $3,
                    updated_by_user_id = $3, updated_at_utc = clock_timestamp()
              WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, orderId, ctx.actor.user_id]
          );
          const row = await loadOrder(tx, aeId, orderId);
          if (!row) throw new Error("M43_RELEASE_READBACK_FAILED");
          const production_order = mapOrder(row, true);
          await appendAudit(tx, {
            aeId, siteId: ctx.entity.site_id ?? null, actorUserId: ctx.actor.user_id, actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code, action: "production_order.released", entityTable: "production_orders",
            entityId: orderId, documentNumber: String(current["order_number"]), summary: `Released production order ${String(current["order_number"])}`, requestId,
          });
          await appendStateEvent(tx, {
            aeId, entityTable: "production_orders", entityId: orderId, documentNumber: String(current["order_number"]),
            fromState: "planned", toState: "released", actorUserId: ctx.actor.user_id, actorName: ctx.actor.display_name, nowUtcIso: new Date().toISOString(),
          });
          const body = { ok: true, data: { production_order } };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, orderId, body, ctx.actor.user_id);
          return redactStoredOrder(production_order, includeCostMargin);
        }, ctx.actor.user_id);
      } catch (err) { mapP2pPgError(err); }
    },

    async complete(params) {
      const { ctx, requestId, idempotencyKey, requestHash, orderId, includeCostMargin, nowUtcIso } = params;
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          await lockIdempotency(tx, aeId, idempotencyKey);
          const cached = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (cached) { const replay = replayedOrder(cached, includeCostMargin); if (replay) return replay; }
          const currentRes = await tx.query<DbRow>(
            `SELECT * FROM public.production_orders WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, orderId]
          );
          const current = currentRes.rows[0];
          if (!current) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Production order not found.");
          const secondReplay = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (secondReplay) { const replay = replayedOrder(secondReplay, includeCostMargin); if (replay) return replay; }
          if (current["status"] !== "released") throw conflict("Only released production orders can be completed; completed orders cannot be reversed.", "PRODUCTION_ORDER_INVALID_TRANSITION");

          const plannedQty = String(current["planned_qty_scaled"]);
          const unitScale = Number(current["unit_scale"]);
          const warehouseId = String(current["warehouse_id"]);
          const { setup, components } = await loadSetup(tx, aeId, String(current["bom_header_id"]), warehouseId, unitScale, plannedQty, true);
          const baseCurrency = await getBaseCurrencyInTx(tx, aeId);
          const consumption: { itemId: string; quantity: bigint; unitScale: number; totalCost: bigint }[] = [];
          let materialCost = 0n;

          // Acquire stock and FIFO row locks in one deterministic item/time order before consuming.
          const inventoryItemIds = [...new Set([...components.map((line) => line.component_item_id), setup.finished_item_id])].sort();
          const stockRows = await tx.query<{ item_id: string; on_hand_qty_scaled: string; reserved_qty_scaled: string }>(
            `SELECT item_id, on_hand_qty_scaled::text, reserved_qty_scaled::text
               FROM public.warehouse_stock
              WHERE accounting_entity_id = $1 AND warehouse_id = $2 AND item_id = ANY($3::uuid[])
              ORDER BY item_id FOR UPDATE`,
            [aeId, warehouseId, inventoryItemIds]
          );
          const stockByItem = new Map<string, { onHand: bigint; reserved: bigint }>(stockRows.rows.map((row): [string, { onHand: bigint; reserved: bigint }] => [row.item_id, { onHand: BigInt(row.on_hand_qty_scaled), reserved: BigInt(row.reserved_qty_scaled) }]));
          const layerRows = await tx.query<{ item_id: string; unit_scale: number }>(
            `SELECT item_id, unit_scale
               FROM public.inventory_fifo_layers
              WHERE accounting_entity_id = $1 AND warehouse_id = $2
                AND item_id = ANY($3::uuid[]) AND remaining_qty_scaled > 0
              ORDER BY item_id, received_at_utc ASC, id ASC FOR UPDATE`,
            [aeId, warehouseId, inventoryItemIds]
          );
          const scalesByItem = new Map<string, number[]>();
          for (const layer of layerRows.rows) {
            const scales = scalesByItem.get(layer.item_id) ?? [];
            scales.push(Number(layer.unit_scale));
            scalesByItem.set(layer.item_id, scales);
          }
          for (const component of components) {
            if ((scalesByItem.get(component.component_item_id) ?? []).some((scale) => scale !== component.unit_scale)) {
              throw conflict("FIFO layer unit_scale differs from BOM component/item unit_scale.", "PRODUCTION_UNIT_SCALE_MISMATCH");
            }
          }
          if ((scalesByItem.get(setup.finished_item_id) ?? []).some((scale) => scale !== unitScale)) {
            throw conflict("Finished-item FIFO layer unit_scale differs from the finished item unit_scale.", "PRODUCTION_UNIT_SCALE_MISMATCH");
          }

          for (const component of components) {
            const quantity = exactComponentQuantity(component.required_qty_scaled, plannedQty, setup.output_qty_scaled);
            const stock = stockByItem.get(component.component_item_id) ?? { onHand: 0n, reserved: 0n };
            const available = stock.onHand - stock.reserved;
            if (available < quantity) throw conflict(`Insufficient unreserved warehouse stock for component ${component.component_item_id}.`, "INSUFFICIENT_STOCK");
            const consumed = await consumeInventoryCostLayersInTx(tx, {
              aeId, warehouseId, itemId: component.component_item_id, valuationMethod: component.valuation_method,
              quantityScaled: quantity, unitScale: component.unit_scale, allowNegativeStock: false, nowUtcIso,
            });
            materialCost = safeAdd(materialCost, consumed.totalCostMinor);
            consumption.push({ itemId: component.component_item_id, quantity, unitScale: component.unit_scale, totalCost: consumed.totalCostMinor });
          }

          const finishedSplit = splitFinishedCost(BigInt(plannedQty), unitScale, materialCost);
          let journalEntryId: string | null = null;
          if (materialCost > 0n) {
            const maps = await loadPostingMaps(tx, aeId);
            const inventoryAccountId = maps.get("inventory_control");
            if (!inventoryAccountId) throw conflict("Active inventory_control posting map is required to complete a cost-bearing production order.", "INVENTORY_CONTROL_POSTING_MAP_MISSING");
            await resolveAccountChecked(tx, aeId, inventoryAccountId, baseCurrency.code, "inventory_control");
            const entryDate = nowUtcIso.slice(0, 10);
            const periodRes = await tx.query<{ id: string }>(
              `SELECT id FROM public.fiscal_periods
                WHERE accounting_entity_id = $1 AND status = 'open'
                  AND start_date <= $2::date AND end_date >= $2::date
                ORDER BY start_date LIMIT 1 FOR SHARE`,
              [aeId, entryDate]
            );
            const fiscalPeriodId = periodRes.rows[0]?.id;
            if (!fiscalPeriodId) throw new MizanApiError("PERIOD_CLOSED", "No open fiscal period covers the production completion date.");
            await assertOpenFiscalPeriodInTx(tx, aeId, fiscalPeriodId, entryDate);
            const journal = await insertBalancedJournalEntryInTx(tx, {
              ctx,
              fiscalPeriodId,
              entryDate,
              description: `Production ${String(current["order_number"])} — raw material consumption and finished goods receipt`,
              idempotencyKey: `m43-production-${orderId}`,
              requestHash,
              baseCurrencyCode: baseCurrency.code,
              lines: [
                { accountId: inventoryAccountId, currencyCode: baseCurrency.code, amountMinor: materialCost, exchangeRate: "1.000000", baseAmountMinor: materialCost, memo: `Finished goods receipt — ${String(current["order_number"])}` },
                { accountId: inventoryAccountId, currencyCode: baseCurrency.code, amountMinor: -materialCost, exchangeRate: "1.000000", baseAmountMinor: -materialCost, memo: `Raw material consumption — ${String(current["order_number"])}` },
              ],
              nowUtcIso,
            });
            journalEntryId = journal.journalEntryId;
          }

          for (const issue of consumption) {
            const unitCost = issue.totalCost === 0n ? 0n : assertInt64Range(divideRoundHalfAway(issue.totalCost * pow10BigInt(issue.unitScale), issue.quantity));
            await tx.query(
              `INSERT INTO public.stock_movements (
                 id, accounting_entity_id, document_number, item_id, warehouse_id, movement_type,
                 quantity_scaled, unit_scale, unit_cost_minor, total_cost_minor, journal_entry_id,
                 created_by_user_id, created_by_name, created_at_utc
               ) VALUES ($1,$2,$3,$4,$5,'issue',$6::bigint,$7,$8::bigint,$9::bigint,$10,$11,$12,$13)`,
              [randomUUID(), aeId, String(current["order_number"]), issue.itemId, warehouseId, (-issue.quantity).toString(), issue.unitScale, unitCost.toString(), (-issue.totalCost).toString(), journalEntryId, ctx.actor.user_id, ctx.actor.display_name, nowUtcIso]
            );
            await syncWarehouseStockDeltaInTx(tx, { aeId, warehouseId, itemId: issue.itemId, onHandDeltaScaled: -issue.quantity, reservedDeltaScaled: 0n, nowUtcIso });
          }

          const firstLayer = await addInventoryCostLayerInTx(tx, {
            aeId, warehouseId, itemId: setup.finished_item_id, documentNumber: String(current["order_number"]),
            movementType: "receipt", quantityScaled: finishedSplit.q1, unitScale,
            unitCostBaseMinor: finishedSplit.c1, journalEntryId, actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name, nowUtcIso,
          });
          const secondLayer = await addInventoryCostLayerInTx(tx, {
            aeId, warehouseId, itemId: setup.finished_item_id, documentNumber: String(current["order_number"]),
            movementType: "receipt", quantityScaled: finishedSplit.q2, unitScale,
            unitCostBaseMinor: finishedSplit.c2, journalEntryId, actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name, nowUtcIso,
          });
          if (firstLayer.totalCostBaseMinor + secondLayer.totalCostBaseMinor !== materialCost) {
            throw conflict("Finished FIFO layers do not exactly reconcile to consumed material cost.", "PRODUCTION_FIFO_SPLIT_INEXACT");
          }

          await tx.query(
            `UPDATE public.production_orders
                SET status = 'completed', completed_qty_scaled = planned_qty_scaled,
                    completed_at_utc = clock_timestamp(), completed_by_user_id = $3,
                    total_material_cost_minor = $4::bigint, currency_code = $5,
                    journal_entry_id = $6, updated_by_user_id = $3, updated_at_utc = clock_timestamp()
              WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, orderId, ctx.actor.user_id, materialCost.toString(), baseCurrency.code, journalEntryId]
          );
          const row = await loadOrder(tx, aeId, orderId);
          if (!row) throw new Error("M43_COMPLETE_READBACK_FAILED");
          const production_order = mapOrder(row, true);
          await appendAudit(tx, {
            aeId, siteId: ctx.entity.site_id ?? null, actorUserId: ctx.actor.user_id, actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code, action: "production_order.completed", entityTable: "production_orders",
            entityId: orderId, documentNumber: String(current["order_number"]),
            summary: `Completed production order ${String(current["order_number"])}; material_cost_minor=${materialCost.toString()}; journal_entry_id=${journalEntryId ?? "NULL"}`,
            requestId,
          });
          await appendStateEvent(tx, {
            aeId, entityTable: "production_orders", entityId: orderId, documentNumber: String(current["order_number"]),
            fromState: "released", toState: "completed", actorUserId: ctx.actor.user_id, actorName: ctx.actor.display_name, nowUtcIso,
          });
          const body = { ok: true, data: { production_order } };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, orderId, body, ctx.actor.user_id);
          return redactStoredOrder(production_order, includeCostMargin);
        }, ctx.actor.user_id);
      } catch (err) { mapP2pPgError(err); }
    },

    async cancel(params) {
      const { ctx, requestId, idempotencyKey, requestHash, orderId, reason, includeCostMargin } = params;
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          await lockIdempotency(tx, aeId, idempotencyKey);
          const cached = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (cached) { const replay = replayedOrder(cached, includeCostMargin); if (replay) return replay; }
          const currentRes = await tx.query<DbRow>(
            `SELECT * FROM public.production_orders WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, orderId]
          );
          const current = currentRes.rows[0];
          if (!current) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Production order not found.");
          const secondReplay = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (secondReplay) { const replay = replayedOrder(secondReplay, includeCostMargin); if (replay) return replay; }
          const status = String(current["status"]);
          if (status !== "planned" && status !== "released") throw conflict("Only planned or released production orders can be cancelled.", "PRODUCTION_ORDER_INVALID_TRANSITION");
          await tx.query(
            `UPDATE public.production_orders
                SET status = 'cancelled', cancel_reason = $3, cancelled_at_utc = clock_timestamp(),
                    cancelled_by_user_id = $4, updated_by_user_id = $4, updated_at_utc = clock_timestamp()
              WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, orderId, reason, ctx.actor.user_id]
          );
          const row = await loadOrder(tx, aeId, orderId);
          if (!row) throw new Error("M43_CANCEL_READBACK_FAILED");
          const production_order = mapOrder(row, true);
          await appendAudit(tx, {
            aeId, siteId: ctx.entity.site_id ?? null, actorUserId: ctx.actor.user_id, actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code, action: "production_order.cancelled", entityTable: "production_orders",
            entityId: orderId, documentNumber: String(current["order_number"]),
            summary: `Cancelled production order ${String(current["order_number"])}: ${reason}`, requestId,
          });
          await appendStateEvent(tx, {
            aeId, entityTable: "production_orders", entityId: orderId, documentNumber: String(current["order_number"]),
            fromState: status, toState: "cancelled", actorUserId: ctx.actor.user_id, actorName: ctx.actor.display_name, nowUtcIso: new Date().toISOString(),
          });
          const body = { ok: true, data: { production_order } };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, orderId, body, ctx.actor.user_id);
          return redactStoredOrder(production_order, includeCostMargin);
        }, ctx.actor.user_id);
      } catch (err) { mapP2pPgError(err); }
    },
  };
}
