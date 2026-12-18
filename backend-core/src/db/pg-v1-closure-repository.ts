import { createHash, randomUUID } from "node:crypto";
import { safeAdd, safeSubtract } from "../accounting/money-engine.js";
import {
  assertIdempotencyHashMatches,
  REQUEST_HASH_VERSION,
} from "../contracts/canonical-hash.js";
import { attachInternalErrorDiagnostic, MizanApiError } from "../contracts/error-catalog.js";
import {
  type ApprovalDocumentType,
  type ApprovalInboxItem,
  type CustomerStatementCurrencySectionSchema,
  type CustomerStatementOutput,
  type FiscalPeriodOutput,
  type JournalEntryDetail,
  type JournalRegisterItem,
  type LedgerAccountOutput,
  type PostingMapKey,
  type PostingMapOutput,
  type ReceivableItem,
  type UnifiedAgingReportOutput,
} from "../contracts/v1-closure-schemas.js";
import type { z } from "zod";
import type { MizanBatch3PersistencePort } from "./batch3-port.js";
import type { MizanP2pPersistencePort } from "./p2p-port.js";
import type { SqlExecutor } from "./pg-migrator.js";
import { withTenantAppTransaction, type PgSessionRunner } from "./pg-repository.js";
import {
  assertIdempotencyActorMatches,
  extractActorPrincipalIdFromBody,
  type CommandExecutionResult,
} from "./persistence-port.js";
import {
  mapApprovalDocumentTypeToTable,
  type MizanV1ClosurePersistencePort,
} from "./v1-closure-port.js";

function normalizeDate(val: unknown): string {
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  const s = String(val);
  return s.length >= 10 ? s.slice(0, 10) : s;
}

function normalizeIsoTs(val: unknown): string {
  if (val instanceof Date) return val.toISOString();
  const s = String(val);
  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

function digestJson(obj: unknown): string {
  return createHash("sha256").update(JSON.stringify(obj), "utf8").digest("hex");
}

function mapClosurePgError(err: unknown): never {
  if (err instanceof MizanApiError) throw err;
  const pgErr = err as { code?: string; message?: string; constraint?: string };
  const code = pgErr?.code ?? "";
  const msg = pgErr?.message ?? "";

  if (code === "23P01") {
    throw attachInternalErrorDiagnostic(
      new MizanApiError("CONFLICT", "Fiscal period date range overlaps an existing fiscal period.", {
        conflict_reason: "OVERLAPPING_FISCAL_PERIOD",
      }),
      err
    );
  }
  if (code === "23505") {
    if (msg.includes("fiscal_periods") && msg.includes("code")) {
      throw attachInternalErrorDiagnostic(
        new MizanApiError("CONFLICT", "Fiscal period code already exists in this entity.", {
          conflict_reason: "FISCAL_PERIOD_CODE_CONFLICT",
        }),
        err
      );
    }
    if (msg.includes("ledger_accounts") && msg.includes("code")) {
      throw attachInternalErrorDiagnostic(
        new MizanApiError("CONFLICT", "Account code already exists in this entity.", {
          conflict_reason: "ACCOUNT_CODE_CONFLICT",
        }),
        err
      );
    }
    throw attachInternalErrorDiagnostic(
      new MizanApiError("CONFLICT", "A record with the same unique key already exists.", {
        conflict_reason: "UNIQUE_VIOLATION",
      }),
      err
    );
  }
  if (code === "23503") {
    throw attachInternalErrorDiagnostic(
      new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Referenced resource was not found within this entity."),
      err
    );
  }
  if (code === "23514" || code === "22P02") {
    throw attachInternalErrorDiagnostic(
      new MizanApiError("VALIDATION_FAILED", "Submitted value violates database integrity rules."),
      err
    );
  }
  if (code === "42501") {
    throw attachInternalErrorDiagnostic(
      new MizanApiError("FORBIDDEN", "Operation is not permitted for the current security context."),
      err
    );
  }
  throw attachInternalErrorDiagnostic(new MizanApiError("INTERNAL", "Database operation failed."), err);
}

async function lookupIdemInTx(
  tx: SqlExecutor,
  aeId: string,
  key: string,
  requestHash: string,
  actorPrincipalId: string
): Promise<CommandExecutionResult | null> {
  const res = await tx.query<{
    request_hash: string;
    state: string;
    actor_principal_id: string | null;
    response_body: Record<string, unknown> | null;
  }>(
    `SELECT request_hash, state, actor_principal_id, response_body
     FROM public.idempotency_records
     WHERE accounting_entity_id = $1 AND idempotency_key = $2`,
    [aeId, key]
  );
  const row = res.rows[0];
  if (!row) return null;
  assertIdempotencyActorMatches(
    row.actor_principal_id ?? (row.response_body ? extractActorPrincipalIdFromBody(row.response_body) : null),
    actorPrincipalId
  );
  assertIdempotencyHashMatches({
    storedHash: row.request_hash,
    incomingHash: requestHash,
    requestHashVersion: REQUEST_HASH_VERSION,
  });
  if (row.state !== "committed" || !row.response_body) {
    throw new MizanApiError("IDEMPOTENCY_CONFLICT", "Idempotency key is already in progress or rejected.");
  }
  return {
    statusCode: 200,
    body: row.response_body,
  };
}

async function saveIdemInTx(
  tx: SqlExecutor,
  aeId: string,
  key: string,
  requestHash: string,
  resourceId: string,
  responseBody: Record<string, unknown>,
  actorPrincipalId: string
): Promise<void> {
  await tx.query(
    `INSERT INTO public.idempotency_records (
       accounting_entity_id, idempotency_key, request_hash, request_hash_version,
       state, resource_id, actor_principal_id, response_digest, response_body
     ) VALUES ($1,$2,$3,$4,'committed',$5,$6::uuid,$7,$8::jsonb)`,
    [
      aeId,
      key,
      requestHash,
      REQUEST_HASH_VERSION,
      resourceId,
      actorPrincipalId,
      digestJson(responseBody),
      JSON.stringify(responseBody),
    ]
  );
}

async function appendAuditInTx(
  tx: SqlExecutor,
  params: {
    aeId: string;
    siteId: string | null;
    actorUserId: string;
    actorName: string;
    actorRole: string;
    action: string;
    entityTable: string;
    entityId: string;
    documentNumber: string;
    summary: string;
    requestId: string;
  }
): Promise<void> {
  await tx.query(
    `SELECT public.fn_append_audit_log($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text,$6::text,$7::text,$8::uuid,$9::text,$10::text,$11::text)`,
    [
      params.aeId,
      params.siteId,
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

function mapAccountRow(r: Record<string, unknown>): LedgerAccountOutput {
  return {
    id: String(r["id"]),
    accounting_entity_id: String(r["accounting_entity_id"]),
    code: String(r["code"]),
    name: String(r["name"]),
    account_class: String(r["account_class"]) as LedgerAccountOutput["account_class"],
    normal_side: String(r["normal_side"]) as LedgerAccountOutput["normal_side"],
    currency_code: String(r["currency_code"]),
    parent_id: r["parent_id"] ? String(r["parent_id"]) : null,
    is_postable: Boolean(r["is_postable"]),
    is_fx_position: Boolean(r["is_fx_position"]),
    is_active: Boolean(r["is_active"]),
    has_postings: Boolean(r["has_postings"]),
    version: Number(r["version"]),
    created_at_utc: normalizeIsoTs(r["created_at_utc"]),
  };
}

function mapFiscalPeriodRow(r: Record<string, unknown>): FiscalPeriodOutput {
  return {
    id: String(r["id"]),
    accounting_entity_id: String(r["accounting_entity_id"]),
    code: String(r["code"]),
    name: String(r["name"]),
    start_date: normalizeDate(r["start_date"]),
    end_date: normalizeDate(r["end_date"]),
    status: String(r["status"]) as FiscalPeriodOutput["status"],
    close_type: r["close_type"] ? String(r["close_type"]) : null,
    close_version: Number(r["close_version"] ?? 0),
    closed_at_utc: r["closed_at_utc"] ? normalizeIsoTs(r["closed_at_utc"]) : null,
    version: Number(r["version"]),
  };
}

function agingBucket(daysPastDue: number): "current" | "days_1_30" | "days_31_60" | "days_61_90" | "days_91_plus" {
  if (daysPastDue <= 0) return "current";
  if (daysPastDue <= 30) return "days_1_30";
  if (daysPastDue <= 60) return "days_31_60";
  if (daysPastDue <= 90) return "days_61_90";
  return "days_91_plus";
}

function mapTableToDocumentType(entityTable: string): ApprovalDocumentType | null {
  switch (entityTable) {
    case "supplier_invoices":
      return "supplier_invoice";
    case "payments":
      return "supplier_payment";
    case "stock_transfers":
      return "stock_transfer";
    case "expenses":
      return "expense_claim";
    case "depreciation_runs":
      return "depreciation_run";
    case "fx_revaluation_batches":
      return "fx_revaluation";
    case "supplier_remittance_change_requests":
      return "remittance_change_request";
    case "exchange_rate_proposals":
      return "exchange_rate_proposal";
    default:
      return null;
  }
}

export function createPgV1ClosurePersistencePort(
  runner: PgSessionRunner,
  deps: {
    readonly p2p: MizanP2pPersistencePort;
    readonly batch3: MizanBatch3PersistencePort;
  }
): MizanV1ClosurePersistencePort {
  async function loadDocumentSnapshotInTx(
    tx: SqlExecutor,
    aeId: string,
    docType: ApprovalDocumentType,
    docId: string
  ): Promise<{
    exists: boolean;
    documentNumber: string;
    workflowStatus: string;
    summary: string;
    expectedImpact: string;
    currencyCode: string | null;
    amountMinor: string | null;
    version: number | null;
    makerUserId: string;
    makerName: string;
  } | null> {
    if (docType === "supplier_invoice") {
      const r = (
        await tx.query<Record<string, unknown>>(
          `SELECT id, document_number, status, workflow_status, currency_code,
                  grand_total_minor::text, version, created_by_user_id, created_by_name
           FROM public.supplier_invoices
           WHERE accounting_entity_id = $1 AND id = $2`,
          [aeId, docId]
        )
      ).rows[0];
      if (!r) return null;
      return {
        exists: true,
        documentNumber: String(r["document_number"]),
        workflowStatus: String(r["workflow_status"] ?? r["status"]),
        summary: `Supplier invoice ${String(r["document_number"])} (${String(r["workflow_status"])})`,
        expectedImpact: "Approves supplier invoice for posting / AP recognition.",
        currencyCode: String(r["currency_code"]),
        amountMinor: String(r["grand_total_minor"]),
        version: Number(r["version"]),
        makerUserId: String(r["created_by_user_id"]),
        makerName: String(r["created_by_name"]),
      };
    }
    if (docType === "supplier_payment") {
      const r = (
        await tx.query<Record<string, unknown>>(
          `SELECT id, document_number, status, workflow_status, currency_code,
                  amount_minor::text, version, created_by_user_id, created_by_name
           FROM public.payments
           WHERE accounting_entity_id = $1 AND id = $2`,
          [aeId, docId]
        )
      ).rows[0];
      if (!r) return null;
      return {
        exists: true,
        documentNumber: String(r["document_number"]),
        workflowStatus: String(r["workflow_status"] ?? r["status"]),
        summary: `Supplier payment ${String(r["document_number"])} (${String(r["workflow_status"])})`,
        expectedImpact: "Approves outbound payment voucher for posting.",
        currencyCode: String(r["currency_code"]),
        amountMinor: String(r["amount_minor"]),
        version: Number(r["version"]),
        makerUserId: String(r["created_by_user_id"]),
        makerName: String(r["created_by_name"]),
      };
    }
    if (docType === "stock_transfer") {
      const r = (
        await tx.query<Record<string, unknown>>(
          `SELECT st.id, st.document_number, st.workflow_status, st.version,
                  st.created_by_user_id, COALESCE(p.display_name, 'User') AS maker_name
           FROM public.stock_transfers st
           LEFT JOIN public.principals p ON p.id = st.created_by_user_id
           WHERE st.accounting_entity_id = $1 AND st.id = $2`,
          [aeId, docId]
        )
      ).rows[0];
      if (!r) return null;
      return {
        exists: true,
        documentNumber: String(r["document_number"]),
        workflowStatus: String(r["workflow_status"]),
        summary: `Stock transfer ${String(r["document_number"])} (${String(r["workflow_status"])})`,
        expectedImpact: "Approves inter-warehouse stock transfer and reserves stock.",
        currencyCode: null,
        amountMinor: null,
        version: Number(r["version"]),
        makerUserId: String(r["created_by_user_id"]),
        makerName: String(r["maker_name"]),
      };
    }
    if (docType === "expense_claim") {
      const r = (
        await tx.query<Record<string, unknown>>(
          `SELECT id, document_number, status, currency_code,
                  (amount_minor + tax_minor)::text AS gross_minor, version,
                  created_by_user_id, COALESCE(created_by_name, 'User') AS maker_name
           FROM public.expenses
           WHERE accounting_entity_id = $1 AND id = $2`,
          [aeId, docId]
        )
      ).rows[0];
      if (!r) return null;
      return {
        exists: true,
        documentNumber: String(r["document_number"]),
        workflowStatus: String(r["status"]),
        summary: `Expense claim ${String(r["document_number"])} (${String(r["status"])})`,
        expectedImpact: "Approves or rejects employee/operating expense claim prior to GL posting.",
        currencyCode: String(r["currency_code"]),
        amountMinor: String(r["gross_minor"]),
        version: Number(r["version"]),
        makerUserId: String(r["created_by_user_id"]),
        makerName: String(r["maker_name"]),
      };
    }
    if (docType === "depreciation_run") {
      const r = (
        await tx.query<Record<string, unknown>>(
          `SELECT id, COALESCE(document_number, id::text) AS doc_no, workflow_status,
                  total_depreciation_minor::text, version,
                  created_by_user_id, COALESCE(created_by_name, 'User') AS maker_name
           FROM public.depreciation_runs
           WHERE accounting_entity_id = $1 AND id = $2`,
          [aeId, docId]
        )
      ).rows[0];
      if (!r) return null;
      return {
        exists: true,
        documentNumber: String(r["doc_no"]),
        workflowStatus: String(r["workflow_status"]),
        summary: `Depreciation run ${String(r["doc_no"])} (${String(r["workflow_status"])})`,
        expectedImpact: "Approves fixed asset depreciation run for GL posting.",
        currencyCode: null,
        amountMinor: String(r["total_depreciation_minor"]),
        version: Number(r["version"]),
        makerUserId: String(r["created_by_user_id"]),
        makerName: String(r["maker_name"]),
      };
    }
    if (docType === "fx_revaluation") {
      const r = (
        await tx.query<Record<string, unknown>>(
          `SELECT id, document_number, status, total_gain_loss_base_minor::text,
                  version, created_by_user_id, created_by_name
           FROM public.fx_revaluation_batches
           WHERE accounting_entity_id = $1 AND id = $2`,
          [aeId, docId]
        )
      ).rows[0];
      if (!r) return null;
      return {
        exists: true,
        documentNumber: String(r["document_number"]),
        workflowStatus: String(r["status"]),
        summary: `FX revaluation batch ${String(r["document_number"])} (${String(r["status"])})`,
        expectedImpact: "Approves unrealized FX revaluation batch for GL posting.",
        currencyCode: null,
        amountMinor: String(r["total_gain_loss_base_minor"]),
        version: Number(r["version"]),
        makerUserId: String(r["created_by_user_id"]),
        makerName: String(r["created_by_name"]),
      };
    }
    if (docType === "remittance_change_request") {
      const r = (
        await tx.query<Record<string, unknown>>(
          `SELECT id, status, reason, requested_by_user_id, requested_by_name
           FROM public.supplier_remittance_change_requests
           WHERE accounting_entity_id = $1 AND id = $2`,
          [aeId, docId]
        )
      ).rows[0];
      if (!r) return null;
      return {
        exists: true,
        documentNumber: `REMIT-${docId.slice(0, 8)}`,
        workflowStatus: String(r["status"]),
        summary: `Supplier remittance change: ${String(r["reason"])}`,
        expectedImpact: "Updates supplier verified bank/remittance destination upon approval.",
        currencyCode: null,
        amountMinor: null,
        version: null,
        makerUserId: String(r["requested_by_user_id"]),
        makerName: String(r["requested_by_name"]),
      };
    }
    if (docType === "exchange_rate_proposal") {
      const r = (
        await tx.query<Record<string, unknown>>(
          `SELECT id, document_number, status, from_currency, to_currency, proposed_rate::text,
                  proposed_by_user_id, proposed_by_name
           FROM public.exchange_rate_proposals
           WHERE accounting_entity_id = $1 AND id = $2`,
          [aeId, docId]
        )
      ).rows[0];
      if (!r) return null;
      return {
        exists: true,
        documentNumber: String(r["document_number"]),
        workflowStatus: String(r["status"]),
        summary: `FX rate proposal ${String(r["from_currency"])}/${String(r["to_currency"])} = ${String(r["proposed_rate"])}`,
        expectedImpact: "Appends an immutable exchange_rates revision upon approval.",
        currencyCode: String(r["to_currency"]),
        amountMinor: null,
        version: null,
        makerUserId: String(r["proposed_by_user_id"]),
        makerName: String(r["proposed_by_name"]),
      };
    }
    return null;
  }

  return {
    async listJournalEntries({ ctx, fromDate, toDate, fiscalPeriodId, documentNumber, search, status, limit, offset }) {
      const aeId = ctx.entity.accounting_entity_id;
      const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
      const safeOffset = Math.max(0, Math.floor(offset));
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const params: unknown[] = [aeId];
          const conds: string[] = ["je.accounting_entity_id = $1"];
          if (fromDate) {
            params.push(fromDate);
            conds.push(`je.entry_date >= $${params.length}::date`);
          }
          if (toDate) {
            params.push(toDate);
            conds.push(`je.entry_date <= $${params.length}::date`);
          }
          if (fiscalPeriodId) {
            params.push(fiscalPeriodId);
            conds.push(`je.fiscal_period_id = $${params.length}::uuid`);
          }
          if (documentNumber) {
            params.push(`%${documentNumber}%`);
            conds.push(`je.document_number ILIKE $${params.length}`);
          }
          if (search) {
            params.push(`%${search}%`);
            conds.push(`(je.document_number ILIKE $${params.length} OR je.description ILIKE $${params.length})`);
          }
          if (status === "reversal") {
            conds.push(`je.reversal_of_id IS NOT NULL`);
          } else if (status === "reversed") {
            conds.push(`rev.id IS NOT NULL`);
          } else if (status === "posted") {
            conds.push(`je.reversal_of_id IS NULL AND rev.id IS NULL`);
          }

          const whereSql = conds.join(" AND ");
          const countRes = await tx.query<{ cnt: string }>(
            `SELECT COUNT(*)::text AS cnt
             FROM public.journal_entries je
             LEFT JOIN public.journal_entries rev
               ON rev.accounting_entity_id = je.accounting_entity_id AND rev.reversal_of_id = je.id
             WHERE ${whereSql}`,
            params
          );
          const totalCount = Number(countRes.rows[0]?.cnt ?? "0");

          params.push(safeLimit, safeOffset);
          const listRes = await tx.query<Record<string, unknown>>(
            `SELECT je.id, je.document_number, je.entry_number::text, je.fiscal_period_id,
                    fp.code AS fiscal_period_code, je.entry_date, je.description,
                    je.reversal_of_id, rev.id AS reversed_by_id,
                    rev.document_number AS reversed_by_document_number,
                    je.created_by_user_id, je.created_by_name, je.created_at_utc,
                    COALESCE((SELECT SUM(CASE WHEN p.base_amount_minor > 0 THEN p.base_amount_minor ELSE 0 END)
                              FROM public.postings p
                              WHERE p.accounting_entity_id = je.accounting_entity_id AND p.journal_entry_id = je.id), 0)::text AS total_debit_base_minor,
                    COALESCE((SELECT SUM(CASE WHEN p.base_amount_minor < 0 THEN -p.base_amount_minor ELSE 0 END)
                              FROM public.postings p
                              WHERE p.accounting_entity_id = je.accounting_entity_id AND p.journal_entry_id = je.id), 0)::text AS total_credit_base_minor,
                    COALESCE((SELECT COUNT(*)
                              FROM public.postings p
                              WHERE p.accounting_entity_id = je.accounting_entity_id AND p.journal_entry_id = je.id), 0)::int AS line_count
             FROM public.journal_entries je
             LEFT JOIN public.fiscal_periods fp
               ON fp.accounting_entity_id = je.accounting_entity_id AND fp.id = je.fiscal_period_id
             LEFT JOIN public.journal_entries rev
               ON rev.accounting_entity_id = je.accounting_entity_id AND rev.reversal_of_id = je.id
             WHERE ${whereSql}
             ORDER BY je.entry_date DESC, je.entry_number DESC, je.id DESC
             LIMIT $${params.length - 1} OFFSET $${params.length}`,
            params
          );

          const items: JournalRegisterItem[] = listRes.rows.map((r) => {
            const reversalOfId = r["reversal_of_id"] ? String(r["reversal_of_id"]) : null;
            const reversedById = r["reversed_by_id"] ? String(r["reversed_by_id"]) : null;
            return {
              id: String(r["id"]),
              document_number: String(r["document_number"]),
              entry_number: String(r["entry_number"]),
              fiscal_period_id: String(r["fiscal_period_id"]),
              fiscal_period_code: r["fiscal_period_code"] ? String(r["fiscal_period_code"]) : null,
              entry_date: normalizeDate(r["entry_date"]),
              description: String(r["description"]),
              status: reversalOfId ? "reversal" : reversedById ? "reversed" : "posted",
              reversal_of_id: reversalOfId,
              reversed_by_id: reversedById,
              reversed_by_document_number: r["reversed_by_document_number"]
                ? String(r["reversed_by_document_number"])
                : null,
              total_debit_base_minor: String(r["total_debit_base_minor"]),
              total_credit_base_minor: String(r["total_credit_base_minor"]),
              line_count: Number(r["line_count"]),
              created_by_user_id: String(r["created_by_user_id"]),
              created_by_name: String(r["created_by_name"]),
              created_at_utc: normalizeIsoTs(r["created_at_utc"]),
            };
          });

          return {
            accounting_entity_id: aeId,
            total_count: totalCount,
            limit: safeLimit,
            offset: safeOffset,
            items,
          };
        });
      } catch (err) {
        mapClosurePgError(err);
      }
    },

    async getJournalEntryDetail({ ctx, entryId }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const headRes = await tx.query<Record<string, unknown>>(
            `SELECT je.id, je.document_number, je.entry_number::text, je.fiscal_period_id,
                    fp.code AS fiscal_period_code, je.entry_date, je.description,
                    je.reversal_of_id, rev.id AS reversed_by_id,
                    rev.document_number AS reversed_by_document_number,
                    je.created_by_user_id, je.created_by_name, je.created_at_utc
             FROM public.journal_entries je
             LEFT JOIN public.fiscal_periods fp
               ON fp.accounting_entity_id = je.accounting_entity_id AND fp.id = je.fiscal_period_id
             LEFT JOIN public.journal_entries rev
               ON rev.accounting_entity_id = je.accounting_entity_id AND rev.reversal_of_id = je.id
             WHERE je.accounting_entity_id = $1 AND je.id = $2`,
            [aeId, entryId]
          );
          const h = headRes.rows[0];
          if (!h) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Journal entry not found.");
          }
          const linesRes = await tx.query<Record<string, unknown>>(
            `SELECT p.id, p.line_no, p.account_id, la.code AS account_code, la.name AS account_name,
                    p.currency_code, p.amount_minor::text, p.exchange_rate::text,
                    p.base_amount_minor::text, p.memo
             FROM public.postings p
             JOIN public.ledger_accounts la
               ON la.accounting_entity_id = p.accounting_entity_id AND la.id = p.account_id
             WHERE p.accounting_entity_id = $1 AND p.journal_entry_id = $2
             ORDER BY p.line_no ASC`,
            [aeId, entryId]
          );
          let debit = 0n;
          let credit = 0n;
          const lines = linesRes.rows.map((l) => {
            const base = BigInt(String(l["base_amount_minor"]));
            if (base > 0n) debit = safeAdd(debit, base);
            else credit = safeAdd(credit, -base);
            return {
              id: String(l["id"]),
              line_no: Number(l["line_no"]),
              account_id: String(l["account_id"]),
              account_code: String(l["account_code"]),
              account_name: String(l["account_name"]),
              currency_code: String(l["currency_code"]),
              amount_minor: String(l["amount_minor"]),
              exchange_rate: String(l["exchange_rate"]),
              base_amount_minor: base.toString(),
              memo: String(l["memo"] ?? ""),
            };
          });
          const reversalOfId = h["reversal_of_id"] ? String(h["reversal_of_id"]) : null;
          const reversedById = h["reversed_by_id"] ? String(h["reversed_by_id"]) : null;
          return {
            id: String(h["id"]),
            document_number: String(h["document_number"]),
            entry_number: String(h["entry_number"]),
            fiscal_period_id: String(h["fiscal_period_id"]),
            fiscal_period_code: h["fiscal_period_code"] ? String(h["fiscal_period_code"]) : null,
            entry_date: normalizeDate(h["entry_date"]),
            description: String(h["description"]),
            status: reversalOfId ? "reversal" : reversedById ? "reversed" : "posted",
            reversal_of_id: reversalOfId,
            reversed_by_id: reversedById,
            reversed_by_document_number: h["reversed_by_document_number"]
              ? String(h["reversed_by_document_number"])
              : null,
            total_debit_base_minor: debit.toString(),
            total_credit_base_minor: credit.toString(),
            line_count: lines.length,
            created_by_user_id: String(h["created_by_user_id"]),
            created_by_name: String(h["created_by_name"]),
            created_at_utc: normalizeIsoTs(h["created_at_utc"]),
            lines,
          } satisfies JournalEntryDetail;
        });
      } catch (err) {
        mapClosurePgError(err);
      }
    },

    async listAccounts({ ctx, includeInactive, accountClass, search }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const params: unknown[] = [aeId];
          const conds: string[] = ["la.accounting_entity_id = $1"];
          if (!includeInactive) conds.push("la.is_active = true");
          if (accountClass) {
            params.push(accountClass);
            conds.push(`la.account_class = $${params.length}`);
          }
          if (search) {
            params.push(`%${search}%`);
            conds.push(`(la.code ILIKE $${params.length} OR la.name ILIKE $${params.length})`);
          }
          const res = await tx.query<Record<string, unknown>>(
            `SELECT la.id, la.accounting_entity_id, la.code, la.name, la.account_class,
                    la.normal_side, la.currency_code, la.parent_id, la.is_postable,
                    la.is_fx_position, la.is_active, la.version, la.created_at_utc,
                    EXISTS (
                      SELECT 1 FROM public.postings p
                      WHERE p.accounting_entity_id = la.accounting_entity_id AND p.account_id = la.id
                    ) AS has_postings
             FROM public.ledger_accounts la
             WHERE ${conds.join(" AND ")}
             ORDER BY la.code ASC`,
            params
          );
          return res.rows.map(mapAccountRow);
        });
      } catch (err) {
        mapClosurePgError(err);
      }
    },

    async createAccount({ ctx, commandId, idempotencyKey, requestHash, payload, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdemInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const curRes = await tx.query(
            `SELECT 1 FROM public.currencies WHERE accounting_entity_id = $1 AND code = $2`,
            [aeId, payload.currency_code]
          );
          if (curRes.rows.length === 0) {
            throw new MizanApiError("VALIDATION_FAILED", `Currency '${payload.currency_code}' is not configured for this entity.`);
          }
          if (payload.parent_id) {
            const parentRes = await tx.query<{ id: string }>(
              `SELECT id FROM public.ledger_accounts WHERE accounting_entity_id = $1 AND id = $2`,
              [aeId, payload.parent_id]
            );
            if (parentRes.rows.length === 0) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Parent account not found in this entity.");
            }
          }

          const ins = await tx.query<Record<string, unknown>>(
            `INSERT INTO public.ledger_accounts (
               accounting_entity_id, code, name, account_class, normal_side,
               currency_code, parent_id, is_postable, is_fx_position, is_active, version
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,true,1)
             RETURNING *, false AS has_postings`,
            [
              aeId,
              payload.code,
              payload.name,
              payload.account_class,
              payload.normal_side,
              payload.currency_code,
              payload.parent_id ?? null,
              payload.is_postable,
              payload.is_fx_position,
            ]
          );
          const created = mapAccountRow(ins.rows[0]!);
          await appendAuditInTx(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "account.created",
            entityTable: "ledger_accounts",
            entityId: created.id,
            documentNumber: created.code,
            summary: `Created ledger account ${created.code} - ${created.name}`,
            requestId: meta.request_id,
          });
          const body = {
            ok: true,
            command_id: commandId,
            request_hash_version: REQUEST_HASH_VERSION,
            data: created,
            meta,
          };
          await saveIdemInTx(tx, aeId, idempotencyKey, requestHash, created.id, body, ctx.actor.user_id);
          return { statusCode: 201, body };
        });
      } catch (err) {
        mapClosurePgError(err);
      }
    },

    async updateAccount({ ctx, commandId, idempotencyKey, requestHash, accountId, payload, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdemInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const curRes = await tx.query<Record<string, unknown>>(
            `SELECT la.*, EXISTS (
               SELECT 1 FROM public.postings p
               WHERE p.accounting_entity_id = la.accounting_entity_id AND p.account_id = la.id
             ) AS has_postings
             FROM public.ledger_accounts la
             WHERE la.accounting_entity_id = $1 AND la.id = $2
             FOR UPDATE`,
            [aeId, accountId]
          );
          const existing = curRes.rows[0];
          if (!existing) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Account not found in this entity.");
          }
          const curVersion = Number(existing["version"]);
          if (curVersion !== payload.expected_version) {
            throw new MizanApiError("STALE_VERSION", "Account version conflict.", {}, curVersion);
          }

          if (payload.parent_id !== undefined && payload.parent_id !== null) {
            if (payload.parent_id === accountId) {
              throw new MizanApiError("VALIDATION_FAILED", "An account cannot be its own parent.");
            }
            const pRes = await tx.query<{ id: string }>(
              `SELECT id FROM public.ledger_accounts WHERE accounting_entity_id = $1 AND id = $2`,
              [aeId, payload.parent_id]
            );
            if (pRes.rows.length === 0) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Parent account not found in this entity.");
            }
            const cycleRes = await tx.query<{ has_cycle: boolean }>(
              `WITH RECURSIVE ancestors AS (
                 SELECT id, parent_id
                 FROM public.ledger_accounts
                 WHERE accounting_entity_id = $1 AND id = $2
                 UNION ALL
                 SELECT la.id, la.parent_id
                 FROM public.ledger_accounts la
                 JOIN ancestors a ON a.parent_id = la.id
                 WHERE la.accounting_entity_id = $1
               )
               SELECT EXISTS (SELECT 1 FROM ancestors WHERE id = $3) AS has_cycle`,
              [aeId, payload.parent_id, accountId]
            );
            if (cycleRes.rows[0]?.has_cycle) {
              throw new MizanApiError("VALIDATION_FAILED", "Circular parent account hierarchy is forbidden.");
            }
          }

          const hasPostings = Boolean(existing["has_postings"]);
          if (hasPostings && payload.is_postable === false) {
            throw new MizanApiError("CONFLICT", "Cannot mark an account with historical postings as non-postable.", {
              conflict_reason: "ACCOUNT_IN_USE",
            });
          }

          const nextName = payload.name ?? String(existing["name"]);
          const nextParentId = payload.parent_id !== undefined ? payload.parent_id : (existing["parent_id"] as string | null);
          const nextPostable = payload.is_postable ?? Boolean(existing["is_postable"]);
          const nextFx = payload.is_fx_position ?? Boolean(existing["is_fx_position"]);

          const upd = await tx.query<Record<string, unknown>>(
            `UPDATE public.ledger_accounts
             SET name = $3, parent_id = $4, is_postable = $5, is_fx_position = $6, version = version + 1
             WHERE accounting_entity_id = $1 AND id = $2
             RETURNING *, $7::boolean AS has_postings`,
            [aeId, accountId, nextName, nextParentId, nextPostable, nextFx, hasPostings]
          );
          const updated = mapAccountRow(upd.rows[0]!);
          await appendAuditInTx(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "account.updated",
            entityTable: "ledger_accounts",
            entityId: updated.id,
            documentNumber: updated.code,
            summary: `Updated ledger account ${updated.code} (v${updated.version})`,
            requestId: meta.request_id,
          });
          const body = {
            ok: true,
            command_id: commandId,
            request_hash_version: REQUEST_HASH_VERSION,
            data: updated,
            meta,
          };
          await saveIdemInTx(tx, aeId, idempotencyKey, requestHash, updated.id, body, ctx.actor.user_id);
          return { statusCode: 200, body };
        });
      } catch (err) {
        mapClosurePgError(err);
      }
    },

    async deactivateAccount({ ctx, commandId, idempotencyKey, requestHash, accountId, payload, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdemInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const curRes = await tx.query<Record<string, unknown>>(
            `SELECT * FROM public.ledger_accounts
             WHERE accounting_entity_id = $1 AND id = $2
             FOR UPDATE`,
            [aeId, accountId]
          );
          const existing = curRes.rows[0];
          if (!existing) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Account not found in this entity.");
          }
          const curVersion = Number(existing["version"]);
          if (curVersion !== payload.expected_version) {
            throw new MizanApiError("STALE_VERSION", "Account version conflict.", {}, curVersion);
          }

          const postingCheck = await tx.query<{ cnt: string }>(
            `SELECT COUNT(*)::text AS cnt FROM public.postings WHERE accounting_entity_id = $1 AND account_id = $2`,
            [aeId, accountId]
          );
          if (Number(postingCheck.rows[0]?.cnt ?? "0") > 0) {
            throw new MizanApiError("CONFLICT", "Account has historical postings and cannot be deactivated.", {
              conflict_reason: "ACCOUNT_IN_USE",
            });
          }

          const mapCheck = await tx.query<{ cnt: string }>(
            `SELECT COUNT(*)::text AS cnt FROM public.posting_maps
             WHERE accounting_entity_id = $1 AND account_id = $2 AND is_active = true`,
            [aeId, accountId]
          );
          if (Number(mapCheck.rows[0]?.cnt ?? "0") > 0) {
            throw new MizanApiError("CONFLICT", "Account is linked to an active posting map and cannot be deactivated.", {
              conflict_reason: "ACCOUNT_IN_USE",
            });
          }

          const childCheck = await tx.query<{ cnt: string }>(
            `SELECT COUNT(*)::text AS cnt FROM public.ledger_accounts
             WHERE accounting_entity_id = $1 AND parent_id = $2 AND is_active = true`,
            [aeId, accountId]
          );
          if (Number(childCheck.rows[0]?.cnt ?? "0") > 0) {
            throw new MizanApiError("CONFLICT", "Account has active child accounts and cannot be deactivated.", {
              conflict_reason: "ACCOUNT_IN_USE",
            });
          }

          const upd = await tx.query<Record<string, unknown>>(
            `UPDATE public.ledger_accounts
             SET is_active = false, version = version + 1
             WHERE accounting_entity_id = $1 AND id = $2
             RETURNING *, false AS has_postings`,
            [aeId, accountId]
          );
          const updated = mapAccountRow(upd.rows[0]!);
          await appendAuditInTx(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "account.deactivated",
            entityTable: "ledger_accounts",
            entityId: updated.id,
            documentNumber: updated.code,
            summary: `Deactivated ledger account ${updated.code}${payload.reason ? `: ${payload.reason}` : ""}`,
            requestId: meta.request_id,
          });
          const body = {
            ok: true,
            command_id: commandId,
            request_hash_version: REQUEST_HASH_VERSION,
            data: updated,
            meta,
          };
          await saveIdemInTx(tx, aeId, idempotencyKey, requestHash, updated.id, body, ctx.actor.user_id);
          return { statusCode: 200, body };
        });
      } catch (err) {
        mapClosurePgError(err);
      }
    },

    async listPostingMaps({ ctx }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const res = await tx.query<Record<string, unknown>>(
            `SELECT pm.id, pm.accounting_entity_id, pm.mapping_key, pm.account_id,
                    la.code AS account_code, la.name AS account_name, la.account_class,
                    pm.is_active, pm.updated_by_user_id, pm.updated_at_utc
             FROM public.posting_maps pm
             JOIN public.ledger_accounts la
               ON la.accounting_entity_id = pm.accounting_entity_id AND la.id = pm.account_id
             WHERE pm.accounting_entity_id = $1
             ORDER BY pm.mapping_key ASC`,
            [aeId]
          );
          return res.rows.map((r) => ({
            id: String(r["id"]),
            accounting_entity_id: String(r["accounting_entity_id"]),
            mapping_key: String(r["mapping_key"]) as PostingMapKey,
            account_id: String(r["account_id"]),
            account_code: String(r["account_code"]),
            account_name: String(r["account_name"]),
            account_class: String(r["account_class"]) as PostingMapOutput["account_class"],
            is_active: Boolean(r["is_active"]),
            updated_by_user_id: String(r["updated_by_user_id"]),
            updated_at_utc: normalizeIsoTs(r["updated_at_utc"]),
          }));
        });
      } catch (err) {
        mapClosurePgError(err);
      }
    },

    async upsertPostingMap({ ctx, commandId, idempotencyKey, requestHash, mappingKey, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdemInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const accRes = await tx.query<Record<string, unknown>>(
            `SELECT id, code, name, account_class, is_active, is_postable
             FROM public.ledger_accounts
             WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, payload.account_id]
          );
          const acc = accRes.rows[0];
          if (!acc) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Target ledger account not found in this entity.");
          }
          if (!acc["is_active"] || !acc["is_postable"]) {
            throw new MizanApiError("VALIDATION_FAILED", "Posting map target account must be active and postable.");
          }

          const up = await tx.query<Record<string, unknown>>(
            `INSERT INTO public.posting_maps (
               accounting_entity_id, mapping_key, account_id, is_active, updated_by_user_id, updated_at_utc
             ) VALUES ($1,$2,$3,$4,$5,$6::timestamptz)
             ON CONFLICT (accounting_entity_id, mapping_key)
             DO UPDATE SET account_id = EXCLUDED.account_id,
                           is_active = EXCLUDED.is_active,
                           updated_by_user_id = EXCLUDED.updated_by_user_id,
                           updated_at_utc = EXCLUDED.updated_at_utc
             RETURNING id, accounting_entity_id, mapping_key, account_id, is_active, updated_by_user_id, updated_at_utc`,
            [aeId, mappingKey, payload.account_id, payload.is_active, ctx.actor.user_id, nowUtcIso]
          );
          const r = up.rows[0]!;
          const out: PostingMapOutput = {
            id: String(r["id"]),
            accounting_entity_id: String(r["accounting_entity_id"]),
            mapping_key: String(r["mapping_key"]) as PostingMapKey,
            account_id: String(r["account_id"]),
            account_code: String(acc["code"]),
            account_name: String(acc["name"]),
            account_class: String(acc["account_class"]) as PostingMapOutput["account_class"],
            is_active: Boolean(r["is_active"]),
            updated_by_user_id: String(r["updated_by_user_id"]),
            updated_at_utc: normalizeIsoTs(r["updated_at_utc"]),
          };
          await appendAuditInTx(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "posting_map.upserted",
            entityTable: "posting_maps",
            entityId: out.id,
            documentNumber: mappingKey,
            summary: `Mapped '${mappingKey}' -> ${out.account_code} (${out.is_active ? "active" : "inactive"})`,
            requestId: meta.request_id,
          });
          const body = {
            ok: true,
            command_id: commandId,
            request_hash_version: REQUEST_HASH_VERSION,
            data: out,
            meta,
          };
          await saveIdemInTx(tx, aeId, idempotencyKey, requestHash, out.id, body, ctx.actor.user_id);
          return { statusCode: 200, body };
        });
      } catch (err) {
        mapClosurePgError(err);
      }
    },

    async createFiscalPeriod({ ctx, commandId, idempotencyKey, requestHash, payload, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdemInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const ins = await tx.query<Record<string, unknown>>(
            `INSERT INTO public.fiscal_periods (
               accounting_entity_id, code, name, start_date, end_date, status, version
             ) VALUES ($1,$2,$3,$4::date,$5::date,'open',1)
             RETURNING *`,
            [aeId, payload.code, payload.name, payload.start_date, payload.end_date]
          );
          const created = mapFiscalPeriodRow(ins.rows[0]!);
          await appendAuditInTx(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "fiscal_period.created",
            entityTable: "fiscal_periods",
            entityId: created.id,
            documentNumber: created.code,
            summary: `Created fiscal period ${created.code} (${created.start_date}..${created.end_date})`,
            requestId: meta.request_id,
          });
          const body = {
            ok: true,
            command_id: commandId,
            request_hash_version: REQUEST_HASH_VERSION,
            data: created,
            meta,
          };
          await saveIdemInTx(tx, aeId, idempotencyKey, requestHash, created.id, body, ctx.actor.user_id);
          return { statusCode: 201, body };
        });
      } catch (err) {
        mapClosurePgError(err);
      }
    },

    async listReceivables({ ctx, asOfDate, partyLinkId, limit, offset }) {
      const aeId = ctx.entity.accounting_entity_id;
      const refDate = asOfDate ?? new Date().toISOString().slice(0, 10);
      const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
      const safeOffset = Math.max(0, Math.floor(offset));
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const params: unknown[] = [aeId, refDate];
          const conds = [
            "si.accounting_entity_id = $1",
            "si.status = 'posted'",
            "si.reversal_of_id IS NULL",
            "si.issue_date <= $2::date",
            `NOT EXISTS (
               SELECT 1 FROM public.sales_invoices rev
               WHERE rev.accounting_entity_id = si.accounting_entity_id
                 AND rev.reversal_of_id = si.id
                 AND rev.status = 'posted'
                 AND rev.issue_date <= $2::date
             )`,
          ];
          if (partyLinkId) {
            params.push(partyLinkId);
            conds.push(`si.party_link_id = $${params.length}::uuid`);
          }
          const res = await tx.query<Record<string, unknown>>(
            `SELECT si.id, si.document_number, si.party_link_id,
                    pl.code AS customer_code, wpi.display_name AS customer_name,
                    si.issue_date, si.due_date, si.currency_code, si.grand_total_minor::text,
                    COALESCE((
                      SELECT SUM(CASE WHEN sr.reversal_of_id IS NULL THEN sr.total_minor ELSE -sr.total_minor END)
                      FROM public.sales_returns sr
                      WHERE sr.accounting_entity_id = si.accounting_entity_id
                        AND sr.sales_invoice_id = si.id
                        AND sr.status = 'posted'
                        AND sr.return_date <= $2::date
                    ), 0)::text AS returned_minor,
                    COALESCE((
                      SELECT SUM(ipa.allocated_minor)
                      FROM public.invoice_payment_allocations ipa
                      JOIN public.cash_receipts cr
                        ON cr.accounting_entity_id = ipa.accounting_entity_id
                       AND cr.id = ipa.cash_receipt_id
                      WHERE ipa.accounting_entity_id = si.accounting_entity_id
                        AND ipa.sales_invoice_id = si.id
                        AND cr.reversal_of_id IS NULL
                        AND cr.receipt_date <= $2::date
                        AND NOT EXISTS (
                          SELECT 1 FROM public.cash_receipts crv
                          WHERE crv.accounting_entity_id = cr.accounting_entity_id
                            AND crv.reversal_of_id = cr.id
                            AND crv.receipt_date <= $2::date
                        )
                    ), 0)::text AS allocated_minor
             FROM public.sales_invoices si
             JOIN public.accounting_entity_party_links pl
               ON pl.accounting_entity_id = si.accounting_entity_id AND pl.id = si.party_link_id
             JOIN public.workspace_party_identities wpi ON wpi.id = pl.workspace_party_id
             WHERE ${conds.join(" AND ")}
             ORDER BY si.due_date ASC, si.document_number ASC`,
            params
          );

          const openItems: ReceivableItem[] = [];
          for (const r of res.rows) {
            const invoiced = BigInt(String(r["grand_total_minor"]));
            const returned = BigInt(String(r["returned_minor"]));
            const allocated = BigInt(String(r["allocated_minor"]));
            const outstanding = safeSubtract(safeSubtract(invoiced, returned), allocated);
            if (outstanding <= 0n) continue;
            openItems.push({
              sales_invoice_id: String(r["id"]),
              document_number: String(r["document_number"]),
              party_link_id: String(r["party_link_id"]),
              customer_code: r["customer_code"] ? String(r["customer_code"]) : null,
              customer_name: String(r["customer_name"]),
              issue_date: normalizeDate(r["issue_date"]),
              due_date: normalizeDate(r["due_date"]),
              currency_code: String(r["currency_code"]),
              invoiced_minor: invoiced.toString(),
              returned_minor: returned.toString(),
              allocated_minor: allocated.toString(),
              outstanding_minor: outstanding.toString(),
              status: allocated > 0n || returned > 0n ? "partially_paid" : "open",
            });
          }

          return {
            accounting_entity_id: aeId,
            as_of_date: refDate,
            total_count: openItems.length,
            limit: safeLimit,
            offset: safeOffset,
            items: openItems.slice(safeOffset, safeOffset + safeLimit),
          };
        });
      } catch (err) {
        mapClosurePgError(err);
      }
    },

    async getCustomerStatement({ ctx, customerId, fromDate, toDate }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const partyRes = await tx.query<Record<string, unknown>>(
            `SELECT pl.id, pl.code, pl.party_kind, wpi.display_name
             FROM public.accounting_entity_party_links pl
             JOIN public.workspace_party_identities wpi ON wpi.id = pl.workspace_party_id
             WHERE pl.accounting_entity_id = $1 AND pl.id = $2`,
            [aeId, customerId]
          );
          const party = partyRes.rows[0];
          if (!party) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Customer not found in this entity.");
          }
          const kind = String(party["party_kind"]);
          if (kind !== "customer" && kind !== "both") {
            throw new MizanApiError("VALIDATION_FAILED", "Party is not classified as a customer.");
          }

          const invRes = await tx.query<Record<string, unknown>>(
            `SELECT id, document_number, issue_date AS doc_date, currency_code,
                    CASE WHEN reversal_of_id IS NULL THEN grand_total_minor ELSE -grand_total_minor END::text AS signed_minor,
                    reversal_of_id
             FROM public.sales_invoices
             WHERE accounting_entity_id = $1 AND party_link_id = $2
               AND status = 'posted' AND issue_date <= $3::date`,
            [aeId, customerId, toDate]
          );
          const retRes = await tx.query<Record<string, unknown>>(
            `SELECT id, document_number, return_date AS doc_date, currency_code,
                    CASE WHEN reversal_of_id IS NULL THEN total_minor ELSE -total_minor END::text AS signed_minor,
                    reason
             FROM public.sales_returns
             WHERE accounting_entity_id = $1 AND party_link_id = $2
               AND status = 'posted' AND return_date <= $3::date`,
            [aeId, customerId, toDate]
          );
          const rcptRes = await tx.query<Record<string, unknown>>(
            `SELECT id, document_number, receipt_date AS doc_date, currency_code,
                    CASE WHEN reversal_of_id IS NULL THEN amount_minor ELSE -amount_minor END::text AS signed_minor
             FROM public.cash_receipts
             WHERE accounting_entity_id = $1 AND party_link_id = $2
               AND receipt_date <= $3::date`,
            [aeId, customerId, toDate]
          );

          type Ev = {
            date: string;
            type: "sales_invoice" | "sales_return" | "cash_receipt";
            id: string;
            docNo: string;
            ref: string | null;
            currency: string;
            debit: bigint;
            credit: bigint;
          };

          const allEvents: Ev[] = [];
          for (const r of invRes.rows) {
            const amt = BigInt(String(r["signed_minor"]));
            allEvents.push({
              date: normalizeDate(r["doc_date"]),
              type: "sales_invoice",
              id: String(r["id"]),
              docNo: String(r["document_number"]),
              ref: r["reversal_of_id"] ? "Reversal" : null,
              currency: String(r["currency_code"]),
              debit: amt >= 0n ? amt : 0n,
              credit: amt < 0n ? -amt : 0n,
            });
          }
          for (const r of retRes.rows) {
            const amt = BigInt(String(r["signed_minor"]));
            allEvents.push({
              date: normalizeDate(r["doc_date"]),
              type: "sales_return",
              id: String(r["id"]),
              docNo: String(r["document_number"]),
              ref: r["reason"] ? String(r["reason"]) : null,
              currency: String(r["currency_code"]),
              debit: amt < 0n ? -amt : 0n,
              credit: amt >= 0n ? amt : 0n,
            });
          }
          for (const r of rcptRes.rows) {
            const amt = BigInt(String(r["signed_minor"]));
            allEvents.push({
              date: normalizeDate(r["doc_date"]),
              type: "cash_receipt",
              id: String(r["id"]),
              docNo: String(r["document_number"]),
              ref: null,
              currency: String(r["currency_code"]),
              debit: amt < 0n ? -amt : 0n,
              credit: amt >= 0n ? amt : 0n,
            });
          }

          // Group strictly by currency (never mix currencies)
          const byCurrency = new Map<string, Ev[]>();
          for (const ev of allEvents) {
            const list = byCurrency.get(ev.currency) ?? [];
            list.push(ev);
            byCurrency.set(ev.currency, list);
          }

          const sections: z.infer<typeof CustomerStatementCurrencySectionSchema>[] = [];
          for (const currencyCode of [...byCurrency.keys()].sort()) {
            const events = byCurrency.get(currencyCode)!;
            events.sort((a, b) => a.date.localeCompare(b.date) || a.docNo.localeCompare(b.docNo) || a.id.localeCompare(b.id));
            let opening = 0n;
            let running = 0n;
            let periodDebit = 0n;
            let periodCredit = 0n;
            const lines: z.infer<typeof CustomerStatementCurrencySectionSchema>["lines"] = [];

            for (const ev of events) {
              const delta = safeSubtract(ev.debit, ev.credit);
              if (ev.date < fromDate) {
                opening = safeAdd(opening, delta);
                running = opening;
                continue;
              }
              running = safeAdd(running, delta);
              periodDebit = safeAdd(periodDebit, ev.debit);
              periodCredit = safeAdd(periodCredit, ev.credit);
              lines.push({
                date: ev.date,
                document_type: ev.type,
                document_id: ev.id,
                document_number: ev.docNo,
                reference: ev.ref,
                currency_code: currencyCode,
                debit_minor: ev.debit.toString(),
                credit_minor: ev.credit.toString(),
                running_balance_minor: running.toString(),
              });
            }

            sections.push({
              currency_code: currencyCode,
              opening_balance_minor: opening.toString(),
              closing_balance_minor: running.toString(),
              total_debit_minor: periodDebit.toString(),
              total_credit_minor: periodCredit.toString(),
              lines,
            });
          }

          return {
            accounting_entity_id: aeId,
            customer_id: customerId,
            customer_code: party["code"] ? String(party["code"]) : null,
            customer_name: String(party["display_name"]),
            from_date: fromDate,
            to_date: toDate,
            currencies: sections,
          } satisfies CustomerStatementOutput;
        });
      } catch (err) {
        mapClosurePgError(err);
      }
    },

    async getUnifiedAgingReport({ ctx, ledgerType, asOfDate, partyLinkId, limit, offset }) {
      const aeId = ctx.entity.accounting_entity_id;
      const refDate = asOfDate ?? new Date().toISOString().slice(0, 10);
      const refMs = Date.parse(`${refDate}T00:00:00Z`);
      const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
      const safeOffset = Math.max(0, Math.floor(offset));

      try {
        // Compute GL control account balances per currency as of refDate
        const mappingKey = ledgerType === "ar" ? "ar_control" : "ap_control";
        const glData = await withTenantAppTransaction(runner, aeId, async (tx) => {
          const ctrlRes = await tx.query<{ account_id: string; code: string }>(
            `SELECT pm.account_id, la.code
             FROM public.posting_maps pm
             JOIN public.ledger_accounts la
               ON la.accounting_entity_id = pm.accounting_entity_id AND la.id = pm.account_id
             WHERE pm.accounting_entity_id = $1 AND pm.mapping_key = $2 AND pm.is_active = true`,
            [aeId, mappingKey]
          );
          const ctrl = ctrlRes.rows[0] ?? null;
          const glByCurrency = new Map<string, bigint>();
          if (ctrl) {
            const pRes = await tx.query<{ currency_code: string; net_minor: string }>(
              `SELECT p.currency_code, COALESCE(SUM(p.amount_minor), 0)::text AS net_minor
               FROM public.postings p
               JOIN public.journal_entries je
                 ON je.accounting_entity_id = p.accounting_entity_id AND je.id = p.journal_entry_id
               WHERE p.accounting_entity_id = $1
                 AND p.account_id = $2::uuid
                 AND je.entry_date <= $3::date
               GROUP BY p.currency_code`,
              [aeId, ctrl.account_id, refDate]
            );
            for (const row of pRes.rows) {
              const raw = BigInt(row.net_minor);
              // AR control account is debit-positive; AP control account is credit-positive
              glByCurrency.set(row.currency_code, ledgerType === "ar" ? raw : -raw);
            }
          }
          return { ctrl, glByCurrency };
        });

        let rawItems: UnifiedAgingReportOutput["items"] = [];
        const subledgerTotalByCurrency = new Map<string, bigint>();

        if (ledgerType === "ar") {
          const arRows = await withTenantAppTransaction(runner, aeId, async (tx) => {
            const params: unknown[] = [aeId, refDate];
            const conds = [
              "si.accounting_entity_id = $1",
              "si.status = 'posted'",
              "si.reversal_of_id IS NULL",
              "si.issue_date <= $2::date",
              `NOT EXISTS (
                 SELECT 1 FROM public.sales_invoices rev
                 WHERE rev.accounting_entity_id = si.accounting_entity_id
                   AND rev.reversal_of_id = si.id
                   AND rev.status = 'posted'
                   AND rev.issue_date <= $2::date
               )`,
            ];
            if (partyLinkId) {
              params.push(partyLinkId);
              conds.push(`si.party_link_id = $${params.length}::uuid`);
            }
            const res = await tx.query<Record<string, unknown>>(
              `SELECT si.id, si.document_number, si.party_link_id,
                      pl.code AS party_code, wpi.display_name AS party_name,
                      si.issue_date, si.due_date, si.currency_code, si.grand_total_minor::text,
                      COALESCE((
                        SELECT SUM(CASE WHEN sr.reversal_of_id IS NULL THEN sr.total_minor ELSE -sr.total_minor END)
                        FROM public.sales_returns sr
                        WHERE sr.accounting_entity_id = si.accounting_entity_id
                          AND sr.sales_invoice_id = si.id
                          AND sr.status = 'posted'
                          AND sr.return_date <= $2::date
                      ), 0)::text AS returned_minor,
                      COALESCE((
                        SELECT SUM(ipa.allocated_minor)
                        FROM public.invoice_payment_allocations ipa
                        JOIN public.cash_receipts cr
                          ON cr.accounting_entity_id = ipa.accounting_entity_id
                         AND cr.id = ipa.cash_receipt_id
                        WHERE ipa.accounting_entity_id = si.accounting_entity_id
                          AND ipa.sales_invoice_id = si.id
                          AND cr.reversal_of_id IS NULL
                          AND cr.receipt_date <= $2::date
                          AND NOT EXISTS (
                            SELECT 1 FROM public.cash_receipts crv
                            WHERE crv.accounting_entity_id = cr.accounting_entity_id
                              AND crv.reversal_of_id = cr.id
                              AND crv.receipt_date <= $2::date
                          )
                      ), 0)::text AS allocated_minor
               FROM public.sales_invoices si
               JOIN public.accounting_entity_party_links pl
                 ON pl.accounting_entity_id = si.accounting_entity_id AND pl.id = si.party_link_id
               JOIN public.workspace_party_identities wpi ON wpi.id = pl.workspace_party_id
               WHERE ${conds.join(" AND ")}
               ORDER BY si.due_date ASC, si.document_number ASC`,
              params
            );
            // Also compute total unallocated posted customer receipts for accurate subledger-to-GL recon
            const unallocRes = await tx.query<{ currency_code: string; net_minor: string }>(
              `SELECT cr.currency_code,
                      COALESCE(SUM(CASE WHEN cr.reversal_of_id IS NULL THEN cr.amount_minor ELSE -cr.amount_minor END), 0)::text AS net_minor
               FROM public.cash_receipts cr
               WHERE cr.accounting_entity_id = $1
                 AND cr.party_link_id IS NOT NULL
                 AND cr.receipt_date <= $2::date
               GROUP BY cr.currency_code`,
              [aeId, refDate]
            );
            const allInvNetRes = await tx.query<{ currency_code: string; net_minor: string }>(
              `SELECT si.currency_code,
                      COALESCE(SUM(CASE WHEN si.reversal_of_id IS NULL THEN si.grand_total_minor ELSE -si.grand_total_minor END), 0)::text AS net_minor
               FROM public.sales_invoices si
               WHERE si.accounting_entity_id = $1 AND si.status = 'posted' AND si.issue_date <= $2::date
               GROUP BY si.currency_code`,
              [aeId, refDate]
            );
            const allRetNetRes = await tx.query<{ currency_code: string; net_minor: string }>(
              `SELECT sr.currency_code,
                      COALESCE(SUM(CASE WHEN sr.reversal_of_id IS NULL THEN sr.total_minor ELSE -sr.total_minor END), 0)::text AS net_minor
               FROM public.sales_returns sr
               WHERE sr.accounting_entity_id = $1 AND sr.status = 'posted' AND sr.return_date <= $2::date
               GROUP BY sr.currency_code`,
              [aeId, refDate]
            );
            return { rows: res.rows, invNet: allInvNetRes.rows, retNet: allRetNetRes.rows, rcptNet: unallocRes.rows };
          });

          rawItems = arRows.rows
            .map((r) => {
              const invoiced = BigInt(String(r["grand_total_minor"]));
              const returned = BigInt(String(r["returned_minor"]));
              const allocated = BigInt(String(r["allocated_minor"]));
              const outstanding = safeSubtract(safeSubtract(invoiced, returned), allocated);
              if (outstanding <= 0n) return null;
              const dueStr = normalizeDate(r["due_date"]);
              const daysPastDue = Math.floor((refMs - Date.parse(`${dueStr}T00:00:00Z`)) / 86_400_000);
              return {
                document_id: String(r["id"]),
                document_number: String(r["document_number"]),
                party_link_id: String(r["party_link_id"]),
                party_code: r["party_code"] ? String(r["party_code"]) : null,
                party_name: String(r["party_name"]),
                issue_date: normalizeDate(r["issue_date"]),
                due_date: dueStr,
                currency_code: String(r["currency_code"]),
                invoiced_minor: invoiced.toString(),
                adjusted_minor: returned.toString(),
                allocated_minor: allocated.toString(),
                outstanding_minor: outstanding.toString(),
                days_past_due: Math.max(0, daysPastDue),
                aging_bucket: agingBucket(daysPastDue),
              };
            })
            .filter((x): x is NonNullable<typeof x> => x !== null);

          for (const row of arRows.invNet) {
            subledgerTotalByCurrency.set(
              row.currency_code,
              safeAdd(subledgerTotalByCurrency.get(row.currency_code) ?? 0n, BigInt(row.net_minor))
            );
          }
          for (const row of arRows.retNet) {
            subledgerTotalByCurrency.set(
              row.currency_code,
              safeSubtract(subledgerTotalByCurrency.get(row.currency_code) ?? 0n, BigInt(row.net_minor))
            );
          }
          for (const row of arRows.rcptNet) {
            subledgerTotalByCurrency.set(
              row.currency_code,
              safeSubtract(subledgerTotalByCurrency.get(row.currency_code) ?? 0n, BigInt(row.net_minor))
            );
          }
        } else {
          // Delegate AP Aging to existing p2p.getPayablesAging (fixed for historical as_of_date)
          const apRes = await deps.p2p.getPayablesAging({
            ctx,
            asOfDate: refDate,
            ...(partyLinkId ? { partyLinkId } : {}),
          });
          const openItems = (apRes["open_items"] as Record<string, unknown>[] | undefined) ?? [];
          rawItems = openItems.map((r) => {
            const d = Number(r["days_past_due"] ?? 0);
            const rawBucket = String(r["aging_bucket"] ?? "current");
            const mappedBucket =
              rawBucket === "1_30"
                ? "days_1_30"
                : rawBucket === "31_60"
                  ? "days_31_60"
                  : rawBucket === "61_90"
                    ? "days_61_90"
                    : rawBucket === "90_plus"
                      ? "days_91_plus"
                      : agingBucket(d);
            return {
              document_id: String(r["supplier_invoice_id"]),
              document_number: String(r["document_number"]),
              party_link_id: String(r["party_link_id"]),
              party_code: r["supplier_code"] ? String(r["supplier_code"]) : null,
              party_name: String(r["supplier_name"]),
              issue_date: normalizeDate(r["issue_date"]),
              due_date: normalizeDate(r["due_date"]),
              currency_code: String(r["currency_code"]),
              invoiced_minor: String(r["invoiced_minor"] ?? r["outstanding_minor"]),
              adjusted_minor: String(r["adjusted_minor"] ?? "0"),
              allocated_minor: String(r["allocated_minor"] ?? "0"),
              outstanding_minor: String(r["outstanding_minor"]),
              days_past_due: Math.max(0, d),
              aging_bucket: mappedBucket,
            };
          });
          // Compute entity-wide AP subledger balance per currency as of refDate
          const apTotals = await withTenantAppTransaction(runner, aeId, async (tx) => {
            const inv = await tx.query<{ currency_code: string; net_minor: string }>(
              `SELECT currency_code, COALESCE(SUM(CASE WHEN reversal_of_id IS NULL THEN grand_total_minor ELSE -grand_total_minor END), 0)::text AS net_minor
               FROM public.supplier_invoices
               WHERE accounting_entity_id = $1 AND status = 'posted' AND issue_date <= $2::date
               GROUP BY currency_code`,
              [aeId, refDate]
            );
            const pr = await tx.query<{ currency_code: string; net_minor: string }>(
              `SELECT currency_code, COALESCE(SUM(CASE WHEN reversal_of_id IS NULL THEN total_minor ELSE -total_minor END), 0)::text AS net_minor
               FROM public.purchase_returns
               WHERE accounting_entity_id = $1 AND status = 'posted' AND return_date <= $2::date
               GROUP BY currency_code`,
              [aeId, refDate]
            );
            const dn = await tx.query<{ currency_code: string; net_minor: string }>(
              `SELECT currency_code, COALESCE(SUM(CASE WHEN reversal_of_id IS NULL THEN amount_minor ELSE -amount_minor END), 0)::text AS net_minor
               FROM public.debit_notes
               WHERE accounting_entity_id = $1 AND status = 'posted' AND issue_date <= $2::date
               GROUP BY currency_code`,
              [aeId, refDate]
            );
            const py = await tx.query<{ currency_code: string; net_minor: string }>(
              `SELECT currency_code, COALESCE(SUM(CASE WHEN reversal_of_id IS NULL THEN amount_minor ELSE -amount_minor END), 0)::text AS net_minor
               FROM public.payments
               WHERE accounting_entity_id = $1 AND status = 'posted' AND party_link_id IS NOT NULL AND payment_date <= $2::date
               GROUP BY currency_code`,
              [aeId, refDate]
            );
            return { inv: inv.rows, pr: pr.rows, dn: dn.rows, py: py.rows };
          });
          for (const row of apTotals.inv) {
            subledgerTotalByCurrency.set(
              row.currency_code,
              safeAdd(subledgerTotalByCurrency.get(row.currency_code) ?? 0n, BigInt(row.net_minor))
            );
          }
          for (const row of [...apTotals.pr, ...apTotals.dn, ...apTotals.py]) {
            subledgerTotalByCurrency.set(
              row.currency_code,
              safeSubtract(subledgerTotalByCurrency.get(row.currency_code) ?? 0n, BigInt(row.net_minor))
            );
          }
        }

        // Build per-currency buckets & reconciliation
        const currencySet = new Set<string>();
        for (const item of rawItems) currencySet.add(item.currency_code);
        for (const c of subledgerTotalByCurrency.keys()) currencySet.add(c);
        for (const c of glData.glByCurrency.keys()) currencySet.add(c);

        const byCurrency: UnifiedAgingReportOutput["by_currency"] = [];
        let overallReconciled = true;
        for (const currencyCode of [...currencySet].sort()) {
          let bCurrent = 0n;
          let b1_30 = 0n;
          let b31_60 = 0n;
          let b61_90 = 0n;
          let b91Plus = 0n;
          for (const item of rawItems) {
            if (item.currency_code !== currencyCode) continue;
            const out = BigInt(item.outstanding_minor);
            if (item.aging_bucket === "current") bCurrent = safeAdd(bCurrent, out);
            else if (item.aging_bucket === "days_1_30") b1_30 = safeAdd(b1_30, out);
            else if (item.aging_bucket === "days_31_60") b31_60 = safeAdd(b31_60, out);
            else if (item.aging_bucket === "days_61_90") b61_90 = safeAdd(b61_90, out);
            else b91Plus = safeAdd(b91Plus, out);
          }
          const subTotal = subledgerTotalByCurrency.get(currencyCode) ?? 0n;
          const glBal = glData.ctrl ? (glData.glByCurrency.get(currencyCode) ?? 0n) : null;
          const variance = glBal !== null ? safeSubtract(subTotal, glBal) : null;
          const status = !glData.ctrl
            ? "UNMAPPED_CONTROL_ACCOUNT"
            : variance === 0n
              ? "RECONCILED"
              : "UNRECONCILED";
          if (status !== "RECONCILED") overallReconciled = false;
          byCurrency.push({
            currency_code: currencyCode,
            control_account_id: glData.ctrl?.account_id ?? null,
            control_account_code: glData.ctrl?.code ?? null,
            subledger_balance_minor: subTotal.toString(),
            gl_control_balance_minor: glBal !== null ? glBal.toString() : null,
            variance_minor: variance !== null ? variance.toString() : null,
            status,
            buckets: {
              current: bCurrent.toString(),
              days_1_30: b1_30.toString(),
              days_31_60: b31_60.toString(),
              days_61_90: b61_90.toString(),
              days_91_plus: b91Plus.toString(),
            },
          });
        }

        return {
          accounting_entity_id: aeId,
          ledger_type: ledgerType,
          as_of_date: refDate,
          total_count: rawItems.length,
          limit: safeLimit,
          offset: safeOffset,
          reconciliation_status: overallReconciled ? "RECONCILED" : "UNRECONCILED",
          by_currency: byCurrency,
          items: rawItems.slice(safeOffset, safeOffset + safeLimit),
        };
      } catch (err) {
        mapClosurePgError(err);
      }
    },

    async listApprovals({ ctx, status, documentType, mine, limit, offset }) {
      const aeId = ctx.entity.accounting_entity_id;
      const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
      const safeOffset = Math.max(0, Math.floor(offset));
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const params: unknown[] = [aeId];
          const conds = ["ai.accounting_entity_id = $1"];
          if (status) {
            params.push(status);
            conds.push(`ai.status = $${params.length}`);
          }
          if (documentType) {
            params.push(mapApprovalDocumentTypeToTable(documentType));
            conds.push(`ai.entity_table = $${params.length}`);
          }
          if (mine) {
            params.push(ctx.actor.user_id);
            conds.push(`ai.maker_user_id = $${params.length}::uuid`);
          }

          const res = await tx.query<Record<string, unknown>>(
            `SELECT ai.id, ai.entity_table, ai.entity_id, ai.maker_user_id,
                    COALESCE(mp.display_name, 'Maker') AS maker_name,
                    ai.checker_user_id,
                    cp.display_name AS checker_name,
                    ai.status, ai.decision_note, ai.created_at_utc, ai.decided_at_utc
             FROM public.approval_instances ai
             LEFT JOIN public.principals mp ON mp.id = ai.maker_user_id
             LEFT JOIN public.principals cp ON cp.id = ai.checker_user_id
             WHERE ${conds.join(" AND ")}
             ORDER BY ai.created_at_utc DESC, ai.id DESC`,
            params
          );

          const items: ApprovalInboxItem[] = [];
          for (const r of res.rows) {
            const docType = mapTableToDocumentType(String(r["entity_table"]));
            if (!docType) continue;
            const docId = String(r["entity_id"]);
            const snap = await loadDocumentSnapshotInTx(tx, aeId, docType, docId);
            const appStatus = String(r["status"]) as ApprovalInboxItem["status"];
            const makerId = String(r["maker_user_id"]);
            items.push({
              id: String(r["id"]),
              source: "approval_instance",
              document_type: docType,
              entity_table: String(r["entity_table"]),
              document_id: docId,
              document_number: snap?.documentNumber ?? docId.slice(0, 8),
              status: appStatus,
              workflow_status: snap?.workflowStatus ?? appStatus,
              summary: snap?.summary ?? `${docType} (${docId.slice(0, 8)})`,
              expected_impact: snap?.expectedImpact ?? "Updates domain workflow state upon checker decision.",
              currency_code: snap?.currencyCode ?? null,
              amount_minor: snap?.amountMinor ?? null,
              version: snap?.version ?? null,
              maker_user_id: makerId,
              maker_name: String(r["maker_name"]),
              checker_user_id: r["checker_user_id"] ? String(r["checker_user_id"]) : null,
              checker_name: r["checker_name"] ? String(r["checker_name"]) : null,
              decision_note: r["decision_note"] ? String(r["decision_note"]) : null,
              created_at_utc: normalizeIsoTs(r["created_at_utc"]),
              decided_at_utc: r["decided_at_utc"] ? normalizeIsoTs(r["decided_at_utc"]) : null,
              can_current_actor_decide: appStatus === "pending" && makerId !== ctx.actor.user_id,
            });
          }

          return {
            accounting_entity_id: aeId,
            total_count: items.length,
            limit: safeLimit,
            offset: safeOffset,
            items: items.slice(safeOffset, safeOffset + safeLimit),
          };
        });
      } catch (err) {
        mapClosurePgError(err);
      }
    },

    async getApprovalDetail({ ctx, approvalId }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const res = await tx.query<Record<string, unknown>>(
            `SELECT ai.id, ai.entity_table, ai.entity_id, ai.maker_user_id,
                    COALESCE(mp.display_name, 'Maker') AS maker_name,
                    ai.checker_user_id, cp.display_name AS checker_name,
                    ai.status, ai.decision_note, ai.created_at_utc, ai.decided_at_utc
             FROM public.approval_instances ai
             LEFT JOIN public.principals mp ON mp.id = ai.maker_user_id
             LEFT JOIN public.principals cp ON cp.id = ai.checker_user_id
             WHERE ai.accounting_entity_id = $1 AND ai.id = $2`,
            [aeId, approvalId]
          );
          const r = res.rows[0];
          if (!r) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Approval item not found.");
          }
          const docType = mapTableToDocumentType(String(r["entity_table"]));
          if (!docType) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Unsupported approval document type.");
          }
          const docId = String(r["entity_id"]);
          const snap = await loadDocumentSnapshotInTx(tx, aeId, docType, docId);
          const appStatus = String(r["status"]) as ApprovalInboxItem["status"];
          const makerId = String(r["maker_user_id"]);
          return {
            id: String(r["id"]),
            source: "approval_instance",
            document_type: docType,
            entity_table: String(r["entity_table"]),
            document_id: docId,
            document_number: snap?.documentNumber ?? docId.slice(0, 8),
            status: appStatus,
            workflow_status: snap?.workflowStatus ?? appStatus,
            summary: snap?.summary ?? `${docType} (${docId.slice(0, 8)})`,
            expected_impact: snap?.expectedImpact ?? "Updates domain workflow state upon checker decision.",
            currency_code: snap?.currencyCode ?? null,
            amount_minor: snap?.amountMinor ?? null,
            version: snap?.version ?? null,
            maker_user_id: makerId,
            maker_name: String(r["maker_name"]),
            checker_user_id: r["checker_user_id"] ? String(r["checker_user_id"]) : null,
            checker_name: r["checker_name"] ? String(r["checker_name"]) : null,
            decision_note: r["decision_note"] ? String(r["decision_note"]) : null,
            created_at_utc: normalizeIsoTs(r["created_at_utc"]),
            decided_at_utc: r["decided_at_utc"] ? normalizeIsoTs(r["decided_at_utc"]) : null,
            can_current_actor_decide: appStatus === "pending" && makerId !== ctx.actor.user_id,
          };
        });
      } catch (err) {
        mapClosurePgError(err);
      }
    },

    async submitApprovalRequest({ ctx, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      const entityTable = mapApprovalDocumentTypeToTable(payload.document_type);
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdemInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          const snap = await loadDocumentSnapshotInTx(tx, aeId, payload.document_type, payload.document_id);
          if (!snap) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Target document not found in this entity.");
          }

          const dupRes = await tx.query<{ id: string }>(
            `SELECT id FROM public.approval_instances
             WHERE accounting_entity_id = $1 AND entity_table = $2 AND entity_id = $3::uuid AND status = 'pending'
             LIMIT 1`,
            [aeId, entityTable, payload.document_id]
          );
          if (dupRes.rows.length > 0) {
            throw new MizanApiError("CONFLICT", "An open approval request already exists for this document.", {
              conflict_reason: "APPROVAL_ALREADY_PENDING",
            });
          }

          const ins = await tx.query<Record<string, unknown>>(
            `INSERT INTO public.approval_instances (
               accounting_entity_id, entity_table, entity_id, maker_user_id, status, decision_note, created_at_utc
             ) VALUES ($1,$2,$3::uuid,$4::uuid,'pending',$5,$6::timestamptz)
             RETURNING id`,
            [aeId, entityTable, payload.document_id, ctx.actor.user_id, payload.note ?? null, nowUtcIso]
          );
          const id = String(ins.rows[0]!["id"]);
          await appendAuditInTx(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: "approval.submitted",
            entityTable: "approval_instances",
            entityId: id,
            documentNumber: snap.documentNumber,
            summary: `Submitted ${payload.document_type} ${snap.documentNumber} for maker-checker approval`,
            requestId: meta.request_id,
          });
          const item: ApprovalInboxItem = {
            id,
            source: "approval_instance",
            document_type: payload.document_type,
            entity_table: entityTable,
            document_id: payload.document_id,
            document_number: snap.documentNumber,
            status: "pending",
            workflow_status: snap.workflowStatus,
            summary: snap.summary,
            expected_impact: snap.expectedImpact,
            currency_code: snap.currencyCode,
            amount_minor: snap.amountMinor,
            version: snap.version,
            maker_user_id: ctx.actor.user_id,
            maker_name: ctx.actor.display_name,
            checker_user_id: null,
            checker_name: null,
            decision_note: payload.note ?? null,
            created_at_utc: nowUtcIso,
            decided_at_utc: null,
            can_current_actor_decide: false,
          };
          const body = {
            ok: true,
            command_id: commandId,
            request_hash_version: REQUEST_HASH_VERSION,
            data: item,
            meta,
          };
          await saveIdemInTx(tx, aeId, idempotencyKey, requestHash, id, body, ctx.actor.user_id);
          return { statusCode: 201, body };
        });
      } catch (err) {
        mapClosurePgError(err);
      }
    },

    async decideApproval({ ctx, commandId, idempotencyKey, requestHash, approvalId, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        // Step 1: Pre-check idempotency + lock approval instance & verify Maker-Checker invariants
        const pre = await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdemInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return { replay };

          const res = await tx.query<Record<string, unknown>>(
            `SELECT ai.id, ai.entity_table, ai.entity_id, ai.maker_user_id,
                    COALESCE(mp.display_name, 'Maker') AS maker_name, ai.status
             FROM public.approval_instances ai
             LEFT JOIN public.principals mp ON mp.id = ai.maker_user_id
             WHERE ai.accounting_entity_id = $1 AND ai.id = $2
             FOR UPDATE OF ai`,
            [aeId, approvalId]
          );
          const row = res.rows[0];
          if (!row) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Approval item not found.");
          }
          if (String(row["status"]) !== "pending") {
            throw new MizanApiError("CONFLICT", "Approval has already been decided.", {
              conflict_reason: "APPROVAL_ALREADY_DECIDED",
            });
          }
          const makerUserId = String(row["maker_user_id"]);
          if (makerUserId === ctx.actor.user_id) {
            throw new MizanApiError("CONFLICT", "Maker-Checker policy forbids approving or rejecting your own submission.", {
              conflict_reason: "SELF_APPROVAL_FORBIDDEN",
            });
          }
          const docType = mapTableToDocumentType(String(row["entity_table"]));
          if (!docType) {
            throw new MizanApiError("VALIDATION_FAILED", "Unsupported approval document type.");
          }
          const docId = String(row["entity_id"]);
          const snap = await loadDocumentSnapshotInTx(tx, aeId, docType, docId);
          if (!snap) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Underlying domain document not found.");
          }
          return {
            replay: null,
            docType,
            docId,
            entityTable: String(row["entity_table"]),
            makerUserId,
            makerName: String(row["maker_name"]),
            snap,
          };
        });

        if (pre.replay) return pre.replay;

        // Step 2: Reuse the authoritative existing domain service (fail-closed: throws before approval_instances updates!)
        const subIdemKey = `${idempotencyKey}:domain:${payload.decision}`.slice(0, 128);
        const subReqHash = digestJson({ approvalId, docType: pre.docType, docId: pre.docId, decision: payload.decision, requestHash });
        const expectedVersion = payload.expected_version ?? pre.snap.version ?? 1;

        if (payload.decision === "approve") {
          switch (pre.docType) {
            case "supplier_invoice":
              await deps.p2p.approveSupplierInvoice({
                ctx,
                invoiceId: pre.docId,
                commandId: randomUUID(),
                idempotencyKey: subIdemKey,
                requestHash: subReqHash,
                expectedVersion,
                payload: payload.note ? { approval_note: payload.note } : {},
                nowUtcIso,
                meta,
              });
              break;
            case "supplier_payment":
              await deps.p2p.approveSupplierPayment({
                ctx,
                paymentId: pre.docId,
                commandId: randomUUID(),
                idempotencyKey: subIdemKey,
                requestHash: subReqHash,
                expectedVersion,
                payload: payload.note ? { approval_note: payload.note } : {},
                nowUtcIso,
                meta,
              });
              break;
            case "stock_transfer":
              await deps.p2p.approveStockTransfer({
                ctx,
                transferId: pre.docId,
                commandId: randomUUID(),
                idempotencyKey: subIdemKey,
                requestHash: subReqHash,
                expectedVersion,
                payload: { reserve_stock: true, ...(payload.note ? { note: payload.note } : {}) },
                nowUtcIso,
                meta,
              });
              break;
            case "expense_claim":
              await deps.batch3.transitionExpenseClaim({
                ctx,
                expenseId: pre.docId,
                commandId: randomUUID(),
                idempotencyKey: subIdemKey,
                requestHash: subReqHash,
                expectedVersion,
                payload: { action: "approve", ...(payload.note ? { reason: payload.note } : {}) },
                nowUtcIso,
                meta,
              });
              break;
            case "depreciation_run":
              await deps.batch3.transitionDepreciationRun({
                ctx,
                runId: pre.docId,
                commandId: randomUUID(),
                idempotencyKey: subIdemKey,
                requestHash: subReqHash,
                expectedVersion,
                payload: { action: "approve" },
                nowUtcIso,
                meta,
              });
              break;
            case "fx_revaluation":
              await deps.batch3.transitionFxRevaluationBatch({
                ctx,
                batchId: pre.docId,
                commandId: randomUUID(),
                idempotencyKey: subIdemKey,
                requestHash: subReqHash,
                expectedVersion,
                payload: { action: "approve" },
                nowUtcIso,
                meta,
              });
              break;
            case "remittance_change_request":
              await deps.p2p.reviewRemittanceChange({
                ctx,
                requestId: pre.docId,
                commandId: randomUUID(),
                idempotencyKey: subIdemKey,
                requestHash: subReqHash,
                payload: { decision: "approve", review_note: payload.note ?? "Approved via unified inbox." },
                nowUtcIso,
                meta,
              });
              break;
            case "exchange_rate_proposal":
              await deps.batch3.reviewExchangeRateProposal({
                ctx,
                proposalId: pre.docId,
                commandId: randomUUID(),
                idempotencyKey: subIdemKey,
                requestHash: subReqHash,
                payload: { decision: "approved", ...(payload.note ? { review_note: payload.note } : {}) },
                nowUtcIso,
                meta,
              });
              break;
          }
        } else {
          // Rejections delegated to native domain services where available
          if (pre.docType === "expense_claim") {
            await deps.batch3.transitionExpenseClaim({
              ctx,
              expenseId: pre.docId,
              commandId: randomUUID(),
              idempotencyKey: subIdemKey,
              requestHash: subReqHash,
              expectedVersion,
              payload: { action: "reject", ...(payload.note ? { reason: payload.note } : {}) },
              nowUtcIso,
              meta,
            });
          } else if (pre.docType === "remittance_change_request") {
            await deps.p2p.reviewRemittanceChange({
              ctx,
              requestId: pre.docId,
              commandId: randomUUID(),
              idempotencyKey: subIdemKey,
              requestHash: subReqHash,
              payload: { decision: "reject", review_note: payload.note ?? "Rejected via unified inbox." },
              nowUtcIso,
              meta,
            });
          } else if (pre.docType === "exchange_rate_proposal") {
            await deps.batch3.reviewExchangeRateProposal({
              ctx,
              proposalId: pre.docId,
              commandId: randomUUID(),
              idempotencyKey: subIdemKey,
              requestHash: subReqHash,
              payload: { decision: "rejected", ...(payload.note ? { review_note: payload.note } : {}) },
              nowUtcIso,
              meta,
            });
          }
        }

        // Step 3: Atomically finalize approval_instances + idempotency + audit
        const nextStatus: "approved" | "rejected" = payload.decision === "approve" ? "approved" : "rejected";
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const upd = await tx.query<Record<string, unknown>>(
            `UPDATE public.approval_instances
             SET status = $3, checker_user_id = $4::uuid, decision_note = $5, decided_at_utc = $6::timestamptz
             WHERE accounting_entity_id = $1 AND id = $2 AND status = 'pending'
             RETURNING id`,
            [aeId, approvalId, nextStatus, ctx.actor.user_id, payload.note ?? null, nowUtcIso]
          );
          if (upd.rows.length === 0) {
            throw new MizanApiError("CONFLICT", "Approval has already been decided concurrently.", {
              conflict_reason: "APPROVAL_ALREADY_DECIDED",
            });
          }
          const updatedSnap = await loadDocumentSnapshotInTx(tx, aeId, pre.docType, pre.docId);
          await appendAuditInTx(tx, {
            aeId,
            siteId: ctx.entity.site_id,
            actorUserId: ctx.actor.user_id,
            actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code,
            action: `approval.${nextStatus}`,
            entityTable: "approval_instances",
            entityId: approvalId,
            documentNumber: pre.snap.documentNumber,
            summary: `Approval ${nextStatus} for ${pre.docType} ${pre.snap.documentNumber}${payload.note ? `: ${payload.note}` : ""}`,
            requestId: meta.request_id,
          });
          const item: ApprovalInboxItem = {
            id: approvalId,
            source: "approval_instance",
            document_type: pre.docType,
            entity_table: pre.entityTable,
            document_id: pre.docId,
            document_number: updatedSnap?.documentNumber ?? pre.snap.documentNumber,
            status: nextStatus,
            workflow_status: updatedSnap?.workflowStatus ?? nextStatus,
            summary: updatedSnap?.summary ?? pre.snap.summary,
            expected_impact: updatedSnap?.expectedImpact ?? pre.snap.expectedImpact,
            currency_code: updatedSnap?.currencyCode ?? pre.snap.currencyCode,
            amount_minor: updatedSnap?.amountMinor ?? pre.snap.amountMinor,
            version: updatedSnap?.version ?? pre.snap.version,
            maker_user_id: pre.makerUserId,
            maker_name: pre.makerName,
            checker_user_id: ctx.actor.user_id,
            checker_name: ctx.actor.display_name,
            decision_note: payload.note ?? null,
            created_at_utc: nowUtcIso,
            decided_at_utc: nowUtcIso,
            can_current_actor_decide: false,
          };
          const body = {
            ok: true,
            command_id: commandId,
            request_hash_version: REQUEST_HASH_VERSION,
            data: item,
            meta,
          };
          await saveIdemInTx(tx, aeId, idempotencyKey, requestHash, approvalId, body, ctx.actor.user_id);
          return { statusCode: 200, body };
        });
      } catch (err) {
        mapClosurePgError(err);
      }
    },
  };
}
