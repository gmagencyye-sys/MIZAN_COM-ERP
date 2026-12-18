import { createHash, randomUUID } from "node:crypto";
import { assertIdempotencyHashMatches, REQUEST_HASH_VERSION } from "../contracts/canonical-hash.js";
import { attachInternalErrorDiagnostic, MizanApiError } from "../contracts/error-catalog.js";
import type {
  BarcodeLookupOutput,
  CreateBatchPayload,
  CreateItemBarcodePayload,
  EvaluateAlertsOutput,
  EvaluateAlertsPayload,
  ExpiryPolicy,
  FefoAllocatePreviewOutput,
  FefoAllocatePreviewPayload,
  ItemBatchOutput,
  NotificationCategory,
  NotificationOutput,
  NotificationPreferencesOutput,
  NotificationPreferencesPayload,
  NotificationSeverity,
  NotificationStatus,
  UpdateBatchPayload,
} from "../contracts/wave2b-schemas.js";
import { projectSensitiveFields } from "../security/permissions.js";
import type {
  CommandExecutionResult,
  StoredIdempotencyRecord,
} from "./persistence-port.js";
import { assertIdempotencyActorMatches, extractActorPrincipalIdFromBody } from "./persistence-port.js";
import type { SqlExecutor } from "./pg-migrator.js";
import {
  type PgSessionRunner,
  withPrincipalAppTransaction,
  withTenantAppTransaction,
} from "./pg-repository.js";
import {
  buildDefaultNotificationCategories,
  buildDefaultNotificationChannels,
  type MizanWave2bPersistencePort,
} from "./wave2b-port.js";

function normalizeDate(val: unknown): string {
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  const s = String(val ?? "");
  return s.length >= 10 ? s.slice(0, 10) : s;
}

function normalizeIsoTs(val: unknown): string {
  if (val instanceof Date) return val.toISOString();
  const s = String(val ?? "");
  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

function normalizeIntArray(expiryLeadDays: unknown, leadDaysJson: unknown): number[] {
  if (Array.isArray(expiryLeadDays) && expiryLeadDays.length > 0) {
    return expiryLeadDays.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 0);
  }
  if (typeof expiryLeadDays === "string" && expiryLeadDays.startsWith("{") && expiryLeadDays.endsWith("}")) {
    const inner = expiryLeadDays.slice(1, -1).trim();
    if (inner.length > 0) {
      return inner
        .split(",")
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n >= 0);
    }
  }
  if (Array.isArray(leadDaysJson) && leadDaysJson.length > 0) {
    return leadDaysJson.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 0);
  }
  return [30, 15, 7, 1];
}

function mapWave2bPgError(err: unknown): never {
  if (err instanceof MizanApiError) throw err;

  const throwMapped = (apiErr: MizanApiError): never => {
    throw attachInternalErrorDiagnostic(apiErr, err);
  };

  const pgErr = err as { code?: string; message?: string; constraint?: string };
  const msg = pgErr?.message ?? "";
  const code = pgErr?.code ?? "";
  const constraint = pgErr?.constraint ?? "";

  if (constraint === "uq_item_barcodes_ae_barcode" || msg.includes("uq_item_barcodes_ae_barcode")) {
    throwMapped(
      new MizanApiError("CONFLICT", "Barcode already exists for this accounting entity.", {
        conflict_reason: "DUPLICATE_BARCODE",
      })
    );
  }

  if (
    constraint === "uq_item_batches_ae_item_wh_lot" ||
    msg.includes("uq_item_batches_ae_item_wh_lot") ||
    constraint === "uq_item_batches_ae_id"
  ) {
    throwMapped(
      new MizanApiError("CONFLICT", "Batch lot number already exists for this item and warehouse.", {
        conflict_reason: "DUPLICATE_LOT_NUMBER",
      })
    );
  }

  if (
    constraint === "chk_item_batches_prod_expiry_dates" ||
    msg.includes("chk_item_batches_prod_expiry_dates")
  ) {
    throwMapped(
      new MizanApiError("VALIDATION_FAILED", "expiry_date must be greater than or equal to production_date.")
    );
  }

  if (
    constraint === "fk_item_batches_ae_supplier_party" ||
    msg.includes("fk_item_batches_ae_supplier_party")
  ) {
    throwMapped(
      new MizanApiError("VALIDATION_FAILED", "Referenced supplier party link is invalid for this accounting entity.")
    );
  }

  if (
    constraint === "chk_notification_prefs_security_alert_in_app_locked" ||
    msg.includes("chk_notification_prefs_security_alert_in_app_locked")
  ) {
    throwMapped(
      new MizanApiError("VALIDATION_FAILED", "SECURITY_ALERT and in_app channel cannot be disabled.")
    );
  }

  if (code === "42501") {
    throwMapped(new MizanApiError("FORBIDDEN", "Database security policy denied this operation."));
  }

  if (code === "23505") {
    throwMapped(new MizanApiError("CONFLICT", "Duplicate record violates unique database constraints."));
  }

  if (code === "23503" || code === "23514") {
    throwMapped(new MizanApiError("VALIDATION_FAILED", "Operation violates database integrity rules."));
  }

  throw err;
}

async function lookupIdempotencyInTx(
  tx: SqlExecutor,
  accountingEntityId: string,
  idempotencyKey: string
): Promise<StoredIdempotencyRecord | null> {
  const res = await tx.query<{
    accounting_entity_id: string;
    idempotency_key: string;
    request_hash: string;
    request_hash_version: number;
    resource_id: string;
    actor_principal_id: string | null;
    response_body: Record<string, unknown>;
  }>(
    `SELECT accounting_entity_id, idempotency_key, request_hash, request_hash_version,
            resource_id, actor_principal_id, response_body
     FROM public.idempotency_records
     WHERE accounting_entity_id = $1 AND idempotency_key = $2
     LIMIT 1`,
    [accountingEntityId, idempotencyKey]
  );
  const row = res.rows[0];
  if (!row) return null;
  return {
    accountingEntityId: row.accounting_entity_id,
    key: row.idempotency_key,
    requestHash: row.request_hash,
    requestHashVersion: row.request_hash_version,
    resourceId: row.resource_id,
    actorPrincipalId: row.actor_principal_id,
    responseBody: row.response_body,
  };
}

function digestJson(obj: unknown): string {
  return createHash("sha256").update(JSON.stringify(obj), "utf8").digest("hex");
}

async function recordIdempotencyInTx(
  tx: SqlExecutor,
  params: {
    readonly accountingEntityId: string;
    readonly key: string;
    readonly requestHash: string;
    readonly requestHashVersion: number;
    readonly resourceId: string;
    readonly actorPrincipalId: string;
    readonly responseBody: Record<string, unknown>;
  }
): Promise<void> {
  await tx.query(
    `INSERT INTO public.idempotency_records (
       accounting_entity_id, idempotency_key, request_hash, request_hash_version,
       state, resource_id, actor_principal_id, response_digest, response_body
     ) VALUES ($1, $2, $3, $4, 'committed', $5, $6, $7, $8::jsonb)`,
    [
      params.accountingEntityId,
      params.key,
      params.requestHash,
      params.requestHashVersion,
      params.resourceId,
      params.actorPrincipalId,
      digestJson(params.responseBody),
      JSON.stringify(params.responseBody),
    ]
  );
}

export function createPgWave2bPersistencePort(runner: PgSessionRunner): MizanWave2bPersistencePort {
  return {
    async lookupBarcode({ ctx, barcode }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const res = await tx.query<{
            id: string;
            accounting_entity_id: string;
            item_id: string;
            barcode: string;
            barcode_format: string;
            is_primary: boolean;
            package_name: string | null;
            uom_id: string | null;
            conversion_numerator: string;
            conversion_denominator: string;
            unit_price_minor: string | null;
            unit_cost_minor: string | null;
            is_active: boolean;
            created_at_utc: unknown;
            sku: string;
            name: string;
            item_uom_id: string;
            valuation_method: string;
            track_batches: boolean;
            track_expiry: boolean;
            expiry_policy: string;
            min_stock_scaled: string;
            item_is_active: boolean;
          }>(
            `SELECT b.id, b.accounting_entity_id, b.item_id, b.barcode, b.barcode_format, b.is_primary,
                    b.package_name, b.uom_id, b.conversion_numerator::text, b.conversion_denominator::text,
                    b.unit_price_minor::text, b.unit_cost_minor::text, b.is_active, b.created_at_utc,
                    i.sku, i.name, i.uom_id AS item_uom_id, i.valuation_method, i.track_batches,
                    i.track_expiry, i.expiry_policy, i.min_stock_scaled::text, i.is_active AS item_is_active
             FROM public.item_barcodes b
             JOIN public.items i
               ON i.accounting_entity_id = b.accounting_entity_id AND i.id = b.item_id
             WHERE b.accounting_entity_id = $1
               AND b.barcode = $2
               AND b.is_active = true
             LIMIT 1`,
            [aeId, barcode.trim()]
          );

          const row = res.rows[0];
          if (!row) return null;

          const rawBarcodeObj = {
            id: row.id,
            accounting_entity_id: row.accounting_entity_id,
            item_id: row.item_id,
            barcode: row.barcode,
            barcode_format: row.barcode_format,
            is_primary: row.is_primary,
            package_name: row.package_name,
            uom_id: row.uom_id,
            conversion_numerator: row.conversion_numerator,
            conversion_denominator: row.conversion_denominator,
            unit_price_minor: row.unit_price_minor,
            unit_cost_minor: row.unit_cost_minor,
            is_active: row.is_active,
            created_at_utc: normalizeIsoTs(row.created_at_utc),
          };

          const projectedBarcode = projectSensitiveFields(ctx.actor.role_code, rawBarcodeObj);
          const barcodeOut: BarcodeLookupOutput["barcode"] = {
            id: String(projectedBarcode["id"]),
            accounting_entity_id: String(projectedBarcode["accounting_entity_id"]),
            item_id: String(projectedBarcode["item_id"]),
            barcode: String(projectedBarcode["barcode"]),
            barcode_format: String(projectedBarcode["barcode_format"]),
            is_primary: Boolean(projectedBarcode["is_primary"]),
            package_name: (projectedBarcode["package_name"] as string | null) ?? null,
            uom_id: (projectedBarcode["uom_id"] as string | null) ?? null,
            conversion_numerator: String(projectedBarcode["conversion_numerator"]),
            conversion_denominator: String(projectedBarcode["conversion_denominator"]),
            unit_price_minor: (projectedBarcode["unit_price_minor"] as string | null) ?? null,
            ...("unit_cost_minor" in projectedBarcode
              ? { unit_cost_minor: (projectedBarcode["unit_cost_minor"] as string | null) ?? null }
              : {}),
            is_active: Boolean(projectedBarcode["is_active"]),
            created_at_utc: String(projectedBarcode["created_at_utc"]),
          };

          return {
            barcode: barcodeOut,
            item: {
              id: row.item_id,
              accounting_entity_id: row.accounting_entity_id,
              sku: row.sku,
              name: row.name,
              uom_id: row.item_uom_id,
              valuation_method: row.valuation_method,
              track_batches: Boolean(row.track_batches),
              track_expiry: Boolean(row.track_expiry),
              expiry_policy: row.expiry_policy as ExpiryPolicy,
              min_stock_scaled: row.min_stock_scaled,
              is_active: Boolean(row.item_is_active),
            },
          };
        });
      } catch (err) {
        mapWave2bPgError(err);
      }
    },

    async createBarcode({ ctx, itemId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const existing = await lookupIdempotencyInTx(tx, aeId, idempotencyKey);
          if (existing) {
            assertIdempotencyActorMatches(
              existing.actorPrincipalId ?? extractActorPrincipalIdFromBody(existing.responseBody),
              ctx.actor.user_id
            );
            assertIdempotencyHashMatches({
              storedHash: existing.requestHash,
              incomingHash: requestHash,
              requestHashVersion: existing.requestHashVersion,
            });
            return {
              statusCode: 200 as const,
              body: {
                ...existing.responseBody,
                data: { ...(existing.responseBody["data"] as Record<string, unknown>), replayed: true },
              },
            };
          }

          const itemCheck = await tx.query<{ id: string }>(
            `SELECT id FROM public.items WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, itemId]
          );
          if (!itemCheck.rows[0]) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Referenced item not found.");
          }

          if (payload.uom_id) {
            const uomCheck = await tx.query<{ id: string }>(
              `SELECT id FROM public.units_of_measure WHERE accounting_entity_id = $1 AND id = $2`,
              [aeId, payload.uom_id]
            );
            if (!uomCheck.rows[0]) {
              throw new MizanApiError("VALIDATION_FAILED", "Referenced unit_of_measure not found.");
            }
          }

          const id = randomUUID();
          await tx.query(
            `INSERT INTO public.item_barcodes (
               id, accounting_entity_id, item_id, barcode, barcode_format, is_primary,
               package_name, uom_id, conversion_numerator, conversion_denominator,
               unit_price_minor, unit_cost_minor, is_active, created_at_utc
             ) VALUES (
               $1, $2, $3, $4, $5, $6, $7, $8, $9::bigint, $10::bigint, $11::bigint, $12::bigint, $13, $14
             )`,
            [
              id,
              aeId,
              itemId,
              payload.barcode.trim(),
              payload.barcode_format,
              payload.is_primary,
              payload.package_name ?? null,
              payload.uom_id ?? null,
              payload.conversion_numerator,
              payload.conversion_denominator,
              payload.unit_price_minor ?? null,
              payload.unit_cost_minor ?? null,
              payload.is_active,
              nowUtcIso,
            ]
          );

          const rawData = {
            id,
            accounting_entity_id: aeId,
            item_id: itemId,
            barcode: payload.barcode.trim(),
            barcode_format: payload.barcode_format,
            is_primary: payload.is_primary,
            package_name: payload.package_name ?? null,
            uom_id: payload.uom_id ?? null,
            conversion_numerator: String(payload.conversion_numerator),
            conversion_denominator: String(payload.conversion_denominator),
            unit_price_minor: payload.unit_price_minor ?? null,
            unit_cost_minor: payload.unit_cost_minor ?? null,
            is_active: payload.is_active,
            created_at_utc: nowUtcIso,
          };

          const projected = projectSensitiveFields(ctx.actor.role_code, rawData);
          const responseBody = {
            ok: true as const,
            resource_id: id,
            data: projected,
            meta,
          };

          await recordIdempotencyInTx(tx, {
            accountingEntityId: aeId,
            key: idempotencyKey,
            requestHash,
            requestHashVersion: REQUEST_HASH_VERSION,
            resourceId: id,
            actorPrincipalId: ctx.actor.user_id,
            responseBody,
          });

          return { statusCode: 201 as const, body: responseBody };
        }, ctx.actor.user_id);
      } catch (err) {
        mapWave2bPgError(err);
      }
    },

    async listBatches({ ctx, itemId, warehouseId, status }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const res = await tx.query<{
            id: string;
            accounting_entity_id: string;
            item_id: string;
            warehouse_id: string;
            lot_number: string;
            status: string;
            quantity_on_hand_scaled: string;
            reserved_quantity_scaled: string;
            unit_scale: number;
            production_date: unknown;
            received_date: unknown;
            expiry_date: unknown;
            supplier_party_id: string | null;
            source_document_type: string | null;
            source_document_id: string | null;
            created_at_utc: unknown;
            updated_at_utc: unknown;
          }>(
            `SELECT id, accounting_entity_id, item_id, warehouse_id, lot_number, status,
                    quantity_on_hand_scaled::text, reserved_quantity_scaled::text, unit_scale,
                    production_date, received_date, expiry_date,
                    supplier_party_id, source_document_type, source_document_id,
                    created_at_utc, updated_at_utc
             FROM public.item_batches
             WHERE accounting_entity_id = $1
               AND ($2::uuid IS NULL OR item_id = $2::uuid)
               AND ($3::uuid IS NULL OR warehouse_id = $3::uuid)
               AND ($4::text IS NULL OR status = $4::text)
             ORDER BY received_date DESC, created_at_utc DESC`,
            [aeId, itemId ?? null, warehouseId ?? null, status ?? null]
          );

          return res.rows.map((r): ItemBatchOutput => ({
            id: r.id,
            accounting_entity_id: r.accounting_entity_id,
            item_id: r.item_id,
            warehouse_id: r.warehouse_id,
            lot_number: r.lot_number,
            status: r.status as ItemBatchOutput["status"],
            quantity_on_hand_scaled: r.quantity_on_hand_scaled,
            reserved_quantity_scaled: r.reserved_quantity_scaled,
            unit_scale: r.unit_scale,
            production_date: r.production_date ? normalizeDate(r.production_date) : null,
            received_date: normalizeDate(r.received_date),
            expiry_date: r.expiry_date ? normalizeDate(r.expiry_date) : null,
            supplier_party_id: r.supplier_party_id,
            source_document_type: r.source_document_type,
            source_document_id: r.source_document_id,
            created_at_utc: normalizeIsoTs(r.created_at_utc),
            updated_at_utc: normalizeIsoTs(r.updated_at_utc),
          }));
        });
      } catch (err) {
        mapWave2bPgError(err);
      }
    },

    async createBatch({ ctx, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const existing = await lookupIdempotencyInTx(tx, aeId, idempotencyKey);
          if (existing) {
            assertIdempotencyActorMatches(
              existing.actorPrincipalId ?? extractActorPrincipalIdFromBody(existing.responseBody),
              ctx.actor.user_id
            );
            assertIdempotencyHashMatches({
              storedHash: existing.requestHash,
              incomingHash: requestHash,
              requestHashVersion: existing.requestHashVersion,
            });
            return {
              statusCode: 200 as const,
              body: {
                ...existing.responseBody,
                data: { ...(existing.responseBody["data"] as Record<string, unknown>), replayed: true },
              },
            };
          }

          if (payload.production_date && payload.expiry_date && payload.expiry_date < payload.production_date) {
            throw new MizanApiError("VALIDATION_FAILED", "expiry_date must be greater than or equal to production_date.");
          }

          const itemCheck = await tx.query<{ id: string }>(
            `SELECT id FROM public.items WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, payload.item_id]
          );
          if (!itemCheck.rows[0]) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Referenced item not found.");
          }

          const whCheck = await tx.query<{ id: string }>(
            `SELECT id FROM public.warehouses WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, payload.warehouse_id]
          );
          if (!whCheck.rows[0]) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Referenced warehouse not found.");
          }

          if (payload.supplier_party_id) {
            const partyCheck = await tx.query<{ id: string }>(
              `SELECT id FROM public.accounting_entity_party_links WHERE accounting_entity_id = $1 AND id = $2`,
              [aeId, payload.supplier_party_id]
            );
            if (!partyCheck.rows[0]) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Referenced supplier party link not found in this accounting entity.");
            }
          }

          const id = randomUUID();
          await tx.query(
            `INSERT INTO public.item_batches (
               id, accounting_entity_id, item_id, warehouse_id, lot_number, status,
               quantity_on_hand_scaled, reserved_quantity_scaled, unit_scale,
               production_date, received_date, expiry_date,
               supplier_party_id, source_document_type, source_document_id,
               created_at_utc, updated_at_utc
             ) VALUES (
               $1, $2, $3, $4, $5, $6, $7::bigint, $8::bigint, $9,
               $10::date, $11::date, $12::date, $13::uuid, $14::text, $15::uuid, $16, $16
             )`,
            [
              id,
              aeId,
              payload.item_id,
              payload.warehouse_id,
              payload.lot_number.trim(),
              payload.status,
              payload.quantity_on_hand_scaled,
              payload.reserved_quantity_scaled,
              payload.unit_scale,
              payload.production_date ?? null,
              payload.received_date,
              payload.expiry_date ?? null,
              payload.supplier_party_id ?? null,
              payload.source_document_type ?? null,
              payload.source_document_id ?? null,
              nowUtcIso,
            ]
          );

          const data: ItemBatchOutput = {
            id,
            accounting_entity_id: aeId,
            item_id: payload.item_id,
            warehouse_id: payload.warehouse_id,
            lot_number: payload.lot_number.trim(),
            status: payload.status,
            quantity_on_hand_scaled: payload.quantity_on_hand_scaled,
            reserved_quantity_scaled: payload.reserved_quantity_scaled,
            unit_scale: payload.unit_scale,
            production_date: payload.production_date ?? null,
            received_date: payload.received_date,
            expiry_date: payload.expiry_date ?? null,
            supplier_party_id: payload.supplier_party_id ?? null,
            source_document_type: payload.source_document_type ?? null,
            source_document_id: payload.source_document_id ?? null,
            created_at_utc: nowUtcIso,
            updated_at_utc: nowUtcIso,
          };

          const responseBody = {
            ok: true as const,
            resource_id: id,
            data,
            meta,
          };

          await recordIdempotencyInTx(tx, {
            accountingEntityId: aeId,
            key: idempotencyKey,
            requestHash,
            requestHashVersion: REQUEST_HASH_VERSION,
            resourceId: id,
            actorPrincipalId: ctx.actor.user_id,
            responseBody,
          });

          return { statusCode: 201 as const, body: responseBody };
        }, ctx.actor.user_id);
      } catch (err) {
        mapWave2bPgError(err);
      }
    },

    async updateBatch({ ctx, batchId, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          if (payload.supplier_party_id) {
            const partyCheck = await tx.query<{ id: string }>(
              `SELECT id FROM public.accounting_entity_party_links WHERE accounting_entity_id = $1 AND id = $2`,
              [aeId, payload.supplier_party_id]
            );
            if (!partyCheck.rows[0]) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Referenced supplier party link not found in this accounting entity.");
            }
          }

          const res = await tx.query<{
            id: string;
            accounting_entity_id: string;
            item_id: string;
            warehouse_id: string;
            lot_number: string;
            status: string;
            quantity_on_hand_scaled: string;
            reserved_quantity_scaled: string;
            unit_scale: number;
            production_date: unknown;
            received_date: unknown;
            expiry_date: unknown;
            supplier_party_id: string | null;
            source_document_type: string | null;
            source_document_id: string | null;
            created_at_utc: unknown;
            updated_at_utc: unknown;
          }>(
            `UPDATE public.item_batches
             SET status = COALESCE($3, status),
                 production_date = CASE WHEN $4::boolean THEN $5::date ELSE production_date END,
                 expiry_date = CASE WHEN $6::boolean THEN $7::date ELSE expiry_date END,
                 quantity_on_hand_scaled = COALESCE($8::bigint, quantity_on_hand_scaled),
                 reserved_quantity_scaled = COALESCE($9::bigint, reserved_quantity_scaled),
                 supplier_party_id = CASE WHEN $10::boolean THEN $11::uuid ELSE supplier_party_id END,
                 source_document_type = CASE WHEN $12::boolean THEN $13::text ELSE source_document_type END,
                 source_document_id = CASE WHEN $14::boolean THEN $15::uuid ELSE source_document_id END,
                 updated_at_utc = $16
             WHERE accounting_entity_id = $1 AND id = $2
             RETURNING id, accounting_entity_id, item_id, warehouse_id, lot_number, status,
                       quantity_on_hand_scaled::text, reserved_quantity_scaled::text, unit_scale,
                       production_date, received_date, expiry_date,
                       supplier_party_id, source_document_type, source_document_id,
                       created_at_utc, updated_at_utc`,
            [
              aeId,
              batchId,
              payload.status ?? null,
              payload.production_date !== undefined,
              payload.production_date ?? null,
              payload.expiry_date !== undefined,
              payload.expiry_date ?? null,
              payload.quantity_on_hand_scaled ?? null,
              payload.reserved_quantity_scaled ?? null,
              payload.supplier_party_id !== undefined,
              payload.supplier_party_id ?? null,
              payload.source_document_type !== undefined,
              payload.source_document_type ?? null,
              payload.source_document_id !== undefined,
              payload.source_document_id ?? null,
              nowUtcIso,
            ]
          );

          const row = res.rows[0];
          if (!row) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Item batch not found.");
          }

          const data: ItemBatchOutput = {
            id: row.id,
            accounting_entity_id: row.accounting_entity_id,
            item_id: row.item_id,
            warehouse_id: row.warehouse_id,
            lot_number: row.lot_number,
            status: row.status as ItemBatchOutput["status"],
            quantity_on_hand_scaled: row.quantity_on_hand_scaled,
            reserved_quantity_scaled: row.reserved_quantity_scaled,
            unit_scale: row.unit_scale,
            production_date: row.production_date ? normalizeDate(row.production_date) : null,
            received_date: normalizeDate(row.received_date),
            expiry_date: row.expiry_date ? normalizeDate(row.expiry_date) : null,
            supplier_party_id: row.supplier_party_id,
            source_document_type: row.source_document_type,
            source_document_id: row.source_document_id,
            created_at_utc: normalizeIsoTs(row.created_at_utc),
            updated_at_utc: normalizeIsoTs(row.updated_at_utc),
          };

          return { statusCode: 200 as const, body: { ok: true, data, meta } };
        }, ctx.actor.user_id);
      } catch (err) {
        mapWave2bPgError(err);
      }
    },

    async fefoAllocatePreview({ ctx, payload }) {
      const aeId = ctx.entity.accounting_entity_id;
      const asOf = payload.as_of_date ?? new Date().toISOString().slice(0, 10);
      const reqQty = BigInt(payload.requested_quantity_scaled);

      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const itemRes = await tx.query<{ expiry_policy: string }>(
            `SELECT expiry_policy FROM public.items WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, payload.item_id]
          );
          if (!itemRes.rows[0]) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Referenced item not found.");
          }
          const expiryPolicy = (itemRes.rows[0].expiry_policy ?? "WARN") as ExpiryPolicy;

          const batchRes = await tx.query<{
            id: string;
            lot_number: string;
            warehouse_id: string;
            expiry_date: unknown;
            status: string;
            available_scaled: string;
          }>(
            `SELECT id, lot_number, warehouse_id, expiry_date, status,
                    (quantity_on_hand_scaled - reserved_quantity_scaled)::text AS available_scaled
             FROM public.item_batches
             WHERE accounting_entity_id = $1
               AND item_id = $2
               AND ($3::uuid IS NULL OR warehouse_id = $3::uuid)
               AND status NOT IN ('QUARANTINED', 'DEPLETED')
               AND (quantity_on_hand_scaled - reserved_quantity_scaled) > 0
             ORDER BY expiry_date ASC NULLS LAST, received_date ASC, id ASC`,
            [aeId, payload.item_id, payload.warehouse_id ?? null]
          );

          let remaining = reqQty;
          let totalAllocated = 0n;
          let hasExpired = false;
          const allocations: FefoAllocatePreviewOutput["allocations"] = [];

          for (const b of batchRes.rows) {
            if (remaining <= 0n) break;
            const available = BigInt(b.available_scaled);
            if (available <= 0n) continue;

            const expStr = b.expiry_date ? normalizeDate(b.expiry_date) : null;
            const isExpired = Boolean(expStr && expStr < asOf);
            if (isExpired) hasExpired = true;

            const alloc = available >= remaining ? remaining : available;
            remaining -= alloc;
            totalAllocated += alloc;

            allocations.push({
              batch_id: b.id,
              lot_number: b.lot_number,
              warehouse_id: b.warehouse_id,
              expiry_date: expStr,
              status: b.status as ItemBatchOutput["status"],
              available_quantity_scaled: available.toString(),
              allocated_quantity_scaled: alloc.toString(),
              is_expired: isExpired,
              warning: isExpired ? `Batch ${b.lot_number} expired on ${expStr}` : null,
            });
          }

          const blocked = expiryPolicy === "BLOCK" && hasExpired;

          return {
            item_id: payload.item_id,
            requested_quantity_scaled: reqQty.toString(),
            allocated_quantity_scaled: totalAllocated.toString(),
            remaining_unallocated_scaled: remaining.toString(),
            allocations,
            expiry_policy: expiryPolicy,
            has_expired_batches: hasExpired,
            blocked,
            message: blocked
              ? "Allocation blocked by expiry policy: expired batches cannot be issued."
              : hasExpired
              ? "Allocation includes expired batches per WARN/ALLOW policy."
              : "FEFO allocation preview computed successfully.",
          };
        });
      } catch (err) {
        mapWave2bPgError(err);
      }
    },

    async getNotificationPreferences({ principalId, accountingEntityId }) {
      const targetAeId = accountingEntityId ?? null;
      const runInTx = async (tx: SqlExecutor): Promise<NotificationPreferencesOutput> => {
        if (targetAeId) {
          const memCheck = await tx.query<{ id: string }>(
            `SELECT id FROM public.accounting_entity_memberships
             WHERE accounting_entity_id = $1 AND principal_id = $2 AND status = 'active'
             LIMIT 1`,
            [targetAeId, principalId]
          );
          if (!memCheck.rows[0]) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Active accounting entity membership required.");
          }
        }

        const existingRes = await tx.query<{
          principal_id: string;
          accounting_entity_id: string | null;
          global_enabled: boolean;
          expiry_alerts_enabled: boolean;
          expiry_lead_days: unknown;
          lead_days_json: unknown;
          reminder_time_local: string;
          timezone: string;
          quiet_hours_start: string | null;
          quiet_hours_end: string | null;
          categories_json: Record<string, boolean>;
          channels_json: Record<string, boolean>;
          updated_at_utc: unknown;
        }>(
          `SELECT principal_id, accounting_entity_id, global_enabled, expiry_alerts_enabled,
                  expiry_lead_days, lead_days_json, reminder_time_local, timezone,
                  quiet_hours_start, quiet_hours_end, categories_json, channels_json, updated_at_utc
           FROM public.notification_preferences
           WHERE principal_id = $1
             AND accounting_entity_id IS NOT DISTINCT FROM $2::uuid
           LIMIT 1`,
          [principalId, targetAeId]
        );

        if (existingRes.rows[0]) {
          const r = existingRes.rows[0];
          return {
            principal_id: r.principal_id,
            accounting_entity_id: r.accounting_entity_id,
            global_enabled: r.global_enabled,
            expiry_alerts_enabled: r.expiry_alerts_enabled,
            expiry_lead_days: normalizeIntArray(r.expiry_lead_days, r.lead_days_json),
            reminder_time_local: r.reminder_time_local,
            timezone: r.timezone,
            quiet_hours_start: r.quiet_hours_start,
            quiet_hours_end: r.quiet_hours_end,
            categories: {
              ...buildDefaultNotificationCategories(),
              ...(r.categories_json ?? {}),
              SECURITY_ALERT: true,
            },
            channels: {
              ...buildDefaultNotificationChannels(),
              ...(r.channels_json ?? {}),
              in_app: true,
            },
            updated_at_utc: normalizeIsoTs(r.updated_at_utc),
          };
        }

        const defaultCats = JSON.stringify(buildDefaultNotificationCategories());
        const defaultChans = JSON.stringify(buildDefaultNotificationChannels());
        const conflictClause = targetAeId
          ? "ON CONFLICT (principal_id, accounting_entity_id) WHERE accounting_entity_id IS NOT NULL DO UPDATE SET updated_at_utc = now()"
          : "ON CONFLICT (principal_id) WHERE accounting_entity_id IS NULL DO UPDATE SET updated_at_utc = now()";

        const insertRes = await tx.query<{
          principal_id: string;
          accounting_entity_id: string | null;
          global_enabled: boolean;
          expiry_alerts_enabled: boolean;
          expiry_lead_days: unknown;
          lead_days_json: unknown;
          reminder_time_local: string;
          timezone: string;
          quiet_hours_start: string | null;
          quiet_hours_end: string | null;
          categories_json: Record<string, boolean>;
          channels_json: Record<string, boolean>;
          updated_at_utc: unknown;
        }>(
          `INSERT INTO public.notification_preferences (
             principal_id, accounting_entity_id, global_enabled, expiry_alerts_enabled,
             expiry_lead_days, lead_days_json, reminder_time_local, timezone,
             quiet_hours_start, quiet_hours_end, categories_json, channels_json
           ) VALUES (
             $1, $2::uuid, true, true, ARRAY[30, 15, 7, 1]::int[], '[30, 15, 7, 1]'::jsonb,
             '09:00', 'UTC', NULL, NULL, $3::jsonb, $4::jsonb
           )
           ${conflictClause}
           RETURNING principal_id, accounting_entity_id, global_enabled, expiry_alerts_enabled,
                     expiry_lead_days, lead_days_json, reminder_time_local, timezone,
                     quiet_hours_start, quiet_hours_end, categories_json, channels_json, updated_at_utc`,
          [principalId, targetAeId, defaultCats, defaultChans]
        );

        const r = insertRes.rows[0]!;
        return {
          principal_id: r.principal_id,
          accounting_entity_id: r.accounting_entity_id,
          global_enabled: r.global_enabled,
          expiry_alerts_enabled: r.expiry_alerts_enabled,
          expiry_lead_days: normalizeIntArray(r.expiry_lead_days, r.lead_days_json),
          reminder_time_local: r.reminder_time_local,
          timezone: r.timezone,
          quiet_hours_start: r.quiet_hours_start,
          quiet_hours_end: r.quiet_hours_end,
          categories: {
            ...buildDefaultNotificationCategories(),
            ...(r.categories_json ?? {}),
            SECURITY_ALERT: true,
          },
          channels: {
            ...buildDefaultNotificationChannels(),
            ...(r.channels_json ?? {}),
            in_app: true,
          },
          updated_at_utc: normalizeIsoTs(r.updated_at_utc),
        };
      };

      try {
        if (targetAeId) {
          return await withTenantAppTransaction(runner, targetAeId, runInTx, principalId);
        }
        return await withPrincipalAppTransaction(runner, principalId, runInTx);
      } catch (err) {
        mapWave2bPgError(err);
      }
    },

    async updateNotificationPreferences({ principalId, accountingEntityId, payload, nowUtcIso }) {
      const targetAeId =
        payload.accounting_entity_id !== undefined
          ? payload.accounting_entity_id
          : accountingEntityId ?? null;

      const runInTx = async (tx: SqlExecutor): Promise<NotificationPreferencesOutput> => {
        if (targetAeId) {
          const memCheck = await tx.query<{ id: string }>(
            `SELECT id FROM public.accounting_entity_memberships
             WHERE accounting_entity_id = $1 AND principal_id = $2 AND status = 'active'
             LIMIT 1`,
            [targetAeId, principalId]
          );
          if (!memCheck.rows[0]) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Active accounting entity membership required.");
          }
        }

        const existingRes = await tx.query<{
          global_enabled: boolean;
          expiry_alerts_enabled: boolean;
          expiry_lead_days: unknown;
          lead_days_json: unknown;
          reminder_time_local: string;
          timezone: string;
          quiet_hours_start: string | null;
          quiet_hours_end: string | null;
          categories_json: Record<string, boolean>;
          channels_json: Record<string, boolean>;
        }>(
          `SELECT global_enabled, expiry_alerts_enabled, expiry_lead_days, lead_days_json,
                  reminder_time_local, timezone, quiet_hours_start, quiet_hours_end,
                  categories_json, channels_json
           FROM public.notification_preferences
           WHERE principal_id = $1
             AND accounting_entity_id IS NOT DISTINCT FROM $2::uuid
           LIMIT 1`,
          [principalId, targetAeId]
        );

        const prev = existingRes.rows[0];
        const prevLeadDays = prev ? normalizeIntArray(prev.expiry_lead_days, prev.lead_days_json) : [30, 15, 7, 1];
        const mergedLeadDays = payload.expiry_lead_days ?? prevLeadDays;
        const mergedCategories = {
          ...buildDefaultNotificationCategories(),
          ...(prev?.categories_json ?? {}),
          ...(payload.categories ?? {}),
          SECURITY_ALERT: true,
        };
        const mergedChannels = {
          ...buildDefaultNotificationChannels(),
          ...(prev?.channels_json ?? {}),
          ...(payload.channels ?? {}),
          in_app: true,
        };

        const conflictClause = targetAeId
          ? "ON CONFLICT (principal_id, accounting_entity_id) WHERE accounting_entity_id IS NOT NULL DO UPDATE"
          : "ON CONFLICT (principal_id) WHERE accounting_entity_id IS NULL DO UPDATE";

        const res = await tx.query<{
          principal_id: string;
          accounting_entity_id: string | null;
          global_enabled: boolean;
          expiry_alerts_enabled: boolean;
          expiry_lead_days: unknown;
          lead_days_json: unknown;
          reminder_time_local: string;
          timezone: string;
          quiet_hours_start: string | null;
          quiet_hours_end: string | null;
          categories_json: Record<string, boolean>;
          channels_json: Record<string, boolean>;
          updated_at_utc: unknown;
        }>(
          `INSERT INTO public.notification_preferences (
             principal_id, accounting_entity_id, global_enabled, expiry_alerts_enabled,
             expiry_lead_days, lead_days_json, reminder_time_local, timezone,
             quiet_hours_start, quiet_hours_end, categories_json, channels_json, updated_at_utc
           ) VALUES (
             $1, $2::uuid, $3, $4, $5::int[], $6::jsonb, $7, $8, $9, $10, $11::jsonb, $12::jsonb, $13
           )
           ${conflictClause}
           SET global_enabled = EXCLUDED.global_enabled,
               expiry_alerts_enabled = EXCLUDED.expiry_alerts_enabled,
               expiry_lead_days = EXCLUDED.expiry_lead_days,
               lead_days_json = EXCLUDED.lead_days_json,
               reminder_time_local = EXCLUDED.reminder_time_local,
               timezone = EXCLUDED.timezone,
               quiet_hours_start = EXCLUDED.quiet_hours_start,
               quiet_hours_end = EXCLUDED.quiet_hours_end,
               categories_json = EXCLUDED.categories_json,
               channels_json = EXCLUDED.channels_json,
               updated_at_utc = EXCLUDED.updated_at_utc
           RETURNING principal_id, accounting_entity_id, global_enabled, expiry_alerts_enabled,
                     expiry_lead_days, lead_days_json, reminder_time_local, timezone,
                     quiet_hours_start, quiet_hours_end, categories_json, channels_json, updated_at_utc`,
          [
            principalId,
            targetAeId,
            payload.global_enabled ?? prev?.global_enabled ?? true,
            payload.expiry_alerts_enabled ?? prev?.expiry_alerts_enabled ?? true,
            mergedLeadDays,
            JSON.stringify(mergedLeadDays),
            payload.reminder_time_local ?? prev?.reminder_time_local ?? "09:00",
            payload.timezone ?? prev?.timezone ?? "UTC",
            payload.quiet_hours_start !== undefined ? payload.quiet_hours_start : prev?.quiet_hours_start ?? null,
            payload.quiet_hours_end !== undefined ? payload.quiet_hours_end : prev?.quiet_hours_end ?? null,
            JSON.stringify(mergedCategories),
            JSON.stringify(mergedChannels),
            nowUtcIso,
          ]
        );

        const r = res.rows[0]!;
        return {
          principal_id: r.principal_id,
          accounting_entity_id: r.accounting_entity_id,
          global_enabled: r.global_enabled,
          expiry_alerts_enabled: r.expiry_alerts_enabled,
          expiry_lead_days: normalizeIntArray(r.expiry_lead_days, r.lead_days_json),
          reminder_time_local: r.reminder_time_local,
          timezone: r.timezone,
          quiet_hours_start: r.quiet_hours_start,
          quiet_hours_end: r.quiet_hours_end,
          categories: r.categories_json ?? {},
          channels: r.channels_json ?? {},
          updated_at_utc: normalizeIsoTs(r.updated_at_utc),
        };
      };

      try {
        if (targetAeId) {
          return await withTenantAppTransaction(runner, targetAeId, runInTx, principalId);
        }
        return await withPrincipalAppTransaction(runner, principalId, runInTx);
      } catch (err) {
        mapWave2bPgError(err);
      }
    },

    async listNotifications({ principalId, accountingEntityId, category, status, limit }) {
      try {
        return await withPrincipalAppTransaction(runner, principalId, async (tx) => {
          const res = await tx.query<{
            id: string;
            principal_id: string;
            accounting_entity_id: string | null;
            category: string;
            severity: string;
            title: string;
            body: string;
            dedupe_key: string;
            status: string;
            read_at_utc: unknown;
            dismissed_at_utc: unknown;
            metadata_json: Record<string, unknown>;
            created_at_utc: unknown;
          }>(
            `SELECT id, principal_id, accounting_entity_id, category, severity,
                    title, body, dedupe_key, status, read_at_utc, dismissed_at_utc,
                    metadata_json, created_at_utc
             FROM public.notifications
             WHERE principal_id = $1
               AND ($2::uuid IS NULL OR accounting_entity_id = $2::uuid)
               AND ($3::text IS NULL OR category = $3::text)
               AND ($4::text IS NULL OR status = $4::text)
             ORDER BY created_at_utc DESC
             LIMIT $5`,
            [principalId, accountingEntityId ?? null, category ?? null, status ?? null, limit ?? 50]
          );

          return res.rows.map((r): NotificationOutput => ({
            id: r.id,
            principal_id: r.principal_id,
            accounting_entity_id: r.accounting_entity_id,
            category: r.category as NotificationCategory,
            severity: r.severity as NotificationSeverity,
            title: r.title,
            body: r.body,
            dedupe_key: r.dedupe_key,
            status: r.status as NotificationStatus,
            read_at_utc: r.read_at_utc ? normalizeIsoTs(r.read_at_utc) : null,
            dismissed_at_utc: r.dismissed_at_utc ? normalizeIsoTs(r.dismissed_at_utc) : null,
            metadata: r.metadata_json ?? {},
            created_at_utc: normalizeIsoTs(r.created_at_utc),
          }));
        });
      } catch (err) {
        mapWave2bPgError(err);
      }
    },

    async markNotificationRead({ principalId, notificationId, nowUtcIso }) {
      try {
        return await withPrincipalAppTransaction(runner, principalId, async (tx) => {
          const res = await tx.query<{
            id: string;
            principal_id: string;
            accounting_entity_id: string | null;
            category: string;
            severity: string;
            title: string;
            body: string;
            dedupe_key: string;
            status: string;
            read_at_utc: unknown;
            dismissed_at_utc: unknown;
            metadata_json: Record<string, unknown>;
            created_at_utc: unknown;
          }>(
            `UPDATE public.notifications
             SET status = 'read',
                 read_at_utc = $3
             WHERE principal_id = $1 AND id = $2
             RETURNING id, principal_id, accounting_entity_id, category, severity,
                       title, body, dedupe_key, status, read_at_utc, dismissed_at_utc,
                       metadata_json, created_at_utc`,
            [principalId, notificationId, nowUtcIso]
          );

          const r = res.rows[0];
          if (!r) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Notification not found.");
          }

          return {
            id: r.id,
            principal_id: r.principal_id,
            accounting_entity_id: r.accounting_entity_id,
            category: r.category as NotificationCategory,
            severity: r.severity as NotificationSeverity,
            title: r.title,
            body: r.body,
            dedupe_key: r.dedupe_key,
            status: r.status as NotificationStatus,
            read_at_utc: r.read_at_utc ? normalizeIsoTs(r.read_at_utc) : null,
            dismissed_at_utc: r.dismissed_at_utc ? normalizeIsoTs(r.dismissed_at_utc) : null,
            metadata: r.metadata_json ?? {},
            created_at_utc: normalizeIsoTs(r.created_at_utc),
          };
        });
      } catch (err) {
        mapWave2bPgError(err);
      }
    },

    async dismissNotification({ principalId, notificationId, nowUtcIso }) {
      try {
        return await withPrincipalAppTransaction(runner, principalId, async (tx) => {
          const res = await tx.query<{
            id: string;
            principal_id: string;
            accounting_entity_id: string | null;
            category: string;
            severity: string;
            title: string;
            body: string;
            dedupe_key: string;
            status: string;
            read_at_utc: unknown;
            dismissed_at_utc: unknown;
            metadata_json: Record<string, unknown>;
            created_at_utc: unknown;
          }>(
            `UPDATE public.notifications
             SET status = 'dismissed',
                 dismissed_at_utc = $3
             WHERE principal_id = $1 AND id = $2
             RETURNING id, principal_id, accounting_entity_id, category, severity,
                       title, body, dedupe_key, status, read_at_utc, dismissed_at_utc,
                       metadata_json, created_at_utc`,
            [principalId, notificationId, nowUtcIso]
          );

          const r = res.rows[0];
          if (!r) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Notification not found.");
          }

          return {
            id: r.id,
            principal_id: r.principal_id,
            accounting_entity_id: r.accounting_entity_id,
            category: r.category as NotificationCategory,
            severity: r.severity as NotificationSeverity,
            title: r.title,
            body: r.body,
            dedupe_key: r.dedupe_key,
            status: r.status as NotificationStatus,
            read_at_utc: r.read_at_utc ? normalizeIsoTs(r.read_at_utc) : null,
            dismissed_at_utc: r.dismissed_at_utc ? normalizeIsoTs(r.dismissed_at_utc) : null,
            metadata: r.metadata_json ?? {},
            created_at_utc: normalizeIsoTs(r.created_at_utc),
          };
        });
      } catch (err) {
        mapWave2bPgError(err);
      }
    },

    async markAllNotificationsRead({ principalId, nowUtcIso }) {
      try {
        return await withPrincipalAppTransaction(runner, principalId, async (tx) => {
          const res = await tx.query(
            `UPDATE public.notifications
             SET status = 'read',
                 read_at_utc = $2
             WHERE principal_id = $1 AND status = 'unread'`,
            [principalId, nowUtcIso]
          );
          return { updated_count: res.rowCount ?? 0 };
        });
      } catch (err) {
        mapWave2bPgError(err);
      }
    },

    async evaluateAlerts({ ctx, payload, nowUtcIso }) {
      const aeId = ctx.entity.accounting_entity_id;
      const principalId = ctx.actor.user_id;
      const asOf = payload.as_of_date ?? nowUtcIso.slice(0, 10);

      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const prefRes = await tx.query<{
            global_enabled: boolean;
            expiry_alerts_enabled: boolean;
            expiry_lead_days: unknown;
            lead_days_json: unknown;
            categories_json: Record<string, boolean>;
            channels_json: Record<string, boolean>;
          }>(
            `SELECT global_enabled, expiry_alerts_enabled, expiry_lead_days,
                    lead_days_json, categories_json, channels_json
             FROM public.notification_preferences
             WHERE principal_id = $1
               AND (accounting_entity_id = $2::uuid OR accounting_entity_id IS NULL)
             ORDER BY accounting_entity_id NULLS LAST
             LIMIT 1`,
            [principalId, aeId]
          );

          const prefRow = prefRes.rows[0];
          const globalEnabled = prefRow ? prefRow.global_enabled : true;
          const expiryAlertsEnabled = prefRow ? prefRow.expiry_alerts_enabled : true;
          const leadDays = prefRow
            ? normalizeIntArray(prefRow.expiry_lead_days, prefRow.lead_days_json)
            : [30, 15, 7, 1];
          const categories = prefRow?.categories_json ?? buildDefaultNotificationCategories();
          const maxLeadDays = Math.max(...(leadDays.length > 0 ? leadDays : [30]), 0);

          if (!globalEnabled) {
            return {
              accounting_entity_id: aeId,
              evaluated_at_utc: nowUtcIso,
              alerts_generated_count: 0,
              alerts: [],
              channel_results: {
                in_app: {
                  attempted: false,
                  status: "DISABLED",
                  reason: "Operational alert evaluation suppressed (global_enabled=false); mandatory SECURITY_ALERT notifications are delivered independently on security events",
                },
                email: { attempted: false, status: "PROVIDER_NOT_CONFIGURED", reason: "Email gateway unconfigured (Fail-Closed)" },
                sms: { attempted: false, status: "PROVIDER_NOT_CONFIGURED", reason: "SMS gateway unconfigured (Fail-Closed)" },
                browser_push: {
                  attempted: false,
                  status: "PROVIDER_NOT_CONFIGURED",
                  reason: "Browser Push gateway unconfigured (Fail-Closed)",
                },
              },
            };
          }

          const generatedAlerts: NotificationOutput[] = [];

          if (expiryAlertsEnabled) {
            const batchRows = await tx.query<{
              batch_id: string;
              lot_number: string;
              warehouse_id: string;
              expiry_date: unknown;
              quantity_scaled: string;
              item_id: string;
              sku: string;
              item_name: string;
            }>(
              `SELECT b.id AS batch_id, b.lot_number, b.warehouse_id, b.expiry_date,
                      (b.quantity_on_hand_scaled - b.reserved_quantity_scaled)::text AS quantity_scaled,
                      i.id AS item_id, i.sku, i.name AS item_name
               FROM public.item_batches b
               JOIN public.items i
                 ON i.accounting_entity_id = b.accounting_entity_id AND i.id = b.item_id
               WHERE b.accounting_entity_id = $1
                 AND b.expiry_date IS NOT NULL
                 AND b.status IN ('ACTIVE', 'EXPIRED')
                 AND (b.quantity_on_hand_scaled - b.reserved_quantity_scaled) > 0
                 AND b.expiry_date <= ($2::date + $3::int)
               ORDER BY b.expiry_date ASC`,
              [aeId, asOf, maxLeadDays]
            );

            for (const b of batchRows.rows) {
              const expDate = normalizeDate(b.expiry_date);
              const isExpired = expDate < asOf;
              const category: NotificationCategory = isExpired ? "BATCH_EXPIRED" : "BATCH_EXPIRING";
              if (categories[category] === false) continue;

              const dedupeKey = `batch_${b.batch_id}_${expDate}_${category}`;
              const insRes = await tx.query<{
                id: string;
                principal_id: string;
                accounting_entity_id: string | null;
                category: string;
                severity: string;
                title: string;
                body: string;
                dedupe_key: string;
                status: string;
                read_at_utc: unknown;
                dismissed_at_utc: unknown;
                metadata_json: Record<string, unknown>;
                created_at_utc: unknown;
              }>(
                `INSERT INTO public.notifications (
                   id, principal_id, accounting_entity_id, category, severity,
                   title, body, dedupe_key, status, metadata_json, created_at_utc
                 ) VALUES (
                   $1, $2, $3, $4, $5, $6, $7, $8, 'unread', $9::jsonb, $10
                 )
                 ON CONFLICT (principal_id, dedupe_key) DO NOTHING
                 RETURNING id, principal_id, accounting_entity_id, category, severity,
                           title, body, dedupe_key, status, read_at_utc, dismissed_at_utc,
                           metadata_json, created_at_utc`,
                [
                  randomUUID(),
                  principalId,
                  aeId,
                  category,
                  isExpired ? "CRITICAL" : "WARNING",
                  isExpired
                    ? `Expired Batch: ${b.item_name} (Lot ${b.lot_number})`
                    : `Expiring Batch: ${b.item_name} (Lot ${b.lot_number})`,
                  `Lot ${b.lot_number} (${b.quantity_scaled} units) ${isExpired ? "expired on" : "expires on"} ${expDate}.`,
                  dedupeKey,
                  JSON.stringify({ batch_id: b.batch_id, lot_number: b.lot_number, expiry_date: expDate, item_id: b.item_id }),
                  nowUtcIso,
                ]
              );

              if (insRes.rows[0]) {
                const r = insRes.rows[0];
                generatedAlerts.push({
                  id: r.id,
                  principal_id: r.principal_id,
                  accounting_entity_id: r.accounting_entity_id,
                  category: r.category as NotificationCategory,
                  severity: r.severity as NotificationSeverity,
                  title: r.title,
                  body: r.body,
                  dedupe_key: r.dedupe_key,
                  status: r.status as NotificationStatus,
                  read_at_utc: null,
                  dismissed_at_utc: null,
                  metadata: r.metadata_json ?? {},
                  created_at_utc: normalizeIsoTs(r.created_at_utc),
                });
              }
            }
          }

          if (categories["STOCK_LOW"] !== false) {
            const lowStockRows = await tx.query<{
              item_id: string;
              sku: string;
              name: string;
              min_stock_scaled: string;
              total_stock_scaled: string;
            }>(
              `SELECT i.id AS item_id, i.sku, i.name, i.min_stock_scaled::text,
                      COALESCE(SUM(b.quantity_on_hand_scaled), 0)::text AS total_stock_scaled
               FROM public.items i
               LEFT JOIN public.item_batches b
                 ON b.accounting_entity_id = i.accounting_entity_id AND b.item_id = i.id AND b.status = 'ACTIVE'
               WHERE i.accounting_entity_id = $1
                 AND i.min_stock_scaled > 0
               GROUP BY i.id, i.sku, i.name, i.min_stock_scaled
               HAVING COALESCE(SUM(b.quantity_on_hand_scaled), 0) < i.min_stock_scaled`,
              [aeId]
            );

            for (const item of lowStockRows.rows) {
              const dedupeKey = `low_stock_${item.item_id}_${asOf}`;
              const insRes = await tx.query<{
                id: string;
                principal_id: string;
                accounting_entity_id: string | null;
                category: string;
                severity: string;
                title: string;
                body: string;
                dedupe_key: string;
                status: string;
                read_at_utc: unknown;
                dismissed_at_utc: unknown;
                metadata_json: Record<string, unknown>;
                created_at_utc: unknown;
              }>(
                `INSERT INTO public.notifications (
                   id, principal_id, accounting_entity_id, category, severity,
                   title, body, dedupe_key, status, metadata_json, created_at_utc
                 ) VALUES (
                   $1, $2, $3, 'STOCK_LOW', 'WARNING', $4, $5, $6, 'unread', $7::jsonb, $8
                 )
                 ON CONFLICT (principal_id, dedupe_key) DO NOTHING
                 RETURNING id, principal_id, accounting_entity_id, category, severity,
                           title, body, dedupe_key, status, read_at_utc, dismissed_at_utc,
                           metadata_json, created_at_utc`,
                [
                  randomUUID(),
                  principalId,
                  aeId,
                  `Low Stock Warning: ${item.name} (${item.sku})`,
                  `Current stock (${item.total_stock_scaled}) is below minimum stock threshold (${item.min_stock_scaled}).`,
                  dedupeKey,
                  JSON.stringify({
                    item_id: item.item_id,
                    min_stock_scaled: item.min_stock_scaled,
                    total_stock_scaled: item.total_stock_scaled,
                  }),
                  nowUtcIso,
                ]
              );

              if (insRes.rows[0]) {
                const r = insRes.rows[0];
                generatedAlerts.push({
                  id: r.id,
                  principal_id: r.principal_id,
                  accounting_entity_id: r.accounting_entity_id,
                  category: r.category as NotificationCategory,
                  severity: r.severity as NotificationSeverity,
                  title: r.title,
                  body: r.body,
                  dedupe_key: r.dedupe_key,
                  status: r.status as NotificationStatus,
                  read_at_utc: null,
                  dismissed_at_utc: null,
                  metadata: r.metadata_json ?? {},
                  created_at_utc: normalizeIsoTs(r.created_at_utc),
                });
              }
            }
          }

          return {
            accounting_entity_id: aeId,
            evaluated_at_utc: nowUtcIso,
            alerts_generated_count: generatedAlerts.length,
            alerts: generatedAlerts,
            channel_results: {
              in_app: { attempted: true, status: "DELIVERED" },
              email: { attempted: false, status: "PROVIDER_NOT_CONFIGURED", reason: "Email gateway unconfigured (Fail-Closed)" },
              sms: { attempted: false, status: "PROVIDER_NOT_CONFIGURED", reason: "SMS gateway unconfigured (Fail-Closed)" },
              browser_push: {
                attempted: false,
                status: "PROVIDER_NOT_CONFIGURED",
                reason: "Browser Push gateway unconfigured (Fail-Closed)",
              },
            },
          };
        }, principalId);
      } catch (err) {
        mapWave2bPgError(err);
      }
    },

    async emitSecurityAlert({ accountingEntityId, principalId, title, body, dedupeKey, metadata, nowUtcIso }) {
      const insertSecurityAlert = async (tx: SqlExecutor): Promise<NotificationOutput | null> => {
        const insRes = await tx.query<{
          id: string;
          principal_id: string;
          accounting_entity_id: string | null;
          category: string;
          severity: string;
          title: string;
          body: string;
          dedupe_key: string;
          status: string;
          read_at_utc: unknown;
          dismissed_at_utc: unknown;
          metadata_json: Record<string, unknown>;
          created_at_utc: unknown;
        }>(
          `INSERT INTO public.notifications (
             id, principal_id, accounting_entity_id, category, severity,
             title, body, dedupe_key, status, metadata_json, created_at_utc
           ) VALUES (
             $1, $2, $3, 'SECURITY_ALERT', 'CRITICAL',
             $4, $5, $6, 'unread', $7::jsonb, $8
           )
           ON CONFLICT (principal_id, dedupe_key) DO NOTHING
           RETURNING id, principal_id, accounting_entity_id, category, severity,
                     title, body, dedupe_key, status, read_at_utc, dismissed_at_utc,
                     metadata_json, created_at_utc`,
          [
            randomUUID(),
            principalId,
            accountingEntityId,
            title,
            body,
            dedupeKey,
            JSON.stringify(metadata ?? {}),
            nowUtcIso,
          ]
        );
        const r = insRes.rows[0];
        if (!r) return null;
        return {
          id: r.id,
          principal_id: r.principal_id,
          accounting_entity_id: r.accounting_entity_id,
          category: r.category as NotificationCategory,
          severity: r.severity as NotificationSeverity,
          title: r.title,
          body: r.body,
          dedupe_key: r.dedupe_key,
          status: r.status as NotificationStatus,
          read_at_utc: null,
          dismissed_at_utc: null,
          metadata: r.metadata_json ?? {},
          created_at_utc: normalizeIsoTs(r.created_at_utc),
        };
      };

      try {
        if (accountingEntityId) {
          return await withTenantAppTransaction(runner, accountingEntityId, insertSecurityAlert, principalId);
        }
        return await withPrincipalAppTransaction(runner, principalId, insertSecurityAlert);
      } catch (err) {
        mapWave2bPgError(err);
      }
    },
  };
}
