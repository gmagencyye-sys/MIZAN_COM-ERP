import { randomUUID } from "node:crypto";
import { assertInt64Range } from "../accounting/money-engine.js";
import { MizanApiError } from "../contracts/error-catalog.js";
import {
  appendAudit,
  lookupIdempotencyInTx,
  saveIdempotencyInTx,
  type PgTxClient,
} from "./pg-p2p-helpers.js";
import { withTenantAppTransaction, type PgSessionRunner } from "./pg-repository.js";
import type {
  BomCreateInput,
  BomLookupOptions,
  BomRecord,
  BomUpdateInput,
  MizanBomPersistencePort,
} from "./bom-port.js";

interface HeaderRow {
  id: string;
  accounting_entity_id: string;
  bom_code: string;
  finished_item_id: string;
  output_qty_scaled: string;
  unit_scale: number;
  is_active: boolean;
  version_number: number;
  supersedes_bom_header_id: string | null;
  effective_from: string | null;
  effective_to: string | null;
  notes: string | null;
  deactivation_reason: string | null;
  deactivated_at_utc: unknown;
  created_at_utc: unknown;
  updated_at_utc: unknown;
  updated_at_token: string;
}

interface LineRow {
  component_item_id: string;
  line_no: number;
  required_qty_scaled: string;
  unit_scale: number;
}

function mapDate(value: unknown): string | null {
  if (value == null) return null;
  return value instanceof Date
    ? value.toISOString().slice(0, 10)
    : String(value).slice(0, 10);
}

function mapTimestamp(value: unknown): string {
  return value instanceof Date
    ? value.toISOString()
    : new Date(String(value)).toISOString();
}

function mapHeader(row: HeaderRow, lines: readonly LineRow[]): BomRecord {
  return {
    id: row.id,
    accounting_entity_id: row.accounting_entity_id,
    bom_code: row.bom_code,
    finished_item_id: row.finished_item_id,
    output_qty_scaled: assertInt64Range(BigInt(row.output_qty_scaled)).toString(),
    unit_scale: row.unit_scale,
    is_active: row.is_active,
    version_number: row.version_number,
    supersedes_bom_header_id: row.supersedes_bom_header_id,
    effective_from: mapDate(row.effective_from),
    effective_to: mapDate(row.effective_to),
    notes: row.notes,
    deactivation_reason: row.deactivation_reason,
    deactivated_at_utc: row.deactivated_at_utc
      ? mapTimestamp(row.deactivated_at_utc)
      : null,
    created_at_utc: mapTimestamp(row.created_at_utc),
    updated_at_utc: row.updated_at_token,
    lines: lines.map((line) => ({
      component_item_id: line.component_item_id,
      line_no: line.line_no,
      required_qty_scaled: assertInt64Range(
        BigInt(line.required_qty_scaled)
      ).toString(),
      unit_scale: line.unit_scale,
    })),
  };
}

async function loadBom(
  tx: PgTxClient,
  aeId: string,
  bomId: string
): Promise<BomRecord | null> {
  const headerResult = await tx.query<HeaderRow>(
    `SELECT header.*, header.updated_at_utc::text AS updated_at_token
       FROM public.bom_headers AS header
      WHERE header.accounting_entity_id = $1
        AND header.id = $2`,
    [aeId, bomId]
  );
  const header = headerResult.rows[0];
  if (!header) return null;

  const lineResult = await tx.query<LineRow>(
    `SELECT component_item_id, line_no, required_qty_scaled::text, unit_scale
       FROM public.bom_lines
      WHERE accounting_entity_id = $1
        AND bom_header_id = $2
      ORDER BY line_no`,
    [aeId, bomId]
  );
  return mapHeader(header, lineResult.rows);
}

function conflict(message: string, reason: string): MizanApiError {
  return new MizanApiError("CONFLICT", message, {
    conflict_reason: reason,
  });
}

function checkQuantities(payload: {
  readonly output_qty_scaled?: string | undefined;
  readonly lines?: readonly { readonly required_qty_scaled: string }[] | undefined;
}): void {
  if (payload.output_qty_scaled !== undefined) {
    assertInt64Range(BigInt(payload.output_qty_scaled));
  }
  for (const line of payload.lines ?? []) {
    assertInt64Range(BigInt(line.required_qty_scaled));
  }
}

async function assertNoBomCycle(
  tx: PgTxClient,
  aeId: string,
  finishedItemId: string,
  componentIds: readonly string[],
  currentBomId?: string
): Promise<void> {
  for (const componentId of componentIds) {
    if (componentId === finishedItemId) {
      throw new MizanApiError(
        "VALIDATION_FAILED",
        "A BOM cannot contain its own finished item.",
        { conflict_reason: "BOM_SELF_COMPONENT" }
      );
    }

    const result = await tx.query<{ cycle: boolean }>(
      `WITH RECURSIVE walk(node, path) AS (
         SELECT $2::uuid, ARRAY[$2::uuid]
         UNION ALL
         SELECT line.component_item_id, walk.path || line.component_item_id
           FROM walk
           JOIN public.bom_headers header
             ON header.accounting_entity_id = $1
            AND header.finished_item_id = walk.node
            AND header.is_active = true
           JOIN public.bom_lines line
             ON line.accounting_entity_id = header.accounting_entity_id
            AND line.bom_header_id = header.id
          WHERE ($3::uuid IS NULL OR header.id <> $3::uuid)
            AND NOT line.component_item_id = ANY(walk.path)
       )
       SELECT EXISTS (
         SELECT 1 FROM walk WHERE node = $4::uuid
       ) AS cycle`,
      [aeId, componentId, currentBomId ?? null, finishedItemId]
    );

    if (result.rows[0]?.cycle) {
      throw new MizanApiError(
        "VALIDATION_FAILED",
        "BOM component graph contains a cycle.",
        { conflict_reason: "BOM_CYCLE" }
      );
    }
  }
}

async function assertBomNotInProduction(
  tx: PgTxClient,
  aeId: string,
  bomId: string
): Promise<void> {
  const production = await tx.query(
    `SELECT 1
       FROM public.production_orders
      WHERE accounting_entity_id = $1
        AND bom_header_id = $2
      LIMIT 1`,
    [aeId, bomId]
  );
  if (production.rows.length > 0) {
    throw conflict(
      "BOM referenced by a production order is frozen; create a superseding version.",
      "BOM_IN_USE"
    );
  }
}

export function createPgBomPersistencePort(
  runner: PgSessionRunner
): MizanBomPersistencePort {
  return {
    async lookupOptions(aeId): Promise<BomLookupOptions> {
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const [items, boms] = await Promise.all([
          tx.query<{
            id: string;
            sku: string;
            name: string;
            uom_id: string;
          }>(
            `SELECT id, sku, name, uom_id
               FROM public.items
              WHERE accounting_entity_id = $1
                AND is_active = true
              ORDER BY sku
              LIMIT 1000`,
            [aeId]
          ),
          tx.query<{
            id: string;
            bom_code: string;
            version_number: number;
            finished_item_id: string;
          }>(
            `SELECT id, bom_code, version_number, finished_item_id
               FROM public.bom_headers
              WHERE accounting_entity_id = $1
              ORDER BY bom_code, version_number DESC
              LIMIT 1000`,
            [aeId]
          ),
        ]);
        return {
          items: items.rows,
          boms: boms.rows,
        };
      });
    },

    async list(aeId, filters) {
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const headers = await tx.query<HeaderRow>(
          `SELECT header.*, header.updated_at_utc::text AS updated_at_token
             FROM public.bom_headers AS header
            WHERE accounting_entity_id = $1
              AND ($2::boolean IS NULL OR is_active = $2)
              AND ($3::uuid IS NULL OR finished_item_id = $3)
              AND ($4::text IS NULL OR bom_code ILIKE '%' || $4 || '%')
            ORDER BY bom_code, version_number DESC
            LIMIT 500`,
          [
            aeId,
            filters.is_active ?? null,
            filters.finished_item_id ?? null,
            filters.search ?? null,
          ]
        );

        const records: BomRecord[] = [];
        for (const header of headers.rows) {
          const lines = await tx.query<LineRow>(
            `SELECT component_item_id, line_no, required_qty_scaled::text, unit_scale
               FROM public.bom_lines
              WHERE accounting_entity_id = $1
                AND bom_header_id = $2
              ORDER BY line_no`,
            [aeId, header.id]
          );
          records.push(mapHeader(header, lines.rows));
        }
        return records;
      });
    },

    async get(aeId, bomId) {
      return withTenantAppTransaction(
        runner,
        aeId,
        (tx) => loadBom(tx, aeId, bomId)
      );
    },

    async create(params) {
      const { ctx, requestId, idempotencyKey, requestHash, payload } = params;
      checkQuantities(payload);
      const aeId = ctx.entity.accounting_entity_id;

      return withTenantAppTransaction(
        runner,
        aeId,
        async (tx) => {
          const replay = await lookupIdempotencyInTx(
            tx,
            aeId,
            idempotencyKey,
            requestHash,
            ctx.actor.user_id
          );
          if (replay) {
            const data = replay.body["data"] as
              | { bom?: BomRecord }
              | undefined;
            if (data?.bom) return { created: false, bom: data.bom };
          }

          let versionNumber = 1;
          if (payload.supersedes_bom_header_id) {
            const prior = await tx.query<{
              version_number: number;
              finished_item_id: string;
            }>(
              `SELECT version_number, finished_item_id
                 FROM public.bom_headers
                WHERE accounting_entity_id = $1
                  AND id = $2
                FOR UPDATE`,
              [aeId, payload.supersedes_bom_header_id]
            );
            const priorRow = prior.rows[0];
            if (!priorRow || priorRow.finished_item_id !== payload.finished_item_id) {
              throw new MizanApiError(
                "NOT_FOUND_OR_FORBIDDEN",
                "Superseded BOM not found for this finished item."
              );
            }
            versionNumber = priorRow.version_number + 1;
          }

          const componentIds = payload.lines.map(
            (line) => line.component_item_id
          );
          await assertNoBomCycle(
            tx,
            aeId,
            payload.finished_item_id,
            componentIds
          );

          const bomId = randomUUID();
          await tx.query(
            `INSERT INTO public.bom_headers (
               id, accounting_entity_id, bom_code, finished_item_id,
               output_qty_scaled, unit_scale, is_active, version_number,
               supersedes_bom_header_id, effective_from, effective_to, notes,
               idempotency_key, created_by_user_id, updated_by_user_id
             ) VALUES (
               $1, $2, $3, $4, $5::bigint, $6, true, $7,
               $8, $9, $10, $11, $12, $13, $13
             )`,
            [
              bomId,
              aeId,
              payload.bom_code,
              payload.finished_item_id,
              payload.output_qty_scaled,
              payload.unit_scale,
              versionNumber,
              payload.supersedes_bom_header_id ?? null,
              payload.effective_from ?? null,
              payload.effective_to ?? null,
              payload.notes ?? null,
              idempotencyKey,
              ctx.actor.user_id,
            ]
          );

          for (const line of payload.lines) {
            await tx.query(
              `INSERT INTO public.bom_lines (
                 accounting_entity_id, bom_header_id, component_item_id,
                 line_no, required_qty_scaled, unit_scale
               ) VALUES ($1, $2, $3, $4, $5::bigint, $6)`,
              [
                aeId,
                bomId,
                line.component_item_id,
                line.line_no,
                line.required_qty_scaled,
                line.unit_scale,
              ]
            );
          }

          const bom = await loadBom(tx, aeId, bomId);
          if (!bom) throw new Error("BOM_CREATE_READBACK_FAILED");

          await appendAudit(tx, {
            aeId,
            siteId: null,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "bom.create",
            entityTable: "bom_headers",
            entityId: bomId,
            documentNumber: bom.bom_code,
            summary: "Created BOM structure",
            requestId,
          });
          await saveIdempotencyInTx(
            tx,
            aeId,
            idempotencyKey,
            requestHash,
            bomId,
            { ok: true, data: { bom } },
            ctx.actor.user_id
          );
          return { created: true, bom };
        },
        ctx.actor.user_id
      );
    },

    async update(params) {
      const { ctx, requestId, idempotencyKey, requestHash, bomId, payload, expectedUpdatedAtUtc } = params;
      checkQuantities(payload);
      const aeId = ctx.entity.accounting_entity_id;

      return withTenantAppTransaction(
        runner,
        aeId,
        async (tx) => {
          const replay = await lookupIdempotencyInTx(
            tx,
            aeId,
            idempotencyKey,
            requestHash,
            ctx.actor.user_id
          );
          if (replay) {
            const data = replay.body["data"] as
              | { bom?: BomRecord }
              | undefined;
            if (data?.bom) return data.bom;
          }

          const current = await tx.query<HeaderRow>(
            `SELECT header.*, header.updated_at_utc::text AS updated_at_token
               FROM public.bom_headers AS header
              WHERE header.accounting_entity_id = $1
                AND header.id = $2
              FOR UPDATE`,
            [aeId, bomId]
          );
          const row = current.rows[0];
          if (!row) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "BOM not found.");
          }
          if (row.updated_at_token !== expectedUpdatedAtUtc) {
            throw new MizanApiError(
              "STALE_VERSION",
              "BOM changed after it was loaded; refresh before retrying.",
              { conflict_reason: "STALE_BOM_VERSION" }
            );
          }
          if (!row.is_active) {
            throw conflict(
              "Inactive BOM versions are frozen; create a superseding version.",
              "BOM_FROZEN"
            );
          }
          await assertBomNotInProduction(tx, aeId, bomId);

          const currentLines =
            payload.lines ??
            (
              await tx.query<LineRow>(
                `SELECT component_item_id, line_no, required_qty_scaled::text, unit_scale
                   FROM public.bom_lines
                  WHERE accounting_entity_id = $1
                    AND bom_header_id = $2
                  ORDER BY line_no`,
                [aeId, bomId]
              )
            ).rows;
          await assertNoBomCycle(
            tx,
            aeId,
            row.finished_item_id,
            currentLines.map((line) => line.component_item_id),
            bomId
          );

          await tx.query(
            `UPDATE public.bom_headers
                SET bom_code = COALESCE($3, bom_code),
                    output_qty_scaled = COALESCE($4::bigint, output_qty_scaled),
                    unit_scale = COALESCE($5, unit_scale),
                    effective_from = $6,
                    effective_to = $7,
                    notes = $8,
                    updated_by_user_id = $9,
                    updated_at_utc = GREATEST(clock_timestamp(), updated_at_utc + interval '1 microsecond')
              WHERE accounting_entity_id = $1
                AND id = $2`,
            [
              aeId,
              bomId,
              payload.bom_code ?? null,
              payload.output_qty_scaled ?? null,
              payload.unit_scale ?? null,
              payload.effective_from ?? row.effective_from,
              payload.effective_to ?? row.effective_to,
              payload.notes ?? row.notes,
              ctx.actor.user_id,
            ]
          );

          if (payload.lines) {
            await tx.query(
              `DELETE FROM public.bom_lines
                WHERE accounting_entity_id = $1
                  AND bom_header_id = $2`,
              [aeId, bomId]
            );
            for (const line of payload.lines) {
              await tx.query(
                `INSERT INTO public.bom_lines (
                   accounting_entity_id, bom_header_id, component_item_id,
                   line_no, required_qty_scaled, unit_scale
                 ) VALUES ($1, $2, $3, $4, $5::bigint, $6)`,
                [
                  aeId,
                  bomId,
                  line.component_item_id,
                  line.line_no,
                  line.required_qty_scaled,
                  line.unit_scale,
                ]
              );
            }
          }

          const bom = await loadBom(tx, aeId, bomId);
          if (!bom) throw new Error("BOM_UPDATE_READBACK_FAILED");
          await appendAudit(tx, {
            aeId,
            siteId: null,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "bom.update",
            entityTable: "bom_headers",
            entityId: bomId,
            documentNumber: bom.bom_code,
            summary: "Updated BOM structure",
            requestId,
          });
          await saveIdempotencyInTx(
            tx,
            aeId,
            idempotencyKey,
            requestHash,
            bomId,
            { ok: true, data: { bom } },
            ctx.actor.user_id
          );
          return bom;
        },
        ctx.actor.user_id
      );
    },

    async deactivate(params) {
      const { ctx, requestId, idempotencyKey, requestHash, bomId, reason, expectedUpdatedAtUtc } = params;
      const aeId = ctx.entity.accounting_entity_id;

      return withTenantAppTransaction(
        runner,
        aeId,
        async (tx) => {
          const replay = await lookupIdempotencyInTx(
            tx,
            aeId,
            idempotencyKey,
            requestHash,
            ctx.actor.user_id
          );
          if (replay) {
            const data = replay.body["data"] as
              | { bom?: BomRecord }
              | undefined;
            if (data?.bom) return data.bom;
          }

          const current = await tx.query<HeaderRow>(
            `SELECT header.*, header.updated_at_utc::text AS updated_at_token
               FROM public.bom_headers AS header
              WHERE header.accounting_entity_id = $1
                AND header.id = $2
              FOR UPDATE`,
            [aeId, bomId]
          );
          const row = current.rows[0];
          if (!row) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "BOM not found.");
          }
          if (row.updated_at_token !== expectedUpdatedAtUtc) {
            throw new MizanApiError(
              "STALE_VERSION",
              "BOM changed after it was loaded; refresh before retrying.",
              { conflict_reason: "STALE_BOM_VERSION" }
            );
          }
          if (!row.is_active) {
            throw conflict("BOM is already inactive.", "BOM_ALREADY_INACTIVE");
          }
          await assertBomNotInProduction(tx, aeId, bomId);

          await tx.query(
            `UPDATE public.bom_headers
                SET is_active = false,
                    deactivation_reason = $3,
                    deactivated_by_user_id = $4,
                    deactivated_at_utc = now(),
                    updated_by_user_id = $4,
                    updated_at_utc = GREATEST(clock_timestamp(), updated_at_utc + interval '1 microsecond')
              WHERE accounting_entity_id = $1
                AND id = $2`,
            [aeId, bomId, reason, ctx.actor.user_id]
          );

          const bom = await loadBom(tx, aeId, bomId);
          if (!bom) throw new Error("BOM_DEACTIVATE_READBACK_FAILED");
          await appendAudit(tx, {
            aeId,
            siteId: null,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "bom.deactivate",
            entityTable: "bom_headers",
            entityId: bomId,
            documentNumber: bom.bom_code,
            summary: `Deactivated BOM: ${reason}`,
            requestId,
          });
          await saveIdempotencyInTx(
            tx,
            aeId,
            idempotencyKey,
            requestHash,
            bomId,
            { ok: true, data: { bom } },
            ctx.actor.user_id
          );
          return bom;
        },
        ctx.actor.user_id
      );
    },
  };
}
