import { randomUUID } from "node:crypto";
import {
  normalizeExchangeRate,
  parseBigIntMinorString,
  safeAdd,
  safeSubtract,
  validateDoubleEntryPostings,
  type ValidatedPostingLine,
} from "../accounting/money-engine.js";
import { REQUEST_HASH_VERSION } from "../contracts/canonical-hash.js";
import { MizanApiError } from "../contracts/error-catalog.js";
import {
  buildDeterministicRentalSchedule,
  type CustomInstallmentScheduleItem,
} from "../contracts/rental-leases-schemas.js";
import type { TrustedRequestContext } from "../security/trusted-context.js";
import { enforceBudgetGuardInTx, type BudgetGuardPostingLine } from "./budget-guard.js";
import {
  allocateSeq,
  appendAudit,
  assertOpenFiscalPeriodInTx,
  buildConversionSafeBaseAmount,
  divideRoundHalfAway,
  getBaseCurrencyInTx,
  getCurrencyScaleInTx,
  loadPostingMaps,
  lookupIdempotencyInTx,
  mapP2pPgError,
  normalizeDate,
  normalizeIsoTs,
  pow10BigInt,
  resolveAccountChecked,
  saveIdempotencyInTx,
  type PgTxClient,
} from "./pg-p2p-helpers.js";
import { withTenantAppTransaction, type PgSessionRunner } from "./pg-repository.js";
import { formatDocumentNumber } from "./persistence-port.js";
import type { MizanRentalLeasesPersistencePort } from "./rental-leases-port.js";

interface RentalJournalLine extends ValidatedPostingLine {
  readonly memo: string;
  readonly costCenterId: string | null;
}

interface RentalContractRow {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly rental_asset_id: string;
  readonly party_link_id: string;
  readonly contract_number: string;
  readonly lease_type: "operating" | "lease_to_own";
  readonly billing_frequency: "monthly" | "quarterly" | "semiannual" | "annual" | "custom";
  readonly start_date: unknown;
  readonly end_date: unknown;
  readonly first_due_date: unknown;
  readonly installment_count: number | null;
  readonly currency_code: string;
  readonly exchange_rate: string | null;
  readonly periodic_rent_minor: string;
  readonly security_deposit_minor: string;
  readonly down_payment_minor: string;
  readonly balloon_payment_minor: string;
  readonly guarantor_name: string | null;
  readonly guarantor_phone: string | null;
  readonly cost_center_id: string | null;
  readonly rental_receivable_account_id: string | null;
  readonly rental_revenue_account_id: string | null;
  readonly security_deposit_liability_account_id: string | null;
  readonly deposit_forfeiture_income_account_id: string | null;
  readonly custom_schedule_json: unknown;
  readonly notes: string | null;
  readonly status: "draft" | "active" | "closed" | "terminated";
  readonly created_by_user_id: string;
  readonly created_at_utc: unknown;
  readonly activated_by_user_id: string | null;
  readonly activated_at_utc: unknown;
  readonly closed_by_user_id: string | null;
  readonly closed_at_utc: unknown;
  readonly terminated_by_user_id: string | null;
  readonly terminated_at_utc: unknown;
  readonly termination_reason: string | null;
  readonly updated_at_utc: unknown;
}

function asMinor(value: unknown, label: string): bigint {
  return parseBigIntMinorString(String(value), label);
}

function conflict(message: string, reason: string): MizanApiError {
  return new MizanApiError("CONFLICT", message, { conflict_reason: reason });
}

function formatImpliedRate(
  baseMinor: bigint,
  txnMinor: bigint,
  txnScale: number,
  baseScale: number
): string {
  const num = baseMinor * 1_000_000n * pow10BigInt(txnScale);
  const den = txnMinor * pow10BigInt(baseScale);
  const scaled = divideRoundHalfAway(num, den);
  const positive = scaled > 0n ? scaled : 1n;
  const whole = (positive / 1_000_000n).toString();
  const frac = (positive % 1_000_000n).toString().padStart(6, "0");
  return `${whole}.${frac}`;
}

async function verifyCurrencyInTx(tx: PgTxClient, aeId: string, code: string): Promise<number> {
  return getCurrencyScaleInTx(tx, aeId, code);
}

async function verifyCostCenterInTx(
  tx: PgTxClient,
  aeId: string,
  costCenterId: string | null | undefined
): Promise<void> {
  if (!costCenterId) return;
  const r = await tx.query<{ is_active: boolean }>(
    `SELECT is_active FROM public.cost_centers WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
    [aeId, costCenterId]
  );
  if (!r.rows[0]) {
    throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Cost center was not found in this accounting entity.");
  }
  if (!r.rows[0].is_active) {
    throw conflict("Inactive cost centers cannot be linked to rental records.", "COST_CENTER_INACTIVE");
  }
}

async function verifyFixedAssetInTx(
  tx: PgTxClient,
  aeId: string,
  fixedAssetId: string | null | undefined
): Promise<void> {
  if (!fixedAssetId) return;
  const r = await tx.query<{ id: string }>(
    `SELECT id FROM public.fixed_assets WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
    [aeId, fixedAssetId]
  );
  if (!r.rows[0]) {
    throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Fixed asset was not found in this accounting entity.");
  }
}

async function verifyTenantPartyLinkInTx(tx: PgTxClient, aeId: string, partyLinkId: string): Promise<void> {
  const r = await tx.query<{ party_kind: string; is_active: boolean }>(
    `SELECT party_kind, is_active
     FROM public.accounting_entity_party_links
     WHERE accounting_entity_id = $1 AND id = $2
     LIMIT 1`,
    [aeId, partyLinkId]
  );
  const row = r.rows[0];
  if (!row) {
    throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Tenant party link was not found in this accounting entity.");
  }
  if (!row.is_active) {
    throw conflict("Inactive party link cannot be assigned to a rental contract.", "PARTY_INACTIVE");
  }
  if (row.party_kind !== "customer" && row.party_kind !== "both") {
    throw new MizanApiError("VALIDATION_FAILED", "Rental contract tenant must have party_kind 'customer' or 'both'.");
  }
}

async function verifyRentalContractAccountsInTx(
  tx: PgTxClient,
  aeId: string,
  baseCode: string,
  accounts: {
    readonly receivable: string;
    readonly revenue: string;
    readonly depositLiability: string;
    readonly forfeitureIncome: string | null;
  }
): Promise<void> {
  const maps = await loadPostingMaps(tx, aeId);
  const arControl = maps.get("ar_control");
  const apControl = maps.get("ap_control");
  if (arControl && accounts.receivable === arControl) {
    throw new MizanApiError(
      "VALIDATION_FAILED",
      "rental_receivable_account_id must be a dedicated rental receivable account and cannot equal ar_control."
    );
  }
  if (apControl && accounts.depositLiability === apControl) {
    throw new MizanApiError(
      "VALIDATION_FAILED",
      "security_deposit_liability_account_id must be a dedicated refundable deposit liability account and cannot equal ap_control."
    );
  }

  const uniqueIds = Array.from(
    new Set(
      [
        accounts.receivable,
        accounts.revenue,
        accounts.depositLiability,
        ...(accounts.forfeitureIncome ? [accounts.forfeitureIncome] : []),
      ]
    )
  );
  if (
    accounts.receivable === accounts.revenue ||
    accounts.receivable === accounts.depositLiability ||
    accounts.revenue === accounts.depositLiability
  ) {
    throw new MizanApiError(
      "VALIDATION_FAILED",
      "Rental receivable, rental revenue, and security deposit liability accounts must be distinct."
    );
  }

  const r = await tx.query<{
    id: string;
    code: string;
    account_class: string;
    normal_side: string;
    currency_code: string;
    is_active: boolean;
    is_postable: boolean;
    is_fx_position: boolean;
  }>(
    `SELECT id, code, account_class, normal_side, currency_code, is_active, is_postable, is_fx_position
     FROM public.ledger_accounts
     WHERE accounting_entity_id = $1 AND id = ANY($2::uuid[])`,
    [aeId, uniqueIds]
  );
  if (r.rows.length !== uniqueIds.length) {
    throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "One or more rental GL accounts are outside this accounting entity.");
  }

  const byId = new Map(r.rows.map((row) => [row.id, row]));
  const check = (
    id: string,
    label: string,
    expectedClass: string,
    expectedSide: string
  ) => {
    const acc = byId.get(id);
    if (!acc || !acc.is_active || !acc.is_postable || acc.is_fx_position) {
      throw new MizanApiError("VALIDATION_FAILED", `${label} (${id}) must be active, postable, and non-FX-position.`);
    }
    if (acc.currency_code !== baseCode) {
      throw new MizanApiError(
        "VALIDATION_FAILED",
        `${label} (${acc.code}) must use entity base currency '${baseCode}'.`
      );
    }
    if (acc.account_class !== expectedClass || acc.normal_side !== expectedSide) {
      throw new MizanApiError(
        "VALIDATION_FAILED",
        `${label} (${acc.code}) must be ${expectedClass}/${expectedSide}, got ${acc.account_class}/${acc.normal_side}.`
      );
    }
  };

  check(accounts.receivable, "rental_receivable_account_id", "asset", "debit");
  check(accounts.revenue, "rental_revenue_account_id", "revenue", "credit");
  check(accounts.depositLiability, "security_deposit_liability_account_id", "liability", "credit");
  if (accounts.forfeitureIncome) {
    check(accounts.forfeitureIncome, "deposit_forfeiture_income_account_id", "revenue", "credit");
  }
}

async function resolveTreasurySourceInTx(
  tx: PgTxClient,
  aeId: string,
  sourceType: "cash" | "bank",
  cashAccountId: string | null | undefined,
  bankAccountId: string | null | undefined,
  expectedCurrency: string
): Promise<{ readonly ledgerAccountId: string; readonly currencyCode: string }> {
  if (sourceType === "cash") {
    const r = await tx.query<{ ledger_account_id: string; currency_code: string; is_active: boolean }>(
      `SELECT ledger_account_id, currency_code, is_active
       FROM public.cash_accounts
       WHERE accounting_entity_id = $1 AND id = $2
       LIMIT 1`,
      [aeId, cashAccountId ?? null]
    );
    const row = r.rows[0];
    if (!row || !row.is_active) {
      throw new MizanApiError("VALIDATION_FAILED", "Cash account is missing or inactive in this entity.");
    }
    if (row.currency_code !== expectedCurrency) {
      throw new MizanApiError(
        "VALIDATION_FAILED",
        `Cash account currency '${row.currency_code}' must match contract currency '${expectedCurrency}'.`
      );
    }
    return { ledgerAccountId: row.ledger_account_id, currencyCode: row.currency_code };
  }

  const r = await tx.query<{ ledger_account_id: string; currency_code: string; is_active: boolean }>(
    `SELECT ledger_account_id, currency_code, is_active
     FROM public.bank_accounts
     WHERE accounting_entity_id = $1 AND id = $2
     LIMIT 1`,
    [aeId, bankAccountId ?? null]
  );
  const row = r.rows[0];
  if (!row || !row.is_active) {
    throw new MizanApiError("VALIDATION_FAILED", "Bank account is missing or inactive in this entity.");
  }
  if (row.currency_code !== expectedCurrency) {
    throw new MizanApiError(
      "VALIDATION_FAILED",
      `Bank account currency '${row.currency_code}' must match contract currency '${expectedCurrency}'.`
    );
  }
  return { ledgerAccountId: row.ledger_account_id, currencyCode: row.currency_code };
}

async function insertRentalJournalInTx(
  tx: PgTxClient,
  params: {
    readonly ctx: TrustedRequestContext;
    readonly periodId: string;
    readonly entryDate: string;
    readonly description: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly baseCode: string;
    readonly lines: readonly RentalJournalLine[];
    readonly nowUtcIso: string;
  }
): Promise<{ readonly id: string; readonly documentNumber: string }> {
  const validated: ValidatedPostingLine[] = params.lines.map((l) => ({
    accountId: l.accountId,
    currencyCode: l.currencyCode,
    amountMinor: l.amountMinor,
    exchangeRate: l.exchangeRate,
    baseAmountMinor: l.baseAmountMinor,
    isFxPosition: false,
  }));
  validateDoubleEntryPostings(params.baseCode, validated);

  const budgetLines: BudgetGuardPostingLine[] = params.lines.map((l) => ({
    accountId: l.accountId,
    baseAmountMinor: l.baseAmountMinor,
    costCenterId: l.costCenterId,
  }));
  await enforceBudgetGuardInTx(tx, {
    aeId: params.ctx.entity.accounting_entity_id,
    fiscalPeriodId: params.periodId,
    lines: budgetLines,
  });

  const aeId = params.ctx.entity.accounting_entity_id;
  const id = randomUUID();
  const seq = await allocateSeq(tx, aeId, params.ctx.entity.site_code, "JE");
  const entrySeq = await allocateSeq(tx, aeId, "GLOBAL", "JE_ENTRY_NUM");
  const documentNumber = formatDocumentNumber("JE", params.ctx.entity.site_code, seq);

  await tx.query(
    `INSERT INTO public.journal_entries (
       id, accounting_entity_id, site_id, document_number, entry_number, fiscal_period_id, entry_date,
       description, idempotency_key, request_hash, request_hash_version, reversal_of_id,
       entity_name_snapshot, legal_entity_id, legal_entity_name_snapshot, site_code_snapshot, site_name_snapshot,
       created_by_user_id, created_by_name, created_by_role, created_at_utc,
       updated_by_user_id, updated_by_name, updated_at_utc, approved_by_user_id, approved_by_name, approved_at_utc
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,NULL,
               $12,$13,$14,$15,$16,$17,$18,$19,$20,$17,$18,$20,$17,$18,$20)`,
    [
      id,
      aeId,
      params.ctx.entity.site_id,
      documentNumber,
      entrySeq.toString(),
      params.periodId,
      params.entryDate,
      params.description,
      params.idempotencyKey,
      params.requestHash,
      REQUEST_HASH_VERSION,
      params.ctx.entity.accounting_entity_name,
      params.ctx.entity.legal_entity_id,
      params.ctx.entity.legal_entity_name,
      params.ctx.entity.site_code,
      params.ctx.entity.site_name,
      params.ctx.actor.user_id,
      params.ctx.actor.display_name,
      params.ctx.actor.role_code,
      params.nowUtcIso,
    ]
  );

  for (let i = 0; i < params.lines.length; i++) {
    const l = params.lines[i]!;
    await tx.query(
      `INSERT INTO public.postings (
         accounting_entity_id, journal_entry_id, line_no, account_id, currency_code,
         amount_minor, exchange_rate, base_amount_minor, cost_center_id, memo
       ) VALUES ($1,$2,$3,$4,$5,$6::bigint,$7,$8::bigint,$9,$10)`,
      [
        aeId,
        id,
        i + 1,
        l.accountId,
        l.currencyCode,
        l.amountMinor.toString(),
        l.exchangeRate,
        l.baseAmountMinor.toString(),
        l.costCenterId,
        l.memo,
      ]
    );
  }

  return { id, documentNumber };
}

function handleRentalPgError(err: unknown): never {
  if (err instanceof MizanApiError) throw err;
  const e = err as { code?: string; message?: string; constraint?: string };
  if (e.constraint === "uq_rental_contracts_active_asset") {
    throw conflict(
      "This rental asset already has an active rental contract.",
      "ASSET_ALREADY_LEASED"
    );
  }
  if (e.constraint === "uq_rental_assets_ae_code" || e.constraint === "rental_assets_accounting_entity_id_asset_code_key") {
    throw conflict("Rental asset code already exists in this accounting entity.", "DUPLICATE_ASSET_CODE");
  }
  if (e.constraint === "uq_rental_contract_num" || e.constraint === "rental_contracts_accounting_entity_id_contract_number_key") {
    throw conflict("Rental contract number already exists in this accounting entity.", "DUPLICATE_CONTRACT_NUMBER");
  }
  if (e.message?.includes("BUDGET_EXCEEDED")) {
    throw conflict(e.message, "BUDGET_EXCEEDED");
  }
  if (e.code === "23505") {
    throw conflict("A record with the same unique key or idempotency key already exists.", "UNIQUE_VIOLATION");
  }
  if (e.code === "23503") {
    throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "A referenced record was not found in this accounting entity.");
  }
  if (e.code === "42501") {
    throw new MizanApiError("FORBIDDEN", "The database denied this rental operation.");
  }
  if (e.code === "40001" || e.code === "40P01") {
    throw conflict("Concurrent modification detected on rental record; retry safely.", "CONCURRENCY_CONFLICT");
  }
  mapP2pPgError(err);
}

function parseCustomScheduleJson(raw: unknown): CustomInstallmentScheduleItem[] | null {
  if (!raw || !Array.isArray(raw)) return null;
  return raw.map((item) => {
    const obj = item as Record<string, unknown>;
    return {
      due_date: String(obj["due_date"] ?? ""),
      amount_due_minor: String(obj["amount_due_minor"] ?? ""),
    };
  });
}

function mapContractSummaryRow(r: Record<string, unknown>): Record<string, unknown> {
  const depCollected = BigInt(String(r["deposit_collected_minor"] ?? "0"));
  const depRefunded = BigInt(String(r["deposit_refunded_minor"] ?? "0"));
  const depForfeited = BigInt(String(r["deposit_forfeited_minor"] ?? "0"));
  const depHeld = depCollected - depRefunded - depForfeited;
  return {
    ...r,
    start_date: normalizeDate(r["start_date"]),
    end_date: normalizeDate(r["end_date"]),
    first_due_date: r["first_due_date"] ? normalizeDate(r["first_due_date"]) : null,
    periodic_rent_minor: String(r["periodic_rent_minor"] ?? "0"),
    security_deposit_minor: String(r["security_deposit_minor"] ?? "0"),
    down_payment_minor: String(r["down_payment_minor"] ?? "0"),
    balloon_payment_minor: String(r["balloon_payment_minor"] ?? "0"),
    exchange_rate: r["exchange_rate"] ? String(r["exchange_rate"]) : null,
    deposit_collected_minor: depCollected.toString(),
    deposit_refunded_minor: depRefunded.toString(),
    deposit_forfeited_minor: depForfeited.toString(),
    deposit_held_minor: (depHeld > 0n ? depHeld : 0n).toString(),
    total_due_minor: String(r["total_due_minor"] ?? "0"),
    total_collected_minor: String(r["total_collected_minor"] ?? "0"),
    overdue_installments_count: Number(r["overdue_installments_count"] ?? 0),
    overdue_amount_minor: String(r["overdue_amount_minor"] ?? "0"),
    created_at_utc: normalizeIsoTs(r["created_at_utc"]),
    activated_at_utc: r["activated_at_utc"] ? normalizeIsoTs(r["activated_at_utc"]) : null,
    closed_at_utc: r["closed_at_utc"] ? normalizeIsoTs(r["closed_at_utc"]) : null,
    terminated_at_utc: r["terminated_at_utc"] ? normalizeIsoTs(r["terminated_at_utc"]) : null,
    updated_at_utc: r["updated_at_utc"] ? normalizeIsoTs(r["updated_at_utc"]) : null,
  };
}

export function createPgRentalLeasesPersistencePort(runner: PgSessionRunner): MizanRentalLeasesPersistencePort {
  return {
    async listRentalAssets({ ctx, status }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const r = await tx.query<Record<string, unknown>>(
            `SELECT ra.id, ra.asset_code, ra.name, ra.asset_category, ra.currency_code,
                    ra.standard_rate_minor::text, ra.status, ra.description, ra.location,
                    ra.cost_center_id, cc.code AS cost_center_code, ra.fixed_asset_id,
                    ra.updated_at_utc
             FROM public.rental_assets ra
             LEFT JOIN public.cost_centers cc
               ON cc.accounting_entity_id = ra.accounting_entity_id AND cc.id = ra.cost_center_id
             WHERE ra.accounting_entity_id = $1
               AND ($2::text IS NULL OR ra.status = $2)
             ORDER BY ra.asset_code ASC`,
            [aeId, status ?? null]
          );
          return r.rows.map((row) => ({
            ...row,
            standard_rate_minor: String(row["standard_rate_minor"]),
            updated_at_utc: normalizeIsoTs(row["updated_at_utc"]),
          }));
        }, ctx.actor.user_id);
      } catch (err) {
        handleRentalPgError(err);
      }
    },

    async getRentalAsset({ ctx, assetId }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const r = await tx.query<Record<string, unknown>>(
            `SELECT ra.id, ra.asset_code, ra.name, ra.asset_category, ra.currency_code,
                    ra.standard_rate_minor::text, ra.status, ra.description, ra.location,
                    ra.cost_center_id, cc.code AS cost_center_code, ra.fixed_asset_id,
                    ra.updated_at_utc
             FROM public.rental_assets ra
             LEFT JOIN public.cost_centers cc
               ON cc.accounting_entity_id = ra.accounting_entity_id AND cc.id = ra.cost_center_id
             WHERE ra.accounting_entity_id = $1 AND ra.id = $2
             LIMIT 1`,
            [aeId, assetId]
          );
          const row = r.rows[0];
          if (!row) return null;
          return {
            ...row,
            standard_rate_minor: String(row["standard_rate_minor"]),
            updated_at_utc: normalizeIsoTs(row["updated_at_utc"]),
          };
        }, ctx.actor.user_id);
      } catch (err) {
        handleRentalPgError(err);
      }
    },

    async getRentalAssetProfitability({ ctx, assetId }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const assetRes = await tx.query<Record<string, unknown>>(
            `SELECT ra.id, ra.asset_code, ra.name, ra.asset_category, ra.currency_code,
                    ra.standard_rate_minor::text, ra.status, ra.cost_center_id, ra.fixed_asset_id
             FROM public.rental_assets ra
             WHERE ra.accounting_entity_id = $1 AND ra.id = $2
             LIMIT 1`,
            [aeId, assetId]
          );
          const asset = assetRes.rows[0];
          if (!asset) return null;
          const base = await getBaseCurrencyInTx(tx, aeId);

          const summaryRes = await tx.query<Record<string, unknown>>(
            `SELECT
               COUNT(DISTINCT rc.id)::int AS total_contracts_count,
               COUNT(DISTINCT rc.id) FILTER (WHERE rc.status = 'active')::int AS active_contracts_count,
               COALESCE((
                 SELECT SUM(ri.amount_due_minor)
                 FROM public.rental_installments ri
                 JOIN public.rental_contracts c2
                   ON c2.accounting_entity_id = ri.accounting_entity_id AND c2.id = ri.rental_contract_id
                 WHERE ri.accounting_entity_id = $1 AND c2.rental_asset_id = $2 AND ri.journal_entry_id IS NOT NULL
               ), 0)::text AS accrued_installments_minor,
               COALESCE((
                 SELECT SUM(ric.amount_minor)
                 FROM public.rental_installment_collections ric
                 JOIN public.rental_contracts c2
                   ON c2.accounting_entity_id = ric.accounting_entity_id AND c2.id = ric.rental_contract_id
                 WHERE ric.accounting_entity_id = $1 AND c2.rental_asset_id = $2
               ), 0)::text AS collected_installments_minor,
               COALESCE((
                 SELECT SUM(ric.base_amount_minor)
                 FROM public.rental_installment_collections ric
                 JOIN public.rental_contracts c2
                   ON c2.accounting_entity_id = ric.accounting_entity_id AND c2.id = ric.rental_contract_id
                 WHERE ric.accounting_entity_id = $1 AND c2.rental_asset_id = $2
               ), 0)::text AS collected_installments_base_minor,
               COALESCE((
                 SELECT SUM(rdt.amount_minor)
                 FROM public.rental_deposit_transactions rdt
                 JOIN public.rental_contracts c2
                   ON c2.accounting_entity_id = rdt.accounting_entity_id AND c2.id = rdt.rental_contract_id
                 WHERE rdt.accounting_entity_id = $1 AND c2.rental_asset_id = $2 AND rdt.kind = 'collect'
               ), 0)::text AS deposit_collected_minor,
               COALESCE((
                 SELECT SUM(rdt.amount_minor)
                 FROM public.rental_deposit_transactions rdt
                 JOIN public.rental_contracts c2
                   ON c2.accounting_entity_id = rdt.accounting_entity_id AND c2.id = rdt.rental_contract_id
                 WHERE rdt.accounting_entity_id = $1 AND c2.rental_asset_id = $2 AND rdt.kind = 'refund'
               ), 0)::text AS deposit_refunded_minor,
               COALESCE((
                 SELECT SUM(rdt.amount_minor)
                 FROM public.rental_deposit_transactions rdt
                 JOIN public.rental_contracts c2
                   ON c2.accounting_entity_id = rdt.accounting_entity_id AND c2.id = rdt.rental_contract_id
                 WHERE rdt.accounting_entity_id = $1 AND c2.rental_asset_id = $2 AND rdt.kind = 'forfeit'
               ), 0)::text AS deposit_forfeited_minor,
               COALESCE((
                 SELECT SUM(rdt.base_amount_minor)
                 FROM public.rental_deposit_transactions rdt
                 JOIN public.rental_contracts c2
                   ON c2.accounting_entity_id = rdt.accounting_entity_id AND c2.id = rdt.rental_contract_id
                 WHERE rdt.accounting_entity_id = $1 AND c2.rental_asset_id = $2 AND rdt.kind = 'forfeit'
               ), 0)::text AS deposit_forfeited_base_minor,
               COALESCE((
                 SELECT -SUM(p.base_amount_minor)
                 FROM public.postings p
                 JOIN (
                   SELECT ri.journal_entry_id AS je_id, c2.rental_revenue_account_id AS rev_acc_id
                   FROM public.rental_installments ri
                   JOIN public.rental_contracts c2
                     ON c2.accounting_entity_id = ri.accounting_entity_id AND c2.id = ri.rental_contract_id
                   WHERE ri.accounting_entity_id = $1 AND c2.rental_asset_id = $2 AND ri.journal_entry_id IS NOT NULL
                   UNION ALL
                   SELECT rdt.journal_entry_id AS je_id,
                          COALESCE(c2.deposit_forfeiture_income_account_id, c2.rental_revenue_account_id) AS rev_acc_id
                   FROM public.rental_deposit_transactions rdt
                   JOIN public.rental_contracts c2
                     ON c2.accounting_entity_id = rdt.accounting_entity_id AND c2.id = rdt.rental_contract_id
                   WHERE rdt.accounting_entity_id = $1 AND c2.rental_asset_id = $2 AND rdt.kind = 'forfeit'
                 ) src ON src.je_id = p.journal_entry_id AND src.rev_acc_id = p.account_id
                 WHERE p.accounting_entity_id = $1
               ), 0)::text AS gl_recognized_revenue_base_minor
             FROM public.rental_contracts rc
             WHERE rc.accounting_entity_id = $1 AND rc.rental_asset_id = $2`,
            [aeId, assetId]
          );

          const s = summaryRes.rows[0] ?? {};
          const depCol = BigInt(String(s["deposit_collected_minor"] ?? "0"));
          const depRef = BigInt(String(s["deposit_refunded_minor"] ?? "0"));
          const depForf = BigInt(String(s["deposit_forfeited_minor"] ?? "0"));
          const depHeld = depCol - depRef - depForf;
          const glRevBase = BigInt(String(s["gl_recognized_revenue_base_minor"] ?? "0"));
          const colBase = BigInt(String(s["collected_installments_base_minor"] ?? "0"));
          const forfBase = BigInt(String(s["deposit_forfeited_base_minor"] ?? "0"));

          return {
            asset_id: String(asset["id"]),
            asset_code: String(asset["asset_code"]),
            asset_name: String(asset["name"]),
            asset_category: String(asset["asset_category"]),
            status: String(asset["status"]),
            asset_currency_code: String(asset["currency_code"]),
            base_currency_code: base.code,
            standard_rate_minor: String(asset["standard_rate_minor"]),
            total_contracts_count: Number(s["total_contracts_count"] ?? 0),
            active_contracts_count: Number(s["active_contracts_count"] ?? 0),
            accrued_installments_minor: String(s["accrued_installments_minor"] ?? "0"),
            collected_installments_minor: String(s["collected_installments_minor"] ?? "0"),
            collected_installments_base_minor: colBase.toString(),
            deposit_collected_minor: depCol.toString(),
            deposit_refunded_minor: depRef.toString(),
            deposit_forfeited_minor: depForf.toString(),
            deposit_held_minor: (depHeld > 0n ? depHeld : 0n).toString(),
            deposit_forfeited_base_minor: forfBase.toString(),
            gl_recognized_revenue_base_minor: glRevBase.toString(),
            total_cash_inflow_base_minor: safeAdd(colBase, forfBase).toString(),
          };
        }, ctx.actor.user_id);
      } catch (err) {
        handleRentalPgError(err);
      }
    },

    async createRentalAsset({ ctx, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          await verifyCurrencyInTx(tx, aeId, payload.currency_code);
          await verifyCostCenterInTx(tx, aeId, payload.cost_center_id ?? null);
          await verifyFixedAssetInTx(tx, aeId, payload.fixed_asset_id ?? null);

          const id = randomUUID();
          await tx.query(
            `INSERT INTO public.rental_assets (
               id, accounting_entity_id, asset_code, name, asset_category, currency_code,
               standard_rate_minor, status, description, location, cost_center_id, fixed_asset_id, updated_at_utc
             ) VALUES ($1,$2,$3,$4,$5,$6,$7::bigint,'available',$8,$9,$10,$11,$12)`,
            [
              id,
              aeId,
              payload.asset_code,
              payload.name,
              payload.asset_category,
              payload.currency_code,
              payload.standard_rate_minor,
              payload.description ?? null,
              payload.location ?? null,
              payload.cost_center_id ?? null,
              payload.fixed_asset_id ?? null,
              nowUtcIso,
            ]
          );

          await appendAudit(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "rental_asset.create",
            entityTable: "rental_assets",
            entityId: id,
            documentNumber: payload.asset_code,
            summary: `Created rental asset ${payload.asset_code} (${payload.name})`,
            requestId: meta.request_id,
          });

          const data = {
            id,
            accounting_entity_id: aeId,
            asset_code: payload.asset_code,
            name: payload.name,
            asset_category: payload.asset_category,
            currency_code: payload.currency_code,
            standard_rate_minor: payload.standard_rate_minor,
            status: "available",
            description: payload.description ?? null,
            location: payload.location ?? null,
            cost_center_id: payload.cost_center_id ?? null,
            fixed_asset_id: payload.fixed_asset_id ?? null,
            updated_at_utc: nowUtcIso,
          };
          const body = {
            ok: true as const,
            command_id: commandId,
            resource_id: id,
            result_version: 1,
            operation_state: "CLOUD_POSTED" as const,
            data,
            meta,
          };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, id, body, ctx.actor.user_id);
          return { statusCode: 201 as const, body };
        }, ctx.actor.user_id);
      } catch (err) {
        handleRentalPgError(err);
      }
    },

    async updateRentalAsset({ ctx, assetId, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const curRes = await tx.query<{ asset_code: string; status: string }>(
            `SELECT asset_code, status FROM public.rental_assets WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, assetId]
          );
          const current = curRes.rows[0];
          if (!current) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental asset not found.");
          }
          if (payload.currency_code !== undefined) {
            if (current.status === "leased") {
              throw conflict("Cannot change currency of a currently leased rental asset.", "ASSET_CURRENTLY_LEASED");
            }
            await verifyCurrencyInTx(tx, aeId, payload.currency_code);
          }
          if (payload.cost_center_id !== undefined) {
            await verifyCostCenterInTx(tx, aeId, payload.cost_center_id);
          }
          if (payload.fixed_asset_id !== undefined) {
            await verifyFixedAssetInTx(tx, aeId, payload.fixed_asset_id);
          }

          const sets: string[] = [];
          const values: unknown[] = [aeId, assetId];
          const add = (col: string, val: unknown) => {
            values.push(val);
            sets.push(`${col} = $${values.length}`);
          };
          if (payload.name !== undefined) add("name", payload.name);
          if (payload.asset_category !== undefined) add("asset_category", payload.asset_category);
          if (payload.currency_code !== undefined) add("currency_code", payload.currency_code);
          if (payload.standard_rate_minor !== undefined) add("standard_rate_minor", payload.standard_rate_minor);
          if (payload.description !== undefined) add("description", payload.description);
          if (payload.location !== undefined) add("location", payload.location);
          if (payload.cost_center_id !== undefined) add("cost_center_id", payload.cost_center_id);
          if (payload.fixed_asset_id !== undefined) add("fixed_asset_id", payload.fixed_asset_id);
          add("updated_at_utc", nowUtcIso);

          await tx.query(
            `UPDATE public.rental_assets SET ${sets.join(", ")} WHERE accounting_entity_id = $1 AND id = $2`,
            values
          );

          await appendAudit(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "rental_asset.update",
            entityTable: "rental_assets",
            entityId: assetId,
            documentNumber: current.asset_code,
            summary: `Updated rental asset ${current.asset_code}`,
            requestId: meta.request_id,
          });

          const r = await tx.query<Record<string, unknown>>(
            `SELECT id, asset_code, name, asset_category, currency_code, standard_rate_minor::text,
                    status, description, location, cost_center_id, fixed_asset_id, updated_at_utc
             FROM public.rental_assets WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, assetId]
          );
          const row = r.rows[0]!;
          const body = {
            ok: true as const,
            command_id: commandId,
            resource_id: assetId,
            result_version: 2,
            operation_state: "CLOUD_POSTED" as const,
            data: {
              ...row,
              standard_rate_minor: String(row["standard_rate_minor"]),
              updated_at_utc: normalizeIsoTs(row["updated_at_utc"]),
            },
            meta,
          };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, assetId, body, ctx.actor.user_id);
          return { statusCode: 200 as const, body };
        }, ctx.actor.user_id);
      } catch (err) {
        handleRentalPgError(err);
      }
    },

    async changeRentalAssetStatus({ ctx, assetId, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const curRes = await tx.query<{ asset_code: string; status: string }>(
            `SELECT asset_code, status FROM public.rental_assets WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, assetId]
          );
          const asset = curRes.rows[0];
          if (!asset) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental asset not found.");
          }
          const activeCheck = await tx.query<{ id: string }>(
            `SELECT id FROM public.rental_contracts
             WHERE accounting_entity_id = $1 AND rental_asset_id = $2 AND status = 'active'
             LIMIT 1`,
            [aeId, assetId]
          );
          if (asset.status === "leased" || activeCheck.rows[0]) {
            throw conflict(
              "Cannot manually change status of a rental asset with an active lease.",
              "ASSET_CURRENTLY_LEASED"
            );
          }

          await tx.query(
            `UPDATE public.rental_assets SET status = $3, updated_at_utc = $4
             WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, assetId, payload.status, nowUtcIso]
          );

          await appendAudit(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "rental_asset.status.change",
            entityTable: "rental_assets",
            entityId: assetId,
            documentNumber: asset.asset_code,
            summary: `Rental asset ${asset.asset_code} status ${asset.status} -> ${payload.status}: ${payload.reason ?? "No reason"}`,
            requestId: meta.request_id,
          });

          const body = {
            ok: true as const,
            command_id: commandId,
            resource_id: assetId,
            result_version: 2,
            operation_state: "CLOUD_POSTED" as const,
            data: {
              id: assetId,
              asset_code: asset.asset_code,
              previous_status: asset.status,
              status: payload.status,
              updated_at_utc: nowUtcIso,
            },
            meta,
          };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, assetId, body, ctx.actor.user_id);
          return { statusCode: 200 as const, body };
        }, ctx.actor.user_id);
      } catch (err) {
        handleRentalPgError(err);
      }
    },


    async listRentalMaintenanceRecords({ ctx, contractId }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const contract = await tx.query<{ id: string }>(
            `SELECT id FROM public.rental_contracts WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, contractId]
          );
          if (!contract.rows[0]) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental contract not found.");
          const result = await tx.query<Record<string, unknown>>(
            `SELECT id, accounting_entity_id, rental_contract_id, record_code, maintenance_type, status,
                    title, maintenance_date::text, description, vendor_name, expense_amount_minor::text,
                    currency_code, completion_notes, created_by_user_id, updated_by_user_id,
                    completed_by_user_id, completed_at_utc, cancelled_by_user_id, cancelled_at_utc,
                    created_at_utc, updated_at_utc
             FROM public.rental_maintenance_records
             WHERE accounting_entity_id = $1 AND rental_contract_id = $2
             ORDER BY maintenance_date DESC, created_at_utc DESC, id ASC`,
            [aeId, contractId]
          );
          return result.rows.map((row) => ({
            ...row,
            maintenance_date: normalizeDate(row["maintenance_date"]),
            expense_amount_minor: String(row["expense_amount_minor"]),
            completed_at_utc: normalizeIsoTs(row["completed_at_utc"]),
            cancelled_at_utc: normalizeIsoTs(row["cancelled_at_utc"]),
            created_at_utc: normalizeIsoTs(row["created_at_utc"]),
            updated_at_utc: normalizeIsoTs(row["updated_at_utc"]),
          }));
        }, ctx.actor.user_id);
      } catch (err) {
        handleRentalPgError(err);
      }
    },

    async createRentalMaintenanceRecord({ ctx, contractId, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;
          const contractRes = await tx.query<{ status: string; currency_code: string; contract_number: string }>(
            `SELECT status, currency_code, contract_number FROM public.rental_contracts
             WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, contractId]
          );
          const contract = contractRes.rows[0];
          if (!contract) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental contract not found.");
          if (contract.status !== "active") {
            throw conflict("Maintenance records can only be added to an active rental contract.", "RENTAL_CONTRACT_NOT_ACTIVE");
          }
          await verifyCurrencyInTx(tx, aeId, contract.currency_code);
          const id = randomUUID();
          await tx.query(
            `INSERT INTO public.rental_maintenance_records (
               id, accounting_entity_id, rental_contract_id, record_code, maintenance_type, status,
               title, maintenance_date, description, vendor_name, expense_amount_minor, currency_code,
               idempotency_key, created_by_user_id, updated_by_user_id, created_at_utc, updated_at_utc
             ) VALUES ($1,$2,$3,$4,$5,'planned',$6,$7::date,$8,$9,$10::bigint,$11,$12,$13,$13,$14,$14)`,
            [
              id, aeId, contractId, payload.record_code, payload.maintenance_type,
              payload.title, payload.maintenance_date, payload.description ?? null,
              payload.vendor_name ?? null, payload.expense_amount_minor ?? "0",
              contract.currency_code, idempotencyKey, ctx.actor.user_id, nowUtcIso,
            ]
          );
          await appendAudit(tx, {
            aeId, siteId: ctx.entity.site_id, actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name, actorRole: ctx.actor.role_code,
            action: "rental_maintenance.create", entityTable: "rental_maintenance_records", entityId: id,
            documentNumber: payload.record_code,
            summary: `Created maintenance record ${payload.record_code} for rental contract ${contract.contract_number}; operational expense ${payload.expense_amount_minor ?? "0"} ${contract.currency_code}; no financial posting`,
            requestId: meta.request_id,
          });
          const data = {
            id, accounting_entity_id: aeId, rental_contract_id: contractId,
            record_code: payload.record_code, maintenance_type: payload.maintenance_type,
            status: "planned", title: payload.title, maintenance_date: payload.maintenance_date,
            description: payload.description ?? null, vendor_name: payload.vendor_name ?? null,
            expense_amount_minor: payload.expense_amount_minor ?? "0",
            currency_code: contract.currency_code, completion_notes: null,
            created_by_user_id: ctx.actor.user_id, updated_by_user_id: ctx.actor.user_id,
            completed_by_user_id: null, completed_at_utc: null, cancelled_by_user_id: null,
            cancelled_at_utc: null, created_at_utc: nowUtcIso, updated_at_utc: nowUtcIso,
          };
          const body = {
            ok: true as const, command_id: commandId, resource_id: id, result_version: 1,
            operation_state: "CLOUD_POSTED" as const, data, meta,
          };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, id, body, ctx.actor.user_id);
          return { statusCode: 201 as const, body };
        }, ctx.actor.user_id);
      } catch (err) {
        handleRentalPgError(err);
      }
    },

    async updateRentalMaintenanceRecord({ ctx, contractId, recordId, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;
          const contractRes = await tx.query<{ status: string }>(
            `SELECT status FROM public.rental_contracts
             WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, contractId]
          );
          const contract = contractRes.rows[0];
          if (!contract) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental contract not found.");
          if (contract.status !== "active") {
            throw conflict(
              "Maintenance records can only be changed while the rental contract is active.",
              "RENTAL_CONTRACT_NOT_ACTIVE"
            );
          }
          const currentRes = await tx.query<Record<string, unknown>>(
            `SELECT * FROM public.rental_maintenance_records
             WHERE accounting_entity_id = $1 AND rental_contract_id = $2 AND id = $3 FOR UPDATE`,
            [aeId, contractId, recordId]
          );
          const current = currentRes.rows[0];
          if (!current) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental maintenance record not found.");
          const currentStatus = String(current["status"]);
          if (currentStatus === "completed" || currentStatus === "cancelled") {
            throw conflict("Completed or cancelled maintenance records are immutable.", "RENTAL_MAINTENANCE_FINALIZED");
          }
          const nextStatus = payload.status ?? currentStatus;
          const validTransition =
            nextStatus === currentStatus ||
            (currentStatus === "planned" && (nextStatus === "in_progress" || nextStatus === "cancelled")) ||
            (currentStatus === "in_progress" && (nextStatus === "completed" || nextStatus === "cancelled"));
          if (!validTransition) {
            throw conflict(`Invalid maintenance transition ${currentStatus} -> ${nextStatus}.`, "RENTAL_MAINTENANCE_TRANSITION_INVALID");
          }
          const sets: string[] = [];
          const values: unknown[] = [aeId, contractId, recordId];
          const add = (column: string, value: unknown) => {
            values.push(value);
            sets.push(`${column} = $${values.length}`);
          };
          if (payload.maintenance_type !== undefined) add("maintenance_type", payload.maintenance_type);
          if (payload.title !== undefined) add("title", payload.title);
          if (payload.maintenance_date !== undefined) add("maintenance_date", payload.maintenance_date);
          if (payload.description !== undefined) add("description", payload.description);
          if (payload.vendor_name !== undefined) add("vendor_name", payload.vendor_name);
          if (payload.expense_amount_minor !== undefined) add("expense_amount_minor", payload.expense_amount_minor);
          if (payload.completion_notes !== undefined) add("completion_notes", payload.completion_notes);
          if (payload.status !== undefined) add("status", payload.status);
          add("updated_by_user_id", ctx.actor.user_id);
          add("updated_at_utc", nowUtcIso);
          if (nextStatus === "completed" && currentStatus !== "completed") {
            add("completed_by_user_id", ctx.actor.user_id);
            add("completed_at_utc", nowUtcIso);
          }
          if (nextStatus === "cancelled" && currentStatus !== "cancelled") {
            add("cancelled_by_user_id", ctx.actor.user_id);
            add("cancelled_at_utc", nowUtcIso);
          }
          await tx.query(
            `UPDATE public.rental_maintenance_records SET ${sets.join(", ")}
             WHERE accounting_entity_id = $1 AND rental_contract_id = $2 AND id = $3`,
            values
          );
          const afterRes = await tx.query<Record<string, unknown>>(
            `SELECT id, accounting_entity_id, rental_contract_id, record_code, maintenance_type, status,
                    title, maintenance_date::text, description, vendor_name, expense_amount_minor::text,
                    currency_code, completion_notes, created_by_user_id, updated_by_user_id,
                    completed_by_user_id, completed_at_utc, cancelled_by_user_id, cancelled_at_utc,
                    created_at_utc, updated_at_utc
             FROM public.rental_maintenance_records
             WHERE accounting_entity_id = $1 AND rental_contract_id = $2 AND id = $3`,
            [aeId, contractId, recordId]
          );
          const row = afterRes.rows[0]!;
          const action = payload.status !== undefined && payload.status !== currentStatus
            ? "rental_maintenance.status_change"
            : "rental_maintenance.update";
          const changedFields = Object.keys(payload).sort().join(", ");
          await appendAudit(tx, {
            aeId, siteId: ctx.entity.site_id, actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name, actorRole: ctx.actor.role_code,
            action, entityTable: "rental_maintenance_records", entityId: recordId,
            documentNumber: String(row["record_code"]),
            summary: `Updated maintenance record ${String(row["record_code"])}; status ${currentStatus} -> ${String(row["status"])}; operational expense ${String(current["expense_amount_minor"])} -> ${String(row["expense_amount_minor"])} ${String(row["currency_code"])}; submitted fields: ${changedFields}; no financial posting`,
            requestId: meta.request_id,
          });
          const data = {
            ...row,
            maintenance_date: normalizeDate(row["maintenance_date"]),
            expense_amount_minor: String(row["expense_amount_minor"]),
            completed_at_utc: normalizeIsoTs(row["completed_at_utc"]),
            cancelled_at_utc: normalizeIsoTs(row["cancelled_at_utc"]),
            created_at_utc: normalizeIsoTs(row["created_at_utc"]),
            updated_at_utc: normalizeIsoTs(row["updated_at_utc"]),
          };
          const body = {
            ok: true as const, command_id: commandId, resource_id: recordId, result_version: 2,
            operation_state: "CLOUD_POSTED" as const, data, meta,
          };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, recordId, body, ctx.actor.user_id);
          return { statusCode: 200 as const, body };
        }, ctx.actor.user_id);
      } catch (err) {
        handleRentalPgError(err);
      }
    },

    async listRentalContracts({ ctx, status, expiringWithinDays, overdueOnly }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const r = await tx.query<Record<string, unknown>>(
            `SELECT rc.id, rc.rental_asset_id, ra.asset_code, ra.name AS asset_name,
                    rc.party_link_id, pl.code AS tenant_code, wp.display_name AS tenant_name,
                    rc.contract_number, rc.lease_type, rc.billing_frequency,
                    rc.start_date, rc.end_date, rc.first_due_date, rc.installment_count,
                    rc.currency_code, rc.exchange_rate::text,
                    rc.periodic_rent_minor::text, rc.security_deposit_minor::text,
                    rc.down_payment_minor::text, rc.balloon_payment_minor::text,
                    rc.guarantor_name, rc.guarantor_phone, rc.cost_center_id,
                    rc.rental_receivable_account_id, rc.rental_revenue_account_id,
                    rc.security_deposit_liability_account_id, rc.deposit_forfeiture_income_account_id,
                    rc.status, rc.notes, rc.created_by_user_id, rc.created_at_utc,
                    rc.activated_by_user_id, rc.activated_at_utc,
                    rc.closed_by_user_id, rc.closed_at_utc,
                    rc.terminated_by_user_id, rc.terminated_at_utc, rc.termination_reason,
                    rc.updated_at_utc,
                    COALESCE((SELECT SUM(rdt.amount_minor) FROM public.rental_deposit_transactions rdt
                              WHERE rdt.accounting_entity_id = rc.accounting_entity_id
                                AND rdt.rental_contract_id = rc.id AND rdt.kind = 'collect'), 0)::text AS deposit_collected_minor,
                    COALESCE((SELECT SUM(rdt.amount_minor) FROM public.rental_deposit_transactions rdt
                              WHERE rdt.accounting_entity_id = rc.accounting_entity_id
                                AND rdt.rental_contract_id = rc.id AND rdt.kind = 'refund'), 0)::text AS deposit_refunded_minor,
                    COALESCE((SELECT SUM(rdt.amount_minor) FROM public.rental_deposit_transactions rdt
                              WHERE rdt.accounting_entity_id = rc.accounting_entity_id
                                AND rdt.rental_contract_id = rc.id AND rdt.kind = 'forfeit'), 0)::text AS deposit_forfeited_minor,
                    COALESCE((SELECT SUM(ri.amount_due_minor) FROM public.rental_installments ri
                              WHERE ri.accounting_entity_id = rc.accounting_entity_id
                                AND ri.rental_contract_id = rc.id AND ri.status <> 'waived'), 0)::text AS total_due_minor,
                    COALESCE((SELECT SUM(ri.amount_collected_minor) FROM public.rental_installments ri
                              WHERE ri.accounting_entity_id = rc.accounting_entity_id
                                AND ri.rental_contract_id = rc.id), 0)::text AS total_collected_minor,
                    COALESCE((SELECT COUNT(*) FROM public.rental_installments ri
                              WHERE ri.accounting_entity_id = rc.accounting_entity_id
                                AND ri.rental_contract_id = rc.id
                                AND ri.status IN ('due', 'partial')
                                AND ri.due_date < CURRENT_DATE), 0)::int AS overdue_installments_count,
                    COALESCE((SELECT SUM(ri.amount_due_minor - ri.amount_collected_minor) FROM public.rental_installments ri
                              WHERE ri.accounting_entity_id = rc.accounting_entity_id
                                AND ri.rental_contract_id = rc.id
                                AND ri.status IN ('due', 'partial')
                                AND ri.due_date < CURRENT_DATE), 0)::text AS overdue_amount_minor
             FROM public.rental_contracts rc
             JOIN public.rental_assets ra
               ON ra.accounting_entity_id = rc.accounting_entity_id AND ra.id = rc.rental_asset_id
             JOIN public.accounting_entity_party_links pl
               ON pl.accounting_entity_id = rc.accounting_entity_id AND pl.id = rc.party_link_id
             JOIN public.workspace_party_identities wp
               ON wp.id = pl.workspace_party_id
             WHERE rc.accounting_entity_id = $1
               AND ($2::text IS NULL OR rc.status = $2)
               AND (
                 $3::int IS NULL
                 OR (
                   rc.status = 'active'
                   AND rc.end_date >= CURRENT_DATE
                   AND rc.end_date <= (CURRENT_DATE + ($3::int * INTERVAL '1 day'))::date
                 )
               )
               AND (
                 NOT $4::boolean
                 OR EXISTS (
                   SELECT 1 FROM public.rental_installments ri
                   WHERE ri.accounting_entity_id = rc.accounting_entity_id
                     AND ri.rental_contract_id = rc.id
                     AND ri.status IN ('due', 'partial')
                     AND ri.due_date < CURRENT_DATE
                 )
               )
             ORDER BY rc.created_at_utc DESC`,
            [aeId, status ?? null, expiringWithinDays ?? null, overdueOnly ?? false]
          );
          return r.rows.map(mapContractSummaryRow);
        }, ctx.actor.user_id);
      } catch (err) {
        handleRentalPgError(err);
      }
    },

    async getRentalContract({ ctx, contractId }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const head = await tx.query<Record<string, unknown>>(
            `SELECT rc.id, rc.rental_asset_id, ra.asset_code, ra.name AS asset_name,
                    rc.party_link_id, pl.code AS tenant_code, wp.display_name AS tenant_name,
                    rc.contract_number, rc.lease_type, rc.billing_frequency,
                    rc.start_date, rc.end_date, rc.first_due_date, rc.installment_count,
                    rc.currency_code, rc.exchange_rate::text,
                    rc.periodic_rent_minor::text, rc.security_deposit_minor::text,
                    rc.down_payment_minor::text, rc.balloon_payment_minor::text,
                    rc.guarantor_name, rc.guarantor_phone, rc.cost_center_id,
                    rc.rental_receivable_account_id, rc.rental_revenue_account_id,
                    rc.security_deposit_liability_account_id, rc.deposit_forfeiture_income_account_id,
                    rc.custom_schedule_json, rc.status, rc.notes,
                    rc.created_by_user_id, rc.created_at_utc,
                    rc.activated_by_user_id, rc.activated_at_utc,
                    rc.closed_by_user_id, rc.closed_at_utc,
                    rc.terminated_by_user_id, rc.terminated_at_utc, rc.termination_reason,
                    rc.updated_at_utc,
                    COALESCE((SELECT SUM(rdt.amount_minor) FROM public.rental_deposit_transactions rdt
                              WHERE rdt.accounting_entity_id = rc.accounting_entity_id
                                AND rdt.rental_contract_id = rc.id AND rdt.kind = 'collect'), 0)::text AS deposit_collected_minor,
                    COALESCE((SELECT SUM(rdt.amount_minor) FROM public.rental_deposit_transactions rdt
                              WHERE rdt.accounting_entity_id = rc.accounting_entity_id
                                AND rdt.rental_contract_id = rc.id AND rdt.kind = 'refund'), 0)::text AS deposit_refunded_minor,
                    COALESCE((SELECT SUM(rdt.amount_minor) FROM public.rental_deposit_transactions rdt
                              WHERE rdt.accounting_entity_id = rc.accounting_entity_id
                                AND rdt.rental_contract_id = rc.id AND rdt.kind = 'forfeit'), 0)::text AS deposit_forfeited_minor,
                    COALESCE((SELECT SUM(ri.amount_due_minor) FROM public.rental_installments ri
                              WHERE ri.accounting_entity_id = rc.accounting_entity_id
                                AND ri.rental_contract_id = rc.id AND ri.status <> 'waived'), 0)::text AS total_due_minor,
                    COALESCE((SELECT SUM(ri.amount_collected_minor) FROM public.rental_installments ri
                              WHERE ri.accounting_entity_id = rc.accounting_entity_id
                                AND ri.rental_contract_id = rc.id), 0)::text AS total_collected_minor,
                    COALESCE((SELECT COUNT(*) FROM public.rental_installments ri
                              WHERE ri.accounting_entity_id = rc.accounting_entity_id
                                AND ri.rental_contract_id = rc.id
                                AND ri.status IN ('due', 'partial')
                                AND ri.due_date < CURRENT_DATE), 0)::int AS overdue_installments_count,
                    COALESCE((SELECT SUM(ri.amount_due_minor - ri.amount_collected_minor) FROM public.rental_installments ri
                              WHERE ri.accounting_entity_id = rc.accounting_entity_id
                                AND ri.rental_contract_id = rc.id
                                AND ri.status IN ('due', 'partial')
                                AND ri.due_date < CURRENT_DATE), 0)::text AS overdue_amount_minor
             FROM public.rental_contracts rc
             JOIN public.rental_assets ra
               ON ra.accounting_entity_id = rc.accounting_entity_id AND ra.id = rc.rental_asset_id
             JOIN public.accounting_entity_party_links pl
               ON pl.accounting_entity_id = rc.accounting_entity_id AND pl.id = rc.party_link_id
             JOIN public.workspace_party_identities wp
               ON wp.id = pl.workspace_party_id
             WHERE rc.accounting_entity_id = $1 AND rc.id = $2
             LIMIT 1`,
            [aeId, contractId]
          );
          const h = head.rows[0];
          if (!h) return null;

          const instRes = await tx.query<Record<string, unknown>>(
            `SELECT id, installment_no, due_date, currency_code,
                    amount_due_minor::text, amount_collected_minor::text, status,
                    journal_entry_id, accrual_exchange_rate::text, accrued_at_utc,
                    waived_at_utc, waived_reason,
                    (status IN ('due', 'partial') AND due_date < CURRENT_DATE) AS is_overdue
             FROM public.rental_installments
             WHERE accounting_entity_id = $1 AND rental_contract_id = $2
             ORDER BY installment_no ASC`,
            [aeId, contractId]
          );

          const colRes = await tx.query<Record<string, unknown>>(
            `SELECT ric.id, ric.rental_installment_id, ric.cash_receipt_id,
                    cr.document_number AS cash_receipt_document_number,
                    ric.currency_code, ric.exchange_rate::text,
                    ric.amount_minor::text, ric.base_amount_minor::text,
                    ric.journal_entry_id, ric.created_at_utc
             FROM public.rental_installment_collections ric
             JOIN public.cash_receipts cr
               ON cr.accounting_entity_id = ric.accounting_entity_id AND cr.id = ric.cash_receipt_id
             WHERE ric.accounting_entity_id = $1 AND ric.rental_contract_id = $2
             ORDER BY ric.created_at_utc ASC`,
            [aeId, contractId]
          );

          const depRes = await tx.query<Record<string, unknown>>(
            `SELECT rdt.id, rdt.kind, rdt.amount_minor::text, rdt.base_amount_minor::text,
                    rdt.liability_base_amount_minor::text, rdt.currency_code, rdt.exchange_rate::text,
                    rdt.cash_receipt_id, rdt.payment_id, rdt.journal_entry_id, rdt.notes,
                    rdt.created_at_utc
             FROM public.rental_deposit_transactions rdt
             WHERE rdt.accounting_entity_id = $1 AND rdt.rental_contract_id = $2
             ORDER BY rdt.created_at_utc ASC`,
            [aeId, contractId]
          );

          return {
            ...mapContractSummaryRow(h),
            installments: instRes.rows.map((row) => ({
              ...row,
              due_date: normalizeDate(row["due_date"]),
              amount_due_minor: String(row["amount_due_minor"]),
              amount_collected_minor: String(row["amount_collected_minor"]),
              accrual_exchange_rate: row["accrual_exchange_rate"] ? String(row["accrual_exchange_rate"]) : null,
              accrued_at_utc: row["accrued_at_utc"] ? normalizeIsoTs(row["accrued_at_utc"]) : null,
              waived_at_utc: row["waived_at_utc"] ? normalizeIsoTs(row["waived_at_utc"]) : null,
            })),
            collections: colRes.rows.map((row) => ({
              ...row,
              exchange_rate: String(row["exchange_rate"]),
              amount_minor: String(row["amount_minor"]),
              base_amount_minor: String(row["base_amount_minor"]),
              created_at_utc: normalizeIsoTs(row["created_at_utc"]),
            })),
            deposit_transactions: depRes.rows.map((row) => ({
              ...row,
              amount_minor: String(row["amount_minor"]),
              base_amount_minor: String(row["base_amount_minor"]),
              liability_base_amount_minor: String(row["liability_base_amount_minor"]),
              exchange_rate: String(row["exchange_rate"]),
              created_at_utc: normalizeIsoTs(row["created_at_utc"]),
            })),
          };
        }, ctx.actor.user_id);
      } catch (err) {
        handleRentalPgError(err);
      }
    },

    async createRentalContract({ ctx, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const base = await getBaseCurrencyInTx(tx, aeId);
          await verifyCurrencyInTx(tx, aeId, payload.currency_code);
          const rate =
            payload.currency_code === base.code ? "1.000000" : normalizeExchangeRate(payload.exchange_rate);
          if (
            payload.currency_code === base.code &&
            normalizeExchangeRate(payload.exchange_rate) !== "1.000000"
          ) {
            throw new MizanApiError("VALIDATION_FAILED", "Base-currency rental contract exchange_rate must be 1.000000.");
          }

          const assetRes = await tx.query<{ id: string; currency_code: string; status: string }>(
            `SELECT id, currency_code, status FROM public.rental_assets
             WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
            [aeId, payload.rental_asset_id]
          );
          if (!assetRes.rows[0]) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental asset not found in this accounting entity.");
          }

          await verifyTenantPartyLinkInTx(tx, aeId, payload.party_link_id);
          await verifyCostCenterInTx(tx, aeId, payload.cost_center_id ?? null);
          await verifyRentalContractAccountsInTx(tx, aeId, base.code, {
            receivable: payload.rental_receivable_account_id,
            revenue: payload.rental_revenue_account_id,
            depositLiability: payload.security_deposit_liability_account_id,
            forfeitureIncome: payload.deposit_forfeiture_income_account_id ?? null,
          });

          const firstDueDate = payload.first_due_date ?? payload.start_date;
          const schedulePreview = buildDeterministicRentalSchedule({
            leaseType: payload.lease_type,
            billingFrequency: payload.billing_frequency,
            startDate: payload.start_date,
            endDate: payload.end_date,
            firstDueDate,
            installmentCount: payload.installment_count,
            periodicRentMinor: asMinor(payload.periodic_rent_minor, "periodic_rent_minor"),
            balloonPaymentMinor: asMinor(payload.balloon_payment_minor ?? "0", "balloon_payment_minor"),
            customSchedule: payload.custom_schedule ?? null,
          });

          const id = randomUUID();
          await tx.query(
            `INSERT INTO public.rental_contracts (
               id, accounting_entity_id, rental_asset_id, party_link_id, contract_number,
               lease_type, billing_frequency, start_date, end_date, first_due_date, installment_count,
               currency_code, exchange_rate, periodic_rent_minor, security_deposit_minor,
               down_payment_minor, balloon_payment_minor, guarantor_name, guarantor_phone,
               cost_center_id, rental_receivable_account_id, rental_revenue_account_id,
               security_deposit_liability_account_id, deposit_forfeiture_income_account_id,
               idempotency_key, custom_schedule_json, notes, status, created_by_user_id, created_at_utc, updated_at_utc
             ) VALUES (
               $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::bigint,$15::bigint,
               $16::bigint,$17::bigint,$18,$19,$20,$21,$22,$23,$24,$25,$26::jsonb,$27,'draft',$28,$29,$29
             )`,
            [
              id,
              aeId,
              payload.rental_asset_id,
              payload.party_link_id,
              payload.contract_number,
              payload.lease_type,
              payload.billing_frequency,
              payload.start_date,
              payload.end_date,
              firstDueDate,
              payload.installment_count,
              payload.currency_code,
              rate,
              payload.periodic_rent_minor,
              payload.security_deposit_minor ?? "0",
              payload.down_payment_minor ?? "0",
              payload.balloon_payment_minor ?? "0",
              payload.guarantor_name ?? null,
              payload.guarantor_phone ?? null,
              payload.cost_center_id ?? null,
              payload.rental_receivable_account_id,
              payload.rental_revenue_account_id,
              payload.security_deposit_liability_account_id,
              payload.deposit_forfeiture_income_account_id ?? null,
              idempotencyKey,
              payload.custom_schedule ? JSON.stringify(payload.custom_schedule) : null,
              payload.notes ?? null,
              ctx.actor.user_id,
              nowUtcIso,
            ]
          );

          await appendAudit(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "rental_contract.create",
            entityTable: "rental_contracts",
            entityId: id,
            documentNumber: payload.contract_number,
            summary: `Created draft rental contract ${payload.contract_number} (${payload.lease_type}, ${schedulePreview.length} scheduled installments)`,
            requestId: meta.request_id,
          });

          const body = {
            ok: true as const,
            command_id: commandId,
            resource_id: id,
            result_version: 1,
            operation_state: "CLOUD_POSTED" as const,
            data: {
              id,
              accounting_entity_id: aeId,
              rental_asset_id: payload.rental_asset_id,
              party_link_id: payload.party_link_id,
              contract_number: payload.contract_number,
              lease_type: payload.lease_type,
              billing_frequency: payload.billing_frequency,
              start_date: payload.start_date,
              end_date: payload.end_date,
              first_due_date: firstDueDate,
              installment_count: payload.installment_count,
              scheduled_installments_count: schedulePreview.length,
              currency_code: payload.currency_code,
              exchange_rate: rate,
              periodic_rent_minor: payload.periodic_rent_minor,
              security_deposit_minor: payload.security_deposit_minor ?? "0",
              down_payment_minor: payload.down_payment_minor ?? "0",
              balloon_payment_minor: payload.balloon_payment_minor ?? "0",
              status: "draft",
              created_at_utc: nowUtcIso,
            },
            meta,
          };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, id, body, ctx.actor.user_id);
          return { statusCode: 201 as const, body };
        }, ctx.actor.user_id);
      } catch (err) {
        handleRentalPgError(err);
      }
    },

    async updateDraftRentalContract({ ctx, contractId, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const head = await tx.query<RentalContractRow>(
            `SELECT * FROM public.rental_contracts WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, contractId]
          );
          const cur = head.rows[0];
          if (!cur) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental contract not found.");
          }
          if (cur.status !== "draft") {
            throw conflict("Only draft rental contracts may be modified.", "RENTAL_CONTRACT_IMMUTABLE");
          }

          const base = await getBaseCurrencyInTx(tx, aeId);
          const nextCurrency = payload.currency_code ?? cur.currency_code;
          await verifyCurrencyInTx(tx, aeId, nextCurrency);
          if (payload.currency_code && payload.currency_code !== cur.currency_code && payload.exchange_rate === undefined) {
            throw new MizanApiError("VALIDATION_FAILED", "Changing contract currency requires an explicit exchange_rate.");
          }
          const nextRate =
            nextCurrency === base.code
              ? "1.000000"
              : normalizeExchangeRate(payload.exchange_rate ?? String(cur.exchange_rate ?? ""));
          if (
            nextCurrency === base.code &&
            payload.exchange_rate !== undefined &&
            normalizeExchangeRate(payload.exchange_rate) !== "1.000000"
          ) {
            throw new MizanApiError("VALIDATION_FAILED", "Base-currency rental contract exchange_rate must be 1.000000.");
          }

          const nextAssetId = payload.rental_asset_id ?? cur.rental_asset_id;
          if (payload.rental_asset_id) {
            const aRes = await tx.query<{ id: string }>(
              `SELECT id FROM public.rental_assets WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`,
              [aeId, nextAssetId]
            );
            if (!aRes.rows[0]) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental asset not found in this entity.");
            }
          }
          const nextPartyId = payload.party_link_id ?? cur.party_link_id;
          if (payload.party_link_id) {
            await verifyTenantPartyLinkInTx(tx, aeId, nextPartyId);
          }
          const nextCostCenterId = payload.cost_center_id !== undefined ? payload.cost_center_id : cur.cost_center_id;
          if (payload.cost_center_id !== undefined) {
            await verifyCostCenterInTx(tx, aeId, nextCostCenterId);
          }

          const nextAccounts = {
            receivable: payload.rental_receivable_account_id ?? String(cur.rental_receivable_account_id ?? ""),
            revenue: payload.rental_revenue_account_id ?? String(cur.rental_revenue_account_id ?? ""),
            depositLiability:
              payload.security_deposit_liability_account_id ?? String(cur.security_deposit_liability_account_id ?? ""),
            forfeitureIncome:
              payload.deposit_forfeiture_income_account_id !== undefined
                ? payload.deposit_forfeiture_income_account_id
                : cur.deposit_forfeiture_income_account_id,
          };
          await verifyRentalContractAccountsInTx(tx, aeId, base.code, nextAccounts);

          const nextLeaseType = payload.lease_type ?? cur.lease_type;
          const nextFreq = payload.billing_frequency ?? cur.billing_frequency;
          const nextStart = payload.start_date ?? normalizeDate(cur.start_date);
          const nextEnd = payload.end_date ?? normalizeDate(cur.end_date);
          const nextFirstDue = payload.first_due_date ?? (cur.first_due_date ? normalizeDate(cur.first_due_date) : nextStart);
          const nextCount = payload.installment_count ?? Number(cur.installment_count ?? 1);
          const nextPeriodic = payload.periodic_rent_minor ?? String(cur.periodic_rent_minor);
          const nextBalloon = payload.balloon_payment_minor ?? String(cur.balloon_payment_minor);
          const nextCustomSchedule =
            payload.custom_schedule !== undefined
              ? payload.custom_schedule
              : parseCustomScheduleJson(cur.custom_schedule_json);

          if (nextFreq !== "custom" && payload.custom_schedule !== undefined && payload.custom_schedule !== null) {
            throw new MizanApiError("VALIDATION_FAILED", "custom_schedule is only allowed when billing_frequency is 'custom'.");
          }

          buildDeterministicRentalSchedule({
            leaseType: nextLeaseType,
            billingFrequency: nextFreq,
            startDate: nextStart,
            endDate: nextEnd,
            firstDueDate: nextFirstDue,
            installmentCount: nextCount,
            periodicRentMinor: asMinor(nextPeriodic, "periodic_rent_minor"),
            balloonPaymentMinor: asMinor(nextBalloon, "balloon_payment_minor"),
            customSchedule: nextFreq === "custom" ? nextCustomSchedule : null,
          });

          const nextContractNum = payload.contract_number ?? cur.contract_number;
          await tx.query(
            `UPDATE public.rental_contracts
             SET rental_asset_id = $3,
                 party_link_id = $4,
                 contract_number = $5,
                 lease_type = $6,
                 billing_frequency = $7,
                 start_date = $8,
                 end_date = $9,
                 first_due_date = $10,
                 installment_count = $11,
                 currency_code = $12,
                 exchange_rate = $13,
                 periodic_rent_minor = $14::bigint,
                 security_deposit_minor = $15::bigint,
                 down_payment_minor = $16::bigint,
                 balloon_payment_minor = $17::bigint,
                 guarantor_name = $18,
                 guarantor_phone = $19,
                 cost_center_id = $20,
                 rental_receivable_account_id = $21,
                 rental_revenue_account_id = $22,
                 security_deposit_liability_account_id = $23,
                 deposit_forfeiture_income_account_id = $24,
                 custom_schedule_json = $25::jsonb,
                 notes = $26,
                 updated_at_utc = $27
             WHERE accounting_entity_id = $1 AND id = $2`,
            [
              aeId,
              contractId,
              nextAssetId,
              nextPartyId,
              nextContractNum,
              nextLeaseType,
              nextFreq,
              nextStart,
              nextEnd,
              nextFirstDue,
              nextCount,
              nextCurrency,
              nextRate,
              nextPeriodic,
              payload.security_deposit_minor ?? String(cur.security_deposit_minor),
              payload.down_payment_minor ?? String(cur.down_payment_minor),
              nextBalloon,
              payload.guarantor_name !== undefined ? payload.guarantor_name : cur.guarantor_name,
              payload.guarantor_phone !== undefined ? payload.guarantor_phone : cur.guarantor_phone,
              nextCostCenterId,
              nextAccounts.receivable,
              nextAccounts.revenue,
              nextAccounts.depositLiability,
              nextAccounts.forfeitureIncome,
              nextFreq === "custom" && nextCustomSchedule ? JSON.stringify(nextCustomSchedule) : null,
              payload.notes !== undefined ? payload.notes : cur.notes,
              nowUtcIso,
            ]
          );

          await appendAudit(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "rental_contract.update",
            entityTable: "rental_contracts",
            entityId: contractId,
            documentNumber: nextContractNum,
            summary: `Updated draft rental contract ${nextContractNum}`,
            requestId: meta.request_id,
          });

          const body = {
            ok: true as const,
            command_id: commandId,
            resource_id: contractId,
            result_version: 2,
            operation_state: "CLOUD_POSTED" as const,
            data: {
              id: contractId,
              contract_number: nextContractNum,
              status: "draft",
              currency_code: nextCurrency,
              exchange_rate: nextRate,
              updated_at_utc: nowUtcIso,
            },
            meta,
          };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, contractId, body, ctx.actor.user_id);
          return { statusCode: 200 as const, body };
        }, ctx.actor.user_id);
      } catch (err) {
        handleRentalPgError(err);
      }
    },

    async activateRentalContract({ ctx, contractId, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          // Deterministic lock order: rental_assets first, then rental_contracts FOR UPDATE.
          const preRes = await tx.query<{ rental_asset_id: string }>(
            `SELECT rental_asset_id FROM public.rental_contracts WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, contractId]
          );
          const preRow = preRes.rows[0];
          if (!preRow) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental contract not found.");
          }

          const assetRes = await tx.query<{ id: string; status: string; asset_code: string }>(
            `SELECT id, status, asset_code FROM public.rental_assets
             WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, preRow.rental_asset_id]
          );
          const asset = assetRes.rows[0];
          if (!asset) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental asset not found.");
          }

          const head = await tx.query<RentalContractRow>(
            `SELECT * FROM public.rental_contracts WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, contractId]
          );
          const contract = head.rows[0];
          if (!contract || contract.rental_asset_id !== asset.id) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental contract or asset mismatch.");
          }
          if (contract.status !== "draft") {
            throw conflict("Only draft rental contracts may be activated.", "RENTAL_CONTRACT_NOT_DRAFT");
          }
          if (asset.status !== "available") {
            throw conflict(
              `Rental asset '${asset.asset_code}' is '${asset.status}' and not available for lease.`,
              "ASSET_NOT_AVAILABLE"
            );
          }

          const base = await getBaseCurrencyInTx(tx, aeId);
          await verifyCurrencyInTx(tx, aeId, contract.currency_code);
          const rate =
            contract.currency_code === base.code
              ? "1.000000"
              : normalizeExchangeRate(String(contract.exchange_rate ?? ""));
          if (contract.currency_code !== base.code && !contract.exchange_rate) {
            throw new MizanApiError("VALIDATION_FAILED", "Foreign-currency contract requires an explicit exchange_rate.");
          }

          await verifyTenantPartyLinkInTx(tx, aeId, contract.party_link_id);
          await verifyCostCenterInTx(tx, aeId, contract.cost_center_id);
          await verifyRentalContractAccountsInTx(tx, aeId, base.code, {
            receivable: String(contract.rental_receivable_account_id ?? ""),
            revenue: String(contract.rental_revenue_account_id ?? ""),
            depositLiability: String(contract.security_deposit_liability_account_id ?? ""),
            forfeitureIncome: contract.deposit_forfeiture_income_account_id,
          });

          const startDate = normalizeDate(contract.start_date);
          const endDate = normalizeDate(contract.end_date);
          const firstDueDate = contract.first_due_date ? normalizeDate(contract.first_due_date) : startDate;
          const schedule = buildDeterministicRentalSchedule({
            leaseType: contract.lease_type,
            billingFrequency: contract.billing_frequency,
            startDate,
            endDate,
            firstDueDate,
            installmentCount: Number(contract.installment_count ?? 1),
            periodicRentMinor: asMinor(contract.periodic_rent_minor, "periodic_rent_minor"),
            balloonPaymentMinor: asMinor(contract.balloon_payment_minor, "balloon_payment_minor"),
            customSchedule: parseCustomScheduleJson(contract.custom_schedule_json),
          });

          await tx.query(
            `UPDATE public.rental_contracts
             SET status = 'active',
                 exchange_rate = $3,
                 activated_by_user_id = $4,
                 activated_at_utc = $5,
                 updated_at_utc = $5
             WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, contractId, rate, ctx.actor.user_id, nowUtcIso]
          );

          await tx.query(
            `UPDATE public.rental_assets SET status = 'leased', updated_at_utc = $3
             WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, asset.id, nowUtcIso]
          );

          const insertedInstallments: Array<{
            id: string;
            installment_no: number;
            due_date: string;
            currency_code: string;
            amount_due_minor: string;
            status: string;
          }> = [];
          for (const item of schedule) {
            const instId = randomUUID();
            await tx.query(
              `INSERT INTO public.rental_installments (
                 id, accounting_entity_id, rental_contract_id, installment_no, due_date,
                 currency_code, amount_due_minor, amount_collected_minor, status
               ) VALUES ($1,$2,$3,$4,$5,$6,$7::bigint,0,'due')`,
              [
                instId,
                aeId,
                contractId,
                item.installment_no,
                item.due_date,
                contract.currency_code,
                item.amount_due_minor.toString(),
              ]
            );
            insertedInstallments.push({
              id: instId,
              installment_no: item.installment_no,
              due_date: item.due_date,
              currency_code: contract.currency_code,
              amount_due_minor: item.amount_due_minor.toString(),
              status: "due",
            });
          }

          await appendAudit(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "rental_contract.activate",
            entityTable: "rental_contracts",
            entityId: contractId,
            documentNumber: contract.contract_number,
            summary: `Activated rental contract ${contract.contract_number} (${insertedInstallments.length} installments generated)${payload.notes ? ` — ${payload.notes}` : ""}`,
            requestId: meta.request_id,
          });

          const body = {
            ok: true as const,
            command_id: commandId,
            resource_id: contractId,
            result_version: 2,
            operation_state: "CLOUD_POSTED" as const,
            data: {
              id: contractId,
              contract_number: contract.contract_number,
              status: "active",
              rental_asset_id: asset.id,
              asset_status: "leased",
              activated_by_user_id: ctx.actor.user_id,
              activated_at_utc: nowUtcIso,
              installments: insertedInstallments,
            },
            meta,
          };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, contractId, body, ctx.actor.user_id);
          return { statusCode: 200 as const, body };
        }, ctx.actor.user_id);
      } catch (err) {
        handleRentalPgError(err);
      }
    },

    async collectRentalDeposit({ ctx, contractId, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const head = await tx.query<RentalContractRow>(
            `SELECT * FROM public.rental_contracts WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, contractId]
          );
          const contract = head.rows[0];
          if (!contract) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental contract not found.");
          }
          if (contract.status !== "active") {
            throw conflict("Security deposit may only be collected on an active rental contract.", "RENTAL_CONTRACT_NOT_ACTIVE");
          }

          await assertOpenFiscalPeriodInTx(tx, aeId, payload.fiscal_period_id, payload.receipt_date);

          const depAgg = await tx.query<{ collected: string }>(
            `SELECT COALESCE(SUM(amount_minor), 0)::text AS collected
             FROM public.rental_deposit_transactions
             WHERE accounting_entity_id = $1 AND rental_contract_id = $2 AND kind = 'collect'`,
            [aeId, contractId]
          );
          const alreadyCollected = asMinor(depAgg.rows[0]?.collected ?? "0", "deposit.collected");
          const amountMinor = asMinor(payload.amount_minor, "amount_minor");
          const maxDeposit = asMinor(contract.security_deposit_minor, "security_deposit_minor");
          if (safeAdd(alreadyCollected, amountMinor) > maxDeposit) {
            throw conflict(
              "Security deposit collection exceeds contract security_deposit_minor.",
              "DEPOSIT_OVER_COLLECTION"
            );
          }

          const base = await getBaseCurrencyInTx(tx, aeId);
          const txnScale = await getCurrencyScaleInTx(tx, aeId, contract.currency_code);
          const rate =
            contract.currency_code === base.code ? "1.000000" : normalizeExchangeRate(payload.exchange_rate);
          if (
            contract.currency_code === base.code &&
            normalizeExchangeRate(payload.exchange_rate) !== "1.000000"
          ) {
            throw new MizanApiError("VALIDATION_FAILED", "Base-currency deposit receipt exchange_rate must be 1.000000.");
          }

          const treasury = await resolveTreasurySourceInTx(
            tx,
            aeId,
            payload.payment_source_type,
            payload.cash_account_id,
            payload.bank_account_id,
            contract.currency_code
          );
          const depositLiabAccId = String(contract.security_deposit_liability_account_id ?? "");
          await resolveAccountChecked(tx, aeId, treasury.ledgerAccountId, base.code, "treasury_account");
          await resolveAccountChecked(tx, aeId, depositLiabAccId, base.code, "security_deposit_liability_account");

          const conv = buildConversionSafeBaseAmount(amountMinor, rate, txnScale, base.minorUnitScale);
          if (conv.baseAmountMinor <= 0n) {
            throw new MizanApiError("VALIDATION_FAILED", "Deposit conversion rounded to zero base minor units.");
          }

          const receiptId = randomUUID();
          const rcptSeq = await allocateSeq(tx, aeId, ctx.entity.site_code, "RCPT");
          const rcptNumber = formatDocumentNumber("RCPT", ctx.entity.site_code, rcptSeq);

          const je = await insertRentalJournalInTx(tx, {
            ctx,
            periodId: payload.fiscal_period_id,
            entryDate: payload.receipt_date,
            description: `Rental security deposit receipt ${rcptNumber} (${contract.contract_number})`,
            idempotencyKey: `rental-dep-collect-je:${idempotencyKey}`,
            requestHash,
            baseCode: base.code,
            lines: [
              {
                accountId: treasury.ledgerAccountId,
                currencyCode: contract.currency_code,
                amountMinor,
                exchangeRate: conv.normalizedRate,
                baseAmountMinor: conv.baseAmountMinor,
                isFxPosition: false,
                costCenterId: null,
                memo: `Deposit inflow ${rcptNumber} (${contract.contract_number})`,
              },
              {
                accountId: depositLiabAccId,
                currencyCode: contract.currency_code,
                amountMinor: -amountMinor,
                exchangeRate: conv.normalizedRate,
                baseAmountMinor: -conv.baseAmountMinor,
                isFxPosition: false,
                costCenterId: null,
                memo: `Refundable deposit liability (${contract.contract_number})`,
              },
            ],
            nowUtcIso,
          });

          // CRITICAL: party_link_id = NULL so M39 deposit receipt does not distort v_reconciliation_ar,
          // while v_reconciliation_cash reconciles +base_amount_minor against treasury postings.
          await tx.query(
            `INSERT INTO public.cash_receipts (
               id, accounting_entity_id, site_id, document_number, receipt_date,
               currency_code, exchange_rate, amount_minor, base_amount_minor, journal_entry_id,
               party_link_id, fiscal_period_id, cash_account_id, bank_account_id,
               reference, notes, draft_id, idempotency_key, request_hash,
               entity_name_snapshot, legal_entity_id, legal_entity_name_snapshot,
               site_code_snapshot, site_name_snapshot,
               created_by_user_id, created_by_name, created_by_role, created_at_utc,
               updated_by_user_id, updated_by_name, updated_at_utc,
               approved_by_user_id, approved_by_name, approved_at_utc
             ) VALUES (
               $1,$2,$3,$4,$5,$6,$7,$8::bigint,$9::bigint,$10,NULL,$11,$12,$13,$14,$15,NULL,$16,$17,
               $18,$19,$20,$21,$22,$23,$24,$25,$26,$23,$24,$26,$23,$24,$26
             )`,
            [
              receiptId,
              aeId,
              ctx.entity.site_id,
              rcptNumber,
              payload.receipt_date,
              contract.currency_code,
              conv.normalizedRate,
              amountMinor.toString(),
              conv.baseAmountMinor.toString(),
              je.id,
              payload.fiscal_period_id,
              payload.cash_account_id ?? null,
              payload.bank_account_id ?? null,
              payload.reference ?? contract.contract_number,
              payload.notes ?? `Rental security deposit for ${contract.contract_number}`,
              idempotencyKey,
              requestHash,
              ctx.entity.accounting_entity_name,
              ctx.entity.legal_entity_id,
              ctx.entity.legal_entity_name,
              ctx.entity.site_code,
              ctx.entity.site_name,
              ctx.actor.user_id,
              ctx.actor.display_name,
              ctx.actor.role_code,
              nowUtcIso,
            ]
          );

          const depTxId = randomUUID();
          await tx.query(
            `INSERT INTO public.rental_deposit_transactions (
               id, accounting_entity_id, rental_contract_id, kind, amount_minor, base_amount_minor,
               liability_base_amount_minor, currency_code, exchange_rate, cash_receipt_id, payment_id,
               journal_entry_id, notes, idempotency_key, created_by_user_id, created_at_utc
             ) VALUES ($1,$2,$3,'collect',$4::bigint,$5::bigint,$5::bigint,$6,$7,$8,NULL,$9,$10,$11,$12,$13)`,
            [
              depTxId,
              aeId,
              contractId,
              amountMinor.toString(),
              conv.baseAmountMinor.toString(),
              contract.currency_code,
              conv.normalizedRate,
              receiptId,
              je.id,
              payload.notes ?? null,
              idempotencyKey,
              ctx.actor.user_id,
              nowUtcIso,
            ]
          );

          await appendAudit(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "cash_receipt.post",
            entityTable: "cash_receipts",
            entityId: receiptId,
            documentNumber: rcptNumber,
            summary: `Posted M28 cash receipt ${rcptNumber} for rental deposit (${contract.contract_number})`,
            requestId: meta.request_id,
          });
          await appendAudit(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "rental_deposit.collect",
            entityTable: "rental_deposit_transactions",
            entityId: depTxId,
            documentNumber: contract.contract_number,
            summary: `Collected refundable deposit ${amountMinor.toString()} ${contract.currency_code} (${conv.baseAmountMinor.toString()} ${base.code})`,
            requestId: meta.request_id,
          });

          const totalCollectedAfter = safeAdd(alreadyCollected, amountMinor);
          const body = {
            ok: true as const,
            command_id: commandId,
            resource_id: depTxId,
            result_version: 1,
            operation_state: "CLOUD_POSTED" as const,
            data: {
              id: depTxId,
              rental_contract_id: contractId,
              kind: "collect",
              cash_receipt_id: receiptId,
              cash_receipt_document_number: rcptNumber,
              journal_entry_id: je.id,
              currency_code: contract.currency_code,
              exchange_rate: conv.normalizedRate,
              amount_minor: amountMinor.toString(),
              base_amount_minor: conv.baseAmountMinor.toString(),
              deposit_collected_minor: totalCollectedAfter.toString(),
            },
            meta,
          };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, depTxId, body, ctx.actor.user_id);
          return { statusCode: 201 as const, body };
        }, ctx.actor.user_id);
      } catch (err) {
        handleRentalPgError(err);
      }
    },

    async settleRentalDeposit({ ctx, contractId, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const head = await tx.query<RentalContractRow>(
            `SELECT * FROM public.rental_contracts WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, contractId]
          );
          const contract = head.rows[0];
          if (!contract) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental contract not found.");
          }
          if (contract.status !== "active") {
            throw conflict("Security deposit may only be settled on an active rental contract.", "RENTAL_CONTRACT_NOT_ACTIVE");
          }

          await assertOpenFiscalPeriodInTx(tx, aeId, payload.fiscal_period_id, payload.settlement_date);

          const depRows = await tx.query<{
            kind: "collect" | "refund" | "forfeit";
            amount_minor: string;
            liability_base_amount_minor: string;
          }>(
            `SELECT kind, amount_minor::text, liability_base_amount_minor::text
             FROM public.rental_deposit_transactions
             WHERE accounting_entity_id = $1 AND rental_contract_id = $2`,
            [aeId, contractId]
          );

          let collectedMinor = 0n;
          let collectedLiabBase = 0n;
          let settledMinor = 0n;
          let settledLiabBase = 0n;
          for (const row of depRows.rows) {
            const amt = asMinor(row.amount_minor, "dep.amount_minor");
            const liabBase = asMinor(row.liability_base_amount_minor, "dep.liability_base_amount_minor");
            if (row.kind === "collect") {
              collectedMinor = safeAdd(collectedMinor, amt);
              collectedLiabBase = safeAdd(collectedLiabBase, liabBase);
            } else {
              settledMinor = safeAdd(settledMinor, amt);
              settledLiabBase = safeAdd(settledLiabBase, liabBase);
            }
          }

          const remainingMinor = safeSubtract(collectedMinor, settledMinor);
          const remainingLiabBase = safeSubtract(collectedLiabBase, settledLiabBase);
          const refundMinor = asMinor(payload.refund_minor ?? "0", "refund_minor");
          const forfeitMinor = asMinor(payload.forfeit_minor ?? "0", "forfeit_minor");
          const settleTotal = safeAdd(refundMinor, forfeitMinor);
          if (settleTotal <= 0n) {
            throw new MizanApiError("VALIDATION_FAILED", "refund_minor + forfeit_minor must be positive.");
          }
          if (settleTotal > remainingMinor) {
            throw conflict(
              "Security deposit settlement exceeds actual collected remaining deposit balance.",
              "DEPOSIT_OVER_SETTLEMENT"
            );
          }

          const base = await getBaseCurrencyInTx(tx, aeId);
          const txnScale = await getCurrencyScaleInTx(tx, aeId, contract.currency_code);
          const settlementRate =
            contract.currency_code === base.code ? "1.000000" : normalizeExchangeRate(payload.exchange_rate);
          if (
            contract.currency_code === base.code &&
            normalizeExchangeRate(payload.exchange_rate) !== "1.000000"
          ) {
            throw new MizanApiError("VALIDATION_FAILED", "Base-currency deposit settlement exchange_rate must be 1.000000.");
          }

          const settleLiabBase =
            settleTotal === remainingMinor
              ? remainingLiabBase
              : divideRoundHalfAway(remainingLiabBase * settleTotal, remainingMinor);
          const refundLiabBase =
            refundMinor === 0n
              ? 0n
              : forfeitMinor === 0n
                ? settleLiabBase
                : divideRoundHalfAway(settleLiabBase * refundMinor, settleTotal);
          const forfeitLiabBase = safeSubtract(settleLiabBase, refundLiabBase);

          const depositLiabAccId = String(contract.security_deposit_liability_account_id ?? "");
          await resolveAccountChecked(tx, aeId, depositLiabAccId, base.code, "security_deposit_liability_account");

          let paymentId: string | null = null;
          let paymentNumber: string | null = null;
          let refundJeId: string | null = null;
          let refundTxId: string | null = null;
          let refundCashBase = 0n;
          let forfeitJeId: string | null = null;
          let forfeitTxId: string | null = null;
          let forfeitRevBase = 0n;

          const loadFxAccounts = async () => {
            const maps = await loadPostingMaps(tx, aeId);
            const fxClearing = maps.get("fx_clearing");
            const realizedFx = maps.get("realized_fx_gain_loss");
            if (!fxClearing || !realizedFx) {
              throw conflict(
                "FX posting maps ('fx_clearing' and 'realized_fx_gain_loss') are required for FX deposit settlement.",
                "POSTING_MAP_MISSING"
              );
            }
            await resolveAccountChecked(tx, aeId, fxClearing, base.code, "fx_clearing");
            await resolveAccountChecked(tx, aeId, realizedFx, base.code, "realized_fx_gain_loss");
            return { fxClearing, realizedFx };
          };

          if (refundMinor > 0n) {
            if (!payload.payment_source_type) {
              throw new MizanApiError("VALIDATION_FAILED", "payment_source_type is required when refund_minor > 0.");
            }
            const treasury = await resolveTreasurySourceInTx(
              tx,
              aeId,
              payload.payment_source_type,
              payload.cash_account_id,
              payload.bank_account_id,
              contract.currency_code
            );
            await resolveAccountChecked(tx, aeId, treasury.ledgerAccountId, base.code, "treasury_account");

            const refundCashConv = buildConversionSafeBaseAmount(refundMinor, settlementRate, txnScale, base.minorUnitScale);
            refundCashBase = refundCashConv.baseAmountMinor;
            if (refundCashBase <= 0n || refundLiabBase <= 0n) {
              throw new MizanApiError("VALIDATION_FAILED", "Refund FX conversion rounded to zero base minor units.");
            }
            const carryingRate = formatImpliedRate(refundLiabBase, refundMinor, txnScale, base.minorUnitScale);
            const fxDelta = safeSubtract(refundCashBase, refundLiabBase);

            const jLines: RentalJournalLine[] = [
              {
                accountId: depositLiabAccId,
                currencyCode: contract.currency_code,
                amountMinor: refundMinor,
                exchangeRate: carryingRate,
                baseAmountMinor: refundLiabBase,
                isFxPosition: false,
                costCenterId: null,
                memo: `Refund deposit liability (${contract.contract_number})`,
              },
              {
                accountId: treasury.ledgerAccountId,
                currencyCode: contract.currency_code,
                amountMinor: -refundMinor,
                exchangeRate: refundCashConv.normalizedRate,
                baseAmountMinor: -refundCashBase,
                isFxPosition: false,
                costCenterId: null,
                memo: `Deposit refund cash/bank outflow (${contract.contract_number})`,
              },
            ];
            if (fxDelta !== 0n) {
              const { fxClearing, realizedFx } = await loadFxAccounts();
              const clearBase = safeSubtract(0n, fxDelta);
              jLines.push(
                {
                  accountId: fxClearing,
                  currencyCode: contract.currency_code,
                  amountMinor: refundMinor,
                  exchangeRate: refundCashConv.normalizedRate,
                  baseAmountMinor: refundCashBase,
                  isFxPosition: false,
                  costCenterId: null,
                  memo: `Deposit refund FX clearing at settlement rate`,
                },
                {
                  accountId: fxClearing,
                  currencyCode: contract.currency_code,
                  amountMinor: -refundMinor,
                  exchangeRate: carryingRate,
                  baseAmountMinor: -refundLiabBase,
                  isFxPosition: false,
                  costCenterId: null,
                  memo: `Deposit refund FX clearing at carrying rate`,
                },
                {
                  accountId: fxClearing,
                  currencyCode: base.code,
                  amountMinor: clearBase,
                  exchangeRate: "1.000000",
                  baseAmountMinor: clearBase,
                  isFxPosition: false,
                  costCenterId: null,
                  memo: `Deposit refund realized FX clearing`,
                },
                {
                  accountId: realizedFx,
                  currencyCode: base.code,
                  amountMinor: fxDelta,
                  exchangeRate: "1.000000",
                  baseAmountMinor: fxDelta,
                  isFxPosition: false,
                  costCenterId: null,
                  memo: `Deposit refund realized FX gain/loss`,
                }
              );
            }

            paymentId = randomUUID();
            const paySeq = await allocateSeq(tx, aeId, ctx.entity.site_code, "PAY");
            paymentNumber = formatDocumentNumber("PAY", ctx.entity.site_code, paySeq);

            const refundJe = await insertRentalJournalInTx(tx, {
              ctx,
              periodId: payload.fiscal_period_id,
              entryDate: payload.settlement_date,
              description: `Rental deposit M28 refund ${paymentNumber} (${contract.contract_number})`,
              idempotencyKey: `rental-dep-refund-je:${idempotencyKey}`,
              requestHash,
              baseCode: base.code,
              lines: jLines,
              nowUtcIso,
            });
            refundJeId = refundJe.id;

            // CRITICAL: party_link_id = NULL so deposit refund does not enter v_reconciliation_ap!
            await tx.query(
              `INSERT INTO public.payments (
                 id, accounting_entity_id, site_id, document_number, party_link_id, fiscal_period_id, payment_date,
                 currency_code, exchange_rate, amount_minor, base_amount_minor, cash_account_id, bank_account_id,
                 payment_method, external_reference, provider_confirmation_status, status, workflow_status, notes,
                 idempotency_key, request_hash, version, entity_name_snapshot, legal_entity_id, legal_entity_name_snapshot,
                 site_code_snapshot, site_name_snapshot, created_by_user_id, created_by_name, created_by_role, created_at_utc,
                 updated_by_user_id, updated_by_name, updated_at_utc
               ) VALUES (
                 $1,$2,$3,$4,NULL,$5,$6,$7,$8,$9::bigint,$10::bigint,$11,$12,$13,$14,'not_applicable',
                 'draft','draft',$15,$16,$17,1,$18,$19,$20,$21,$22,$23,$24,$25,$26,$23,$24,$26
               )`,
              [
                paymentId,
                aeId,
                ctx.entity.site_id,
                paymentNumber,
                payload.fiscal_period_id,
                payload.settlement_date,
                contract.currency_code,
                refundCashConv.normalizedRate,
                refundMinor.toString(),
                refundCashBase.toString(),
                payload.cash_account_id ?? null,
                payload.bank_account_id ?? null,
                payload.payment_method,
                payload.external_reference ?? contract.contract_number,
                payload.notes ?? `Rental security deposit refund (${contract.contract_number})`,
                idempotencyKey,
                requestHash,
                ctx.entity.accounting_entity_name,
                ctx.entity.legal_entity_id,
                ctx.entity.legal_entity_name,
                ctx.entity.site_code,
                ctx.entity.site_name,
                ctx.actor.user_id,
                ctx.actor.display_name,
                ctx.actor.role_code,
                nowUtcIso,
              ]
            );
            await tx.query(
              `INSERT INTO public.voucher_lines (
                 accounting_entity_id, voucher_type, voucher_id, line_no, account_id, amount_minor, memo
               ) VALUES ($1,'payment',$2,1,$3,$4::bigint,$5)`,
              [aeId, paymentId, depositLiabAccId, refundMinor.toString(), `Deposit refund voucher (${contract.contract_number})`]
            );
            await tx.query(
              `UPDATE public.payments
               SET status = 'posted', workflow_status = 'posted', journal_entry_id = $3,
                   base_amount_minor = $4::bigint, version = version + 1,
                   updated_by_user_id = $5, updated_by_name = $6, updated_at_utc = $7
               WHERE accounting_entity_id = $1 AND id = $2`,
              [aeId, paymentId, refundJeId, refundCashBase.toString(), ctx.actor.user_id, ctx.actor.display_name, nowUtcIso]
            );

            refundTxId = randomUUID();
            await tx.query(
              `INSERT INTO public.rental_deposit_transactions (
                 id, accounting_entity_id, rental_contract_id, kind, amount_minor, base_amount_minor,
                 liability_base_amount_minor, currency_code, exchange_rate, cash_receipt_id, payment_id,
                 journal_entry_id, notes, idempotency_key, created_by_user_id, created_at_utc
               ) VALUES ($1,$2,$3,'refund',$4::bigint,$5::bigint,$6::bigint,$7,$8,NULL,$9,$10,$11,$12,$13,$14)`,
              [
                refundTxId,
                aeId,
                contractId,
                refundMinor.toString(),
                refundCashBase.toString(),
                refundLiabBase.toString(),
                contract.currency_code,
                refundCashConv.normalizedRate,
                paymentId,
                refundJeId,
                payload.notes ?? null,
                forfeitMinor > 0n ? `${idempotencyKey}:refund` : idempotencyKey,
                ctx.actor.user_id,
                nowUtcIso,
              ]
            );

            await appendAudit(tx, {
              aeId,
              siteId: ctx.entity.site_id,
              actorUserId: ctx.actor.user_id,
              actorName: ctx.actor.display_name,
              actorRole: ctx.actor.role_code,
              action: "payment.post",
              entityTable: "payments",
              entityId: paymentId,
              documentNumber: paymentNumber,
              summary: `Posted M28 payment ${paymentNumber} for rental deposit refund (${contract.contract_number})`,
              requestId: meta.request_id,
            });
          }

          if (forfeitMinor > 0n) {
            const forfeitureAccId = String(
              contract.deposit_forfeiture_income_account_id ?? contract.rental_revenue_account_id ?? ""
            );
            await resolveAccountChecked(tx, aeId, forfeitureAccId, base.code, "deposit_forfeiture_income_account");
            const forfeitConv = buildConversionSafeBaseAmount(forfeitMinor, settlementRate, txnScale, base.minorUnitScale);
            forfeitRevBase = forfeitConv.baseAmountMinor;
            if (forfeitRevBase <= 0n || forfeitLiabBase <= 0n) {
              throw new MizanApiError("VALIDATION_FAILED", "Forfeiture FX conversion rounded to zero base minor units.");
            }
            const carryingRate = formatImpliedRate(forfeitLiabBase, forfeitMinor, txnScale, base.minorUnitScale);
            const fxDelta = safeSubtract(forfeitRevBase, forfeitLiabBase);

            const jLines: RentalJournalLine[] = [
              {
                accountId: depositLiabAccId,
                currencyCode: contract.currency_code,
                amountMinor: forfeitMinor,
                exchangeRate: carryingRate,
                baseAmountMinor: forfeitLiabBase,
                isFxPosition: false,
                costCenterId: null,
                memo: `Forfeit deposit liability (${contract.contract_number})`,
              },
              {
                accountId: forfeitureAccId,
                currencyCode: contract.currency_code,
                amountMinor: -forfeitMinor,
                exchangeRate: forfeitConv.normalizedRate,
                baseAmountMinor: -forfeitRevBase,
                isFxPosition: false,
                costCenterId: contract.cost_center_id,
                memo: `Deposit forfeiture income (${contract.contract_number})`,
              },
            ];
            if (fxDelta !== 0n) {
              const { fxClearing, realizedFx } = await loadFxAccounts();
              const clearBase = safeSubtract(0n, fxDelta);
              jLines.push(
                {
                  accountId: fxClearing,
                  currencyCode: contract.currency_code,
                  amountMinor: forfeitMinor,
                  exchangeRate: forfeitConv.normalizedRate,
                  baseAmountMinor: forfeitRevBase,
                  isFxPosition: false,
                  costCenterId: null,
                  memo: `Deposit forfeiture FX clearing at settlement rate`,
                },
                {
                  accountId: fxClearing,
                  currencyCode: contract.currency_code,
                  amountMinor: -forfeitMinor,
                  exchangeRate: carryingRate,
                  baseAmountMinor: -forfeitLiabBase,
                  isFxPosition: false,
                  costCenterId: null,
                  memo: `Deposit forfeiture FX clearing at carrying rate`,
                },
                {
                  accountId: fxClearing,
                  currencyCode: base.code,
                  amountMinor: clearBase,
                  exchangeRate: "1.000000",
                  baseAmountMinor: clearBase,
                  isFxPosition: false,
                  costCenterId: null,
                  memo: `Deposit forfeiture realized FX clearing`,
                },
                {
                  accountId: realizedFx,
                  currencyCode: base.code,
                  amountMinor: fxDelta,
                  exchangeRate: "1.000000",
                  baseAmountMinor: fxDelta,
                  isFxPosition: false,
                  costCenterId: null,
                  memo: `Deposit forfeiture realized FX gain/loss`,
                }
              );
            }

            const forfeitJe = await insertRentalJournalInTx(tx, {
              ctx,
              periodId: payload.fiscal_period_id,
              entryDate: payload.settlement_date,
              description: `Rental deposit forfeiture (${contract.contract_number})`,
              idempotencyKey: `rental-dep-forfeit-je:${idempotencyKey}`,
              requestHash,
              baseCode: base.code,
              lines: jLines,
              nowUtcIso,
            });
            forfeitJeId = forfeitJe.id;

            forfeitTxId = randomUUID();
            await tx.query(
              `INSERT INTO public.rental_deposit_transactions (
                 id, accounting_entity_id, rental_contract_id, kind, amount_minor, base_amount_minor,
                 liability_base_amount_minor, currency_code, exchange_rate, cash_receipt_id, payment_id,
                 journal_entry_id, notes, idempotency_key, created_by_user_id, created_at_utc
               ) VALUES ($1,$2,$3,'forfeit',$4::bigint,$5::bigint,$6::bigint,$7,$8,NULL,NULL,$9,$10,$11,$12,$13)`,
              [
                forfeitTxId,
                aeId,
                contractId,
                forfeitMinor.toString(),
                forfeitRevBase.toString(),
                forfeitLiabBase.toString(),
                contract.currency_code,
                forfeitConv.normalizedRate,
                forfeitJeId,
                payload.notes ?? null,
                refundMinor > 0n ? `${idempotencyKey}:forfeit` : idempotencyKey,
                ctx.actor.user_id,
                nowUtcIso,
              ]
            );
          }

          await appendAudit(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "rental_deposit.settle",
            entityTable: "rental_contracts",
            entityId: contractId,
            documentNumber: contract.contract_number,
            summary: `Settled deposit for ${contract.contract_number}: refund=${refundMinor.toString()}, forfeit=${forfeitMinor.toString()}`,
            requestId: meta.request_id,
          });

          const remainingAfter = safeSubtract(remainingMinor, settleTotal);
          const primaryId = refundTxId ?? forfeitTxId ?? contractId;
          const body = {
            ok: true as const,
            command_id: commandId,
            resource_id: primaryId,
            result_version: 1,
            operation_state: "CLOUD_POSTED" as const,
            data: {
              rental_contract_id: contractId,
              refund_transaction_id: refundTxId,
              payment_id: paymentId,
              payment_document_number: paymentNumber,
              refund_journal_entry_id: refundJeId,
              refund_minor: refundMinor.toString(),
              refund_base_amount_minor: refundCashBase.toString(),
              forfeit_transaction_id: forfeitTxId,
              forfeit_journal_entry_id: forfeitJeId,
              forfeit_minor: forfeitMinor.toString(),
              forfeit_base_amount_minor: forfeitRevBase.toString(),
              deposit_held_minor: remainingAfter.toString(),
            },
            meta,
          };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, primaryId, body, ctx.actor.user_id);
          return { statusCode: 201 as const, body };
        }, ctx.actor.user_id);
      } catch (err) {
        handleRentalPgError(err);
      }
    },

    async closeRentalContract({ ctx, contractId, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const preRes = await tx.query<{ rental_asset_id: string }>(
            `SELECT rental_asset_id FROM public.rental_contracts WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, contractId]
          );
          const preRow = preRes.rows[0];
          if (!preRow) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental contract not found.");
          }

          const assetRes = await tx.query<{ id: string }>(
            `SELECT id FROM public.rental_assets WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, preRow.rental_asset_id]
          );
          if (!assetRes.rows[0]) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental asset not found.");
          }

          const head = await tx.query<RentalContractRow>(
            `SELECT * FROM public.rental_contracts WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, contractId]
          );
          const contract = head.rows[0];
          if (!contract || contract.rental_asset_id !== preRow.rental_asset_id) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental contract not found.");
          }
          if (contract.status !== "active") {
            throw conflict("Only active rental contracts may be closed.", "RENTAL_CONTRACT_NOT_ACTIVE");
          }

          const openInst = await tx.query<{ cnt: number }>(
            `SELECT COUNT(*)::int AS cnt FROM public.rental_installments
             WHERE accounting_entity_id = $1 AND rental_contract_id = $2 AND status IN ('due', 'partial')`,
            [aeId, contractId]
          );
          if (Number(openInst.rows[0]?.cnt ?? 0) > 0) {
            throw conflict(
              "Cannot close contract while uncollected/unwaived installments remain open.",
              "OPEN_INSTALLMENTS_REMAIN"
            );
          }

          const depBal = await tx.query<{ held: string }>(
            `SELECT (
               COALESCE(SUM(amount_minor) FILTER (WHERE kind = 'collect'), 0)
               - COALESCE(SUM(amount_minor) FILTER (WHERE kind IN ('refund', 'forfeit')), 0)
             )::text AS held
             FROM public.rental_deposit_transactions
             WHERE accounting_entity_id = $1 AND rental_contract_id = $2`,
            [aeId, contractId]
          );
          if (BigInt(depBal.rows[0]?.held ?? "0") !== 0n) {
            throw conflict(
              "Cannot close contract while a refundable security deposit balance remains unsettled.",
              "OPEN_DEPOSIT_BALANCE"
            );
          }

          const nextAssetStatus = payload.next_asset_status ?? "available";
          await tx.query(
            `UPDATE public.rental_contracts
             SET status = 'closed', closed_by_user_id = $3, closed_at_utc = $4, updated_at_utc = $4
             WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, contractId, ctx.actor.user_id, nowUtcIso]
          );
          await tx.query(
            `UPDATE public.rental_assets SET status = $3, updated_at_utc = $4
             WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, contract.rental_asset_id, nextAssetStatus, nowUtcIso]
          );

          await appendAudit(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "rental_contract.close",
            entityTable: "rental_contracts",
            entityId: contractId,
            documentNumber: contract.contract_number,
            summary: `Closed rental contract ${contract.contract_number}; asset -> ${nextAssetStatus}`,
            requestId: meta.request_id,
          });

          const body = {
            ok: true as const,
            command_id: commandId,
            resource_id: contractId,
            result_version: 2,
            operation_state: "CLOUD_POSTED" as const,
            data: {
              id: contractId,
              contract_number: contract.contract_number,
              status: "closed",
              rental_asset_id: contract.rental_asset_id,
              asset_status: nextAssetStatus,
              closed_by_user_id: ctx.actor.user_id,
              closed_at_utc: nowUtcIso,
            },
            meta,
          };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, contractId, body, ctx.actor.user_id);
          return { statusCode: 200 as const, body };
        }, ctx.actor.user_id);
      } catch (err) {
        handleRentalPgError(err);
      }
    },

    async terminateRentalContract({ ctx, contractId, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const preRes = await tx.query<{ rental_asset_id: string }>(
            `SELECT rental_asset_id FROM public.rental_contracts WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, contractId]
          );
          const preRow = preRes.rows[0];
          if (!preRow) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental contract not found.");
          }

          const assetRes = await tx.query<{ id: string }>(
            `SELECT id FROM public.rental_assets WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, preRow.rental_asset_id]
          );
          if (!assetRes.rows[0]) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental asset not found.");
          }

          const head = await tx.query<RentalContractRow>(
            `SELECT * FROM public.rental_contracts WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, contractId]
          );
          const contract = head.rows[0];
          if (!contract || contract.rental_asset_id !== preRow.rental_asset_id) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental contract not found.");
          }
          if (contract.status !== "active") {
            throw conflict("Only active rental contracts may be terminated.", "RENTAL_CONTRACT_NOT_ACTIVE");
          }

          const depBal = await tx.query<{ held: string }>(
            `SELECT (
               COALESCE(SUM(amount_minor) FILTER (WHERE kind = 'collect'), 0)
               - COALESCE(SUM(amount_minor) FILTER (WHERE kind IN ('refund', 'forfeit')), 0)
             )::text AS held
             FROM public.rental_deposit_transactions
             WHERE accounting_entity_id = $1 AND rental_contract_id = $2`,
            [aeId, contractId]
          );
          if (BigInt(depBal.rows[0]?.held ?? "0") !== 0n) {
            throw conflict(
              "Settle refundable security deposit balance before terminating the rental contract.",
              "OPEN_DEPOSIT_BALANCE"
            );
          }

          // Accrued-unpaid or partially collected installments cannot be silently waived without financial settlement.
          const unsettledAccrued = await tx.query<{ cnt: number }>(
            `SELECT COUNT(*)::int AS cnt
             FROM public.rental_installments
             WHERE accounting_entity_id = $1 AND rental_contract_id = $2
               AND (status = 'partial' OR (status = 'due' AND journal_entry_id IS NOT NULL))`,
            [aeId, contractId]
          );
          if (Number(unsettledAccrued.rows[0]?.cnt ?? 0) > 0) {
            throw conflict(
              "Accrued or partially paid installments must be collected before early termination.",
              "UNSETTLED_ACCRUED_INSTALLMENTS"
            );
          }

          const waiveRes = await tx.query<{ id: string }>(
            `UPDATE public.rental_installments
             SET status = 'waived', waived_at_utc = $3, waived_reason = $4
             WHERE accounting_entity_id = $1 AND rental_contract_id = $2
               AND status = 'due' AND journal_entry_id IS NULL
             RETURNING id`,
            [aeId, contractId, nowUtcIso, payload.termination_reason]
          );

          const nextAssetStatus = payload.next_asset_status ?? "available";
          await tx.query(
            `UPDATE public.rental_contracts
             SET status = 'terminated',
                 terminated_by_user_id = $3,
                 terminated_at_utc = $4,
                 termination_reason = $5,
                 updated_at_utc = $4
             WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, contractId, ctx.actor.user_id, nowUtcIso, payload.termination_reason]
          );
          await tx.query(
            `UPDATE public.rental_assets SET status = $3, updated_at_utc = $4
             WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, contract.rental_asset_id, nextAssetStatus, nowUtcIso]
          );

          await appendAudit(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "rental_contract.terminate",
            entityTable: "rental_contracts",
            entityId: contractId,
            documentNumber: contract.contract_number,
            summary: `Terminated rental contract ${contract.contract_number} (waived ${waiveRes.rows.length} unaccrued installments): ${payload.termination_reason}`,
            requestId: meta.request_id,
          });

          const body = {
            ok: true as const,
            command_id: commandId,
            resource_id: contractId,
            result_version: 2,
            operation_state: "CLOUD_POSTED" as const,
            data: {
              id: contractId,
              contract_number: contract.contract_number,
              status: "terminated",
              waived_installments_count: waiveRes.rows.length,
              rental_asset_id: contract.rental_asset_id,
              asset_status: nextAssetStatus,
              terminated_by_user_id: ctx.actor.user_id,
              terminated_at_utc: nowUtcIso,
              termination_reason: payload.termination_reason,
            },
            meta,
          };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, contractId, body, ctx.actor.user_id);
          return { statusCode: 200 as const, body };
        }, ctx.actor.user_id);
      } catch (err) {
        handleRentalPgError(err);
      }
    },

    async accrueRentalInstallment({ ctx, contractId, installmentId, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const cRes = await tx.query<RentalContractRow>(
            `SELECT * FROM public.rental_contracts WHERE accounting_entity_id = $1 AND id = $2 FOR SHARE`,
            [aeId, contractId]
          );
          const contract = cRes.rows[0];
          if (!contract) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental contract not found.");
          }
          if (contract.status !== "active") {
            throw conflict("Only installments on an active rental contract may be accrued.", "RENTAL_CONTRACT_NOT_ACTIVE");
          }

          const iRes = await tx.query<{
            id: string;
            installment_no: number;
            due_date: unknown;
            currency_code: string | null;
            amount_due_minor: string;
            amount_collected_minor: string;
            status: string;
            journal_entry_id: string | null;
          }>(
            `SELECT id, installment_no, due_date, currency_code, amount_due_minor::text,
                    amount_collected_minor::text, status, journal_entry_id
             FROM public.rental_installments
             WHERE accounting_entity_id = $1 AND rental_contract_id = $2 AND id = $3
             FOR UPDATE`,
            [aeId, contractId, installmentId]
          );
          const inst = iRes.rows[0];
          if (!inst) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental installment not found.");
          }
          if (inst.journal_entry_id !== null) {
            throw conflict("Rental installment has already been accrued.", "INSTALLMENT_ALREADY_ACCRUED");
          }
          if (inst.status !== "due") {
            throw conflict(
              `Rental installment in status '${inst.status}' cannot be accrued.`,
              "INSTALLMENT_NOT_DUE"
            );
          }

          await assertOpenFiscalPeriodInTx(tx, aeId, payload.fiscal_period_id, payload.accrual_date);

          const base = await getBaseCurrencyInTx(tx, aeId);
          const instCurrency = inst.currency_code ?? contract.currency_code;
          const txnScale = await getCurrencyScaleInTx(tx, aeId, instCurrency);
          const rate = instCurrency === base.code ? "1.000000" : normalizeExchangeRate(payload.exchange_rate);
          if (instCurrency === base.code && normalizeExchangeRate(payload.exchange_rate) !== "1.000000") {
            throw new MizanApiError("VALIDATION_FAILED", "Base-currency installment accrual exchange_rate must be 1.000000.");
          }

          const amountDue = asMinor(inst.amount_due_minor, "amount_due_minor");
          const conv = buildConversionSafeBaseAmount(amountDue, rate, txnScale, base.minorUnitScale);
          if (conv.baseAmountMinor <= 0n) {
            throw new MizanApiError("VALIDATION_FAILED", "Installment accrual conversion rounded to zero base minor units.");
          }

          const receivableAccId = String(contract.rental_receivable_account_id ?? "");
          const revenueAccId = String(contract.rental_revenue_account_id ?? "");
          await resolveAccountChecked(tx, aeId, receivableAccId, base.code, "rental_receivable_account");
          await resolveAccountChecked(tx, aeId, revenueAccId, base.code, "rental_revenue_account");

          const je = await insertRentalJournalInTx(tx, {
            ctx,
            periodId: payload.fiscal_period_id,
            entryDate: payload.accrual_date,
            description: `Rental installment accrual #${inst.installment_no} (${contract.contract_number})`,
            idempotencyKey: `rental-inst-accrue-je:${idempotencyKey}`,
            requestHash,
            baseCode: base.code,
            lines: [
              {
                accountId: receivableAccId,
                currencyCode: instCurrency,
                amountMinor: amountDue,
                exchangeRate: conv.normalizedRate,
                baseAmountMinor: conv.baseAmountMinor,
                isFxPosition: false,
                costCenterId: contract.cost_center_id,
                memo: `Rental receivable ${contract.contract_number} #${inst.installment_no}`,
              },
              {
                accountId: revenueAccId,
                currencyCode: instCurrency,
                amountMinor: -amountDue,
                exchangeRate: conv.normalizedRate,
                baseAmountMinor: -conv.baseAmountMinor,
                isFxPosition: false,
                costCenterId: contract.cost_center_id,
                memo: `Rental revenue ${contract.contract_number} #${inst.installment_no}`,
              },
            ],
            nowUtcIso,
          });

          await tx.query(
            `UPDATE public.rental_installments
             SET journal_entry_id = $4,
                 accrual_exchange_rate = $5,
                 accrued_at_utc = $6,
                 currency_code = COALESCE(currency_code, $7)
             WHERE accounting_entity_id = $1 AND rental_contract_id = $2 AND id = $3`,
            [aeId, contractId, installmentId, je.id, conv.normalizedRate, nowUtcIso, instCurrency]
          );

          await appendAudit(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "rental_installment.accrue",
            entityTable: "rental_installments",
            entityId: installmentId,
            documentNumber: `${contract.contract_number}#${inst.installment_no}`,
            summary: `Accrued rental installment #${inst.installment_no} (${amountDue.toString()} ${instCurrency}) as JE ${je.documentNumber}`,
            requestId: meta.request_id,
          });

          const body = {
            ok: true as const,
            command_id: commandId,
            resource_id: installmentId,
            result_version: 2,
            operation_state: "CLOUD_POSTED" as const,
            data: {
              id: installmentId,
              rental_contract_id: contractId,
              installment_no: inst.installment_no,
              currency_code: instCurrency,
              amount_due_minor: amountDue.toString(),
              base_amount_minor: conv.baseAmountMinor.toString(),
              accrual_exchange_rate: conv.normalizedRate,
              journal_entry_id: je.id,
              journal_document_number: je.documentNumber,
              accrued_at_utc: nowUtcIso,
              status: inst.status,
            },
            meta,
          };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, installmentId, body, ctx.actor.user_id);
          return { statusCode: 200 as const, body };
        }, ctx.actor.user_id);
      } catch (err) {
        handleRentalPgError(err);
      }
    },

    async collectRentalInstallment({ ctx, contractId, installmentId, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const cRes = await tx.query<RentalContractRow>(
            `SELECT * FROM public.rental_contracts WHERE accounting_entity_id = $1 AND id = $2 FOR SHARE`,
            [aeId, contractId]
          );
          const contract = cRes.rows[0];
          if (!contract) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental contract not found.");
          }
          if (contract.status !== "active") {
            throw conflict("Installments may only be collected on an active rental contract.", "RENTAL_CONTRACT_NOT_ACTIVE");
          }

          const iRes = await tx.query<{
            id: string;
            installment_no: number;
            currency_code: string | null;
            amount_due_minor: string;
            amount_collected_minor: string;
            status: string;
            journal_entry_id: string | null;
            accrual_exchange_rate: string | null;
          }>(
            `SELECT id, installment_no, currency_code, amount_due_minor::text,
                    amount_collected_minor::text, status, journal_entry_id, accrual_exchange_rate::text
             FROM public.rental_installments
             WHERE accounting_entity_id = $1 AND rental_contract_id = $2 AND id = $3
             FOR UPDATE`,
            [aeId, contractId, installmentId]
          );
          const inst = iRes.rows[0];
          if (!inst) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental installment not found.");
          }
          if (inst.status !== "due" && inst.status !== "partial") {
            throw conflict(
              `Rental installment in status '${inst.status}' cannot be collected.`,
              "INSTALLMENT_ALREADY_SETTLED"
            );
          }
          if (!inst.journal_entry_id || !inst.accrual_exchange_rate) {
            throw conflict(
              "Rental installment must be accrued before cash receipt collection.",
              "INSTALLMENT_NOT_ACCRUED"
            );
          }

          const amountDue = asMinor(inst.amount_due_minor, "amount_due_minor");
          const alreadyCollected = asMinor(inst.amount_collected_minor, "amount_collected_minor");
          const amountMinor = asMinor(payload.amount_minor, "amount_minor");
          const nextCollected = safeAdd(alreadyCollected, amountMinor);
          if (nextCollected > amountDue) {
            throw conflict(
              "Installment collection exceeds remaining amount_due_minor.",
              "OVER_COLLECTION_FORBIDDEN"
            );
          }

          await assertOpenFiscalPeriodInTx(tx, aeId, payload.fiscal_period_id, payload.receipt_date);

          const base = await getBaseCurrencyInTx(tx, aeId);
          const instCurrency = inst.currency_code ?? contract.currency_code;
          const txnScale = await getCurrencyScaleInTx(tx, aeId, instCurrency);
          const collectRate =
            instCurrency === base.code ? "1.000000" : normalizeExchangeRate(payload.exchange_rate);
          if (instCurrency === base.code && normalizeExchangeRate(payload.exchange_rate) !== "1.000000") {
            throw new MizanApiError("VALIDATION_FAILED", "Base-currency collection exchange_rate must be 1.000000.");
          }

          const treasury = await resolveTreasurySourceInTx(
            tx,
            aeId,
            payload.payment_source_type,
            payload.cash_account_id,
            payload.bank_account_id,
            instCurrency
          );
          const receivableAccId = String(contract.rental_receivable_account_id ?? "");
          await resolveAccountChecked(tx, aeId, treasury.ledgerAccountId, base.code, "treasury_account");
          await resolveAccountChecked(tx, aeId, receivableAccId, base.code, "rental_receivable_account");

          const cashConv = buildConversionSafeBaseAmount(amountMinor, collectRate, txnScale, base.minorUnitScale);
          const accrualRate = normalizeExchangeRate(inst.accrual_exchange_rate);
          const carryingBefore =
            alreadyCollected === 0n
              ? 0n
              : buildConversionSafeBaseAmount(alreadyCollected, accrualRate, txnScale, base.minorUnitScale).baseAmountMinor;
          const carryingAfter = buildConversionSafeBaseAmount(
            nextCollected,
            accrualRate,
            txnScale,
            base.minorUnitScale
          ).baseAmountMinor;
          const carryingBase = safeSubtract(carryingAfter, carryingBefore);

          if (cashConv.baseAmountMinor <= 0n || carryingBase <= 0n) {
            throw new MizanApiError("VALIDATION_FAILED", "Installment collection FX conversion rounded to zero.");
          }

          const fxDelta = safeSubtract(cashConv.baseAmountMinor, carryingBase);
          const jLines: RentalJournalLine[] = [
            {
              accountId: treasury.ledgerAccountId,
              currencyCode: instCurrency,
              amountMinor,
              exchangeRate: cashConv.normalizedRate,
              baseAmountMinor: cashConv.baseAmountMinor,
              isFxPosition: false,
              costCenterId: null,
              memo: `Rental installment #${inst.installment_no} cash/bank receipt (${contract.contract_number})`,
            },
            {
              accountId: receivableAccId,
              currencyCode: instCurrency,
              amountMinor: -amountMinor,
              exchangeRate: accrualRate,
              baseAmountMinor: -carryingBase,
              isFxPosition: false,
              costCenterId: contract.cost_center_id,
              memo: `Rental receivable settlement #${inst.installment_no} (${contract.contract_number})`,
            },
          ];

          if (fxDelta !== 0n) {
            const maps = await loadPostingMaps(tx, aeId);
            const fxClearing = maps.get("fx_clearing");
            const realizedFx = maps.get("realized_fx_gain_loss");
            if (!fxClearing || !realizedFx) {
              throw conflict(
                "FX posting maps ('fx_clearing' and 'realized_fx_gain_loss') are required for FX installment collection.",
                "POSTING_MAP_MISSING"
              );
            }
            await resolveAccountChecked(tx, aeId, fxClearing, base.code, "fx_clearing");
            await resolveAccountChecked(tx, aeId, realizedFx, base.code, "realized_fx_gain_loss");
            const realizedGainLossSigned = safeSubtract(0n, fxDelta);
            jLines.push(
              {
                accountId: fxClearing,
                currencyCode: instCurrency,
                amountMinor: -amountMinor,
                exchangeRate: cashConv.normalizedRate,
                baseAmountMinor: -cashConv.baseAmountMinor,
                isFxPosition: false,
                costCenterId: null,
                memo: `Installment #${inst.installment_no} FX clearing at collection rate`,
              },
              {
                accountId: fxClearing,
                currencyCode: instCurrency,
                amountMinor: amountMinor,
                exchangeRate: accrualRate,
                baseAmountMinor: carryingBase,
                isFxPosition: false,
                costCenterId: null,
                memo: `Installment #${inst.installment_no} FX clearing at accrual rate`,
              },
              {
                accountId: fxClearing,
                currencyCode: base.code,
                amountMinor: fxDelta,
                exchangeRate: "1.000000",
                baseAmountMinor: fxDelta,
                isFxPosition: false,
                costCenterId: null,
                memo: `Installment #${inst.installment_no} realized FX clearing`,
              },
              {
                accountId: realizedFx,
                currencyCode: base.code,
                amountMinor: realizedGainLossSigned,
                exchangeRate: "1.000000",
                baseAmountMinor: realizedGainLossSigned,
                isFxPosition: false,
                costCenterId: null,
                memo: `Installment #${inst.installment_no} realized FX gain/loss`,
              }
            );
          }

          const receiptId = randomUUID();
          const rcptSeq = await allocateSeq(tx, aeId, ctx.entity.site_code, "RCPT");
          const rcptNumber = formatDocumentNumber("RCPT", ctx.entity.site_code, rcptSeq);

          const je = await insertRentalJournalInTx(tx, {
            ctx,
            periodId: payload.fiscal_period_id,
            entryDate: payload.receipt_date,
            description: `Rental installment M28 receipt ${rcptNumber} (${contract.contract_number} #${inst.installment_no})`,
            idempotencyKey: `rental-inst-collect-je:${idempotencyKey}`,
            requestHash,
            baseCode: base.code,
            lines: jLines,
            nowUtcIso,
          });

          // CRITICAL: party_link_id = NULL so M39 receipt does not enter v_reconciliation_ar!
          await tx.query(
            `INSERT INTO public.cash_receipts (
               id, accounting_entity_id, site_id, document_number, receipt_date,
               currency_code, exchange_rate, amount_minor, base_amount_minor, journal_entry_id,
               party_link_id, fiscal_period_id, cash_account_id, bank_account_id,
               reference, notes, draft_id, idempotency_key, request_hash,
               entity_name_snapshot, legal_entity_id, legal_entity_name_snapshot,
               site_code_snapshot, site_name_snapshot,
               created_by_user_id, created_by_name, created_by_role, created_at_utc,
               updated_by_user_id, updated_by_name, updated_at_utc,
               approved_by_user_id, approved_by_name, approved_at_utc
             ) VALUES (
               $1,$2,$3,$4,$5,$6,$7,$8::bigint,$9::bigint,$10,NULL,$11,$12,$13,$14,$15,NULL,$16,$17,
               $18,$19,$20,$21,$22,$23,$24,$25,$26,$23,$24,$26,$23,$24,$26
             )`,
            [
              receiptId,
              aeId,
              ctx.entity.site_id,
              rcptNumber,
              payload.receipt_date,
              instCurrency,
              cashConv.normalizedRate,
              amountMinor.toString(),
              cashConv.baseAmountMinor.toString(),
              je.id,
              payload.fiscal_period_id,
              payload.cash_account_id ?? null,
              payload.bank_account_id ?? null,
              payload.reference ?? `${contract.contract_number}#${inst.installment_no}`,
              payload.notes ?? `Rental installment #${inst.installment_no} collection`,
              idempotencyKey,
              requestHash,
              ctx.entity.accounting_entity_name,
              ctx.entity.legal_entity_id,
              ctx.entity.legal_entity_name,
              ctx.entity.site_code,
              ctx.entity.site_name,
              ctx.actor.user_id,
              ctx.actor.display_name,
              ctx.actor.role_code,
              nowUtcIso,
            ]
          );

          const collectionId = randomUUID();
          await tx.query(
            `INSERT INTO public.rental_installment_collections (
               id, accounting_entity_id, rental_contract_id, rental_installment_id, cash_receipt_id,
               idempotency_key, currency_code, exchange_rate, amount_minor, base_amount_minor,
               journal_entry_id, created_by_user_id, created_at_utc
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::bigint,$10::bigint,$11,$12,$13)`,
            [
              collectionId,
              aeId,
              contractId,
              installmentId,
              receiptId,
              idempotencyKey,
              instCurrency,
              cashConv.normalizedRate,
              amountMinor.toString(),
              cashConv.baseAmountMinor.toString(),
              je.id,
              ctx.actor.user_id,
              nowUtcIso,
            ]
          );

          const nextStatus = nextCollected === amountDue ? "paid" : "partial";
          await tx.query(
            `UPDATE public.rental_installments
             SET amount_collected_minor = $4::bigint, status = $5
             WHERE accounting_entity_id = $1 AND rental_contract_id = $2 AND id = $3`,
            [aeId, contractId, installmentId, nextCollected.toString(), nextStatus]
          );

          await appendAudit(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "cash_receipt.post",
            entityTable: "cash_receipts",
            entityId: receiptId,
            documentNumber: rcptNumber,
            summary: `Posted M28 cash receipt ${rcptNumber} for rental installment ${contract.contract_number}#${inst.installment_no}`,
            requestId: meta.request_id,
          });
          await appendAudit(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "rental_installment.collect",
            entityTable: "rental_installments",
            entityId: installmentId,
            documentNumber: `${contract.contract_number}#${inst.installment_no}`,
            summary: `Collected ${amountMinor.toString()} ${instCurrency} on installment #${inst.installment_no} -> status=${nextStatus}`,
            requestId: meta.request_id,
          });

          const body = {
            ok: true as const,
            command_id: commandId,
            resource_id: collectionId,
            result_version: 2,
            operation_state: "CLOUD_POSTED" as const,
            data: {
              id: collectionId,
              rental_contract_id: contractId,
              rental_installment_id: installmentId,
              cash_receipt_id: receiptId,
              cash_receipt_document_number: rcptNumber,
              journal_entry_id: je.id,
              currency_code: instCurrency,
              exchange_rate: cashConv.normalizedRate,
              collected_minor: amountMinor.toString(),
              base_amount_minor: cashConv.baseAmountMinor.toString(),
              amount_collected_minor: nextCollected.toString(),
              amount_due_minor: amountDue.toString(),
              installment_status: nextStatus,
            },
            meta,
          };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, collectionId, body, ctx.actor.user_id);
          return { statusCode: 201 as const, body };
        }, ctx.actor.user_id);
      } catch (err) {
        handleRentalPgError(err);
      }
    },

    async waiveRentalInstallment({ ctx, contractId, installmentId, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const cRes = await tx.query<RentalContractRow>(
            `SELECT * FROM public.rental_contracts WHERE accounting_entity_id = $1 AND id = $2 FOR SHARE`,
            [aeId, contractId]
          );
          const contract = cRes.rows[0];
          if (!contract) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental contract not found.");
          }
          if (contract.status !== "active") {
            throw conflict("Installments may only be waived on an active rental contract.", "RENTAL_CONTRACT_NOT_ACTIVE");
          }

          const iRes = await tx.query<{
            id: string;
            installment_no: number;
            amount_collected_minor: string;
            status: string;
            journal_entry_id: string | null;
          }>(
            `SELECT id, installment_no, amount_collected_minor::text, status, journal_entry_id
             FROM public.rental_installments
             WHERE accounting_entity_id = $1 AND rental_contract_id = $2 AND id = $3
             FOR UPDATE`,
            [aeId, contractId, installmentId]
          );
          const inst = iRes.rows[0];
          if (!inst) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental installment not found.");
          }
          if (inst.status !== "due" || BigInt(inst.amount_collected_minor) > 0n) {
            throw conflict(
              `Only uncollected 'due' installments may be waived (current status='${inst.status}').`,
              "INSTALLMENT_NOT_WAIVABLE"
            );
          }
          if (inst.journal_entry_id !== null) {
            throw conflict(
              "An accrued rental installment cannot be waived without reversing its accrual entry.",
              "INSTALLMENT_ALREADY_ACCRUED"
            );
          }

          await tx.query(
            `UPDATE public.rental_installments
             SET status = 'waived', waived_at_utc = $4, waived_reason = $5
             WHERE accounting_entity_id = $1 AND rental_contract_id = $2 AND id = $3`,
            [aeId, contractId, installmentId, nowUtcIso, payload.reason]
          );

          await appendAudit(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "rental_installment.waive",
            entityTable: "rental_installments",
            entityId: installmentId,
            documentNumber: `${contract.contract_number}#${inst.installment_no}`,
            summary: `Waived rental installment #${inst.installment_no}: ${payload.reason}`,
            requestId: meta.request_id,
          });

          const body = {
            ok: true as const,
            command_id: commandId,
            resource_id: installmentId,
            result_version: 2,
            operation_state: "CLOUD_POSTED" as const,
            data: {
              id: installmentId,
              rental_contract_id: contractId,
              installment_no: inst.installment_no,
              status: "waived",
              waived_at_utc: nowUtcIso,
              waived_reason: payload.reason,
            },
            meta,
          };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, installmentId, body, ctx.actor.user_id);
          return { statusCode: 200 as const, body };
        }, ctx.actor.user_id);
      } catch (err) {
        handleRentalPgError(err);
      }
    },
  };
}
