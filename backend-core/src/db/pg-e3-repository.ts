import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import {
  computeTaxMinor,
  divideRoundHalfAwayFromZero,
  parseBigIntMinorString,
  safeAdd,
  safeSubtract,
} from "../accounting/money-engine.js";
import { assertIdempotencyHashMatches, REQUEST_HASH_VERSION } from "../contracts/canonical-hash.js";
import { attachInternalErrorDiagnostic, MizanApiError } from "../contracts/error-catalog.js";
import type { E3CommandResult, MizanE3PersistencePort } from "./e3-port.js";
import {
  assertIdempotencyActorMatches,
  extractActorPrincipalIdFromBody,
} from "./persistence-port.js";
import { enforceBudgetGuardInTx } from "./budget-guard.js";
import type { SqlExecutor } from "./pg-migrator.js";
import { withTenantAppTransaction, type PgSessionRunner } from "./pg-repository.js";
import { getBaseCurrencyInTx, loadPostingMaps, resolveAccountChecked } from "./pg-p2p-helpers.js";

function normalizeIsoTs(val: unknown): string {
  if (val instanceof Date) return val.toISOString();
  const parsed = new Date(String(val));
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

function digestJson(obj: unknown): string {
  return createHash("sha256").update(JSON.stringify(obj), "utf8").digest("hex");
}

function shortDocSuffix(): string {
  return randomBytes(3).toString("hex").toUpperCase();
}

// backup_jobs would nest earlier backups; notification rows are RLS-scoped to one principal
// and would be exported only partially.
const M56_BACKUP_EXCLUDED_TABLES: ReadonlySet<string> = new Set([
  "backup_jobs",
  "notifications",
  "notification_preferences",
]);

function resolveM56BackupEncryptionKey(): Buffer {
  const configured = process.env["MIZAN_BACKUP_ENC_KEY"]?.trim();
  if (configured && configured.length > 0) {
    return createHash("sha256").update(configured, "utf8").digest();
  }
  if (process.env["NODE_ENV"] === "production") {
    throw new MizanApiError("CONFLICT", "Backup encryption key MIZAN_BACKUP_ENC_KEY is not configured.", {
      conflict_reason: "BACKUP_KEY_NOT_CONFIGURED",
    });
  }
  return createHash("sha256").update("mizan-e3-isolated-test-backup-key-v1", "utf8").digest();
}

function encryptM56Snapshot(aeId: string, plaintextUtf8: string): {
  ivB64: string;
  authTagB64: string;
  ciphertextB64: string;
  checksumSha256: string;
} {
  const plaintextBuf = Buffer.from(plaintextUtf8, "utf8");
  const checksumSha256 = createHash("sha256").update(plaintextBuf).digest("hex");
  const key = resolveM56BackupEncryptionKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aeId, "utf8"));
  const encrypted = Buffer.concat([cipher.update(plaintextBuf), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    ivB64: iv.toString("base64"),
    authTagB64: authTag.toString("base64"),
    ciphertextB64: encrypted.toString("base64"),
    checksumSha256,
  };
}

function decryptM56Snapshot(aeId: string, ivB64: string, authTagB64: string, ciphertextB64: string): {
  plaintextUtf8: string;
  checksumSha256: string;
} {
  let iv: Buffer;
  let authTag: Buffer;
  let ciphertext: Buffer;
  try {
    iv = Buffer.from(ivB64, "base64");
    authTag = Buffer.from(authTagB64, "base64");
    ciphertext = Buffer.from(ciphertextB64, "base64");
    if (iv.length !== 12 || authTag.length !== 16 || ciphertext.length === 0) {
      throw new Error("Invalid AES-256-GCM envelope lengths");
    }
    const key = resolveM56BackupEncryptionKey();
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(Buffer.from(aeId, "utf8"));
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    const checksumSha256 = createHash("sha256").update(decrypted).digest("hex");
    return { plaintextUtf8: decrypted.toString("utf8"), checksumSha256 };
  } catch (err) {
    if (err instanceof MizanApiError) throw err;
    throw new MizanApiError("CONFLICT", "Encrypted backup verification failed; payload or authentication tag is invalid.", {
      conflict_reason: "BACKUP_TAMPER_DETECTED",
    });
  }
}

import { mapSitePgError } from "./pg-site-error.js";

function mapE3PgError(err: unknown): never {
  if (err instanceof MizanApiError) throw err;
  const pgErr = err as { code?: string; message?: string };
  const code = pgErr?.code ?? "";
  const throwMapped = (apiErr: MizanApiError): never => {
    throw attachInternalErrorDiagnostic(apiErr, err);
  };
  const siteErr = mapSitePgError(err);
  if (siteErr) throwMapped(siteErr);
  if (code === "23P01") {
    throwMapped(new MizanApiError("CONFLICT", "The selected booking resource is already reserved for part of this time range.", {
      conflict_reason: "BOOKING_SLOT_UNAVAILABLE",
    }));
  }
  if (code === "23505") {
    throwMapped(
      new MizanApiError("CONFLICT", "A record with the same unique code or identifier already exists.", {
        conflict_reason: "UNIQUE_VIOLATION",
      })
    );
  }
  if (code === "23503") {
    throwMapped(
      new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Referenced resource was not found within the authorized entity scope.")
    );
  }
  if (code === "23514" || code === "22003" || code === "22P02") {
    const msg = pgErr?.message ?? "";
    if (msg.includes("NEGATIVE_STOCK_FORBIDDEN") || msg.includes("INSUFFICIENT_STOCK") || msg.toLowerCase().includes("negative")) {
      throwMapped(new MizanApiError("CONFLICT", "Insufficient warehouse stock for this operation.", { conflict_reason: "STOCK_UNAVAILABLE" }));
    }
    throwMapped(new MizanApiError("VALIDATION_FAILED", "Submitted data violates structural validation rules."));
  }
  if (code === "42501") {
    throwMapped(new MizanApiError("FORBIDDEN", "Operation is not permitted for the current security context."));
  }
  if (code === "40001" || code === "40P01") {
    throwMapped(
      new MizanApiError("CONFLICT", "Concurrent modification detected; please retry safely.", {
        conflict_reason: "CONCURRENCY_CONFLICT",
      })
    );
  }
  return throwMapped(
    new MizanApiError("INTERNAL", "An unexpected internal error occurred.", {
      error_category: "INTERNAL",
    })
  );
}

async function lookupE3Idem(
  tx: SqlExecutor,
  aeId: string,
  idempotencyKey: string,
  requestHash: string,
  actorUserId: string
): Promise<E3CommandResult | null> {
  await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))`, [aeId, idempotencyKey]);
  const res = await tx.query<{
    request_hash: string;
    request_hash_version: number;
    actor_principal_id: string | null;
    response_body: Record<string, unknown>;
  }>(
    `SELECT request_hash, request_hash_version, actor_principal_id, response_body
     FROM public.idempotency_records
     WHERE accounting_entity_id = $1 AND idempotency_key = $2
     LIMIT 1`,
    [aeId, idempotencyKey]
  );
  const existing = res.rows[0];
  if (!existing) return null;
  assertIdempotencyHashMatches({
    storedHash: existing.request_hash,
    incomingHash: requestHash,
    requestHashVersion: Number(existing.request_hash_version),
  });
  const storedActor = existing.actor_principal_id ?? extractActorPrincipalIdFromBody(existing.response_body);
  assertIdempotencyActorMatches(storedActor, actorUserId);
  return { statusCode: 200, body: existing.response_body };
}

async function saveE3Idem(
  tx: SqlExecutor,
  aeId: string,
  idempotencyKey: string,
  requestHash: string,
  resourceId: string,
  actorUserId: string,
  responseBody: Record<string, unknown>
): Promise<void> {
  await tx.query(
    `INSERT INTO public.idempotency_records (
       accounting_entity_id, idempotency_key, request_hash, request_hash_version,
       state, resource_id, actor_principal_id, response_digest, response_body
     ) VALUES ($1,$2,$3,$4,'committed',$5,$6,$7,$8::jsonb)`,
    [
      aeId,
      idempotencyKey,
      requestHash,
      REQUEST_HASH_VERSION,
      resourceId,
      actorUserId,
      digestJson(responseBody),
      JSON.stringify(responseBody),
    ]
  );
}

async function appendE3Audit(
  tx: SqlExecutor,
  params: {
    readonly aeId: string;
    readonly actorUserId: string;
    readonly actorName: string;
    readonly actorRole: string;
    readonly action: string;
    readonly entityTable: string;
    readonly entityId: string;
    readonly documentNumber: string | null;
    readonly summary: string;
    readonly requestId: string;
  }
): Promise<void> {
  await tx.query(
    `SELECT public.fn_append_audit_log($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text,$6::text,$7::text,$8::uuid,$9::text,$10::text,$11::text)`,
    [
      params.aeId,
      null,
      params.actorUserId,
      params.actorName,
      params.actorRole,
      params.action,
      params.entityTable,
      params.entityId,
      params.documentNumber,
      params.summary,
      params.requestId,
    ]
  );
}

async function assertPartyInAe(tx: SqlExecutor, aeId: string, partyLinkId: string): Promise<void> {
  const res = await tx.query<{ id: string }>(
    `SELECT id FROM public.accounting_entity_party_links WHERE accounting_entity_id = $1 AND id = $2`,
    [aeId, partyLinkId]
  );
  if (res.rows.length === 0) {
    throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", `Party link '${partyLinkId}' not found in this accounting entity.`);
  }
}

async function assertCurrencyInAe(tx: SqlExecutor, aeId: string, currencyCode: string): Promise<void> {
  const res = await tx.query<{ code: string }>(
    `SELECT code FROM public.currencies WHERE accounting_entity_id = $1 AND code = $2 LIMIT 1`,
    [aeId, currencyCode]
  );
  if (res.rows.length === 0) {
    throw new MizanApiError("VALIDATION_FAILED", `Currency '${currencyCode}' is not configured in this accounting entity.`);
  }
}

interface ItemInAe {
  readonly id: string;
  readonly uom_id: string;
  readonly unit_scale: number;
  readonly code: string;
  readonly valuation_method: "fifo" | "wavg";
  readonly inventory_account_id: string;
  readonly cogs_account_id: string;
  readonly revenue_account_id: string;
}

async function assertItemInAe(
  tx: SqlExecutor,
  aeId: string,
  itemId: string,
  lockItem = false
): Promise<ItemInAe> {
  const res = await tx.query<{
    id: string;
    uom_id: string;
    unit_scale: number;
    code: string;
    valuation_method: "fifo" | "wavg";
    inventory_account_id: string;
    cogs_account_id: string;
    revenue_account_id: string;
  }>(
    `SELECT i.id, i.uom_id, u.unit_scale, i.sku AS code, i.valuation_method,
            i.inventory_account_id, i.cogs_account_id, i.revenue_account_id
     FROM public.items i
     JOIN public.units_of_measure u
       ON u.accounting_entity_id = i.accounting_entity_id AND u.id = i.uom_id
     WHERE i.accounting_entity_id = $1 AND i.id = $2 AND i.is_active = true${lockItem ? "\n     FOR UPDATE OF i" : ""}`,
    [aeId, itemId]
  );
  const row = res.rows[0];
  if (!row) {
    throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", `Active item '${itemId}' not found in this accounting entity.`);
  }
  return row;
}

interface ResolvedTaxSnapshot {
  readonly taxRateId: string | null;
  readonly taxCode: string;
  readonly taxName: string;
  readonly taxCategory: "standard" | "zero_rated" | "exempt" | "out_of_scope";
  readonly taxRateBps: number;
  readonly taxCalcMode: "exclusive" | "inclusive";
  readonly taxableBaseMinor: bigint;
  readonly taxMinor: bigint;
  readonly lineTotalMinor: bigint;
}

async function resolveTaxSnapshot(
  tx: SqlExecutor,
  aeId: string,
  taxRateId: string | undefined,
  explicitTaxCategory: "exempt" | "zero_rated" | "out_of_scope" | undefined,
  lineSubtotalMinor: bigint
): Promise<ResolvedTaxSnapshot> {
  if (taxRateId && explicitTaxCategory) {
    throw new MizanApiError(
      "VALIDATION_FAILED",
      "Provide either tax_rate_id or explicit tax_category, not both."
    );
  }
  if (!taxRateId) {
    if (!explicitTaxCategory) {
      throw new MizanApiError(
        "VALIDATION_FAILED",
        "Either tax_rate_id or explicit tax_category (exempt, zero_rated, out_of_scope) is required."
      );
    }
    return {
      taxRateId: null,
      taxCode: explicitTaxCategory.toUpperCase(),
      taxName: explicitTaxCategory,
      taxCategory: explicitTaxCategory,
      taxRateBps: 0,
      taxCalcMode: "exclusive",
      taxableBaseMinor: lineSubtotalMinor,
      taxMinor: 0n,
      lineTotalMinor: lineSubtotalMinor,
    };
  }
  const res = await tx.query<{
    id: string;
    code: string;
    name: string;
    rate_bps: number;
    is_active: boolean;
    tax_category: "standard" | "zero_rated" | "exempt" | "out_of_scope" | null;
    calculation_mode: "exclusive" | "inclusive" | null;
  }>(
    `SELECT id, code, name, rate_bps, is_active, tax_category, calculation_mode
     FROM public.tax_rates
     WHERE accounting_entity_id = $1 AND id = $2
     LIMIT 1`,
    [aeId, taxRateId]
  );
  const rate = res.rows[0];
  if (!rate) {
    throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", `Tax rate '${taxRateId}' not found in this accounting entity.`);
  }
  if (!rate.is_active) {
    throw new MizanApiError("CONFLICT", `Tax rate '${rate.code}' is inactive.`, {
      conflict_reason: "TAX_RATE_INACTIVE",
    });
  }
  if (!rate.tax_category || !rate.calculation_mode) {
    throw new MizanApiError(
      "CONFLICT",
      `Tax rate '${rate.code}' is unclassified; tax_category and calculation_mode are required.`,
      { conflict_reason: "TAX_RATE_UNCLASSIFIED" }
    );
  }
  const rateBps = Number(rate.rate_bps);
  if (rate.tax_category !== "standard" && rateBps !== 0) {
    throw new MizanApiError("VALIDATION_FAILED", `Non-standard tax rate '${rate.code}' (${rate.tax_category}) must have rate_bps = 0.`);
  }
  let taxableBaseMinor: bigint;
  let taxMinor: bigint;
  let lineTotalMinor: bigint;
  if (rate.tax_category !== "standard" || rateBps === 0) {
    taxableBaseMinor = lineSubtotalMinor;
    taxMinor = 0n;
    lineTotalMinor = lineSubtotalMinor;
  } else if (rate.calculation_mode === "inclusive") {
    taxableBaseMinor = divideRoundHalfAwayFromZero(lineSubtotalMinor * 10000n, 10000n + BigInt(rateBps));
    taxMinor = lineSubtotalMinor - taxableBaseMinor;
    lineTotalMinor = lineSubtotalMinor;
  } else {
    taxableBaseMinor = lineSubtotalMinor;
    taxMinor = computeTaxMinor(taxableBaseMinor, rateBps);
    lineTotalMinor = taxableBaseMinor + taxMinor;
  }
  return {
    taxRateId: rate.id,
    taxCode: rate.code,
    taxName: rate.name,
    taxCategory: rate.tax_category,
    taxRateBps: rateBps,
    taxCalcMode: rate.calculation_mode,
    taxableBaseMinor,
    taxMinor,
    lineTotalMinor,
  };
}

async function consumeStockWithValuation(
  tx: SqlExecutor,
  aeId: string,
  item: ItemInAe,
  warehouseId: string,
  allowNegativeStock: boolean,
  qtyScaled: bigint
): Promise<{ readonly valuationMethod: "fifo" | "wavg"; readonly unitCostMinor: bigint; readonly lineCostMinor: bigint }> {
  const scalePow = 10n ** BigInt(item.unit_scale);

  if (item.valuation_method === "fifo") {
    const layersRes = await tx.query<{
      id: string;
      remaining_qty_scaled: string;
      unit_scale: number;
      unit_cost_minor: string;
    }>(
      `SELECT id, remaining_qty_scaled::text, unit_scale, unit_cost_minor::text
       FROM public.inventory_fifo_layers
       WHERE accounting_entity_id = $1 AND warehouse_id = $2 AND item_id = $3 AND remaining_qty_scaled > 0
       ORDER BY received_at_utc ASC, id ASC
       FOR UPDATE`,
      [aeId, warehouseId, item.id]
    );
    let available = 0n;
    for (const lay of layersRes.rows) {
      available = safeAdd(available, BigInt(lay.remaining_qty_scaled));
    }
    if (available < qtyScaled) {
      if (!allowNegativeStock) {
        throw new MizanApiError(
          "CONFLICT",
          `Insufficient FIFO stock for item '${item.code}': available=${available.toString()}, requested=${qtyScaled.toString()}.`,
          { conflict_reason: "STOCK_UNAVAILABLE" }
        );
      }
      throw new MizanApiError(
        "CONFLICT",
        `Negative stock allowed on warehouse, but valued FIFO stock (${available.toString()}) is below requested (${qtyScaled.toString()}) without an approved reference cost.`,
        { conflict_reason: "NEGATIVE_STOCK_COST_UNAVAILABLE" }
      );
    }

    let remainingToConsume = qtyScaled;
    let lineCostMinor = 0n;
    for (const lay of layersRes.rows) {
      if (remainingToConsume <= 0n) break;
      const layQty = BigInt(lay.remaining_qty_scaled);
      const layCost = BigInt(lay.unit_cost_minor);
      const layScalePow = 10n ** BigInt(Number(lay.unit_scale));
      const take = layQty >= remainingToConsume ? remainingToConsume : layQty;
      const newRem = layQty - take;
      const valBefore = divideRoundHalfAwayFromZero(layQty * layCost, layScalePow);
      const valAfter = divideRoundHalfAwayFromZero(newRem * layCost, layScalePow);
      const deltaCost = safeSubtract(valBefore, valAfter);

      await tx.query(
        `UPDATE public.inventory_fifo_layers
         SET remaining_qty_scaled = $3
         WHERE accounting_entity_id = $1 AND id = $2`,
        [aeId, lay.id, newRem.toString()]
      );
      lineCostMinor = safeAdd(lineCostMinor, deltaCost);
      remainingToConsume -= take;
    }
    const unitCostMinor = qtyScaled > 0n ? divideRoundHalfAwayFromZero(lineCostMinor * scalePow, qtyScaled) : 0n;
    return { valuationMethod: "fifo", unitCostMinor, lineCostMinor };
  }

  // Moving WAVG scoped by (accounting_entity_id, item_id, warehouse_id)
  const costRes = await tx.query<{ qty_sum: string; cost_sum: string }>(
    `SELECT COALESCE(SUM(quantity_scaled), 0)::text AS qty_sum,
            COALESCE(SUM(total_cost_minor), 0)::text AS cost_sum
     FROM public.stock_movements
     WHERE accounting_entity_id = $1 AND item_id = $2 AND warehouse_id = $3`,
    [aeId, item.id, warehouseId]
  );
  const qtySum = BigInt(costRes.rows[0]?.qty_sum ?? "0");
  const costSum = BigInt(costRes.rows[0]?.cost_sum ?? "0");
  if (qtySum < qtyScaled) {
    if (!allowNegativeStock) {
      throw new MizanApiError(
        "CONFLICT",
        `Insufficient warehouse stock for item '${item.code}': available=${qtySum.toString()}, requested=${qtyScaled.toString()}.`,
        { conflict_reason: "STOCK_UNAVAILABLE" }
      );
    }
    if (qtySum <= 0n || costSum <= 0n) {
      throw new MizanApiError(
        "CONFLICT",
        `Negative stock allowed on warehouse, but no valued WAVG stock or approved reference cost is available for item '${item.code}'.`,
        { conflict_reason: "NEGATIVE_STOCK_COST_UNAVAILABLE" }
      );
    }
  }
  const lineCostMinor = qtySum > 0n && costSum > 0n ? divideRoundHalfAwayFromZero(qtyScaled * costSum, qtySum) : 0n;
  const unitCostMinor = qtyScaled > 0n && lineCostMinor > 0n ? divideRoundHalfAwayFromZero(lineCostMinor * scalePow, qtyScaled) : 0n;
  return { valuationMethod: "wavg", unitCostMinor, lineCostMinor };
}

async function assertWarehouseInAe(
  tx: SqlExecutor,
  aeId: string,
  warehouseId: string,
  lockWarehouse = false
): Promise<{ allow_negative_stock: boolean }> {
  const res = await tx.query<{ status: string; allow_negative_stock: boolean }>(
    `SELECT status, allow_negative_stock FROM public.warehouses WHERE accounting_entity_id = $1 AND id = $2${lockWarehouse ? " FOR UPDATE" : ""}`,
    [aeId, warehouseId]
  );
  const row = res.rows[0];
  if (!row) {
    throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", `Warehouse '${warehouseId}' not found in this accounting entity.`);
  }
  if (row.status !== "active") {
    throw new MizanApiError("CONFLICT", `Warehouse '${warehouseId}' is ${row.status}.`, { conflict_reason: "WAREHOUSE_NOT_ACTIVE" });
  }
  return { allow_negative_stock: row.allow_negative_stock };
}

export function createPgE3PersistencePort(runner: PgSessionRunner): MizanE3PersistencePort {
  return {
    // -------------------------------------------------------------------------
    // M07 — Quotations, Price Tiers & CRM
    // -------------------------------------------------------------------------
    async listQuotations({ ctx }) {
      const aeId = ctx.entity.accounting_entity_id;
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const res = await tx.query<Record<string, unknown>>(
          `SELECT id, accounting_entity_id, document_number, party_link_id,
                  issue_date::text AS issue_date, valid_until::text AS valid_until,
                  currency_code, grand_total_minor::text AS grand_total_minor,
                  status, current_revision_no, created_by_user_id, created_at_utc
           FROM public.quotations
           WHERE accounting_entity_id = $1
           ORDER BY created_at_utc DESC`,
          [aeId]
        );
        return res.rows.map((r) => ({ ...r, created_at_utc: normalizeIsoTs(r["created_at_utc"]) }));
      });
    },

    async createQuotation({ ctx, commandId, idempotencyKey, requestHash, payload, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupE3Idem(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          await assertPartyInAe(tx, aeId, payload.party_link_id);
          await assertCurrencyInAe(tx, aeId, payload.currency_code);
          if (payload.valid_until < payload.issue_date) {
            throw new MizanApiError("VALIDATION_FAILED", "Quotation valid_until must be on or after issue_date.");
          }
          const resolvedQuoteLines: Array<{
            readonly id: string;
            readonly lineNo: number;
            readonly item: ItemInAe;
            readonly warehouseId: string;
            readonly qtyScaled: bigint;
            readonly unitPriceMinor: bigint;
            readonly lineSubtotalMinor: bigint;
            readonly tax: ResolvedTaxSnapshot;
          }> = [];
          let serverGrandTotal = 0n;
          for (let idx = 0; idx < payload.lines.length; idx++) {
            const line = payload.lines[idx]!;
            const item = await assertItemInAe(tx, aeId, line.item_id);
            await assertWarehouseInAe(tx, aeId, line.warehouse_id);
            const qtyScaled = parseBigIntMinorString(line.qty_scaled, `lines[${idx}].qty_scaled`);
            const unitPrice = parseBigIntMinorString(line.unit_price_minor, `lines[${idx}].unit_price_minor`);
            const lineSubtotal = divideRoundHalfAwayFromZero(qtyScaled * unitPrice, 10n ** BigInt(item.unit_scale));
            const taxSnap = await resolveTaxSnapshot(tx, aeId, line.tax_rate_id, line.tax_category, lineSubtotal);
            serverGrandTotal = safeAdd(serverGrandTotal, taxSnap.lineTotalMinor);
            resolvedQuoteLines.push({
              id: randomUUID(),
              lineNo: idx + 1,
              item,
              warehouseId: line.warehouse_id,
              qtyScaled,
              unitPriceMinor: unitPrice,
              lineSubtotalMinor: lineSubtotal,
              tax: taxSnap,
            });
          }
          const totalMinor = serverGrandTotal;
          if (parseBigIntMinorString(payload.grand_total_minor, "grand_total_minor") !== serverGrandTotal) {
            throw new MizanApiError("VALIDATION_FAILED", "Quotation grand_total_minor does not match the server-computed line total.");
          }
          const id = randomUUID();
          const revisionId = randomUUID();
          const docNum = payload.document_number ?? `QT-${shortDocSuffix()}`;
          const res = await tx.query<Record<string, unknown>>(
            `INSERT INTO public.quotations (
               id, accounting_entity_id, document_number, party_link_id,
               issue_date, valid_until, currency_code, grand_total_minor, status, created_by_user_id
             ) VALUES ($1,$2,$3,$4,$5::date,$6::date,$7,$8::bigint,'draft',$9)
             RETURNING id, accounting_entity_id, document_number, party_link_id,
                       issue_date::text AS issue_date, valid_until::text AS valid_until,
                       currency_code, grand_total_minor::text AS grand_total_minor,
                       status, current_revision_no, created_by_user_id, created_at_utc`,
            [id, aeId, docNum, payload.party_link_id, payload.issue_date, payload.valid_until, payload.currency_code, totalMinor.toString(), ctx.actor.user_id]
          );
          await tx.query(
            `INSERT INTO public.quotation_revisions (
               id, accounting_entity_id, quotation_id, revision_no, status, issue_date,
               valid_until, currency_code, grand_total_minor, created_by_user_id
             ) VALUES ($1,$2,$3,1,'draft',$4::date,$5::date,$6,$7::bigint,$8)`,
            [revisionId, aeId, id, payload.issue_date, payload.valid_until, payload.currency_code, totalMinor.toString(), ctx.actor.user_id]
          );
          const insertedLines: Record<string, unknown>[] = [];
          for (const ql of resolvedQuoteLines) {
            const lineRes = await tx.query<Record<string, unknown>>(
              `INSERT INTO public.quotation_lines (
                 id, accounting_entity_id, quotation_revision_id, line_no, item_id, warehouse_id,
                 uom_id, qty_scaled, unit_scale, currency_code, unit_price_minor, line_subtotal_minor,
                 tax_rate_id, tax_code_snapshot, tax_name_snapshot, tax_category_snapshot,
                 tax_rate_bps_snapshot, tax_calculation_mode_snapshot, taxable_base_minor,
                 tax_minor, line_total_minor, created_by_user_id
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::bigint,$9,$10,$11::bigint,$12::bigint,
                         $13,$14,$15,$16,$17,$18,$19::bigint,$20::bigint,$21::bigint,$22)
               RETURNING id, line_no, item_id, warehouse_id, uom_id, qty_scaled::text AS qty_scaled,
                         unit_scale, currency_code, unit_price_minor::text AS unit_price_minor,
                         line_subtotal_minor::text AS line_subtotal_minor, tax_rate_id,
                         tax_code_snapshot, tax_name_snapshot, tax_category_snapshot,
                         tax_rate_bps_snapshot, tax_calculation_mode_snapshot,
                         taxable_base_minor::text AS taxable_base_minor, tax_minor::text AS tax_minor,
                         line_total_minor::text AS line_total_minor`,
              [
                ql.id, aeId, revisionId, ql.lineNo, ql.item.id, ql.warehouseId, ql.item.uom_id,
                ql.qtyScaled.toString(), ql.item.unit_scale, payload.currency_code,
                ql.unitPriceMinor.toString(), ql.lineSubtotalMinor.toString(), ql.tax.taxRateId,
                ql.tax.taxCode, ql.tax.taxName, ql.tax.taxCategory, ql.tax.taxRateBps,
                ql.tax.taxCalcMode, ql.tax.taxableBaseMinor.toString(), ql.tax.taxMinor.toString(),
                ql.tax.lineTotalMinor.toString(), ctx.actor.user_id,
              ]
            );
            insertedLines.push(lineRes.rows[0]!);
          }
          const row = {
            ...res.rows[0]!,
            created_at_utc: normalizeIsoTs(res.rows[0]!["created_at_utc"]),
            revision_no: 1,
            revision_id: revisionId,
            lines: insertedLines,
          };
          await appendE3Audit(tx, {
            aeId,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "quotation.create",
            entityTable: "quotations",
            entityId: id,
            documentNumber: docNum,
            summary: `Created quotation ${docNum} (${totalMinor.toString()} ${payload.currency_code})`,
            requestId: meta.request_id,
          });
          const body = { ok: true as const, command_id: commandId, resource_id: id, data: row, meta };
          await saveE3Idem(tx, aeId, idempotencyKey, requestHash, id, ctx.actor.user_id, body);
          return { statusCode: 201, body };
        });
      } catch (err) {
        mapE3PgError(err);
      }
    },

    async createQuotationRevision({ ctx, commandId, idempotencyKey, requestHash, quotationId, payload, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupE3Idem(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;
          if (payload.valid_until < payload.issue_date) {
            throw new MizanApiError("VALIDATION_FAILED", "Quotation valid_until must be on or after issue_date.");
          }
          await assertCurrencyInAe(tx, aeId, payload.currency_code);

          const quoteRes = await tx.query<{
            id: string; document_number: string; status: string; current_revision_no: number;
          }>(
            `SELECT id, document_number, status, current_revision_no
             FROM public.quotations
             WHERE accounting_entity_id = $1 AND id = $2
             FOR UPDATE`,
            [aeId, quotationId]
          );
          const quote = quoteRes.rows[0];
          if (!quote) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Quotation not found.");
          if (!["sent", "accepted", "expired"].includes(quote.status)) {
            throw new MizanApiError("CONFLICT", "A new quotation revision can only supersede a previously issued quotation.");
          }

          const priorRes = await tx.query<{ id: string; status: string }>(
            `SELECT id, status FROM public.quotation_revisions
             WHERE accounting_entity_id = $1 AND quotation_id = $2 AND revision_no = $3
             FOR UPDATE`,
            [aeId, quotationId, quote.current_revision_no]
          );
          const prior = priorRes.rows[0];
          if (!prior || !["sent", "accepted", "expired"].includes(prior.status)) {
            throw new MizanApiError("CONFLICT", "Current quotation revision is not eligible for supersession.");
          }

          const resolved: Array<{
            id: string; lineNo: number; item: ItemInAe; warehouseId: string;
            qtyScaled: bigint; unitPriceMinor: bigint; lineSubtotalMinor: bigint; tax: ResolvedTaxSnapshot;
          }> = [];
          let serverGrandTotal = 0n;
          for (let idx = 0; idx < payload.lines.length; idx++) {
            const line = payload.lines[idx]!;
            const item = await assertItemInAe(tx, aeId, line.item_id);
            await assertWarehouseInAe(tx, aeId, line.warehouse_id);
            const qtyScaled = parseBigIntMinorString(line.qty_scaled, `lines[${idx}].qty_scaled`);
            const unitPrice = parseBigIntMinorString(line.unit_price_minor, `lines[${idx}].unit_price_minor`);
            const lineSubtotal = divideRoundHalfAwayFromZero(qtyScaled * unitPrice, 10n ** BigInt(item.unit_scale));
            const tax = await resolveTaxSnapshot(tx, aeId, line.tax_rate_id, line.tax_category, lineSubtotal);
            serverGrandTotal = safeAdd(serverGrandTotal, tax.lineTotalMinor);
            resolved.push({
              id: randomUUID(), lineNo: idx + 1, item, warehouseId: line.warehouse_id,
              qtyScaled, unitPriceMinor: unitPrice, lineSubtotalMinor: lineSubtotal, tax,
            });
          }
          if (parseBigIntMinorString(payload.grand_total_minor, "grand_total_minor") !== serverGrandTotal) {
            throw new MizanApiError("VALIDATION_FAILED", "Quotation revision total does not match server-computed line snapshots.");
          }

          const revisionId = randomUUID();
          const revisionNo = quote.current_revision_no + 1;
          await tx.query(
            `UPDATE public.quotation_revisions SET status = 'superseded'
             WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, prior.id]
          );
          await tx.query(
            `INSERT INTO public.quotation_revisions (
               id, accounting_entity_id, quotation_id, revision_no, status, issue_date,
               valid_until, currency_code, grand_total_minor, supersedes_revision_id, created_by_user_id
             ) VALUES ($1,$2,$3,$4,'draft',$5::date,$6::date,$7,$8::bigint,$9,$10)`,
            [revisionId, aeId, quotationId, revisionNo, payload.issue_date, payload.valid_until,
             payload.currency_code, serverGrandTotal.toString(), prior.id, ctx.actor.user_id]
          );

          const insertedLines: Record<string, unknown>[] = [];
          for (const line of resolved) {
            const result = await tx.query<Record<string, unknown>>(
              `INSERT INTO public.quotation_lines (
                 id, accounting_entity_id, quotation_revision_id, line_no, item_id, warehouse_id,
                 uom_id, qty_scaled, unit_scale, currency_code, unit_price_minor, line_subtotal_minor,
                 tax_rate_id, tax_code_snapshot, tax_name_snapshot, tax_category_snapshot,
                 tax_rate_bps_snapshot, tax_calculation_mode_snapshot, taxable_base_minor,
                 tax_minor, line_total_minor, created_by_user_id
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::bigint,$9,$10,$11::bigint,$12::bigint,
                         $13,$14,$15,$16,$17,$18,$19::bigint,$20::bigint,$21::bigint,$22)
               RETURNING id, line_no, item_id, warehouse_id, uom_id, qty_scaled::text AS qty_scaled,
                         unit_scale, currency_code, unit_price_minor::text AS unit_price_minor,
                         line_subtotal_minor::text AS line_subtotal_minor, tax_rate_id,
                         tax_code_snapshot, tax_name_snapshot, tax_category_snapshot,
                         tax_rate_bps_snapshot, tax_calculation_mode_snapshot,
                         taxable_base_minor::text AS taxable_base_minor, tax_minor::text AS tax_minor,
                         line_total_minor::text AS line_total_minor`,
              [
                line.id, aeId, revisionId, line.lineNo, line.item.id, line.warehouseId, line.item.uom_id,
                line.qtyScaled.toString(), line.item.unit_scale, payload.currency_code,
                line.unitPriceMinor.toString(), line.lineSubtotalMinor.toString(), line.tax.taxRateId,
                line.tax.taxCode, line.tax.taxName, line.tax.taxCategory, line.tax.taxRateBps,
                line.tax.taxCalcMode, line.tax.taxableBaseMinor.toString(), line.tax.taxMinor.toString(),
                line.tax.lineTotalMinor.toString(), ctx.actor.user_id,
              ]
            );
            insertedLines.push(result.rows[0]!);
          }

          const updated = await tx.query<Record<string, unknown>>(
            `UPDATE public.quotations
             SET issue_date = $3::date, valid_until = $4::date, currency_code = $5,
                 grand_total_minor = $6::bigint, current_revision_no = $7, status = 'draft'
             WHERE accounting_entity_id = $1 AND id = $2
             RETURNING id, accounting_entity_id, document_number, party_link_id,
                       issue_date::text AS issue_date, valid_until::text AS valid_until,
                       currency_code, grand_total_minor::text AS grand_total_minor,
                       status, current_revision_no, created_by_user_id, created_at_utc`,
            [aeId, quotationId, payload.issue_date, payload.valid_until, payload.currency_code,
             serverGrandTotal.toString(), revisionNo]
          );
          await appendE3Audit(tx, {
            aeId,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "quotation.revision.create",
            entityTable: "quotations",
            entityId: quotationId,
            documentNumber: quote.document_number,
            summary: `Created quotation revision ${revisionNo} for ${quote.document_number}; previous revision ${quote.current_revision_no} superseded`,
            requestId: meta.request_id,
          });
          const row = {
            ...updated.rows[0]!,
            created_at_utc: normalizeIsoTs(updated.rows[0]!["created_at_utc"]),
            revision_id: revisionId,
            revision_no: revisionNo,
            lines: insertedLines,
          };
          const body = { ok: true as const, command_id: commandId, resource_id: quotationId, data: row, meta };
          await saveE3Idem(tx, aeId, idempotencyKey, requestHash, quotationId, ctx.actor.user_id, body);
          return { statusCode: 201, body };
        });
      } catch (err) {
        mapE3PgError(err);
      }
    },

    async transitionQuotation({ ctx, commandId, idempotencyKey, requestHash, quotationId, payload, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupE3Idem(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const cur = await tx.query<{ id: string; status: string; document_number: string }>(
            `SELECT id, status, document_number FROM public.quotations WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, quotationId]
          );
          const q = cur["rows"][0];
          if (!q) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Quotation not found.");

          const validTransitions: Record<string, readonly string[]> = {
            draft: ["sent", "expired"],
            sent: ["accepted", "expired"],
            accepted: ["expired"],
          };
          if (!(validTransitions[q.status] ?? []).includes(payload.target_status)) {
            throw new MizanApiError("CONFLICT", `Cannot transition quotation from '${q.status}' to '${payload.target_status}'.`);
          }

          const upd = await tx.query<Record<string, unknown>>(
            `UPDATE public.quotations SET status = $3 WHERE accounting_entity_id = $1 AND id = $2
             RETURNING id, accounting_entity_id, document_number, party_link_id,
                       issue_date::text AS issue_date, valid_until::text AS valid_until,
                       currency_code, grand_total_minor::text AS grand_total_minor,
                       status, current_revision_no, created_by_user_id, created_at_utc`,
            [aeId, quotationId, payload.target_status]
          );
          await tx.query(
            `UPDATE public.quotation_revisions
             SET status = $3
             WHERE accounting_entity_id = $1 AND quotation_id = $2
               AND revision_no = (SELECT current_revision_no FROM public.quotations WHERE accounting_entity_id = $1 AND id = $2)`,
            [aeId, quotationId, payload.target_status]
          );
          const row = { ...upd.rows[0]!, created_at_utc: normalizeIsoTs(upd.rows[0]!["created_at_utc"]) };
          await appendE3Audit(tx, {
            aeId,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: `quotation.${payload.target_status}`,
            entityTable: "quotations",
            entityId: quotationId,
            documentNumber: q.document_number,
            summary: `Transitioned quotation ${q.document_number} to ${payload.target_status}`,
            requestId: meta.request_id,
          });
          const body = { ok: true as const, command_id: commandId, resource_id: quotationId, data: row, meta };
          await saveE3Idem(tx, aeId, idempotencyKey, requestHash, quotationId, ctx.actor.user_id, body);
          return { statusCode: 200, body };
        });
      } catch (err) {
        mapE3PgError(err);
      }
    },

    async convertQuotationToOrder({ ctx, commandId, idempotencyKey, requestHash, quotationId, orderDate, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupE3Idem(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const cur = await tx.query<{
            id: string;
            document_number: string;
            party_link_id: string;
            currency_code: string;
            grand_total_minor: string;
            status: string;
            current_revision_no: number;
          }>(
            `SELECT id, document_number, party_link_id, currency_code,
                    grand_total_minor::text AS grand_total_minor, status, current_revision_no
             FROM public.quotations
             WHERE accounting_entity_id = $1 AND id = $2
             FOR UPDATE`,
            [aeId, quotationId]
          );
          const q = cur["rows"][0];
          if (!q) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Quotation not found.");
          if (q.status === "converted") {
            const converted = await tx.query<{ id: string; document_number: string }>(
              `SELECT id, document_number FROM public.sales_orders
               WHERE accounting_entity_id = $1 AND quotation_id = $2 LIMIT 1`,
              [aeId, quotationId]
            );
            const existing = converted.rows[0];
            if (!existing) {
              throw new MizanApiError("CONFLICT", "Quotation is marked converted but its sales order is missing.");
            }
            const count = await tx.query<{ count: string }>(
              `SELECT COUNT(*)::text AS count FROM public.sales_order_lines
               WHERE accounting_entity_id = $1 AND sales_order_id = $2
                 AND source_quotation_line_id IS NOT NULL`,
              [aeId, existing.id]
            );
            if (Number(count.rows[0]?.count ?? "0") === 0) {
              throw new MizanApiError("CONFLICT", "Converted sales order has no transferred quotation lines.");
            }
            const body = {
              ok: true as const,
              command_id: commandId,
              resource_id: existing.id,
              data: { id: existing.id, document_number: existing.document_number, quotation_id: quotationId, reused_existing_conversion: true },
              meta,
            };
            await saveE3Idem(tx, aeId, idempotencyKey, requestHash, existing.id, ctx.actor.user_id, body);
            return { statusCode: 200, body };
          }
          if (q.status !== "accepted") {
            throw new MizanApiError("CONFLICT", `Only 'accepted' quotations can be converted (current: '${q.status}').`);
          }

          const revisionRes = await tx.query<{ id: string; status: string }>(
            `SELECT id, status FROM public.quotation_revisions
             WHERE accounting_entity_id = $1 AND quotation_id = $2 AND revision_no = $3
             FOR UPDATE`,
            [aeId, quotationId, q.current_revision_no]
          );
          const revision = revisionRes.rows[0];
          if (!revision || revision.status !== "accepted") {
            throw new MizanApiError("CONFLICT", "Accepted quotation revision is missing or not accepted.");
          }
          const totals = await tx.query<{ line_count: string; total_minor: string }>(
            `SELECT COUNT(*)::text AS line_count,
                    COALESCE(SUM(line_total_minor), 0)::text AS total_minor
             FROM public.quotation_lines
             WHERE accounting_entity_id = $1 AND quotation_revision_id = $2`,
            [aeId, revision.id]
          );
          const lineCount = Number(totals.rows[0]?.line_count ?? "0");
          const lineTotal = BigInt(totals.rows[0]?.total_minor ?? "0");
          if (lineCount === 0) {
            throw new MizanApiError("CONFLICT", "Quotation conversion requires at least one accepted quotation line.", {
              conflict_reason: "QUOTATION_LINES_REQUIRED",
            });
          }
          if (lineTotal !== BigInt(q.grand_total_minor)) {
            throw new MizanApiError("VALIDATION_FAILED", "Quotation line snapshots do not reconcile to the accepted quotation total.");
          }

          const existingSo = await tx.query<{ id: string; document_number: string }>(
            `SELECT id, document_number FROM public.sales_orders
             WHERE accounting_entity_id = $1 AND quotation_id = $2
             LIMIT 1`,
            [aeId, quotationId]
          );
          if (existingSo.rows[0]) {
            const existingLines = await tx.query<{ count: string }>(
              `SELECT COUNT(*)::text AS count FROM public.sales_order_lines
               WHERE accounting_entity_id = $1 AND sales_order_id = $2
                 AND source_quotation_line_id IS NOT NULL`,
              [aeId, existingSo.rows[0].id]
            );
            if (Number(existingLines.rows[0]?.count ?? "0") !== lineCount) {
              throw new MizanApiError("CONFLICT", "Existing sales order does not contain the complete quotation line transfer.");
            }
            const body = {
              ok: true as const,
              command_id: commandId,
              resource_id: existingSo.rows[0].id,
              data: { id: existingSo.rows[0].id, document_number: existingSo.rows[0].document_number, quotation_id: quotationId, reused_existing_conversion: true },
              meta,
            };
            await saveE3Idem(tx, aeId, idempotencyKey, requestHash, existingSo.rows[0].id, ctx.actor.user_id, body);
            return { statusCode: 200, body };
          }

          const soId = randomUUID();
          const soDoc = `SO-${shortDocSuffix()}`;
          const soRes = await tx.query<Record<string, unknown>>(
            `INSERT INTO public.sales_orders (
               id, accounting_entity_id, quotation_id, document_number, party_link_id,
               order_date, currency_code, grand_total_minor, status, created_by_user_id
             ) VALUES ($1,$2,$3,$4,$5,$6::date,$7,$8::bigint,'open',$9)
             RETURNING id, accounting_entity_id, quotation_id, document_number, party_link_id,
                       order_date::text AS order_date, currency_code, grand_total_minor::text AS grand_total_minor,
                       status, created_by_user_id, created_at_utc`,
            [soId, aeId, quotationId, soDoc, q.party_link_id, orderDate, q.currency_code, q.grand_total_minor, ctx.actor.user_id]
          );

          const copied = await tx.query<Record<string, unknown>>(
            `INSERT INTO public.sales_order_lines (
               id, accounting_entity_id, sales_order_id, line_no, item_id, warehouse_id, uom_id,
               qty_ordered_scaled, unit_scale, currency_code, unit_price_minor, line_subtotal_minor,
               tax_rate_id, tax_code_snapshot, tax_name_snapshot, tax_category_snapshot,
               tax_rate_bps_snapshot, tax_calculation_mode_snapshot, taxable_base_minor,
               tax_minor, line_total_minor, created_by_user_id, source_quotation_line_id
             )
             SELECT gen_random_uuid(), ql.accounting_entity_id, $3, ql.line_no, ql.item_id, ql.warehouse_id,
                    ql.uom_id, ql.qty_scaled, ql.unit_scale, ql.currency_code, ql.unit_price_minor,
                    ql.line_subtotal_minor, ql.tax_rate_id, ql.tax_code_snapshot, ql.tax_name_snapshot,
                    ql.tax_category_snapshot, ql.tax_rate_bps_snapshot, ql.tax_calculation_mode_snapshot,
                    ql.taxable_base_minor, ql.tax_minor, ql.line_total_minor, $4, ql.id
             FROM public.quotation_lines ql
             WHERE ql.accounting_entity_id = $1 AND ql.quotation_revision_id = $2
             ORDER BY ql.line_no
             RETURNING id, line_no, source_quotation_line_id`,
            [aeId, revision.id, soId, ctx.actor.user_id]
          );
          if (copied.rows.length !== lineCount) {
            throw new MizanApiError("CONFLICT", "Quotation line transfer count changed during conversion.");
          }

          await tx.query(
            `UPDATE public.quotation_revisions SET status = 'converted'
             WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, revision.id]
          );
          await tx.query(
            `UPDATE public.quotations SET status = 'converted'
             WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, quotationId]
          );
          await appendE3Audit(tx, {
            aeId,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "quotation.convert_to_order",
            entityTable: "sales_orders",
            entityId: soId,
            documentNumber: soDoc,
            summary: `Converted quotation ${q.document_number} into sales order ${soDoc} with ${copied.rows.length} immutable lines`,
            requestId: meta.request_id,
          });
          const row = {
            ...soRes.rows[0]!,
            created_at_utc: normalizeIsoTs(soRes.rows[0]!["created_at_utc"]),
            lines: copied.rows,
          };
          const body = { ok: true as const, command_id: commandId, resource_id: soId, data: row, meta };
          await saveE3Idem(tx, aeId, idempotencyKey, requestHash, soId, ctx.actor.user_id, body);
          return { statusCode: 201, body };
        });
      } catch (err) {
        mapE3PgError(err);
      }
    },

    async listPriceTiers({ ctx, itemId }) {
      const aeId = ctx.entity.accounting_entity_id;
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const res = await tx.query<Record<string, unknown>>(
          itemId
            ? `SELECT id, accounting_entity_id, item_id, tier_code, currency_code,
                      min_qty_scaled::text AS min_qty_scaled, unit_price_minor::text AS unit_price_minor
               FROM public.price_tiers WHERE accounting_entity_id = $1 AND item_id = $2
               ORDER BY tier_code ASC, min_qty_scaled ASC`
            : `SELECT id, accounting_entity_id, item_id, tier_code, currency_code,
                      min_qty_scaled::text AS min_qty_scaled, unit_price_minor::text AS unit_price_minor
               FROM public.price_tiers WHERE accounting_entity_id = $1
               ORDER BY tier_code ASC, min_qty_scaled ASC`,
          itemId ? [aeId, itemId] : [aeId]
        );
        return res.rows;
      });
    },

    async createPriceTier({ ctx, commandId, idempotencyKey, requestHash, payload, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupE3Idem(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          await assertItemInAe(tx, aeId, payload.item_id);
          await assertCurrencyInAe(tx, aeId, payload.currency_code);
          const minQty = parseBigIntMinorString(payload.min_qty_scaled, "min_qty_scaled");
          const unitPrice = parseBigIntMinorString(payload.unit_price_minor, "unit_price_minor");
          const id = randomUUID();
          const res = await tx.query<Record<string, unknown>>(
            `INSERT INTO public.price_tiers (
               id, accounting_entity_id, item_id, tier_code, currency_code, min_qty_scaled, unit_price_minor
             ) VALUES ($1,$2,$3,$4,$5,$6::bigint,$7::bigint)
             RETURNING id, accounting_entity_id, item_id, tier_code, currency_code,
                       min_qty_scaled::text AS min_qty_scaled, unit_price_minor::text AS unit_price_minor`,
            [id, aeId, payload.item_id, payload.tier_code, payload.currency_code, minQty.toString(), unitPrice.toString()]
          );
          await appendE3Audit(tx, {
            aeId,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "price_tier.create",
            entityTable: "price_tiers",
            entityId: id,
            documentNumber: payload.tier_code,
            summary: `Created price tier ${payload.tier_code} (min_qty=${minQty.toString()}, price=${unitPrice.toString()} ${payload.currency_code})`,
            requestId: meta.request_id,
          });
          const body = { ok: true as const, command_id: commandId, resource_id: id, data: res.rows[0]!, meta };
          await saveE3Idem(tx, aeId, idempotencyKey, requestHash, id, ctx.actor.user_id, body);
          return { statusCode: 201, body };
        });
      } catch (err) {
        mapE3PgError(err);
      }
    },

    async resolvePriceTier({ ctx, itemId, currencyCode, qtyScaled, tierCode }) {
      const aeId = ctx.entity.accounting_entity_id;
      const qty = parseBigIntMinorString(qtyScaled, "qty_scaled");
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const res = await tx.query<Record<string, unknown>>(
          tierCode
            ? `SELECT id, accounting_entity_id, item_id, tier_code, currency_code,
                      min_qty_scaled::text AS min_qty_scaled, unit_price_minor::text AS unit_price_minor
               FROM public.price_tiers
               WHERE accounting_entity_id = $1 AND item_id = $2 AND currency_code = $3
                 AND tier_code = $4 AND min_qty_scaled <= $5::bigint
               ORDER BY min_qty_scaled DESC
               LIMIT 1`
            : `SELECT id, accounting_entity_id, item_id, tier_code, currency_code,
                      min_qty_scaled::text AS min_qty_scaled, unit_price_minor::text AS unit_price_minor
               FROM public.price_tiers
               WHERE accounting_entity_id = $1 AND item_id = $2 AND currency_code = $3
                 AND min_qty_scaled <= $4::bigint
               ORDER BY min_qty_scaled DESC
               LIMIT 1`,
          tierCode ? [aeId, itemId, currencyCode, tierCode, qty.toString()] : [aeId, itemId, currencyCode, qty.toString()]
        );
        return res.rows[0] ?? null;
      });
    },

    async listCrmLeads({ ctx }) {
      const aeId = ctx.entity.accounting_entity_id;
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const res = await tx.query<Record<string, unknown>>(
          `SELECT id, accounting_entity_id, lead_code, contact_name, organization_name, stage, owner_user_id, version, created_at_utc
           FROM public.crm_leads WHERE accounting_entity_id = $1 ORDER BY created_at_utc DESC`,
          [aeId]
        );
        return res.rows.map((r) => ({ ...r, id: String(r["id"]), version: Number(r["version"]), created_at_utc: normalizeIsoTs(r["created_at_utc"]) }));
      });
    },

    async createCrmLead({ ctx, commandId, idempotencyKey, requestHash, payload, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupE3Idem(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const id = randomUUID();
          const code = payload.lead_code ?? `LEAD-${shortDocSuffix()}`;
          const res = await tx.query<Record<string, unknown>>(
            `INSERT INTO public.crm_leads (
               id, accounting_entity_id, lead_code, contact_name, organization_name, stage, owner_user_id
             ) VALUES ($1,$2,$3,$4,$5,'new',$6)
             RETURNING id, accounting_entity_id, lead_code, contact_name, organization_name, stage, owner_user_id, version, created_at_utc`,
            [id, aeId, code, payload.contact_name, payload.organization_name ?? null, ctx.actor.user_id]
          );
          await appendE3Audit(tx, {
            aeId,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "crm_lead.create",
            entityTable: "crm_leads",
            entityId: id,
            documentNumber: code,
            summary: `Created CRM lead ${code} (${payload.contact_name})`,
            requestId: meta.request_id,
          });
          const row = { ...res.rows[0]!, created_at_utc: normalizeIsoTs(res.rows[0]!["created_at_utc"]) };
          const body = { ok: true as const, command_id: commandId, resource_id: id, data: row, meta };
          await saveE3Idem(tx, aeId, idempotencyKey, requestHash, id, ctx.actor.user_id, body);
          return { statusCode: 201, body };
        });
      } catch (err) {
        mapE3PgError(err);
      }
    },

    async listCrmOpportunities({ ctx }) {
      const aeId = ctx.entity.accounting_entity_id;
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const res = await tx.query<Record<string, unknown>>(
          `SELECT id, accounting_entity_id, lead_id, party_link_id, title, currency_code,
                  expected_value_minor::text AS expected_value_minor, probability_bps, stage, owner_user_id, version, created_at_utc
           FROM public.crm_opportunities WHERE accounting_entity_id = $1 ORDER BY created_at_utc DESC`,
          [aeId]
        );
        return res.rows.map((r) => ({ ...r, id: String(r["id"]), version: Number(r["version"]), created_at_utc: normalizeIsoTs(r["created_at_utc"]) }));
      });
    },

    async createCrmOpportunity({ ctx, commandId, idempotencyKey, requestHash, payload, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupE3Idem(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          if (payload.lead_id) {
            const leadRes = await tx.query<{ id: string }>(
              `SELECT id FROM public.crm_leads WHERE accounting_entity_id = $1 AND id = $2`,
              [aeId, payload.lead_id]
            );
            if (leadRes.rows.length === 0) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", `CRM lead '${payload.lead_id}' not found in this entity.`);
            }
          }
          if (payload.party_link_id) {
            await assertPartyInAe(tx, aeId, payload.party_link_id);
          }
          await assertCurrencyInAe(tx, aeId, payload.currency_code);

          const expectedVal = parseBigIntMinorString(payload.expected_value_minor, "expected_value_minor");
          const id = randomUUID();
          const res = await tx.query<Record<string, unknown>>(
            `INSERT INTO public.crm_opportunities (
               id, accounting_entity_id, lead_id, party_link_id, title, currency_code,
               expected_value_minor, probability_bps, stage, owner_user_id
             ) VALUES ($1,$2,$3,$4,$5,$6,$7::bigint,$8,'proposal',$9)
             RETURNING id, accounting_entity_id, lead_id, party_link_id, title, currency_code,
                       expected_value_minor::text AS expected_value_minor, probability_bps, stage, owner_user_id, version, created_at_utc`,
            [
              id,
              aeId,
              payload.lead_id ?? null,
              payload.party_link_id ?? null,
              payload.title,
              payload.currency_code,
              expectedVal.toString(),
              payload.probability_bps ?? 5000,
              ctx.actor.user_id,
            ]
          );
          await appendE3Audit(tx, {
            aeId,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "crm_opportunity.create",
            entityTable: "crm_opportunities",
            entityId: id,
            documentNumber: null,
            summary: `Created CRM opportunity '${payload.title}' (${expectedVal.toString()} ${payload.currency_code})`,
            requestId: meta.request_id,
          });
          const row = { ...res.rows[0]!, created_at_utc: normalizeIsoTs(res.rows[0]!["created_at_utc"]) };
          const body = { ok: true as const, command_id: commandId, resource_id: id, data: row, meta };
          await saveE3Idem(tx, aeId, idempotencyKey, requestHash, id, ctx.actor.user_id, body);
          return { statusCode: 201, body };
        });
      } catch (err) {
        mapE3PgError(err);
      }
    },


    async updateCrmLead({ ctx, commandId, idempotencyKey, requestHash, payload, leadId, expectedVersion, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try { return await withTenantAppTransaction(runner, aeId, async (tx) => {
        const replay = await lookupE3Idem(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id); if (replay) return replay;
        const lock = await tx.query<Record<string, unknown>>(`SELECT id, lead_code, stage, version FROM public.crm_leads WHERE accounting_entity_id=$1 AND id=$2 FOR UPDATE`,[aeId,leadId]);
        const cur=lock.rows[0]; if(!cur) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN","CRM lead not found.");
        if(Number(cur["version"])!==expectedVersion) throw new MizanApiError("CONFLICT","CRM lead version conflict.",{conflict_reason:"VERSION_CONFLICT"});
        if(cur["stage"]==="converted"||cur["stage"]==="disqualified") throw new MizanApiError("CONFLICT","Finalized CRM leads cannot be modified.");
        const q=await tx.query<Record<string,unknown>>(`UPDATE public.crm_leads SET contact_name=COALESCE($3,contact_name), organization_name=CASE WHEN $4::boolean THEN $5 ELSE organization_name END, stage=COALESCE($6,stage), version=version+1, updated_at_utc=now(), updated_by_user_id=$7 WHERE accounting_entity_id=$1 AND id=$2 RETURNING id,accounting_entity_id,lead_code,contact_name,organization_name,stage,owner_user_id,version,created_at_utc,updated_at_utc`,
          [aeId,leadId,payload.contact_name??null,payload.organization_name!==undefined,payload.organization_name??null,payload.stage??null,ctx.actor.user_id]);
        await appendE3Audit(tx,{aeId,actorUserId:ctx.actor.user_id,actorName:ctx.actor.display_name,actorRole:ctx.actor.role_code,action:"crm_lead.update",entityTable:"crm_leads",entityId:leadId,documentNumber:String(cur["lead_code"]),summary:"Updated CRM lead",requestId:meta.request_id});
        const body={ok:true as const,command_id:commandId,resource_id:leadId,data:q.rows[0]!,meta}; await saveE3Idem(tx,aeId,idempotencyKey,requestHash,leadId,ctx.actor.user_id,body); return {statusCode:200,body};
      }); } catch(err){ mapE3PgError(err); }
    },
    async convertCrmLead({ ctx, commandId, idempotencyKey, requestHash, payload, leadId, expectedVersion, meta }) {
      const aeId=ctx.entity.accounting_entity_id;
      try { return await withTenantAppTransaction(runner,aeId,async(tx)=>{
        const replay=await lookupE3Idem(tx,aeId,idempotencyKey,requestHash,ctx.actor.user_id); if(replay)return replay;
        const lock=await tx.query<Record<string,unknown>>(`SELECT id,lead_code,contact_name,organization_name,stage,version FROM public.crm_leads WHERE accounting_entity_id=$1 AND id=$2 FOR UPDATE`,[aeId,leadId]);
        const lead=lock.rows[0]; if(!lead)throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN","CRM lead not found.");
        if(Number(lead["version"])!==expectedVersion)throw new MizanApiError("CONFLICT","CRM lead version conflict.",{conflict_reason:"VERSION_CONFLICT"});
        if(lead["stage"]==="converted"||lead["stage"]==="disqualified")throw new MizanApiError("CONFLICT","CRM lead already finalized or converted.");
        let partyLinkId:string;
        if(payload.existing_party_link_id){
          const party=await tx.query<{id:string;party_kind:string}>(`SELECT id,party_kind FROM public.accounting_entity_party_links WHERE accounting_entity_id=$1 AND id=$2 AND is_active=true FOR SHARE`,[aeId,payload.existing_party_link_id]);
          if(!party.rows[0])throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN","Existing party link not found or inactive in this entity."); if(party.rows[0].party_kind!=="customer"&&party.rows[0].party_kind!=="both")throw new MizanApiError("VALIDATION_FAILED","Existing party link must be a customer or both."); partyLinkId=party.rows[0].id;
        }else{
          const np=payload.new_party!; const currency=np.currency_code??(await getBaseCurrencyInTx(tx,aeId)).code; await assertCurrencyInAe(tx,aeId,currency);
          let control=np.control_account_id;
          if(!control){
            const defs=await tx.query<{account_id:string}>(`SELECT pm.account_id FROM public.posting_maps pm WHERE pm.accounting_entity_id=$1 AND pm.is_active=true AND pm.mapping_key='ar_control'`,[aeId]);
            if(defs.rows.length!==1)throw new MizanApiError("CONFLICT","No unique explicit AR control account is configured; supply new_party.control_account_id.",{conflict_reason:"CRM_AR_CONTROL_ACCOUNT_UNRESOLVED"});
            control=defs.rows[0]!.account_id;
          }
          const acct=await tx.query<{id:string;currency_code:string}>(`SELECT id,currency_code FROM public.ledger_accounts WHERE accounting_entity_id=$1 AND id=$2 AND account_class='asset' AND normal_side='debit' AND is_active=true AND is_postable=true FOR SHARE`,[aeId,control]);
          if(!acct.rows[0])throw new MizanApiError("VALIDATION_FAILED","control_account_id must be an active, postable debit-side asset account in this entity.");
          if(acct.rows[0].currency_code!==currency)throw new MizanApiError("VALIDATION_FAILED","Control account currency must match party currency.");
          const entity=await tx.query<{id:string}>(`SELECT id FROM public.accounting_entities WHERE id=$1 AND workspace_id=$2`,[aeId,ctx.workspaceId]);
          if(!entity.rows[0])throw new MizanApiError("FORBIDDEN","Authenticated workspace does not own this accounting entity.");
          const identity=randomUUID();
          await tx.query(`INSERT INTO public.workspace_party_identities(id,workspace_id,display_name,tax_identifier,phone,email) VALUES($1,$2,$3,$4,$5,$6)`,[identity,ctx.workspaceId,np.display_name,np.tax_identifier??null,np.phone??null,np.email??null]);
          partyLinkId=randomUUID(); const code=`CRM-${shortDocSuffix()}`;
          await tx.query(`INSERT INTO public.accounting_entity_party_links(id,accounting_entity_id,workspace_party_id,party_kind,code,credit_limit_minor,currency_code,control_account_id,ar_account_id) VALUES($1,$2,$3,'customer',$4,0,$5,$6,$6)`,[partyLinkId,aeId,identity,code,currency,control]);
        }
        let opportunity:Record<string,unknown>|null=null;
        if(payload.opportunity){
          const op=payload.opportunity; await assertCurrencyInAe(tx,aeId,op.currency_code); const id=randomUUID();
          const ins=await tx.query<Record<string,unknown>>(`INSERT INTO public.crm_opportunities(id,accounting_entity_id,lead_id,party_link_id,title,currency_code,expected_value_minor,probability_bps,stage,owner_user_id) VALUES($1,$2,$3,$4,$5,$6,$7::bigint,$8,'discovery',$9) RETURNING id,accounting_entity_id,lead_id,party_link_id,title,currency_code,expected_value_minor::text AS expected_value_minor,probability_bps,stage,owner_user_id,version,created_at_utc`,
            [id,aeId,leadId,partyLinkId,op.title,op.currency_code,parseBigIntMinorString(op.expected_value_minor,"expected_value_minor").toString(),op.probability_bps??5000,ctx.actor.user_id]);
          opportunity=ins.rows[0]!;
          await appendE3Audit(tx,{aeId,actorUserId:ctx.actor.user_id,actorName:ctx.actor.display_name,actorRole:ctx.actor.role_code,action:"crm_opportunity.create",entityTable:"crm_opportunities",entityId:id,documentNumber:null,summary:"Created opportunity during lead conversion",requestId:meta.request_id});
        }
        const upd=await tx.query<Record<string,unknown>>(`UPDATE public.crm_leads SET stage='converted',converted_at_utc=now(),converted_by_user_id=$3,converted_party_link_id=$4,version=version+1,updated_at_utc=now(),updated_by_user_id=$3 WHERE accounting_entity_id=$1 AND id=$2 RETURNING id,accounting_entity_id,lead_code,contact_name,organization_name,stage,converted_party_link_id,version,converted_at_utc,created_at_utc`,[aeId,leadId,ctx.actor.user_id,partyLinkId]);
        await appendE3Audit(tx,{aeId,actorUserId:ctx.actor.user_id,actorName:ctx.actor.display_name,actorRole:ctx.actor.role_code,action:"crm_lead.convert",entityTable:"crm_leads",entityId:leadId,documentNumber:String(lead["lead_code"]),summary:"Converted CRM lead to party",requestId:meta.request_id});
        const body={ok:true as const,command_id:commandId,resource_id:leadId,data:{lead:upd.rows[0]!,party_link_id:partyLinkId,opportunity},meta};
        await saveE3Idem(tx,aeId,idempotencyKey,requestHash,leadId,ctx.actor.user_id,body); return {statusCode:200,body};
      }); } catch(err){mapE3PgError(err);}
    },
    async updateCrmOpportunity({ctx,commandId,idempotencyKey,requestHash,payload,opportunityId,expectedVersion,meta}){
      const aeId=ctx.entity.accounting_entity_id;
      try{return await withTenantAppTransaction(runner,aeId,async(tx)=>{
        const replay=await lookupE3Idem(tx,aeId,idempotencyKey,requestHash,ctx.actor.user_id);if(replay)return replay;
        const lock=await tx.query<Record<string,unknown>>(`SELECT id,stage,version FROM public.crm_opportunities WHERE accounting_entity_id=$1 AND id=$2 FOR UPDATE`,[aeId,opportunityId]);
        const cur=lock.rows[0];if(!cur)throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN","CRM opportunity not found.");
        if(Number(cur["version"])!==expectedVersion)throw new MizanApiError("CONFLICT","CRM opportunity version conflict.",{conflict_reason:"VERSION_CONFLICT"});
        if(cur["stage"]==="won"||cur["stage"]==="lost")throw new MizanApiError("CONFLICT","Closed CRM opportunities cannot be modified.");
        if(payload.currency_code)await assertCurrencyInAe(tx,aeId,payload.currency_code);
        const q=await tx.query<Record<string,unknown>>(`UPDATE public.crm_opportunities SET title=COALESCE($3,title),currency_code=COALESCE($4,currency_code),expected_value_minor=COALESCE($5::bigint,expected_value_minor),probability_bps=COALESCE($6,probability_bps),stage=COALESCE($7,stage),version=version+1,updated_at_utc=now(),updated_by_user_id=$8 WHERE accounting_entity_id=$1 AND id=$2 RETURNING id,accounting_entity_id,lead_id,party_link_id,title,currency_code,expected_value_minor::text AS expected_value_minor,probability_bps,stage,owner_user_id,version,created_at_utc,updated_at_utc`,
          [aeId,opportunityId,payload.title??null,payload.currency_code??null,payload.expected_value_minor??null,payload.probability_bps??null,payload.stage??null,ctx.actor.user_id]);
        await appendE3Audit(tx,{aeId,actorUserId:ctx.actor.user_id,actorName:ctx.actor.display_name,actorRole:ctx.actor.role_code,action:"crm_opportunity.update",entityTable:"crm_opportunities",entityId:opportunityId,documentNumber:null,summary:"Updated CRM opportunity",requestId:meta.request_id});
        const body={ok:true as const,command_id:commandId,resource_id:opportunityId,data:q.rows[0]!,meta};await saveE3Idem(tx,aeId,idempotencyKey,requestHash,opportunityId,ctx.actor.user_id,body);return {statusCode:200,body};
      });}catch(err){mapE3PgError(err);}
    },
    async closeCrmOpportunity({ctx,commandId,idempotencyKey,requestHash,payload,opportunityId,expectedVersion,meta}){
      const aeId=ctx.entity.accounting_entity_id;
      try{return await withTenantAppTransaction(runner,aeId,async(tx)=>{
        const replay=await lookupE3Idem(tx,aeId,idempotencyKey,requestHash,ctx.actor.user_id);if(replay)return replay;
        const lock=await tx.query<Record<string,unknown>>(`SELECT id,stage,version FROM public.crm_opportunities WHERE accounting_entity_id=$1 AND id=$2 FOR UPDATE`,[aeId,opportunityId]);
        const cur=lock.rows[0];if(!cur)throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN","CRM opportunity not found.");
        if(Number(cur["version"])!==expectedVersion)throw new MizanApiError("CONFLICT","CRM opportunity version conflict.",{conflict_reason:"VERSION_CONFLICT"});
        if(cur["stage"]==="won"||cur["stage"]==="lost")throw new MizanApiError("CONFLICT","CRM opportunity already closed.");
        const q=await tx.query<Record<string,unknown>>(`UPDATE public.crm_opportunities SET stage=$3,closed_at_utc=now(),closed_by_user_id=$4,version=version+1,updated_at_utc=now(),updated_by_user_id=$4 WHERE accounting_entity_id=$1 AND id=$2 RETURNING id,accounting_entity_id,lead_id,party_link_id,title,currency_code,expected_value_minor::text AS expected_value_minor,probability_bps,stage,owner_user_id,version,closed_at_utc,created_at_utc`,[aeId,opportunityId,payload.target_stage,ctx.actor.user_id]);
        await appendE3Audit(tx,{aeId,actorUserId:ctx.actor.user_id,actorName:ctx.actor.display_name,actorRole:ctx.actor.role_code,action:"crm_opportunity.close",entityTable:"crm_opportunities",entityId:opportunityId,documentNumber:null,summary:`Closed CRM opportunity as ${payload.target_stage}; no GL posting`,requestId:meta.request_id});
        const body={ok:true as const,command_id:commandId,resource_id:opportunityId,data:q.rows[0]!,meta};await saveE3Idem(tx,aeId,idempotencyKey,requestHash,opportunityId,ctx.actor.user_id,body);return {statusCode:200,body};
      });}catch(err){mapE3PgError(err);}
    },
    // -------------------------------------------------------------------------
    // M08 — Sales Orders
    // -------------------------------------------------------------------------
    async listSalesOrders({ ctx }) {
      const aeId = ctx.entity.accounting_entity_id;
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const res = await tx.query<Record<string, unknown>>(
          `SELECT id, accounting_entity_id, quotation_id, document_number, party_link_id,
                  order_date::text AS order_date, currency_code,
                  grand_total_minor::text AS grand_total_minor, status, created_by_user_id, created_at_utc
           FROM public.sales_orders WHERE accounting_entity_id = $1 ORDER BY created_at_utc DESC`,
          [aeId]
        );
        return res.rows.map((r) => ({ ...r, created_at_utc: normalizeIsoTs(r["created_at_utc"]) }));
      });
    },

    async createSalesOrder({ ctx, commandId, idempotencyKey, requestHash, payload, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupE3Idem(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          await assertPartyInAe(tx, aeId, payload.party_link_id);
          await assertCurrencyInAe(tx, aeId, payload.currency_code);
          if (payload.quotation_id) {
            const qRes = await tx.query<{ id: string }>(
              `SELECT id FROM public.quotations WHERE accounting_entity_id = $1 AND id = $2`,
              [aeId, payload.quotation_id]
            );
            if (qRes.rows.length === 0) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", `Quotation '${payload.quotation_id}' not found in this entity.`);
            }
          }

          const resolvedSoLines: Array<{
            readonly id: string;
            readonly lineNo: number;
            readonly item: ItemInAe;
            readonly warehouseId: string;
            readonly qtyOrderedScaled: bigint;
            readonly unitPriceMinor: bigint;
            readonly lineSubtotalMinor: bigint;
            readonly tax: ResolvedTaxSnapshot;
          }> = [];
          let serverGrandTotal = 0n;

          for (let idx = 0; idx < payload.lines.length; idx++) {
            const line = payload.lines[idx]!;
            const item = await assertItemInAe(tx, aeId, line.item_id);
            await assertWarehouseInAe(tx, aeId, line.warehouse_id);
            const qtyOrdered = parseBigIntMinorString(line.qty_ordered_scaled, `lines[${idx}].qty_ordered_scaled`);
            const unitPrice = parseBigIntMinorString(line.unit_price_minor, `lines[${idx}].unit_price_minor`);
            const scalePow = 10n ** BigInt(item.unit_scale);
            const lineSubtotal = divideRoundHalfAwayFromZero(qtyOrdered * unitPrice, scalePow);
            const taxSnap = await resolveTaxSnapshot(tx, aeId, line.tax_rate_id, line.tax_category, lineSubtotal);
            serverGrandTotal = safeAdd(serverGrandTotal, taxSnap.lineTotalMinor);
            resolvedSoLines.push({
              id: randomUUID(),
              lineNo: idx + 1,
              item,
              warehouseId: line.warehouse_id,
              qtyOrderedScaled: qtyOrdered,
              unitPriceMinor: unitPrice,
              lineSubtotalMinor: lineSubtotal,
              tax: taxSnap,
            });
          }

          if (payload.grand_total_minor !== undefined) {
            const clientGrand = parseBigIntMinorString(payload.grand_total_minor, "grand_total_minor");
            if (clientGrand !== serverGrandTotal) {
              throw new MizanApiError(
                "VALIDATION_FAILED",
                `Sales order grand_total_minor '${clientGrand.toString()}' does not match server-computed total '${serverGrandTotal.toString()}'.`
              );
            }
          }

          const id = randomUUID();
          const docNum = payload.document_number ?? `SO-${shortDocSuffix()}`;
          const res = await tx.query<Record<string, unknown>>(
            `INSERT INTO public.sales_orders (
               id, accounting_entity_id, quotation_id, document_number, party_link_id,
               order_date, currency_code, grand_total_minor, status, created_by_user_id
             ) VALUES ($1,$2,$3,$4,$5,$6::date,$7,$8::bigint,'open',$9)
             RETURNING id, accounting_entity_id, quotation_id, document_number, party_link_id,
                       order_date::text AS order_date, currency_code,
                       grand_total_minor::text AS grand_total_minor, status, created_by_user_id, created_at_utc`,
            [id, aeId, payload.quotation_id ?? null, docNum, payload.party_link_id, payload.order_date, payload.currency_code, serverGrandTotal.toString(), ctx.actor.user_id]
          );

          const insertedLines: Record<string, unknown>[] = [];
          for (const sl of resolvedSoLines) {
            const lineRes = await tx.query<Record<string, unknown>>(
              `INSERT INTO public.sales_order_lines (
                 id, accounting_entity_id, sales_order_id, line_no, item_id, warehouse_id, uom_id,
                 qty_ordered_scaled, unit_scale, currency_code, unit_price_minor, line_subtotal_minor,
                 tax_rate_id, tax_code_snapshot, tax_name_snapshot, tax_category_snapshot,
                 tax_rate_bps_snapshot, tax_calculation_mode_snapshot,
                 taxable_base_minor, tax_minor, line_total_minor, created_by_user_id
               ) VALUES (
                 $1,$2,$3,$4,$5,$6,$7,$8::bigint,$9,$10,$11::bigint,$12::bigint,
                 $13,$14,$15,$16,$17,$18,$19::bigint,$20::bigint,$21::bigint,$22
               )
               RETURNING id, line_no, item_id, warehouse_id, uom_id,
                         qty_ordered_scaled::text AS qty_ordered_scaled, unit_scale, currency_code,
                         unit_price_minor::text AS unit_price_minor, line_subtotal_minor::text AS line_subtotal_minor,
                         tax_rate_id, tax_code_snapshot, tax_category_snapshot, tax_rate_bps_snapshot,
                         tax_calculation_mode_snapshot, taxable_base_minor::text AS taxable_base_minor,
                         tax_minor::text AS tax_minor, line_total_minor::text AS line_total_minor`,
              [
                sl.id,
                aeId,
                id,
                sl.lineNo,
                sl.item.id,
                sl.warehouseId,
                sl.item.uom_id,
                sl.qtyOrderedScaled.toString(),
                sl.item.unit_scale,
                payload.currency_code,
                sl.unitPriceMinor.toString(),
                sl.lineSubtotalMinor.toString(),
                sl.tax.taxRateId,
                sl.tax.taxCode,
                sl.tax.taxName,
                sl.tax.taxCategory,
                sl.tax.taxRateBps,
                sl.tax.taxCalcMode,
                sl.tax.taxableBaseMinor.toString(),
                sl.tax.taxMinor.toString(),
                sl.tax.lineTotalMinor.toString(),
                ctx.actor.user_id,
              ]
            );
            insertedLines.push(lineRes.rows[0]!);
          }

          await appendE3Audit(tx, {
            aeId,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "sales_order.create",
            entityTable: "sales_orders",
            entityId: id,
            documentNumber: docNum,
            summary: `Created sales order ${docNum} (${serverGrandTotal.toString()} ${payload.currency_code}, ${resolvedSoLines.length} lines)`,
            requestId: meta.request_id,
          });
          const row = {
            ...res.rows[0]!,
            created_at_utc: normalizeIsoTs(res.rows[0]!["created_at_utc"]),
            lines: insertedLines,
          };
          const body = { ok: true as const, command_id: commandId, resource_id: id, data: row, meta };
          await saveE3Idem(tx, aeId, idempotencyKey, requestHash, id, ctx.actor.user_id, body);
          return { statusCode: 201, body };
        });
      } catch (err) {
        mapE3PgError(err);
      }
    },

    async transitionSalesOrder({ ctx, commandId, idempotencyKey, requestHash, salesOrderId, payload, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupE3Idem(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const cur = await tx.query<{ status: string; document_number: string }>(
            `SELECT status, document_number FROM public.sales_orders WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, salesOrderId]
          );
          const so = cur["rows"][0];
          if (!so) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Sales order not found.");

          const validTransitions: Record<string, readonly string[]> = {
            draft: ["open", "cancelled"],
            open: ["cancelled"],
            partially_delivered: ["cancelled"],
          };
          if (!(validTransitions[so.status] ?? []).includes(payload.target_status)) {
            throw new MizanApiError("CONFLICT", `Cannot transition sales order from '${so.status}' to '${payload.target_status}'.`);
          }

          const upd = await tx.query<Record<string, unknown>>(
            `UPDATE public.sales_orders SET status = $3 WHERE accounting_entity_id = $1 AND id = $2
             RETURNING id, accounting_entity_id, quotation_id, document_number, party_link_id,
                       order_date::text AS order_date, currency_code,
                       grand_total_minor::text AS grand_total_minor, status, created_by_user_id, created_at_utc`,
            [aeId, salesOrderId, payload.target_status]
          );
          await appendE3Audit(tx, {
            aeId,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: `sales_order.${payload.target_status}`,
            entityTable: "sales_orders",
            entityId: salesOrderId,
            documentNumber: so.document_number,
            summary: `Transitioned sales order ${so.document_number} to ${payload.target_status}`,
            requestId: meta.request_id,
          });
          const row = { ...upd.rows[0]!, created_at_utc: normalizeIsoTs(upd.rows[0]!["created_at_utc"]) };
          const body = { ok: true as const, command_id: commandId, resource_id: salesOrderId, data: row, meta };
          await saveE3Idem(tx, aeId, idempotencyKey, requestHash, salesOrderId, ctx.actor.user_id, body);
          return { statusCode: 200, body };
        });
      } catch (err) {
        mapE3PgError(err);
      }
    },

    // -------------------------------------------------------------------------
    // M09 — POS Sessions & Retail Checkout
    // -------------------------------------------------------------------------
    async listPosSessions({ ctx }) {
      const aeId = ctx.entity.accounting_entity_id;
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const res = await tx.query<Record<string, unknown>>(
          `SELECT id, accounting_entity_id, site_id, cash_account_id, session_code, currency_code,
                  opening_float_minor::text AS opening_float_minor,
                  closing_counted_minor::text AS closing_counted_minor,
                  variance_minor::text AS variance_minor,
                  status, opened_by_user_id, opened_at_utc, closed_by_user_id, closed_at_utc
           FROM public.pos_sessions WHERE accounting_entity_id = $1 ORDER BY opened_at_utc DESC`,
          [aeId]
        );
        return res.rows.map((r) => ({
          ...r,
          opened_at_utc: normalizeIsoTs(r["opened_at_utc"]),
          closed_at_utc: r["closed_at_utc"] ? normalizeIsoTs(r["closed_at_utc"]) : null,
        }));
      });
    },

    async openPosSession({ ctx, commandId, idempotencyKey, requestHash, payload, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupE3Idem(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const cashRes = await tx.query<{ currency_code: string }>(
            `SELECT currency_code FROM public.cash_accounts WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, payload.cash_account_id]
          );
          const cashAcct = cashRes.rows[0];
          if (!cashAcct) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", `Cash account '${payload.cash_account_id}' not found in this entity.`);
          }
          if (cashAcct.currency_code !== payload.currency_code) {
            throw new MizanApiError("VALIDATION_FAILED", `POS session currency '${payload.currency_code}' must match cash account currency '${cashAcct.currency_code}'.`);
          }
          if (payload.site_id) {
            const siteRes = await tx.query<{ is_active: boolean }>(
              `SELECT is_active FROM public.sites WHERE accounting_entity_id = $1 AND id = $2 FOR SHARE`,
              [aeId, payload.site_id]
            );
            if (!siteRes.rows[0]) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", `Site '${payload.site_id}' not found in this entity.`, {
                resource_type: "site",
                reason: "SITE_NOT_FOUND",
              });
            }
            if (!siteRes.rows[0].is_active) {
              throw new MizanApiError("CONFLICT", "Referenced site is inactive.", {
                conflict_reason: "SITE_INACTIVE",
              });
            }
          }

          const openingFloat = parseBigIntMinorString(payload.opening_float_minor, "opening_float_minor");
          const id = randomUUID();
          const sessionCode = payload.session_code ?? `POS-${shortDocSuffix()}`;
          const res = await tx.query<Record<string, unknown>>(
            `INSERT INTO public.pos_sessions (
               id, accounting_entity_id, site_id, cash_account_id, session_code,
               currency_code, opening_float_minor, status, opened_by_user_id
             ) VALUES ($1,$2,$3,$4,$5,$6,$7::bigint,'open',$8)
             RETURNING id, accounting_entity_id, site_id, cash_account_id, session_code, currency_code,
                       opening_float_minor::text AS opening_float_minor, status, opened_by_user_id, opened_at_utc`,
            [id, aeId, payload.site_id ?? null, payload.cash_account_id, sessionCode, payload.currency_code, openingFloat.toString(), ctx.actor.user_id]
          );
          await appendE3Audit(tx, {
            aeId,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "pos_session.open",
            entityTable: "pos_sessions",
            entityId: id,
            documentNumber: sessionCode,
            summary: `Opened POS session ${sessionCode} with float ${openingFloat.toString()} ${payload.currency_code}`,
            requestId: meta.request_id,
          });
          const row = { ...res.rows[0]!, opened_at_utc: normalizeIsoTs(res.rows[0]!["opened_at_utc"]) };
          const body = { ok: true as const, command_id: commandId, resource_id: id, data: row, meta };
          await saveE3Idem(tx, aeId, idempotencyKey, requestHash, id, ctx.actor.user_id, body);
          return { statusCode: 201, body };
        });
      } catch (err) {
        mapE3PgError(err);
      }
    },

    async closePosSession({ ctx, commandId, idempotencyKey, requestHash, posSessionId, payload, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupE3Idem(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const sRes = await tx.query<{ session_code: string; opening_float_minor: string; status: string; currency_code: string }>(
            `SELECT session_code, opening_float_minor::text AS opening_float_minor, status, currency_code
             FROM public.pos_sessions WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, posSessionId]
          );
          const sess = sRes.rows[0];
          if (!sess) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "POS session not found.");
          if (sess.status !== "open") {
            throw new MizanApiError("CONFLICT", `POS session '${sess.session_code}' is already ${sess.status}.`);
          }

          const ordersSumRes = await tx.query<{ total: string }>(
            `SELECT COALESCE(SUM(grand_total_minor), 0)::text AS total
             FROM public.pos_orders
             WHERE accounting_entity_id = $1 AND pos_session_id = $2 AND status = 'completed'`,
            [aeId, posSessionId]
          );
          const ordersTotal = BigInt(ordersSumRes.rows[0]?.total ?? "0");
          const expectedCash = BigInt(sess.opening_float_minor) + ordersTotal;
          const counted = parseBigIntMinorString(payload.closing_counted_minor, "closing_counted_minor");
          const variance = counted - expectedCash;

          const upd = await tx.query<Record<string, unknown>>(
            `UPDATE public.pos_sessions
             SET status = 'closed',
                 closing_counted_minor = $3::bigint,
                 variance_minor = $4::bigint,
                 closed_by_user_id = $5,
                 closed_at_utc = now()
             WHERE accounting_entity_id = $1 AND id = $2
             RETURNING id, accounting_entity_id, session_code, currency_code,
                       opening_float_minor::text AS opening_float_minor,
                       closing_counted_minor::text AS closing_counted_minor,
                       variance_minor::text AS variance_minor,
                       status, opened_at_utc, closed_at_utc`,
            [aeId, posSessionId, counted.toString(), variance.toString(), ctx.actor.user_id]
          );
          await appendE3Audit(tx, {
            aeId,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "pos_session.close",
            entityTable: "pos_sessions",
            entityId: posSessionId,
            documentNumber: sess.session_code,
            summary: `Closed POS session ${sess.session_code} (counted=${counted.toString()}, expected=${expectedCash.toString()}, variance=${variance.toString()} ${sess.currency_code})`,
            requestId: meta.request_id,
          });
          const row = {
            ...upd.rows[0]!,
            opened_at_utc: normalizeIsoTs(upd.rows[0]!["opened_at_utc"]),
            closed_at_utc: normalizeIsoTs(upd.rows[0]!["closed_at_utc"]),
          };
          const body = { ok: true as const, command_id: commandId, resource_id: posSessionId, data: row, meta };
          await saveE3Idem(tx, aeId, idempotencyKey, requestHash, posSessionId, ctx.actor.user_id, body);
          return { statusCode: 200, body };
        });
      } catch (err) {
        mapE3PgError(err);
      }
    },

    async listPosOrders({ ctx, posSessionId }) {
      const aeId = ctx.entity.accounting_entity_id;
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const res = await tx.query<Record<string, unknown>>(
          posSessionId
            ? `SELECT id, accounting_entity_id, pos_session_id, document_number, party_link_id, currency_code,
                      subtotal_minor::text AS subtotal_minor, tax_total_minor::text AS tax_total_minor,
                      grand_total_minor::text AS grand_total_minor, status, created_by_user_id, created_at_utc
               FROM public.pos_orders WHERE accounting_entity_id = $1 AND pos_session_id = $2 ORDER BY created_at_utc DESC`
            : `SELECT id, accounting_entity_id, pos_session_id, document_number, party_link_id, currency_code,
                      subtotal_minor::text AS subtotal_minor, tax_total_minor::text AS tax_total_minor,
                      grand_total_minor::text AS grand_total_minor, status, created_by_user_id, created_at_utc
               FROM public.pos_orders WHERE accounting_entity_id = $1 ORDER BY created_at_utc DESC`,
          posSessionId ? [aeId, posSessionId] : [aeId]
        );
        return res.rows.map((r) => ({ ...r, created_at_utc: normalizeIsoTs(r["created_at_utc"]) }));
      });
    },

    async checkoutPosOrder({ ctx, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupE3Idem(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const sRes = await tx.query<{
            status: string;
            currency_code: string;
            session_code: string;
            cash_ledger_account_id: string;
          }>(
            `SELECT ps.status, ps.currency_code, ps.session_code, ca.ledger_account_id AS cash_ledger_account_id
             FROM public.pos_sessions ps
             JOIN public.cash_accounts ca
               ON ca.accounting_entity_id = ps.accounting_entity_id AND ca.id = ps.cash_account_id
             WHERE ps.accounting_entity_id = $1 AND ps.id = $2
             FOR UPDATE OF ps`,
            [aeId, payload.pos_session_id]
          );
          const sess = sRes.rows[0];
          if (!sess) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "POS session not found.");
          if (sess.status !== "open") {
            throw new MizanApiError("CONFLICT", `POS session '${sess.session_code}' is not open.`);
          }
          if (sess.currency_code !== payload.currency_code) {
            throw new MizanApiError("VALIDATION_FAILED", `POS order currency '${payload.currency_code}' must match session currency '${sess.currency_code}'.`);
          }
          const aeCurRes = await tx.query<{ base_currency_code: string | null }>(
            `SELECT base_currency_code FROM public.accounting_entities WHERE id = $1`,
            [aeId]
          );
          const baseCurrency = aeCurRes.rows[0]?.base_currency_code;
          if (!baseCurrency || payload.currency_code !== baseCurrency) {
            throw new MizanApiError(
              "VALIDATION_FAILED",
              `POS checkout currency '${payload.currency_code}' must match entity base currency '${baseCurrency ?? "UNCONFIGURED"}'.`
            );
          }
          if (payload.party_link_id) {
            await assertPartyInAe(tx, aeId, payload.party_link_id);
          }

          const resolvedLines: Array<{
            readonly lineNo: number;
            readonly item: ItemInAe;
            readonly warehouse_id: string;
            readonly qty: bigint;
            readonly unitPrice: bigint;
            readonly lineSubtotal: bigint;
            readonly tax: ResolvedTaxSnapshot;
            readonly valuationMethod: "fifo" | "wavg";
            readonly unitCost: bigint;
            readonly lineCost: bigint;
          }> = [];
          let serverSubtotal = 0n;
          let serverTaxTotal = 0n;
          let serverGrandTotal = 0n;

          for (let idx = 0; idx < payload.lines.length; idx++) {
            const line = payload.lines[idx]!;
            const item = await assertItemInAe(tx, aeId, line.item_id, true);
            const wh = await assertWarehouseInAe(tx, aeId, line.warehouse_id, true);
            const qty = parseBigIntMinorString(line.qty_scaled, `lines[${idx}].qty_scaled`);
            const unitPrice = parseBigIntMinorString(line.unit_price_minor, `lines[${idx}].unit_price_minor`);
            const scalePow = 10n ** BigInt(item.unit_scale);
            const lineSubtotal = divideRoundHalfAwayFromZero(qty * unitPrice, scalePow);
            const taxSnap = await resolveTaxSnapshot(tx, aeId, line.tax_rate_id, line.tax_category, lineSubtotal);
            const val = await consumeStockWithValuation(tx, aeId, item, line.warehouse_id, wh.allow_negative_stock, qty);

            serverSubtotal = safeAdd(serverSubtotal, taxSnap.taxableBaseMinor);
            serverTaxTotal = safeAdd(serverTaxTotal, taxSnap.taxMinor);
            serverGrandTotal = safeAdd(serverGrandTotal, taxSnap.lineTotalMinor);

            resolvedLines.push({
              lineNo: idx + 1,
              item,
              warehouse_id: line.warehouse_id,
              qty,
              unitPrice,
              lineSubtotal,
              tax: taxSnap,
              valuationMethod: val.valuationMethod,
              unitCost: val.unitCostMinor,
              lineCost: val.lineCostMinor,
            });
          }

          if (payload.subtotal_minor !== undefined) {
            const clientSub = parseBigIntMinorString(payload.subtotal_minor, "subtotal_minor");
            if (clientSub !== serverSubtotal) {
              throw new MizanApiError("VALIDATION_FAILED", `POS subtotal_minor '${clientSub.toString()}' does not match server-computed subtotal '${serverSubtotal.toString()}'.`);
            }
          }
          if (payload.tax_total_minor !== undefined) {
            const clientTax = parseBigIntMinorString(payload.tax_total_minor, "tax_total_minor");
            if (clientTax !== serverTaxTotal) {
              throw new MizanApiError("VALIDATION_FAILED", `POS tax_total_minor '${clientTax.toString()}' does not match server-computed tax '${serverTaxTotal.toString()}'.`);
            }
          }
          if (payload.grand_total_minor !== undefined) {
            const clientGrand = parseBigIntMinorString(payload.grand_total_minor, "grand_total_minor");
            if (clientGrand !== serverGrandTotal) {
              throw new MizanApiError("VALIDATION_FAILED", `POS grand_total_minor '${clientGrand.toString()}' does not match server-computed total '${serverGrandTotal.toString()}'.`);
            }
          }

          const jRes = await tx.query<{ id: string }>(
            `SELECT id FROM public.journals WHERE accounting_entity_id = $1 AND is_active = true ORDER BY code ASC LIMIT 1`,
            [aeId]
          );
          const journalRow = jRes.rows[0];
          const pRes = await tx.query<{ id: string }>(
            `SELECT id FROM public.fiscal_periods WHERE accounting_entity_id = $1 AND status = 'open' ORDER BY start_date DESC LIMIT 1`,
            [aeId]
          );
          const periodRow = pRes.rows[0];
          if (!journalRow || !periodRow) {
            throw new MizanApiError(
              "CONFLICT",
              "Active journal and open fiscal period are required to post POS checkout.",
              { conflict_reason: "JOURNAL_OR_PERIOD_NOT_CONFIGURED" }
            );
          }

          const docNum = `POSO-${shortDocSuffix()}`;
          const jeId = randomUUID();
          const jeDocSeqRes = await tx.query<{ seq: string }>(
            `SELECT public.fn_allocate_document_sequence($1::uuid, $2::text, 'JE')::text AS seq`,
            [aeId, ctx.entity.site_code]
          );
          const jeEntrySeqRes = await tx.query<{ seq: string }>(
            `SELECT public.fn_allocate_document_sequence($1::uuid, 'GLOBAL', 'JE_ENTRY_NUM')::text AS seq`,
            [aeId]
          );
          const jeDocNum = `JE-${ctx.entity.site_code}-${String(jeDocSeqRes.rows[0]?.seq ?? "1").padStart(6, "0")}`;
          const jeEntryNum = String(jeEntrySeqRes.rows[0]?.seq ?? "1");
          const entryDate = nowUtcIso.slice(0, 10);

          await tx.query(
            `INSERT INTO public.journal_entries (
               id, accounting_entity_id, site_id, journal_id, document_number, entry_number,
               fiscal_period_id, entry_date, description, idempotency_key,
               request_hash, request_hash_version, reversal_of_id,
               entity_name_snapshot, legal_entity_id, legal_entity_name_snapshot,
               site_code_snapshot, site_name_snapshot,
               created_by_user_id, created_by_name, created_by_role, created_at_utc,
               updated_by_user_id, updated_by_name, updated_at_utc,
               approved_by_user_id, approved_by_name, approved_at_utc
             ) VALUES (
               $1,$2,$3,$4,$5,$6,$7,$8::date,$9,$10,$11,$12,NULL,
               $13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27
             )`,
            [
              jeId,
              aeId,
              ctx.entity.site_id,
              journalRow.id,
              jeDocNum,
              jeEntryNum,
              periodRow.id,
              entryDate,
              `POS Checkout ${docNum}`,
              `pos-je-${idempotencyKey}`,
              requestHash,
              1,
              ctx.entity.accounting_entity_name,
              ctx.entity.legal_entity_id,
              ctx.entity.legal_entity_name,
              ctx.entity.site_code,
              ctx.entity.site_name,
              ctx.actor.user_id,
              ctx.actor.display_name,
              ctx.actor.role_code,
              nowUtcIso,
              ctx.actor.user_id,
              ctx.actor.display_name,
              nowUtcIso,
              ctx.actor.user_id,
              ctx.actor.display_name,
              nowUtcIso,
            ]
          );

          const postingLines: Array<{ accountId: string; amount: bigint; memo: string }> = [
            { accountId: sess.cash_ledger_account_id, amount: serverGrandTotal, memo: `POS Cash ${docNum}` },
          ];
          for (const rl of resolvedLines) {
            if (rl.tax.taxableBaseMinor > 0n) {
              postingLines.push({ accountId: rl.item.revenue_account_id, amount: -rl.tax.taxableBaseMinor, memo: `POS Revenue ${docNum}` });
            }
            if (rl.lineCost > 0n) {
              postingLines.push({ accountId: rl.item.cogs_account_id, amount: rl.lineCost, memo: `POS COGS ${docNum}` });
              postingLines.push({ accountId: rl.item.inventory_account_id, amount: -rl.lineCost, memo: `POS Inventory Issue ${docNum}` });
            }
          }
          if (serverTaxTotal > 0n) {
            const taxAccRes = await tx.query<{ account_id: string }>(
              `SELECT account_id
               FROM public.posting_maps
               WHERE accounting_entity_id = $1 AND mapping_key = 'tax_output' AND is_active = true
               LIMIT 1`,
              [aeId]
            );
            const taxAcc = taxAccRes.rows[0];
            if (!taxAcc) {
              throw new MizanApiError("CONFLICT", "Tax total > 0 requires an active 'tax_output' posting map.", {
                conflict_reason: "TAX_ACCOUNT_NOT_CONFIGURED",
              });
            }
            postingLines.push({ accountId: taxAcc.account_id, amount: -serverTaxTotal, memo: `POS Tax Output ${docNum}` });
          }

          await enforceBudgetGuardInTx(tx, {
            aeId,
            fiscalPeriodId: periodRow.id,
            lines: postingLines.map((pl) => ({
              accountId: pl.accountId,
              baseAmountMinor: pl.amount,
            })),
          });

          let lineNo = 1;
          for (const pl of postingLines) {
            await tx.query(
              `INSERT INTO public.postings (
                 accounting_entity_id, journal_entry_id, line_no, account_id,
                 currency_code, amount_minor, exchange_rate, base_amount_minor, memo
               ) VALUES ($1,$2,$3,$4,$5,$6::bigint,'1.000000',$6::bigint,$7)`,
              [aeId, jeId, lineNo++, pl.accountId, payload.currency_code, pl.amount.toString(), pl.memo]
            );
          }

          for (const rl of resolvedLines) {
            const movId = randomUUID();
            await tx.query(
              `INSERT INTO public.stock_movements (
                 id, accounting_entity_id, document_number, item_id, warehouse_id, movement_type,
                 quantity_scaled, unit_scale, unit_cost_minor, total_cost_minor, journal_entry_id,
                 created_by_user_id, created_by_name, created_at_utc
               ) VALUES ($1,$2,$3,$4,$5,'issue',$6,$7,$8,$9,$10,$11,$12,$13)`,
              [
                movId,
                aeId,
                docNum,
                rl.item.id,
                rl.warehouse_id,
                (-rl.qty).toString(),
                rl.item.unit_scale,
                rl.unitCost.toString(),
                (-rl.lineCost).toString(),
                jeId,
                ctx.actor.user_id,
                ctx.actor.display_name,
                nowUtcIso,
              ]
            );
          }

          const orderId = randomUUID();
          const res = await tx.query<Record<string, unknown>>(
            `INSERT INTO public.pos_orders (
               id, accounting_entity_id, pos_session_id, document_number, party_link_id,
               currency_code, subtotal_minor, tax_total_minor, grand_total_minor, status,
               journal_entry_id, idempotency_key, request_hash, created_by_user_id
             ) VALUES ($1,$2,$3,$4,$5,$6,$7::bigint,$8::bigint,$9::bigint,'completed',$10,$11,$12,$13)
             RETURNING id, accounting_entity_id, pos_session_id, document_number, party_link_id, currency_code,
                       subtotal_minor::text AS subtotal_minor, tax_total_minor::text AS tax_total_minor,
                       grand_total_minor::text AS grand_total_minor, status, journal_entry_id, created_by_user_id, created_at_utc`,
            [
              orderId,
              aeId,
              payload.pos_session_id,
              docNum,
              payload.party_link_id ?? null,
              payload.currency_code,
              serverSubtotal.toString(),
              serverTaxTotal.toString(),
              serverGrandTotal.toString(),
              jeId,
              idempotencyKey,
              requestHash,
              ctx.actor.user_id,
            ]
          );

          const insertedPosLines: Record<string, unknown>[] = [];
          for (const rl of resolvedLines) {
            const posLineRes = await tx.query<Record<string, unknown>>(
              `INSERT INTO public.pos_order_lines (
                 id, accounting_entity_id, pos_order_id, line_no, item_id, warehouse_id, uom_id,
                 qty_scaled, unit_scale, currency_code, unit_price_minor, line_subtotal_minor,
                 tax_rate_id, tax_code_snapshot, tax_name_snapshot, tax_category_snapshot,
                 tax_rate_bps_snapshot, tax_calculation_mode_snapshot,
                 taxable_base_minor, tax_minor, line_total_minor,
                 valuation_method, unit_cost_minor, total_cost_minor, created_by_user_id
               ) VALUES (
                 $1,$2,$3,$4,$5,$6,$7,$8::bigint,$9,$10,$11::bigint,$12::bigint,
                 $13,$14,$15,$16,$17,$18,$19::bigint,$20::bigint,$21::bigint,
                 $22,$23::bigint,$24::bigint,$25
               )
               RETURNING id, line_no, item_id, warehouse_id, uom_id,
                         qty_scaled::text AS qty_scaled, unit_scale, currency_code,
                         unit_price_minor::text AS unit_price_minor, line_subtotal_minor::text AS line_subtotal_minor,
                         tax_rate_id, tax_code_snapshot, tax_category_snapshot, tax_rate_bps_snapshot,
                         tax_calculation_mode_snapshot, taxable_base_minor::text AS taxable_base_minor,
                         tax_minor::text AS tax_minor, line_total_minor::text AS line_total_minor,
                         valuation_method, unit_cost_minor::text AS unit_cost_minor, total_cost_minor::text AS total_cost_minor`,
              [
                randomUUID(),
                aeId,
                orderId,
                rl.lineNo,
                rl.item.id,
                rl.warehouse_id,
                rl.item.uom_id,
                rl.qty.toString(),
                rl.item.unit_scale,
                payload.currency_code,
                rl.unitPrice.toString(),
                rl.lineSubtotal.toString(),
                rl.tax.taxRateId,
                rl.tax.taxCode,
                rl.tax.taxName,
                rl.tax.taxCategory,
                rl.tax.taxRateBps,
                rl.tax.taxCalcMode,
                rl.tax.taxableBaseMinor.toString(),
                rl.tax.taxMinor.toString(),
                rl.tax.lineTotalMinor.toString(),
                rl.valuationMethod,
                rl.unitCost.toString(),
                rl.lineCost.toString(),
                ctx.actor.user_id,
              ]
            );
            insertedPosLines.push(posLineRes.rows[0]!);
          }

          await appendE3Audit(tx, {
            aeId,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "pos_order.checkout",
            entityTable: "pos_orders",
            entityId: orderId,
            documentNumber: docNum,
            summary: `Completed POS checkout ${docNum} (${serverGrandTotal.toString()} ${payload.currency_code}, JE=${jeDocNum})`,
            requestId: meta.request_id,
          });
          const row = {
            ...res.rows[0]!,
            created_at_utc: normalizeIsoTs(res.rows[0]!["created_at_utc"]),
            lines: insertedPosLines,
          };
          const body = { ok: true as const, command_id: commandId, resource_id: orderId, data: row, meta };
          await saveE3Idem(tx, aeId, idempotencyKey, requestHash, orderId, ctx.actor.user_id, body);
          return { statusCode: 201, body };
        });
      } catch (err) {
        mapE3PgError(err);
      }
    },

    // -------------------------------------------------------------------------
    // M11 — Sales Delivery (Reconciled to Sales Order Lines + COGS GL Posting)
    // -------------------------------------------------------------------------
    async createSalesDelivery({ ctx, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupE3Idem(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const soRes = await tx.query<{ status: string; document_number: string; currency_code: string }>(
            `SELECT status, document_number, currency_code
             FROM public.sales_orders
             WHERE accounting_entity_id = $1 AND id = $2
             FOR UPDATE`,
            [aeId, payload.sales_order_id]
          );
          const so = soRes.rows[0];
          if (!so) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Sales order not found.");
          if (so.status !== "open" && so.status !== "partially_delivered") {
            throw new MizanApiError("CONFLICT", `Sales order '${so.document_number}' status '${so.status}' cannot accept deliveries.`);
          }

          const soLinesRes = await tx.query<{
            id: string;
            item_id: string;
            warehouse_id: string;
            qty_ordered_scaled: string;
          }>(
            `SELECT id, item_id, warehouse_id, qty_ordered_scaled::text AS qty_ordered_scaled
             FROM public.sales_order_lines
             WHERE accounting_entity_id = $1 AND sales_order_id = $2
             ORDER BY id ASC`,
            [aeId, payload.sales_order_id]
          );
          if (soLinesRes.rows.length === 0) {
            throw new MizanApiError("CONFLICT", `Sales order '${so.document_number}' has no sales_order_lines to deliver.`, {
              conflict_reason: "SALES_ORDER_HAS_NO_LINES",
            });
          }
          const soLineMap = new Map(soLinesRes.rows.map((r) => [r.id, r]));

          const seenSoLineIds = new Set<string>();
          for (const reqLine of payload.lines) {
            if (seenSoLineIds.has(reqLine.sales_order_line_id)) {
              throw new MizanApiError("VALIDATION_FAILED", `Duplicate sales_order_line_id '${reqLine.sales_order_line_id}' in delivery payload.`);
            }
            seenSoLineIds.add(reqLine.sales_order_line_id);
          }

          const aeCurRes = await tx.query<{ base_currency_code: string | null }>(
            `SELECT base_currency_code FROM public.accounting_entities WHERE id = $1`,
            [aeId]
          );
          const baseCurrencyCode = aeCurRes.rows[0]?.base_currency_code;
          if (!baseCurrencyCode) {
            throw new MizanApiError("CONFLICT", "Base currency must be configured before posting delivery COGS.");
          }

          const jRes = await tx.query<{ id: string }>(
            `SELECT id FROM public.journals WHERE accounting_entity_id = $1 AND is_active = true ORDER BY code ASC LIMIT 1`,
            [aeId]
          );
          const journalRow = jRes.rows[0];
          const pRes = await tx.query<{ id: string }>(
            `SELECT id FROM public.fiscal_periods
             WHERE accounting_entity_id = $1 AND status = 'open'
               AND $2::date BETWEEN start_date AND end_date
             ORDER BY start_date DESC LIMIT 1`,
            [aeId, payload.movement_date]
          );
          const periodRow = pRes.rows[0];
          if (!journalRow || !periodRow) {
            throw new MizanApiError(
              "CONFLICT",
              `Active journal and open fiscal period covering '${payload.movement_date}' are required to post delivery COGS.`,
              { conflict_reason: "JOURNAL_OR_PERIOD_NOT_CONFIGURED" }
            );
          }

          const resolvedDeliveryLines: Array<{
            readonly salesOrderLineId: string;
            readonly item: ItemInAe;
            readonly warehouseId: string;
            readonly qtyDelivered: bigint;
            readonly valuationMethod: "fifo" | "wavg";
            readonly unitCostMinor: bigint;
            readonly lineCostMinor: bigint;
          }> = [];

          const deliveredNowByLine = new Map<string, bigint>();
          for (let idx = 0; idx < payload.lines.length; idx++) {
            const reqLine = payload.lines[idx]!;
            const soLine = soLineMap.get(reqLine.sales_order_line_id);
            if (!soLine) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", `Sales order line '${reqLine.sales_order_line_id}' not found on sales order '${so.document_number}'.`);
            }
            const qtyDelivered = parseBigIntMinorString(reqLine.qty_delivered_scaled, `lines[${idx}].qty_delivered_scaled`);
            const priorRes = await tx.query<{ delivered_sum: string }>(
              `SELECT COALESCE(SUM(sdl.qty_delivered_scaled), 0)::text AS delivered_sum
               FROM public.sales_delivery_lines sdl
               JOIN public.sales_deliveries sd
                 ON sd.accounting_entity_id = sdl.accounting_entity_id AND sd.id = sdl.sales_delivery_id
               WHERE sdl.accounting_entity_id = $1 AND sdl.sales_order_line_id = $2 AND sd.status = 'posted'`,
              [aeId, soLine.id]
            );
            const alreadyDelivered = BigInt(priorRes.rows[0]?.delivered_sum ?? "0");
            const qtyOrdered = BigInt(soLine.qty_ordered_scaled);
            if (safeAdd(alreadyDelivered, qtyDelivered) > qtyOrdered) {
              throw new MizanApiError(
                "CONFLICT",
                `Over-delivery rejected on sales_order_line '${soLine.id}': ordered=${qtyOrdered.toString()}, already_delivered=${alreadyDelivered.toString()}, requested=${qtyDelivered.toString()}.`,
                { conflict_reason: "OVER_DELIVERY_FORBIDDEN" }
              );
            }

            const targetWarehouseId = reqLine.warehouse_id ?? soLine.warehouse_id;
            const item = await assertItemInAe(tx, aeId, soLine.item_id, true);
            const wh = await assertWarehouseInAe(tx, aeId, targetWarehouseId, true);
            const val = await consumeStockWithValuation(tx, aeId, item, targetWarehouseId, wh.allow_negative_stock, qtyDelivered);

            deliveredNowByLine.set(soLine.id, safeAdd(alreadyDelivered, qtyDelivered));
            resolvedDeliveryLines.push({
              salesOrderLineId: soLine.id,
              item,
              warehouseId: targetWarehouseId,
              qtyDelivered,
              valuationMethod: val.valuationMethod,
              unitCostMinor: val.unitCostMinor,
              lineCostMinor: val.lineCostMinor,
            });
          }

          const docNum = `DEL-${shortDocSuffix()}`;
          const deliveryId = randomUUID();
          const jeId = randomUUID();
          const jeDocSeqRes = await tx.query<{ seq: string }>(
            `SELECT public.fn_allocate_document_sequence($1::uuid, $2::text, 'JE')::text AS seq`,
            [aeId, ctx.entity.site_code]
          );
          const jeEntrySeqRes = await tx.query<{ seq: string }>(
            `SELECT public.fn_allocate_document_sequence($1::uuid, 'GLOBAL', 'JE_ENTRY_NUM')::text AS seq`,
            [aeId]
          );
          const jeDocNum = `JE-${ctx.entity.site_code}-${String(jeDocSeqRes.rows[0]?.seq ?? "1").padStart(6, "0")}`;
          const jeEntryNum = String(jeEntrySeqRes.rows[0]?.seq ?? "1");

          await tx.query(
            `INSERT INTO public.journal_entries (
               id, accounting_entity_id, site_id, journal_id, document_number, entry_number,
               fiscal_period_id, entry_date, description, idempotency_key,
               request_hash, request_hash_version, reversal_of_id,
               entity_name_snapshot, legal_entity_id, legal_entity_name_snapshot,
               site_code_snapshot, site_name_snapshot,
               created_by_user_id, created_by_name, created_by_role, created_at_utc,
               updated_by_user_id, updated_by_name, updated_at_utc,
               approved_by_user_id, approved_by_name, approved_at_utc
             ) VALUES (
               $1,$2,$3,$4,$5,$6,$7,$8::date,$9,$10,$11,$12,NULL,
               $13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27
             )`,
            [
              jeId,
              aeId,
              ctx.entity.site_id,
              journalRow.id,
              jeDocNum,
              jeEntryNum,
              periodRow.id,
              payload.movement_date,
              `Sales Delivery ${docNum} (${so.document_number})`,
              `del-je-${idempotencyKey}`,
              requestHash,
              1,
              ctx.entity.accounting_entity_name,
              ctx.entity.legal_entity_id,
              ctx.entity.legal_entity_name,
              ctx.entity.site_code,
              ctx.entity.site_name,
              ctx.actor.user_id,
              ctx.actor.display_name,
              ctx.actor.role_code,
              nowUtcIso,
              ctx.actor.user_id,
              ctx.actor.display_name,
              nowUtcIso,
              ctx.actor.user_id,
              ctx.actor.display_name,
              nowUtcIso,
            ]
          );

          const deliveryBudgetLines = resolvedDeliveryLines.flatMap((dl) =>
            dl.lineCostMinor > 0n
              ? [
                  { accountId: dl.item.cogs_account_id, baseAmountMinor: dl.lineCostMinor },
                  { accountId: dl.item.inventory_account_id, baseAmountMinor: -dl.lineCostMinor },
                ]
              : []
          );
          await enforceBudgetGuardInTx(tx, {
            aeId,
            fiscalPeriodId: periodRow.id,
            lines: deliveryBudgetLines,
          });

          let lineNo = 1;
          for (const dl of resolvedDeliveryLines) {
            if (dl.lineCostMinor > 0n) {
              await tx.query(
                `INSERT INTO public.postings (
                   accounting_entity_id, journal_entry_id, line_no, account_id,
                   currency_code, amount_minor, exchange_rate, base_amount_minor, memo
                 ) VALUES ($1,$2,$3,$4,$5,$6::bigint,'1.000000',$6::bigint,$7)`,
                [aeId, jeId, lineNo++, dl.item.cogs_account_id, baseCurrencyCode, dl.lineCostMinor.toString(), `Delivery COGS ${docNum}`]
              );
              await tx.query(
                `INSERT INTO public.postings (
                   accounting_entity_id, journal_entry_id, line_no, account_id,
                   currency_code, amount_minor, exchange_rate, base_amount_minor, memo
                 ) VALUES ($1,$2,$3,$4,$5,$6::bigint,'1.000000',$6::bigint,$7)`,
                [aeId, jeId, lineNo++, dl.item.inventory_account_id, baseCurrencyCode, (-dl.lineCostMinor).toString(), `Delivery Inventory Issue ${docNum}`]
              );
            }
          }

          await tx.query(
            `INSERT INTO public.sales_deliveries (
               id, accounting_entity_id, sales_order_id, document_number, movement_date, status,
               journal_entry_id, idempotency_key, request_hash, reference_note,
               created_by_user_id, created_by_name, created_at_utc
             ) VALUES ($1,$2,$3,$4,$5::date,'posted',$6,$7,$8,$9,$10,$11,$12)`,
            [
              deliveryId,
              aeId,
              payload.sales_order_id,
              docNum,
              payload.movement_date,
              jeId,
              idempotencyKey,
              requestHash,
              payload.reference_note ?? null,
              ctx.actor.user_id,
              ctx.actor.display_name,
              nowUtcIso,
            ]
          );

          const insertedDeliveryLines: Record<string, unknown>[] = [];
          for (const dl of resolvedDeliveryLines) {
            const movId = randomUUID();
            await tx.query(
              `INSERT INTO public.stock_movements (
                 id, accounting_entity_id, document_number, item_id, warehouse_id, movement_type,
                 quantity_scaled, unit_scale, unit_cost_minor, total_cost_minor, journal_entry_id,
                 created_by_user_id, created_by_name, created_at_utc
               ) VALUES ($1,$2,$3,$4,$5,'issue',$6,$7,$8,$9,$10,$11,$12,$13)`,
              [
                movId,
                aeId,
                docNum,
                dl.item.id,
                dl.warehouseId,
                (-dl.qtyDelivered).toString(),
                dl.item.unit_scale,
                dl.unitCostMinor.toString(),
                (-dl.lineCostMinor).toString(),
                jeId,
                ctx.actor.user_id,
                ctx.actor.display_name,
                nowUtcIso,
              ]
            );
            const delLineRes = await tx.query<Record<string, unknown>>(
              `INSERT INTO public.sales_delivery_lines (
                 id, accounting_entity_id, sales_delivery_id, sales_order_line_id,
                 item_id, warehouse_id, uom_id, qty_delivered_scaled, unit_scale,
                 valuation_method, unit_cost_minor, total_cost_minor, stock_movement_id, created_by_user_id
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::bigint,$9,$10,$11::bigint,$12::bigint,$13,$14)
               RETURNING id, sales_delivery_id, sales_order_line_id, item_id, warehouse_id, uom_id,
                         qty_delivered_scaled::text AS qty_delivered_scaled, unit_scale,
                         valuation_method, unit_cost_minor::text AS unit_cost_minor,
                         total_cost_minor::text AS total_cost_minor, stock_movement_id`,
              [
                randomUUID(),
                aeId,
                deliveryId,
                dl.salesOrderLineId,
                dl.item.id,
                dl.warehouseId,
                dl.item.uom_id,
                dl.qtyDelivered.toString(),
                dl.item.unit_scale,
                dl.valuationMethod,
                dl.unitCostMinor.toString(),
                dl.lineCostMinor.toString(),
                movId,
                ctx.actor.user_id,
              ]
            );
            insertedDeliveryLines.push(delLineRes.rows[0]!);
          }

          // Reconcile fulfillment status across ALL sales_order_lines
          let allLinesFulfilled = true;
          for (const soLine of soLinesRes.rows) {
            let totalDelivered = deliveredNowByLine.get(soLine.id);
            if (totalDelivered === undefined) {
              const priorRes = await tx.query<{ delivered_sum: string }>(
                `SELECT COALESCE(SUM(sdl.qty_delivered_scaled), 0)::text AS delivered_sum
                 FROM public.sales_delivery_lines sdl
                 JOIN public.sales_deliveries sd
                   ON sd.accounting_entity_id = sdl.accounting_entity_id AND sd.id = sdl.sales_delivery_id
                 WHERE sdl.accounting_entity_id = $1 AND sdl.sales_order_line_id = $2 AND sd.status = 'posted'`,
                [aeId, soLine.id]
              );
              totalDelivered = BigInt(priorRes.rows[0]?.delivered_sum ?? "0");
            }
            if (totalDelivered < BigInt(soLine.qty_ordered_scaled)) {
              allLinesFulfilled = false;
              break;
            }
          }

          const nextSoStatus = allLinesFulfilled ? "fulfilled" : "partially_delivered";
          await tx.query(
            `UPDATE public.sales_orders SET status = $3 WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, payload.sales_order_id, nextSoStatus]
          );

          await appendE3Audit(tx, {
            aeId,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "sales_delivery.post",
            entityTable: "sales_deliveries",
            entityId: deliveryId,
            documentNumber: docNum,
            summary: `Posted delivery ${docNum} for ${so.document_number} (status=${nextSoStatus}, JE=${jeDocNum}, lines=${insertedDeliveryLines.length})`,
            requestId: meta.request_id,
          });

          const body = {
            ok: true as const,
            command_id: commandId,
            resource_id: deliveryId,
            data: {
              id: deliveryId,
              document_number: docNum,
              sales_order_id: payload.sales_order_id,
              sales_order_status: nextSoStatus,
              journal_entry_id: jeId,
              movement_date: payload.movement_date,
              lines: insertedDeliveryLines,
            },
            meta,
          };
          await saveE3Idem(tx, aeId, idempotencyKey, requestHash, deliveryId, ctx.actor.user_id, body);
          return { statusCode: 201, body };
        });
      } catch (err) {
        mapE3PgError(err);
      }
    },

    // -------------------------------------------------------------------------
    // M13 — Recurring Templates & Installment Schedules
    // -------------------------------------------------------------------------
    async listRecurringTemplates({ ctx }) {
      const aeId = ctx.entity.accounting_entity_id;
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const res = await tx.query<Record<string, unknown>>(
          `SELECT id, accounting_entity_id, template_code, document_kind, cadence,
                  next_run_date::text AS next_run_date, currency_code,
                  amount_minor::text AS amount_minor, document_payload, is_active, created_by_user_id, created_at_utc
           FROM public.recurring_templates WHERE accounting_entity_id = $1 ORDER BY created_at_utc DESC`,
          [aeId]
        );
        return res.rows.map((r) => ({ ...r, created_at_utc: normalizeIsoTs(r["created_at_utc"]) }));
      });
    },

    async createRecurringTemplate({ ctx, commandId, idempotencyKey, requestHash, payload, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupE3Idem(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const amount = parseBigIntMinorString(payload.amount_minor, "amount_minor");
          const id = randomUUID();
          const res = await tx.query<Record<string, unknown>>(
            `INSERT INTO public.recurring_templates (
               id, accounting_entity_id, template_code, document_kind, cadence,
               next_run_date, currency_code, amount_minor, document_payload,
               is_active, created_by_user_id
             ) VALUES ($1,$2,$3,$4,$5,$6::date,$7,$8::bigint,$9::jsonb,true,$10)
             RETURNING id, accounting_entity_id, template_code, document_kind, cadence,
                       next_run_date::text AS next_run_date, currency_code,
                       amount_minor::text AS amount_minor, document_payload,
                       is_active, created_by_user_id, created_at_utc`,
            [id, aeId, payload.template_code, payload.document_kind, payload.cadence, payload.next_run_date, payload.currency_code, amount.toString(), JSON.stringify(payload.document_payload), ctx.actor.user_id]
          );
          await appendE3Audit(tx, {
            aeId,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "recurring_template.create",
            entityTable: "recurring_templates",
            entityId: id,
            documentNumber: payload.template_code,
            summary: `Created recurring template ${payload.template_code} (${payload.cadence}, ${amount.toString()} ${payload.currency_code})`,
            requestId: meta.request_id,
          });
          const row = { ...res.rows[0]!, created_at_utc: normalizeIsoTs(res.rows[0]!["created_at_utc"]) };
          const body = { ok: true as const, command_id: commandId, resource_id: id, data: row, meta };
          await saveE3Idem(tx, aeId, idempotencyKey, requestHash, id, ctx.actor.user_id, body);
          return { statusCode: 201, body };
        });
      } catch (err) {
        mapE3PgError(err);
      }
    },

    async claimDueRecurringTemplateRuns({ ctx, payload, allowedDocumentKinds }) {
      const aeId = ctx.entity.accounting_entity_id;
      if (allowedDocumentKinds.length === 0) return [];
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const due = await tx.query<Record<string, unknown>>(
          `SELECT t.id AS template_id, t.template_code, t.document_kind, t.cadence,
                  t.next_run_date::text AS scheduled_date, t.currency_code,
                  t.amount_minor::text AS amount_minor, t.document_payload
           FROM public.recurring_templates t
           WHERE t.accounting_entity_id = $1
             AND t.is_active = true
             AND t.next_run_date <= $2::date
             AND t.document_kind = ANY($3::text[])
             AND t.document_payload IS NOT NULL
             AND NOT EXISTS (
               SELECT 1 FROM public.recurring_template_runs r
               WHERE r.accounting_entity_id = t.accounting_entity_id
                 AND r.template_id = t.id
                 AND r.scheduled_date = t.next_run_date
                 AND (
                   r.status = 'created'
                   OR (r.status = 'processing' AND r.lease_until_utc > now())
                 )
             )
           ORDER BY t.next_run_date ASC, t.id ASC
           LIMIT $4
           FOR UPDATE OF t SKIP LOCKED`,
          [aeId, payload.as_of_date ?? new Date().toISOString().slice(0, 10), allowedDocumentKinds, payload.limit]
        );

        const claimed: Record<string, unknown>[] = [];
        for (const template of due.rows) {
          const templateId = String(template["template_id"]);
          const scheduledDate = String(template["scheduled_date"]);
          const idempotencyKey = `m13-recurring-${templateId}-${scheduledDate}`;
          const run = await tx.query<{ id: string }>(
            `INSERT INTO public.recurring_template_runs (
               id, accounting_entity_id, template_id, scheduled_date, idempotency_key,
               status, attempt_count, last_attempt_at_utc, lease_until_utc
             ) VALUES ($1,$2,$3,$4::date,$5,'processing',1,now(),now() + interval '5 minutes')
             ON CONFLICT (accounting_entity_id, template_id, scheduled_date)
             DO UPDATE SET
               status = 'processing',
               attempt_count = public.recurring_template_runs.attempt_count + 1,
               last_error_code = NULL,
               last_attempt_at_utc = now(),
               lease_until_utc = now() + interval '5 minutes',
               updated_at_utc = now()
             WHERE public.recurring_template_runs.status = 'failed'
                OR (public.recurring_template_runs.status = 'processing'
                    AND public.recurring_template_runs.lease_until_utc <= now())
             RETURNING id`,
            [randomUUID(), aeId, templateId, scheduledDate, idempotencyKey]
          );
          if (run.rows[0]) {
            claimed.push({ ...template, run_id: run.rows[0].id, idempotency_key: idempotencyKey });
          }
        }
        return claimed;
      });
    },

    async completeRecurringTemplateRun({ ctx, runId, documentTable, documentId, generatedAmountMinor, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        await withTenantAppTransaction(runner, aeId, async (tx) => {
          const run = await tx.query<{
            template_id: string;
            scheduled_date: string;
            cadence: string;
            amount_minor: string;
            template_code: string;
          }>(
            `SELECT r.template_id, r.scheduled_date::text AS scheduled_date,
                    t.cadence, t.amount_minor::text AS amount_minor, t.template_code
             FROM public.recurring_template_runs r
             JOIN public.recurring_templates t
               ON t.accounting_entity_id = r.accounting_entity_id AND t.id = r.template_id
             WHERE r.accounting_entity_id = $1 AND r.id = $2 AND r.status = 'processing'
             FOR UPDATE OF r, t`,
            [aeId, runId]
          );
          const row = run.rows[0];
          if (!row) throw new MizanApiError("CONFLICT", "Recurring run is not in a claimable processing state.");
          const expectedAmount = parseBigIntMinorString(row.amount_minor, "template.amount_minor");
          const actualAmount = parseBigIntMinorString(generatedAmountMinor, "generated_amount_minor");
          if (actualAmount !== expectedAmount) {
            throw new MizanApiError("VALIDATION_FAILED", "Generated invoice total does not match the recurring template's immutable amount snapshot.", {
              conflict_reason: "RECURRING_AMOUNT_MISMATCH",
            });
          }

          await tx.query(
            `UPDATE public.recurring_template_runs
             SET status = 'created', generated_document_table = $3, generated_document_id = $4,
                 last_error_code = NULL, lease_until_utc = NULL,
                 completed_at_utc = now(), updated_at_utc = now()
             WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, runId, documentTable, documentId]
          );
          await tx.query(
            `UPDATE public.recurring_templates
             SET next_run_date = CASE cadence
                   WHEN 'weekly' THEN ($3::date + 7)
                   WHEN 'monthly' THEN ($3::date + INTERVAL '1 month')::date
                   WHEN 'quarterly' THEN ($3::date + INTERVAL '3 months')::date
                   WHEN 'annual' THEN ($3::date + INTERVAL '1 year')::date
                 END
             WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, row.template_id, row.scheduled_date]
          );
          await appendE3Audit(tx, {
            aeId,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "recurring_template.run",
            entityTable: "recurring_template_runs",
            entityId: runId,
            documentNumber: row.template_code,
            summary: `Generated ${documentTable} ${documentId} from recurring template ${row.template_code} for ${row.scheduled_date}`,
            requestId: meta.request_id,
          });
        });
      } catch (err) {
        mapE3PgError(err);
      }
    },

    async failRecurringTemplateRun({ ctx, runId, errorCode, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      await withTenantAppTransaction(runner, aeId, async (tx) => {
        const safeCode = errorCode.replace(/[^A-Z0-9_]/g, "_").slice(0, 64) || "RECURRING_RUN_FAILED";
        const res = await tx.query<{ template_id: string; template_code: string }>(
          `UPDATE public.recurring_template_runs r
           SET status = 'failed', last_error_code = $3, lease_until_utc = NULL, updated_at_utc = now()
           FROM public.recurring_templates t
           WHERE r.accounting_entity_id = $1 AND r.id = $2 AND r.status = 'processing'
             AND t.accounting_entity_id = r.accounting_entity_id AND t.id = r.template_id
           RETURNING r.template_id, t.template_code`,
          [aeId, runId, safeCode]
        );
        if (res.rows[0]) {
          await appendE3Audit(tx, {
            aeId,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "recurring_template.run_failed",
            entityTable: "recurring_template_runs",
            entityId: runId,
            documentNumber: res.rows[0].template_code,
            summary: `Recurring template ${res.rows[0].template_code} run failed with ${safeCode}`,
            requestId: meta.request_id,
          });
        }
      });
    },

    async listInstallmentSchedules({ ctx, sourceTable, sourceId }) {
      const aeId = ctx.entity.accounting_entity_id;
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const res = await tx.query<Record<string, unknown>>(
          sourceTable && sourceId
            ? `SELECT id, accounting_entity_id, source_table, source_id, installment_no,
                      due_date::text AS due_date, currency_code,
                      amount_due_minor::text AS amount_due_minor,
                      amount_paid_minor::text AS amount_paid_minor, status
               FROM public.installment_schedules
               WHERE accounting_entity_id = $1 AND source_table = $2 AND source_id = $3
               ORDER BY installment_no ASC`
            : `SELECT id, accounting_entity_id, source_table, source_id, installment_no,
                      due_date::text AS due_date, currency_code,
                      amount_due_minor::text AS amount_due_minor,
                      amount_paid_minor::text AS amount_paid_minor, status
               FROM public.installment_schedules
               WHERE accounting_entity_id = $1
               ORDER BY due_date ASC, installment_no ASC`,
          sourceTable && sourceId ? [aeId, sourceTable, sourceId] : [aeId]
        );
        return res.rows;
      });
    },

    async getInstallmentScheduleSource({ ctx, scheduleId }) {
      const aeId = ctx.entity.accounting_entity_id;
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const res = await tx.query<{ id: string; source_table: string; source_id: string }>(
          `SELECT id, source_table, source_id
           FROM public.installment_schedules
           WHERE accounting_entity_id = $1 AND id = $2
           LIMIT 1`,
          [aeId, scheduleId]
        );
        return res.rows[0] ?? null;
      });
    },

    async createInstallmentSchedule({ ctx, commandId, idempotencyKey, requestHash, payload, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupE3Idem(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          // Explicit static-SQL source verification (no dynamic table interpolation)
          let sourceExists = false;
          if (payload.source_table === "sales_invoices") {
            const r = await tx.query(`SELECT 1 FROM public.sales_invoices WHERE accounting_entity_id = $1 AND id = $2`, [aeId, payload.source_id]);
            sourceExists = r.rows.length > 0;
          } else if (payload.source_table === "supplier_invoices") {
            const r = await tx.query(`SELECT 1 FROM public.supplier_invoices WHERE accounting_entity_id = $1 AND id = $2`, [aeId, payload.source_id]);
            sourceExists = r.rows.length > 0;
          }
          if (!sourceExists) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", `Source document '${payload.source_id}' not found in '${payload.source_table}' for this entity.`);
          }

          const amountDue = parseBigIntMinorString(payload.amount_due_minor, "amount_due_minor");
          const id = randomUUID();
          const res = await tx.query<Record<string, unknown>>(
            `INSERT INTO public.installment_schedules (
               id, accounting_entity_id, source_table, source_id, installment_no,
               due_date, currency_code, amount_due_minor, amount_paid_minor, status
             ) VALUES ($1,$2,$3,$4,$5,$6::date,$7,$8::bigint,0,'pending')
             RETURNING id, accounting_entity_id, source_table, source_id, installment_no,
                       due_date::text AS due_date, currency_code,
                       amount_due_minor::text AS amount_due_minor,
                       amount_paid_minor::text AS amount_paid_minor, status`,
            [id, aeId, payload.source_table, payload.source_id, payload.installment_no, payload.due_date, payload.currency_code, amountDue.toString()]
          );
          await appendE3Audit(tx, {
            aeId,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "installment_schedule.create",
            entityTable: "installment_schedules",
            entityId: id,
            documentNumber: `#${payload.installment_no}`,
            summary: `Created installment #${payload.installment_no} on ${payload.source_table} (${amountDue.toString()} ${payload.currency_code})`,
            requestId: meta.request_id,
          });
          const body = { ok: true as const, command_id: commandId, resource_id: id, data: res.rows[0]!, meta };
          await saveE3Idem(tx, aeId, idempotencyKey, requestHash, id, ctx.actor.user_id, body);
          return { statusCode: 201, body };
        });
      } catch (err) {
        mapE3PgError(err);
      }
    },

    async recordInstallmentPayment({ ctx, commandId, scheduleId, idempotencyKey, requestHash, payload, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupE3Idem(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const scheduleRes = await tx.query<{
            id: string; source_table: string; source_id: string; currency_code: string;
            amount_due_minor: string; amount_paid_minor: string; status: string;
          }>(
            `SELECT id, source_table, source_id, currency_code,
                    amount_due_minor::text, amount_paid_minor::text, status
             FROM public.installment_schedules
             WHERE accounting_entity_id = $1 AND id = $2
             FOR UPDATE`,
            [aeId, scheduleId]
          );
          const schedule = scheduleRes.rows[0];
          if (!schedule) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Installment schedule not found.");
          if (schedule.status === "paid") throw new MizanApiError("CONFLICT", "Installment schedule is already fully paid.");

          let source: { party_link_id: string; currency_code: string; status: string } | undefined;
          if (schedule.source_table === "sales_invoices") {
            const sourceRes = await tx.query<{ party_link_id: string; currency_code: string; status: string }>(
              `SELECT party_link_id, currency_code, status FROM public.sales_invoices
               WHERE accounting_entity_id = $1 AND id = $2`,
              [aeId, schedule.source_id]
            );
            source = sourceRes.rows[0];
          } else if (schedule.source_table === "supplier_invoices") {
            const sourceRes = await tx.query<{ party_link_id: string; currency_code: string; status: string }>(
              `SELECT party_link_id, currency_code, status FROM public.supplier_invoices
               WHERE accounting_entity_id = $1 AND id = $2`,
              [aeId, schedule.source_id]
            );
            source = sourceRes.rows[0];
          } else {
            throw new MizanApiError("VALIDATION_FAILED", "Sales-order installment settlement is blocked pending customer-advance policy.", {
              conflict_reason: "INSTALLMENT_SOURCE_UNSUPPORTED",
            });
          }
          if (!source || source.status !== "posted") {
            throw new MizanApiError("CONFLICT", "Installment settlement requires an existing posted invoice source.", {
              conflict_reason: "INSTALLMENT_SOURCE_NOT_POSTED",
            });
          }
          if (source.currency_code !== schedule.currency_code) {
            throw new MizanApiError("VALIDATION_FAILED", "Installment currency does not match its source invoice.");
          }

          const amount = parseBigIntMinorString(payload.amount_paid_minor, "amount_paid_minor");
          const existingLinkRes = await tx.query<{ id: string; status: string }>(
            `SELECT id, status FROM public.installment_m28_links
             WHERE accounting_entity_id = $1 AND schedule_id = $2 AND idempotency_key = $3
             FOR UPDATE`,
            [aeId, scheduleId, idempotencyKey]
          );
          const existingLink = existingLinkRes.rows[0];
          if (existingLink && existingLink.status !== "failed") {
            throw new MizanApiError("CONFLICT", `Installment M28 settlement link is already in '${existingLink.status}' state.`, {
              conflict_reason: existingLink.status === "allocated" ? "INSTALLMENT_ALREADY_ALLOCATED" : "INSTALLMENT_SETTLEMENT_IN_PROGRESS",
            });
          }

          const reservedRes = await tx.query<{ reserved_minor: string }>(
            `SELECT COALESCE(SUM(amount_minor), 0)::text AS reserved_minor
             FROM public.installment_m28_links
             WHERE accounting_entity_id = $1 AND schedule_id = $2
               AND status IN ('processing', 'awaiting_approval')`,
            [aeId, scheduleId]
          );
          const alreadyPaid = BigInt(schedule.amount_paid_minor);
          const reserved = BigInt(reservedRes.rows[0]?.reserved_minor ?? "0");
          const remaining = BigInt(schedule.amount_due_minor) - alreadyPaid - reserved;
          if (amount <= 0n || amount > remaining) {
            throw new MizanApiError("CONFLICT", "Installment payment exceeds the unallocated outstanding balance.", {
              conflict_reason: "INSTALLMENT_OVERPAYMENT",
            });
          }

          let linkId: string;
          if (existingLink) {
            linkId = existingLink.id;
            await tx.query(
              `UPDATE public.installment_m28_links
               SET amount_minor = $3::bigint, status = 'processing', last_error_code = NULL,
                   m28_document_table = NULL, m28_document_id = NULL, updated_at_utc = now()
               WHERE accounting_entity_id = $1 AND id = $2`,
              [aeId, linkId, amount.toString()]
            );
          } else {
            linkId = randomUUID();
            await tx.query(
              `INSERT INTO public.installment_m28_links (
                 id, accounting_entity_id, schedule_id, idempotency_key, amount_minor, status
               ) VALUES ($1,$2,$3,$4,$5::bigint,'processing')`,
              [linkId, aeId, scheduleId, idempotencyKey, amount.toString()]
            );
          }

          const body = {
            ok: true as const,
            command_id: commandId,
            resource_id: linkId,
            data: {
              link_id: linkId,
              schedule_id: scheduleId,
              source_table: schedule.source_table,
              source_id: schedule.source_id,
              party_link_id: source.party_link_id,
              currency_code: schedule.currency_code,
              amount_paid_minor: amount.toString(),
              status: "processing",
            },
            meta,
          };
          await appendE3Audit(tx, {
            aeId,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "installment_m28.prepare",
            entityTable: "installment_m28_links",
            entityId: linkId,
            documentNumber: `INSTALLMENT-${scheduleId.slice(0, 8)}`,
            summary: `Prepared ${amount.toString()} ${schedule.currency_code} M28 settlement link for ${schedule.source_table}`,
            requestId: meta.request_id,
          });
          return { statusCode: 201, body };
        });
      } catch (err) {
        mapE3PgError(err);
      }
    },

    async attachInstallmentM28Document({ ctx, linkId, documentTable, documentId }) {
      const aeId = ctx.entity.accounting_entity_id;
      await withTenantAppTransaction(runner, aeId, async (tx) => {
        // 0025 CHECK constraint requires status IN ('awaiting_approval', 'allocated') whenever m28_document_table/id are non-null.
        const res = await tx.query<{ id: string }>(
          `UPDATE public.installment_m28_links
           SET m28_document_table = $3, m28_document_id = $4,
               status = 'awaiting_approval', updated_at_utc = now()
           WHERE accounting_entity_id = $1 AND id = $2
             AND status IN ('processing', 'awaiting_approval')
             AND (m28_document_id IS NULL OR m28_document_id = $4)
           RETURNING id`,
          [aeId, linkId, documentTable, documentId]
        );
        if (!res.rows[0]) throw new MizanApiError("CONFLICT", "Installment M28 link could not be attached to the generated document.");
      });
    },

    async failInstallmentM28Link({ ctx, linkId, errorCode }) {
      const aeId = ctx.entity.accounting_entity_id;
      const safeCode = errorCode.replace(/[^A-Z0-9_]/g, "_").slice(0, 64) || "M28_SETTLEMENT_FAILED";
      await withTenantAppTransaction(runner, aeId, async (tx) => {
        await tx.query(
          `UPDATE public.installment_m28_links
           SET status = 'failed', last_error_code = $3, updated_at_utc = now()
           WHERE accounting_entity_id = $1 AND id = $2 AND status <> 'allocated'`,
          [aeId, linkId, safeCode]
        );
      });
    },

    async finalizeInstallmentM28Idempotency({ ctx, linkId, idempotencyKey, requestHash, responseBody }) {
      const aeId = ctx.entity.accounting_entity_id;
      await withTenantAppTransaction(runner, aeId, async (tx) => {
        await saveE3Idem(tx, aeId, idempotencyKey, requestHash, linkId, ctx.actor.user_id, responseBody);
      });
    },

    // M14 — Purchase Orders
    // -------------------------------------------------------------------------
    async listPurchaseOrders({ ctx }) {
      const aeId = ctx.entity.accounting_entity_id;
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const res = await tx.query<Record<string, unknown>>(
          `SELECT id, accounting_entity_id, document_number, party_link_id,
                  order_date::text AS order_date, currency_code,
                  grand_total_minor::text AS grand_total_minor, status, created_by_user_id, created_at_utc
           FROM public.purchase_orders WHERE accounting_entity_id = $1 ORDER BY created_at_utc DESC`,
          [aeId]
        );
        const linesRes = await tx.query<Record<string, unknown>>(
          `SELECT id, purchase_order_id, line_no, line_kind, description, item_id, warehouse_id, uom_id,
                  unit_scale, currency_code, qty_ordered_scaled::text AS qty_ordered_scaled,
                  qty_received_scaled::text AS qty_received_scaled,
                  qty_invoiced_scaled::text AS qty_invoiced_scaled,
                  unit_cost_minor::text AS unit_cost_minor, line_total_minor::text AS line_total_minor,
                  posting_account_id
           FROM public.purchase_order_lines
           WHERE accounting_entity_id = $1
           ORDER BY line_no ASC`,
          [aeId]
        );
        const linesByPo = new Map<string, Record<string, unknown>[]>();
        for (const l of linesRes.rows) {
          const poId = String(l["purchase_order_id"]);
          const arr = linesByPo.get(poId) ?? [];
          arr.push(l);
          linesByPo.set(poId, arr);
        }
        return res.rows.map((r) => ({
          ...r,
          created_at_utc: normalizeIsoTs(r["created_at_utc"]),
          lines: linesByPo.get(String(r["id"])) ?? [],
        }));
      });
    },

    async createPurchaseOrder({ ctx, commandId, idempotencyKey, requestHash, payload, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupE3Idem(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          await assertPartyInAe(tx, aeId, payload.party_link_id);
          await assertCurrencyInAe(tx, aeId, payload.currency_code);
          const baseCurrency = await getBaseCurrencyInTx(tx, aeId);
          const postingMaps = await loadPostingMaps(tx, aeId);
          const resolvedLines: Array<{
            id: string;
            lineNo: number;
            lineKind: string;
            description: string;
            itemId: string | null;
            warehouseId: string | null;
            uomId: string;
            unitScale: number;
            qtyOrdered: bigint;
            unitCost: bigint;
            lineTotal: bigint;
            postingAccountId: string | null;
          }> = [];
          let computedTotal = 0n;

          for (let i = 0; i < payload.lines.length; i++) {
            const line = payload.lines[i]!;
            const uomRes = await tx.query<{ unit_scale: number }>(
              `SELECT unit_scale FROM public.units_of_measure
               WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
              [aeId, line.uom_id]
            );
            const uom = uomRes.rows[0];
            if (!uom) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", `UOM ${line.uom_id} not found in entity.`);
            const unitScale = Number(uom.unit_scale);

            const itemId: string | null = line.item_id ?? null;
            let warehouseId: string | null = line.warehouse_id ?? null;
            if (line.line_kind === "stock") {
              const itemRes = await tx.query<{ id: string; item_type: string; uom_id: string }>(
                `SELECT id, item_type, uom_id FROM public.items
                 WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
                [aeId, itemId]
              );
              const item = itemRes.rows[0];
              if (!item || item.item_type !== "stock") {
                throw new MizanApiError("VALIDATION_FAILED", "Stock PO lines require an active stock item in the same accounting entity.");
              }
              if (item.uom_id !== line.uom_id) {
                throw new MizanApiError("VALIDATION_FAILED", "Stock PO line UOM must match the item's configured UOM.");
              }
              const warehouse = await tx.query<{ status: string }>(
                `SELECT status FROM public.warehouses
                 WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
                [aeId, warehouseId]
              );
              if (warehouse.rows[0]?.status !== "active") {
                throw new MizanApiError("VALIDATION_FAILED", "Stock PO lines require an active warehouse in the same accounting entity.");
              }
            } else {
              warehouseId = null;
              if (itemId) {
                const itemRes = await tx.query<{ item_type: string }>(
                  `SELECT item_type FROM public.items
                   WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
                  [aeId, itemId]
                );
                if (!itemRes.rows[0] || itemRes.rows[0].item_type === "stock") {
                  throw new MizanApiError("VALIDATION_FAILED", "Non-stock PO lines cannot reference a stock item.");
                }
              }
            }

            let postingAccountId: string | null = null;
            if (line.line_kind !== "stock") {
              const mappingKey = line.line_kind === "asset" ? "fixed_asset_control" : "purchase_expense";
              postingAccountId = line.posting_account_id ?? postingMaps.get(mappingKey) ?? null;
              if (!postingAccountId) {
                throw new MizanApiError("CONFLICT", `Posting map '${mappingKey}' or an explicit configured line account is required for ${line.line_kind} PO lines.`, {
                  conflict_reason: "POSTING_MAP_MISSING",
                });
              }
              await resolveAccountChecked(tx, aeId, postingAccountId, baseCurrency.code, mappingKey);
            }

            const qtyOrdered = parseBigIntMinorString(line.qty_ordered_scaled, `lines[${i}].qty_ordered_scaled`);
            const unitCost = parseBigIntMinorString(line.unit_cost_minor, `lines[${i}].unit_cost_minor`);
            const lineTotal = divideRoundHalfAwayFromZero(qtyOrdered * unitCost, 10n ** BigInt(unitScale));
            computedTotal = safeAdd(computedTotal, lineTotal);
            resolvedLines.push({
              id: randomUUID(),
              lineNo: i + 1,
              lineKind: line.line_kind,
              description: line.description,
              itemId,
              warehouseId,
              uomId: line.uom_id,
              unitScale,
              qtyOrdered,
              unitCost,
              lineTotal,
              postingAccountId,
            });
          }

          const suppliedTotal = parseBigIntMinorString(payload.grand_total_minor, "grand_total_minor");
          if (suppliedTotal !== computedTotal) {
            throw new MizanApiError("VALIDATION_FAILED", "Purchase order total does not match server-computed line snapshots.");
          }

          const id = randomUUID();
          const docNum = payload.document_number ?? `PO-${shortDocSuffix()}`;
          const res = await tx.query<Record<string, unknown>>(
            `INSERT INTO public.purchase_orders (
               id, accounting_entity_id, document_number, party_link_id,
               order_date, currency_code, grand_total_minor, status, created_by_user_id
             ) VALUES ($1,$2,$3,$4,$5::date,$6,$7::bigint,'draft',$8)
             RETURNING id, accounting_entity_id, document_number, party_link_id,
                       order_date::text AS order_date, currency_code,
                       grand_total_minor::text AS grand_total_minor, status, created_by_user_id, created_at_utc`,
            [id, aeId, docNum, payload.party_link_id, payload.order_date, payload.currency_code, computedTotal.toString(), ctx.actor.user_id]
          );

          const insertedLines: Record<string, unknown>[] = [];
          for (const line of resolvedLines) {
            const lineRes = await tx.query<Record<string, unknown>>(
              `INSERT INTO public.purchase_order_lines (
                 id, accounting_entity_id, purchase_order_id, line_no, line_kind, description,
                 item_id, warehouse_id, uom_id, unit_scale, currency_code, qty_ordered_scaled,
                 unit_cost_minor, line_total_minor, posting_account_id, created_by_user_id
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::bigint,$13::bigint,$14::bigint,$15,$16)
               RETURNING id, line_no, line_kind, description, item_id, warehouse_id, uom_id,
                         unit_scale, currency_code, qty_ordered_scaled::text AS qty_ordered_scaled,
                         qty_received_scaled::text AS qty_received_scaled,
                         qty_invoiced_scaled::text AS qty_invoiced_scaled,
                         unit_cost_minor::text AS unit_cost_minor, line_total_minor::text AS line_total_minor,
                         posting_account_id`,
              [
                line.id, aeId, id, line.lineNo, line.lineKind, line.description, line.itemId,
                line.warehouseId, line.uomId, line.unitScale, payload.currency_code,
                line.qtyOrdered.toString(), line.unitCost.toString(), line.lineTotal.toString(),
                line.postingAccountId, ctx.actor.user_id,
              ]
            );
            insertedLines.push(lineRes.rows[0]!);
          }

          await appendE3Audit(tx, {
            aeId,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "purchase_order.create",
            entityTable: "purchase_orders",
            entityId: id,
            documentNumber: docNum,
            summary: `Created purchase order ${docNum} with ${insertedLines.length} lines (${computedTotal.toString()} ${payload.currency_code}); no stock or GL effect`,
            requestId: meta.request_id,
          });
          const row = {
            ...res.rows[0]!,
            created_at_utc: normalizeIsoTs(res.rows[0]!["created_at_utc"]),
            lines: insertedLines,
          };
          const body = { ok: true as const, command_id: commandId, resource_id: id, data: row, meta };
          await saveE3Idem(tx, aeId, idempotencyKey, requestHash, id, ctx.actor.user_id, body);
          return { statusCode: 201, body };
        });
      } catch (err) {
        mapE3PgError(err);
      }
    },

    async transitionPurchaseOrder({ ctx, commandId, idempotencyKey, requestHash, purchaseOrderId, payload, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupE3Idem(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const cur = await tx.query<{ status: string; document_number: string }>(
            `SELECT status, document_number FROM public.purchase_orders WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, purchaseOrderId]
          );
          const po = cur["rows"][0];
          if (!po) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Purchase order not found.");

          if (payload.target_status === "received") {
            throw new MizanApiError(
              "CONFLICT",
              "A purchase order cannot be marked received without a linked and accepted goods receipt.",
              { conflict_reason: "GOODS_RECEIPT_REQUIRED" }
            );
          }

          const validTransitions: Record<string, readonly string[]> = {
            draft: ["approved", "cancelled"],
            approved: ["open", "cancelled"],
            open: ["cancelled"],
          };
          if (!(validTransitions[po.status] ?? []).includes(payload.target_status)) {
            throw new MizanApiError("CONFLICT", `Cannot transition purchase order from '${po.status}' to '${payload.target_status}'.`);
          }

          const upd = await tx.query<Record<string, unknown>>(
            `UPDATE public.purchase_orders SET status = $3 WHERE accounting_entity_id = $1 AND id = $2
             RETURNING id, accounting_entity_id, document_number, party_link_id,
                       order_date::text AS order_date, currency_code,
                       grand_total_minor::text AS grand_total_minor, status, created_by_user_id, created_at_utc`,
            [aeId, purchaseOrderId, payload.target_status]
          );
          await appendE3Audit(tx, {
            aeId,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: `purchase_order.${payload.target_status}`,
            entityTable: "purchase_orders",
            entityId: purchaseOrderId,
            documentNumber: po.document_number,
            summary: `Transitioned purchase order ${po.document_number} to ${payload.target_status}`,
            requestId: meta.request_id,
          });
          const row = { ...upd.rows[0]!, created_at_utc: normalizeIsoTs(upd.rows[0]!["created_at_utc"]) };
          const body = { ok: true as const, command_id: commandId, resource_id: purchaseOrderId, data: row, meta };
          await saveE3Idem(tx, aeId, idempotencyKey, requestHash, purchaseOrderId, ctx.actor.user_id, body);
          return { statusCode: 200, body };
        });
      } catch (err) {
        mapE3PgError(err);
      }
    },

    // M56 — Encrypted Backup Jobs & Non-Destructive Restore Verification
    // -------------------------------------------------------------------------
    async listBackupJobs({ ctx }) {
      const aeId = ctx.entity.accounting_entity_id;
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const res = await tx.query<Record<string, unknown>>(
          `SELECT id, accounting_entity_id, job_type, format_version,
                  COALESCE(checksum_sha256, sha256_hex) AS checksum_sha256,
                  encryption_alg, row_counts_json AS row_counts,
                  ledger_fingerprint_json AS ledger_fingerprint,
                  verification_status, verified_at_utc, verified_by_user_id,
                  verification_error_code, status, requested_by_user_id, created_at_utc
           FROM public.backup_jobs
           WHERE accounting_entity_id = $1
           ORDER BY created_at_utc DESC, id DESC`,
          [aeId]
        );
        return res.rows.map((r) => ({
          ...r,
          created_at_utc: normalizeIsoTs(r["created_at_utc"]),
          verified_at_utc: r["verified_at_utc"] ? normalizeIsoTs(r["verified_at_utc"]) : null,
        }));
      });
    },

    async getBackupJob({ ctx, jobId }) {
      const aeId = ctx.entity.accounting_entity_id;
      return withTenantAppTransaction(runner, aeId, async (tx) => {
        const res = await tx.query<Record<string, unknown>>(
          `SELECT id, accounting_entity_id, job_type, format_version,
                  COALESCE(checksum_sha256, sha256_hex) AS checksum_sha256,
                  encryption_alg, row_counts_json AS row_counts,
                  ledger_fingerprint_json AS ledger_fingerprint,
                  verification_status, verified_at_utc, verified_by_user_id,
                  verification_error_code, status, requested_by_user_id, created_at_utc
           FROM public.backup_jobs
           WHERE accounting_entity_id = $1 AND id = $2
           LIMIT 1`,
          [aeId, jobId]
        );
        const r = res.rows[0];
        if (!r) return null;
        return {
          ...r,
          created_at_utc: normalizeIsoTs(r["created_at_utc"]),
          verified_at_utc: r["verified_at_utc"] ? normalizeIsoTs(r["verified_at_utc"]) : null,
        };
      });
    },

    async createBackupJob({ ctx, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupE3Idem(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          // Entity tables come from the catalog so later tables cannot be silently omitted.
          const entityTables = (await tx.query<{ table_name: string }>(
            `SELECT c.relname AS table_name
               FROM pg_catalog.pg_class c
               JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
               JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid
              WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT c.relispartition
                AND a.attname = 'accounting_entity_id' AND NOT a.attisdropped
              ORDER BY c.relname ASC`
          )).rows.map((r) => r.table_name).filter((name) => !M56_BACKUP_EXCLUDED_TABLES.has(name));

          const tables: Record<string, readonly Record<string, unknown>[]> = {};
          for (const name of entityTables) {
            if (!/^[a-z_][a-z0-9_]*$/.test(name)) {
              throw new MizanApiError("CONFLICT", `Unsupported table name in backup catalog: ${name}`);
            }
            tables[name] = (await tx.query<Record<string, unknown>>(
              `SELECT * FROM public.${name} WHERE accounting_entity_id = $1 ORDER BY ctid`,
              [aeId]
            )).rows;
          }
          // Entity header and its legal entities carry no accounting_entity_id of their own.
          tables["accounting_entities"] = (await tx.query<Record<string, unknown>>(
            `SELECT * FROM public.accounting_entities WHERE id = $1`,
            [aeId]
          )).rows;
          tables["legal_entities"] = (await tx.query<Record<string, unknown>>(
            `SELECT le.* FROM public.legal_entities le
               JOIN public.accounting_entity_legal_entity_links l ON l.legal_entity_id = le.id
              WHERE l.accounting_entity_id = $1 ORDER BY le.id ASC`,
            [aeId]
          )).rows;
          // Customer/supplier names are workspace-level; export only those linked to this entity.
          tables["workspace_party_identities"] = (await tx.query<Record<string, unknown>>(
            `SELECT wp.* FROM public.workspace_party_identities wp
               JOIN public.accounting_entity_party_links pl ON pl.workspace_party_id = wp.id
              WHERE pl.accounting_entity_id = $1 ORDER BY wp.id ASC`,
            [aeId]
          )).rows;
          const journal_entries = tables["journal_entries"] ?? [];
          const postings = tables["postings"] ?? [];

          const rowCounts: Record<string, number> = {};
          for (const [tbl, rows] of Object.entries(tables)) {
            rowCounts[tbl] = rows.length;
          }

          let totalDebit = 0n;
          let totalCredit = 0n;
          for (const jl of postings) {
            const amt = BigInt(String(jl["base_amount_minor"] ?? "0"));
            if (amt >= 0n) totalDebit = safeAdd(totalDebit, amt);
            else totalCredit = safeAdd(totalCredit, -amt);
          }
          const balanced = totalDebit === totalCredit;
          if (!balanced) {
            throw new MizanApiError("CONFLICT", "Cannot export backup from an unbalanced accounting entity ledger.", {
              conflict_reason: "BACKUP_LEDGER_UNBALANCED",
            });
          }

          const ledgerFingerprint = {
            entry_count: journal_entries.length,
            line_count: postings.length,
            posting_count: postings.length,
            total_debit_base_minor: totalDebit.toString(),
            total_credit_base_minor: totalCredit.toString(),
            balanced,
          };

          const snapshotPayload = {
            format_version: "mizanbak-v3" as const,
            accounting_entity_id: aeId,
            exported_at_utc: nowUtcIso,
            notes: payload.notes ?? null,
            row_counts: rowCounts,
            ledger_fingerprint: ledgerFingerprint,
            tables,
          };
          const encrypted = encryptM56Snapshot(aeId, JSON.stringify(snapshotPayload));

          const jobId = randomUUID();
          const insertRes = await tx.query<Record<string, unknown>>(
            `INSERT INTO public.backup_jobs (
               id, accounting_entity_id, job_type, format_version, sha256_hex, checksum_sha256,
               status, requested_by_user_id, idempotency_key, encryption_alg,
               iv_b64, auth_tag_b64, ciphertext_b64, row_counts_json, ledger_fingerprint_json,
               verification_status, created_at_utc
             ) VALUES ($1,$2,'export','mizanbak-v3',$3,$3,'completed',$4,$5,'aes-256-gcm',$6,$7,$8,$9::jsonb,$10::jsonb,'unverified',$11)
             RETURNING id, accounting_entity_id, job_type, format_version,
                       COALESCE(checksum_sha256, sha256_hex) AS checksum_sha256,
                       encryption_alg, row_counts_json AS row_counts,
                       ledger_fingerprint_json AS ledger_fingerprint,
                       verification_status, verified_at_utc, verified_by_user_id,
                       verification_error_code, status, requested_by_user_id, created_at_utc`,
            [
              jobId,
              aeId,
              encrypted.checksumSha256,
              ctx.actor.user_id,
              idempotencyKey,
              encrypted.ivB64,
              encrypted.authTagB64,
              encrypted.ciphertextB64,
              JSON.stringify(rowCounts),
              JSON.stringify(ledgerFingerprint),
              nowUtcIso,
            ]
          );

          await appendE3Audit(tx, {
            aeId,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "export.backup.export",
            entityTable: "backup_jobs",
            entityId: jobId,
            documentNumber: `BAK-${jobId.slice(0, 8).toUpperCase()}`,
            summary: `Created AES-256-GCM encrypted entity backup ${jobId} (sha256=${encrypted.checksumSha256.slice(0, 12)})`,
            requestId: meta.request_id,
          });

          const row = {
            ...insertRes.rows[0]!,
            created_at_utc: normalizeIsoTs(insertRes.rows[0]!["created_at_utc"]),
            verified_at_utc: null,
          };
          const body = { ok: true as const, command_id: commandId, resource_id: jobId, data: row, meta };
          await saveE3Idem(tx, aeId, idempotencyKey, requestHash, jobId, ctx.actor.user_id, body);
          return { statusCode: 201, body };
        });
      } catch (err) {
        mapE3PgError(err);
      }
    },

    async verifyBackupRestore({ ctx, jobId, commandId, idempotencyKey, requestHash, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupE3Idem(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const jobRes = await tx.query<{
            id: string;
            accounting_entity_id: string;
            format_version: string;
            sha256_hex: string | null;
            checksum_sha256: string | null;
            encryption_alg: string;
            iv_b64: string | null;
            auth_tag_b64: string | null;
            ciphertext_b64: string | null;
            row_counts_json: Record<string, number> | null;
            ledger_fingerprint_json: Record<string, unknown> | null;
          }>(
            `SELECT id, accounting_entity_id, format_version, sha256_hex, checksum_sha256,
                    encryption_alg, iv_b64, auth_tag_b64, ciphertext_b64,
                    row_counts_json, ledger_fingerprint_json
             FROM public.backup_jobs
             WHERE accounting_entity_id = $1 AND id = $2
             FOR UPDATE`,
            [aeId, jobId]
          );
          const job = jobRes.rows[0];
          if (!job) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Backup job not found.");
          }
          if (job.encryption_alg !== "aes-256-gcm" || !job.iv_b64 || !job.auth_tag_b64 || !job.ciphertext_b64) {
            throw new MizanApiError("CONFLICT", "Backup job lacks valid AES-256-GCM encrypted payload.", {
              conflict_reason: "BACKUP_PAYLOAD_MISSING",
            });
          }

          const decrypted = decryptM56Snapshot(aeId, job.iv_b64, job.auth_tag_b64, job.ciphertext_b64);
          const expectedChecksum = job.checksum_sha256 ?? job.sha256_hex;
          if (!expectedChecksum || decrypted.checksumSha256 !== expectedChecksum) {
            throw new MizanApiError("CONFLICT", "Decrypted backup SHA-256 checksum does not match stored digest.", {
              conflict_reason: "BACKUP_CHECKSUM_MISMATCH",
            });
          }

          let parsed: {
            format_version?: string;
            accounting_entity_id?: string;
            row_counts?: Record<string, number>;
            ledger_fingerprint?: {
              total_debit_base_minor?: string;
              total_credit_base_minor?: string;
              balanced?: boolean;
            };
            tables?: Record<string, unknown[]>;
          };
          try {
            parsed = JSON.parse(decrypted.plaintextUtf8) as typeof parsed;
          } catch {
            throw new MizanApiError("VALIDATION_FAILED", "Decrypted backup payload is not valid JSON.", {
              conflict_reason: "BACKUP_JSON_INVALID",
            });
          }

          if (parsed.accounting_entity_id !== aeId) {
            throw new MizanApiError("CONFLICT", "Backup snapshot belongs to a different accounting entity.", {
              conflict_reason: "BACKUP_ENTITY_MISMATCH",
            });
          }
          if (parsed.format_version !== "mizanbak-v3" || !parsed.tables || !parsed.row_counts) {
            throw new MizanApiError("VALIDATION_FAILED", "Backup snapshot structure or format_version is invalid.");
          }

          for (const [tbl, expectedCount] of Object.entries(parsed.row_counts)) {
            const actualRows = parsed.tables[tbl];
            if (!Array.isArray(actualRows) || actualRows.length !== expectedCount) {
              throw new MizanApiError("CONFLICT", `Backup table '${tbl}' row count mismatch during restore verification.`, {
                conflict_reason: "BACKUP_ROW_COUNT_MISMATCH",
              });
            }
          }

          const jlRows = (parsed.tables["postings"] ?? []) as Record<string, unknown>[];
          let verifyDebit = 0n;
          let verifyCredit = 0n;
          for (const jl of jlRows) {
            const amt = BigInt(String(jl["base_amount_minor"] ?? "0"));
            if (amt >= 0n) verifyDebit = safeAdd(verifyDebit, amt);
            else verifyCredit = safeAdd(verifyCredit, -amt);
          }
          if (
            verifyDebit !== verifyCredit ||
            parsed.ledger_fingerprint?.total_debit_base_minor !== verifyDebit.toString() ||
            parsed.ledger_fingerprint?.total_credit_base_minor !== verifyCredit.toString()
          ) {
            throw new MizanApiError("CONFLICT", "Backup ledger fingerprint is unbalanced or tampered.", {
              conflict_reason: "BACKUP_LEDGER_UNBALANCED",
            });
          }

          const updRes = await tx.query<Record<string, unknown>>(
            `UPDATE public.backup_jobs
             SET verification_status = 'verified',
                 verified_at_utc = $3,
                 verified_by_user_id = $4,
                 verification_error_code = NULL
             WHERE accounting_entity_id = $1 AND id = $2
             RETURNING id, accounting_entity_id, job_type, format_version,
                       COALESCE(checksum_sha256, sha256_hex) AS checksum_sha256,
                       encryption_alg, row_counts_json AS row_counts,
                       ledger_fingerprint_json AS ledger_fingerprint,
                       verification_status, verified_at_utc, verified_by_user_id,
                       verification_error_code, status, requested_by_user_id, created_at_utc`,
            [aeId, jobId, nowUtcIso, ctx.actor.user_id]
          );

          await appendE3Audit(tx, {
            aeId,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "export.backup.restore",
            entityTable: "backup_jobs",
            entityId: jobId,
            documentNumber: `BAK-${jobId.slice(0, 8).toUpperCase()}`,
            summary: `Non-destructively verified restore integrity for backup ${jobId} (debit=credit=${verifyDebit.toString()})`,
            requestId: meta.request_id,
          });

          const row = {
            ...updRes.rows[0]!,
            created_at_utc: normalizeIsoTs(updRes.rows[0]!["created_at_utc"]),
            verified_at_utc: updRes.rows[0]!["verified_at_utc"] ? normalizeIsoTs(updRes.rows[0]!["verified_at_utc"]) : nowUtcIso,
            non_destructive: true,
          };
          const body = { ok: true as const, command_id: commandId, resource_id: jobId, data: row, meta };
          await saveE3Idem(tx, aeId, idempotencyKey, requestHash, jobId, ctx.actor.user_id, body);
          return { statusCode: 200, body };
        });
      } catch (err) {
        mapE3PgError(err);
      }
    },
  };
}
