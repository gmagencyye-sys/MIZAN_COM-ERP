import { createHash, randomUUID } from "node:crypto";
import { safeAdd, safeSubtract } from "../accounting/money-engine.js";
import { evaluatePostingMapPolicy } from "../accounting/posting-map-policy.js";
import {
  assertIdempotencyHashMatches,
  REQUEST_HASH_VERSION,
} from "../contracts/canonical-hash.js";
import { attachInternalErrorDiagnostic, MizanApiError } from "../contracts/error-catalog.js";
import {
  type ApprovalDocumentType,
  type ApprovalInboxItem,
  type ApprovalWorkflowOutput,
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
import type { M50FinalizationMarker } from "./pg-m50-approval-guard.js";
import { withTenantAppTransaction, type PgSessionRunner } from "./pg-repository.js";
import {
  assertIdempotencyActorMatches,
  extractActorPrincipalIdFromBody,
  type CommandExecutionResult,
} from "./persistence-port.js";
import {
  getApprovalRejectBlockReason,
  isDocumentPendingApproval,
  mapApprovalDocumentTypeToTable,
  reconcileApprovalStatus,
  supportsNativeApprovalReject,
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
  type DocumentSnapshot = {
    exists: boolean;
    documentNumber: string;
    docStatus: string;
    workflowStatus: string;
    summary: string;
    expectedImpact: string;
    currencyCode: string | null;
    amountMinor: string | null;
    version: number | null;
    makerUserId: string;
    makerName: string;
    createdAtUtc: string;
  };

  async function acquireApprovalLockInTx(
    tx: SqlExecutor,
    aeId: string,
    entityTable: string,
    docId: string
  ): Promise<void> {
    await tx.query(
      `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`,
      [`m45:${aeId}:${entityTable}:${docId}`]
    );
  }

  async function loadDocumentSnapshotInTx(
    tx: SqlExecutor,
    aeId: string,
    docType: ApprovalDocumentType,
    docId: string,
    forUpdate = false
  ): Promise<DocumentSnapshot | null> {
    const lockClause = forUpdate ? " FOR UPDATE" : "";
    if (docType === "supplier_invoice") {
      const r = (
        await tx.query<Record<string, unknown>>(
          `SELECT id, document_number, status, workflow_status, currency_code,
                  grand_total_minor::text, version, created_by_user_id, created_by_name, created_at_utc
           FROM public.supplier_invoices
           WHERE accounting_entity_id = $1 AND id = $2${lockClause}`,
          [aeId, docId]
        )
      ).rows[0];
      if (!r) return null;
      return {
        exists: true,
        documentNumber: String(r["document_number"]),
        docStatus: String(r["status"]),
        workflowStatus: String(r["workflow_status"] ?? r["status"]),
        summary: `Supplier invoice ${String(r["document_number"])} (${String(r["workflow_status"])})`,
        expectedImpact: "Approves supplier invoice for posting / AP recognition.",
        currencyCode: String(r["currency_code"]),
        amountMinor: String(r["grand_total_minor"]),
        version: Number(r["version"]),
        makerUserId: String(r["created_by_user_id"]),
        makerName: String(r["created_by_name"]),
        createdAtUtc: normalizeIsoTs(r["created_at_utc"]),
      };
    }
    if (docType === "supplier_payment") {
      const r = (
        await tx.query<Record<string, unknown>>(
          `SELECT id, document_number, status, workflow_status, currency_code,
                  amount_minor::text, version, created_by_user_id, created_by_name, created_at_utc
           FROM public.payments
           WHERE accounting_entity_id = $1 AND id = $2${lockClause}`,
          [aeId, docId]
        )
      ).rows[0];
      if (!r) return null;
      return {
        exists: true,
        documentNumber: String(r["document_number"]),
        docStatus: String(r["status"]),
        workflowStatus: String(r["workflow_status"] ?? r["status"]),
        summary: `Supplier payment ${String(r["document_number"])} (${String(r["workflow_status"])})`,
        expectedImpact: "Approves outbound payment voucher for posting.",
        currencyCode: String(r["currency_code"]),
        amountMinor: String(r["amount_minor"]),
        version: Number(r["version"]),
        makerUserId: String(r["created_by_user_id"]),
        makerName: String(r["created_by_name"]),
        createdAtUtc: normalizeIsoTs(r["created_at_utc"]),
      };
    }
    if (docType === "stock_transfer") {
      const r = (
        await tx.query<Record<string, unknown>>(
          `SELECT st.id, st.document_number, st.status, st.workflow_status, st.version,
                  st.created_by_user_id, COALESCE(p.display_name, 'User') AS maker_name,
                  st.created_at_utc
           FROM public.stock_transfers st
           LEFT JOIN public.principals p ON p.id = st.created_by_user_id
           WHERE st.accounting_entity_id = $1 AND st.id = $2${forUpdate ? " FOR UPDATE OF st" : ""}`,
          [aeId, docId]
        )
      ).rows[0];
      if (!r) return null;
      return {
        exists: true,
        documentNumber: String(r["document_number"]),
        docStatus: String(r["status"]),
        workflowStatus: String(r["workflow_status"]),
        summary: `Stock transfer ${String(r["document_number"])} (${String(r["workflow_status"])})`,
        expectedImpact: "Approves inter-warehouse stock transfer and reserves stock.",
        currencyCode: null,
        amountMinor: null,
        version: Number(r["version"]),
        makerUserId: String(r["created_by_user_id"]),
        makerName: String(r["maker_name"]),
        createdAtUtc: normalizeIsoTs(r["created_at_utc"]),
      };
    }
    if (docType === "expense_claim") {
      const r = (
        await tx.query<Record<string, unknown>>(
          `SELECT id, document_number, status, currency_code,
                  (amount_minor + tax_minor)::text AS gross_minor, version,
                  created_by_user_id, COALESCE(created_by_name, 'User') AS maker_name,
                  created_at_utc
           FROM public.expenses
           WHERE accounting_entity_id = $1 AND id = $2${lockClause}`,
          [aeId, docId]
        )
      ).rows[0];
      if (!r) return null;
      return {
        exists: true,
        documentNumber: String(r["document_number"]),
        docStatus: String(r["status"]),
        workflowStatus: String(r["status"]),
        summary: `Expense claim ${String(r["document_number"])} (${String(r["status"])})`,
        expectedImpact: "Approves or rejects employee/operating expense claim prior to GL posting.",
        currencyCode: String(r["currency_code"]),
        amountMinor: String(r["gross_minor"]),
        version: Number(r["version"]),
        makerUserId: String(r["created_by_user_id"]),
        makerName: String(r["maker_name"]),
        createdAtUtc: normalizeIsoTs(r["created_at_utc"]),
      };
    }
    if (docType === "depreciation_run") {
      const r = (
        await tx.query<Record<string, unknown>>(
          `SELECT id, COALESCE(document_number, id::text) AS doc_no, status, workflow_status,
                  total_depreciation_minor::text, version,
                  created_by_user_id, COALESCE(created_by_name, 'User') AS maker_name,
                  created_at_utc
           FROM public.depreciation_runs
           WHERE accounting_entity_id = $1 AND id = $2${lockClause}`,
          [aeId, docId]
        )
      ).rows[0];
      if (!r) return null;
      return {
        exists: true,
        documentNumber: String(r["doc_no"]),
        docStatus: String(r["status"]),
        workflowStatus: String(r["workflow_status"]),
        summary: `Depreciation run ${String(r["doc_no"])} (${String(r["workflow_status"])})`,
        expectedImpact: "Approves fixed asset depreciation run for GL posting.",
        currencyCode: null,
        amountMinor: String(r["total_depreciation_minor"]),
        version: Number(r["version"]),
        makerUserId: String(r["created_by_user_id"]),
        makerName: String(r["maker_name"]),
        createdAtUtc: normalizeIsoTs(r["created_at_utc"]),
      };
    }
    if (docType === "fx_revaluation") {
      const r = (
        await tx.query<Record<string, unknown>>(
          `SELECT id, document_number, status, total_gain_loss_base_minor::text,
                  version, created_by_user_id, created_by_name, created_at_utc
           FROM public.fx_revaluation_batches
           WHERE accounting_entity_id = $1 AND id = $2${lockClause}`,
          [aeId, docId]
        )
      ).rows[0];
      if (!r) return null;
      return {
        exists: true,
        documentNumber: String(r["document_number"]),
        docStatus: String(r["status"]),
        workflowStatus: String(r["status"]),
        summary: `FX revaluation batch ${String(r["document_number"])} (${String(r["status"])})`,
        expectedImpact: "Approves unrealized FX revaluation batch for GL posting.",
        currencyCode: null,
        amountMinor: String(r["total_gain_loss_base_minor"]),
        version: Number(r["version"]),
        makerUserId: String(r["created_by_user_id"]),
        makerName: String(r["created_by_name"]),
        createdAtUtc: normalizeIsoTs(r["created_at_utc"]),
      };
    }
    if (docType === "remittance_change_request") {
      const r = (
        await tx.query<Record<string, unknown>>(
          `SELECT id, status, reason, requested_by_user_id, requested_by_name, requested_at_utc
           FROM public.supplier_remittance_change_requests
           WHERE accounting_entity_id = $1 AND id = $2${lockClause}`,
          [aeId, docId]
        )
      ).rows[0];
      if (!r) return null;
      return {
        exists: true,
        documentNumber: `REMIT-${docId.slice(0, 8)}`,
        docStatus: String(r["status"]),
        workflowStatus: String(r["status"]),
        summary: `Supplier remittance change: ${String(r["reason"])}`,
        expectedImpact: "Updates supplier verified bank/remittance destination upon approval.",
        currencyCode: null,
        amountMinor: null,
        version: null,
        makerUserId: String(r["requested_by_user_id"]),
        makerName: String(r["requested_by_name"]),
        createdAtUtc: normalizeIsoTs(r["requested_at_utc"]),
      };
    }
    if (docType === "exchange_rate_proposal") {
      const r = (
        await tx.query<Record<string, unknown>>(
          `SELECT id, document_number, status, from_currency, to_currency, proposed_rate::text,
                  proposed_by_user_id, proposed_by_name, proposed_at_utc
           FROM public.exchange_rate_proposals
           WHERE accounting_entity_id = $1 AND id = $2${lockClause}`,
          [aeId, docId]
        )
      ).rows[0];
      if (!r) return null;
      return {
        exists: true,
        documentNumber: String(r["document_number"]),
        docStatus: String(r["status"]),
        workflowStatus: String(r["status"]),
        summary: `FX rate proposal ${String(r["from_currency"])}/${String(r["to_currency"])} = ${String(r["proposed_rate"])}`,
        expectedImpact: "Appends an immutable exchange_rates revision upon approval.",
        currencyCode: String(r["to_currency"]),
        amountMinor: null,
        version: null,
        makerUserId: String(r["proposed_by_user_id"]),
        makerName: String(r["proposed_by_name"]),
        createdAtUtc: normalizeIsoTs(r["proposed_at_utc"]),
      };
    }
    return null;
  }

  async function findDomainDocumentByIdInTx(
    tx: SqlExecutor,
    aeId: string,
    docId: string
  ): Promise<{ docType: ApprovalDocumentType; entityTable: string; snap: DocumentSnapshot } | null> {
    const order: readonly ApprovalDocumentType[] = [
      "supplier_invoice",
      "supplier_payment",
      "stock_transfer",
      "expense_claim",
      "depreciation_run",
      "fx_revaluation",
      "remittance_change_request",
      "exchange_rate_proposal",
    ];
    for (const docType of order) {
      const snap = await loadDocumentSnapshotInTx(tx, aeId, docType, docId, false);
      if (snap) {
        return { docType, entityTable: mapApprovalDocumentTypeToTable(docType), snap };
      }
    }
    return null;
  }


  async function loadApprovalWorkflowInTx(tx: SqlExecutor, aeId: string, workflowId: string): Promise<ApprovalWorkflowOutput> {
    const w=(await tx.query<Record<string,unknown>>(`SELECT id,accounting_entity_id,workflow_code,document_kind,min_amount_minor::text,is_active,version FROM public.approval_workflows WHERE accounting_entity_id=$1 AND id=$2::uuid`,[aeId,workflowId])).rows[0];
    if(!w)throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN","Approval workflow not found.");
    const steps=(await tx.query<Record<string,unknown>>(`SELECT id,step_order,required_role_code FROM public.approval_steps WHERE accounting_entity_id=$1 AND workflow_id=$2::uuid ORDER BY step_order`,[aeId,workflowId])).rows;
    return {id:String(w["id"]),accounting_entity_id:String(w["accounting_entity_id"]),workflow_code:String(w["workflow_code"]),document_type:String(w["document_kind"]) as ApprovalWorkflowOutput["document_type"],min_amount_minor:String(w["min_amount_minor"]),is_active:Boolean(w["is_active"]),version:Number(w["version"]),steps:steps.map(s=>({id:String(s["id"]),step_order:Number(s["step_order"]),required_role_code:String(s["required_role_code"]) as "owner"|"admin"}))};
  }

  return {
async assertDirectApprovalAllowed({ ctx, documentType, documentId }) {
      const aeId=ctx.entity.accounting_entity_id;
      await withTenantAppTransaction(runner,aeId,async(tx)=>{
        const entityTable=mapApprovalDocumentTypeToTable(documentType);
        const pending=await tx.query<{workflow_id:string|null}>(
          `SELECT workflow_id FROM public.approval_instances
           WHERE accounting_entity_id=$1 AND entity_table=$2 AND entity_id=$3::uuid AND status='pending'
           LIMIT 1`,[aeId,entityTable,documentId]);
        if(pending.rows[0]?.workflow_id){
          throw new MizanApiError("CONFLICT","This document is controlled by an in-flight multi-stage approval chain; use the approvals inbox.",{conflict_reason:"M50_DIRECT_PATH_BLOCKED"});
        }
        const flag=await tx.query<{enabled:boolean}>(
          `SELECT COALESCE((feature_flags->>'approval_workflows_enabled')::boolean,true) AS enabled
           FROM public.accounting_entities WHERE id=$1`,[aeId]);
        if(!flag.rows[0]?.enabled)return;
        const snap=await loadDocumentSnapshotInTx(tx,aeId,documentType,documentId,false);
        if(!snap)throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN","Document not found in this accounting entity.");
        let baseAmount=snap.amountMinor;
        if(baseAmount!==null&&snap.currencyCode!==null){
          const base=await tx.query<{base_currency_code:string|null}>(`SELECT base_currency_code FROM public.accounting_entities WHERE id=$1`,[aeId]);
          if(base.rows[0]?.base_currency_code&&base.rows[0].base_currency_code!==snap.currencyCode){
            const rateTable=documentType==="supplier_invoice"?"supplier_invoices":documentType==="supplier_payment"?"payments":documentType==="expense_claim"?"expenses":null;
            if(rateTable){
              const converted=await tx.query<{base_minor:string|null}>(
                `SELECT round($3::numeric*exchange_rate)::bigint::text AS base_minor FROM public.${rateTable}
                 WHERE accounting_entity_id=$1 AND id=$2::uuid`,[aeId,documentId,baseAmount]);
              baseAmount=converted.rows[0]?.base_minor??null;
            }else baseAmount=null;
          }
        }
        const match=await tx.query(
          `SELECT 1 FROM public.approval_workflows
           WHERE accounting_entity_id=$1 AND document_kind=$2 AND is_active=true
             AND min_amount_minor<=COALESCE($3::bigint,0) LIMIT 1`,
          [aeId,documentType,baseAmount]);
        if(match.rows.length){
          throw new MizanApiError("CONFLICT","An active M50 workflow matches this document; approval must proceed through the multi-stage inbox.",{conflict_reason:"M50_DIRECT_PATH_BLOCKED"});
        }
      });
    },

    async listApprovalWorkflows({ctx}) {
      const aeId=ctx.entity.accounting_entity_id;
      return withTenantAppTransaction(runner,aeId,async(tx)=>{
        const rows=(await tx.query<Record<string,unknown>>(`SELECT id FROM public.approval_workflows WHERE accounting_entity_id=$1 ORDER BY workflow_code,id`,[aeId])).rows;
        const result:ApprovalWorkflowOutput[]=[]; for(const row of rows)result.push(await loadApprovalWorkflowInTx(tx,aeId,String(row["id"]))); return result;
      });
    },
    async createApprovalWorkflow({ctx,commandId,idempotencyKey,requestHash,payload,nowUtcIso,meta}) {
      const aeId=ctx.entity.accounting_entity_id;
      try{return await withTenantAppTransaction(runner,aeId,async(tx)=>{
        await tx.query(`SELECT pg_advisory_xact_lock(hashtextextended($1,0))`,[`m50:${aeId}:${idempotencyKey}`]);
        const replay=await lookupIdemInTx(tx,aeId,idempotencyKey,requestHash,ctx.actor.user_id); if(replay)return replay;
        const id=randomUUID();
        await tx.query(`INSERT INTO public.approval_workflows(id,accounting_entity_id,workflow_code,document_kind,min_amount_minor,is_active,created_by_user_id,version,updated_at_utc,updated_by_user_id) VALUES($1,$2,$3,$4,$5::bigint,false,$6,1,$7::timestamptz,$6)`,[id,aeId,payload.workflow_code,payload.document_type,payload.min_amount_minor,ctx.actor.user_id,nowUtcIso]);
        for(let i=0;i<payload.steps.length;i++)await tx.query(`INSERT INTO public.approval_steps(accounting_entity_id,workflow_id,step_order,required_role_code,updated_at_utc,updated_by_user_id) VALUES($1,$2::uuid,$3,$4,$5::timestamptz,$6)`,[aeId,id,i+1,payload.steps[i]!.required_role_code,nowUtcIso,ctx.actor.user_id]);
        const data=await loadApprovalWorkflowInTx(tx,aeId,id); const body={ok:true,command_id:commandId,request_hash_version:REQUEST_HASH_VERSION,data,meta};
        await appendAuditInTx(tx,{aeId,siteId:ctx.entity.site_id,actorUserId:ctx.actor.user_id,actorName:ctx.actor.display_name,actorRole:ctx.actor.role_code,action:"approval_workflow.created",entityTable:"approval_workflows",entityId:id,documentNumber:data.workflow_code,summary:"Created M50 approval workflow",requestId:meta.request_id});
        await saveIdemInTx(tx,aeId,idempotencyKey,requestHash,id,body,ctx.actor.user_id); return {statusCode:201,body};
      });}catch(err){mapClosurePgError(err);}
    },
    async updateApprovalWorkflow({ctx,commandId,idempotencyKey,requestHash,workflowId,payload,nowUtcIso,meta}) {
      const aeId=ctx.entity.accounting_entity_id;
      try{return await withTenantAppTransaction(runner,aeId,async(tx)=>{
        await tx.query(`SELECT pg_advisory_xact_lock(hashtextextended($1,0))`,[`m50:${aeId}:${idempotencyKey}`]);
        const replay=await lookupIdemInTx(tx,aeId,idempotencyKey,requestHash,ctx.actor.user_id); if(replay)return replay;
        const row=(await tx.query<Record<string,unknown>>(`SELECT workflow_code,is_active,version FROM public.approval_workflows WHERE accounting_entity_id=$1 AND id=$2::uuid FOR UPDATE`,[aeId,workflowId])).rows[0];
        if(!row)throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN","Approval workflow not found.");
        const version=Number(row["version"]); if(version!==payload.expected_version)throw new MizanApiError("STALE_VERSION","Approval workflow version conflict.",{},version);
        const used=(await tx.query(`SELECT 1 FROM public.approval_instances WHERE accounting_entity_id=$1 AND workflow_id=$2::uuid LIMIT 1`,[aeId,workflowId])).rows.length>0;
        if(Boolean(row["is_active"])||used)throw new MizanApiError("CONFLICT","Active or used approval workflows are immutable.",{conflict_reason:"M50_WORKFLOW_IMMUTABLE"});
        await tx.query(`UPDATE public.approval_workflows SET workflow_code=$3,document_kind=$4,min_amount_minor=$5::bigint,version=version+1,updated_at_utc=$6::timestamptz,updated_by_user_id=$7 WHERE accounting_entity_id=$1 AND id=$2::uuid`,[aeId,workflowId,payload.workflow_code,payload.document_type,payload.min_amount_minor,nowUtcIso,ctx.actor.user_id]);
        await tx.query(`DELETE FROM public.approval_steps WHERE accounting_entity_id=$1 AND workflow_id=$2::uuid`,[aeId,workflowId]);
        for(let i=0;i<payload.steps.length;i++)await tx.query(`INSERT INTO public.approval_steps(accounting_entity_id,workflow_id,step_order,required_role_code,updated_at_utc,updated_by_user_id) VALUES($1,$2::uuid,$3,$4,$5::timestamptz,$6)`,[aeId,workflowId,i+1,payload.steps[i]!.required_role_code,nowUtcIso,ctx.actor.user_id]);
        const data=await loadApprovalWorkflowInTx(tx,aeId,workflowId); const body={ok:true,command_id:commandId,request_hash_version:REQUEST_HASH_VERSION,data,meta};
        await appendAuditInTx(tx,{aeId,siteId:ctx.entity.site_id,actorUserId:ctx.actor.user_id,actorName:ctx.actor.display_name,actorRole:ctx.actor.role_code,action:"approval_workflow.updated",entityTable:"approval_workflows",entityId:workflowId,documentNumber:data.workflow_code,summary:"Updated M50 approval workflow",requestId:meta.request_id});
        await saveIdemInTx(tx,aeId,idempotencyKey,requestHash,workflowId,body,ctx.actor.user_id); return {statusCode:200,body};
      });}catch(err){mapClosurePgError(err);}
    },
    async setApprovalWorkflowActive({ctx,commandId,idempotencyKey,requestHash,workflowId,expectedVersion,active,nowUtcIso,meta}) {
      const aeId=ctx.entity.accounting_entity_id;
      try{return await withTenantAppTransaction(runner,aeId,async(tx)=>{
        await tx.query(`SELECT pg_advisory_xact_lock(hashtextextended($1,0))`,[`m50:${aeId}:${idempotencyKey}`]);
        const replay=await lookupIdemInTx(tx,aeId,idempotencyKey,requestHash,ctx.actor.user_id); if(replay)return replay;
        const row=(await tx.query<Record<string,unknown>>(`SELECT workflow_code,is_active,version FROM public.approval_workflows WHERE accounting_entity_id=$1 AND id=$2::uuid FOR UPDATE`,[aeId,workflowId])).rows[0];
        if(!row)throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN","Approval workflow not found.");
        const version=Number(row["version"]); if(version!==expectedVersion)throw new MizanApiError("STALE_VERSION","Approval workflow version conflict.",{},version);
        if(active){
          const roles=(await tx.query<{required_role_code:string}>(`SELECT required_role_code FROM public.approval_steps WHERE accounting_entity_id=$1 AND workflow_id=$2::uuid ORDER BY step_order`,[aeId,workflowId])).rows;
          if(!roles.length)throw new MizanApiError("CONFLICT","Workflow requires at least one approval step.",{conflict_reason:"M50_EMPTY_WORKFLOW"});
          const eligible=(await tx.query<{role_code:string;count:string}>(`SELECT m.role_code,count(*)::text AS count FROM public.accounting_entity_memberships m JOIN public.principals p ON p.id=m.principal_id WHERE m.accounting_entity_id=$1 AND m.status='active' AND p.status='active' AND m.role_code IN ('owner','admin') GROUP BY m.role_code`,[aeId])).rows;
          const counts=new Map(eligible.map(x=>[x.role_code,Number(x.count)]));
          const ownerNeed=roles.filter(x=>x.required_role_code==="owner").length, adminNeed=roles.filter(x=>x.required_role_code==="admin").length;
          if((counts.get("owner")??0)<ownerNeed||(counts.get("admin")??0)<adminNeed||(counts.get("owner")??0)+(counts.get("admin")??0)<roles.length)throw new MizanApiError("CONFLICT","Insufficient active eligible approvers for all workflow stages.",{conflict_reason:"M50_INSUFFICIENT_APPROVERS"});
        }
        await tx.query(`UPDATE public.approval_workflows SET is_active=$3,version=version+1,updated_at_utc=$4::timestamptz,updated_by_user_id=$5 WHERE accounting_entity_id=$1 AND id=$2::uuid`,[aeId,workflowId,active,nowUtcIso,ctx.actor.user_id]);
        const data=await loadApprovalWorkflowInTx(tx,aeId,workflowId); const body={ok:true,command_id:commandId,request_hash_version:REQUEST_HASH_VERSION,data,meta};
        await appendAuditInTx(tx,{aeId,siteId:ctx.entity.site_id,actorUserId:ctx.actor.user_id,actorName:ctx.actor.display_name,actorRole:ctx.actor.role_code,action:active?"approval_workflow.activated":"approval_workflow.deactivated",entityTable:"approval_workflows",entityId:workflowId,documentNumber:data.workflow_code,summary:active?"Activated M50 approval workflow":"Deactivated M50 approval workflow for new submissions",requestId:meta.request_id});
        await saveIdemInTx(tx,aeId,idempotencyKey,requestHash,workflowId,body,ctx.actor.user_id); return {statusCode:200,body};
      });}catch(err){mapClosurePgError(err);}
    },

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
                    p.base_amount_minor::text, p.cost_center_id, cc.code AS cost_center_code,
                    cc.name AS cost_center_name, p.memo
             FROM public.postings p
             JOIN public.ledger_accounts la
               ON la.accounting_entity_id = p.accounting_entity_id AND la.id = p.account_id
             LEFT JOIN public.cost_centers cc
               ON cc.accounting_entity_id = p.accounting_entity_id AND cc.id = p.cost_center_id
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
              cost_center_id: l["cost_center_id"] ? String(l["cost_center_id"]) : null,
              cost_center_code: l["cost_center_code"] ? String(l["cost_center_code"]) : null,
              cost_center_name: l["cost_center_name"] ? String(l["cost_center_name"]) : null,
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

    async listAccounts({ ctx, includeInactive, isActive, isPostable, accountClass, search, limit, offset }) {
      const aeId = ctx.entity.accounting_entity_id;
      const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
      const safeOffset = Math.max(0, Math.floor(offset));
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const params: unknown[] = [aeId];
          const conds: string[] = ["la.accounting_entity_id = $1"];
          if (isActive !== undefined) {
            params.push(isActive);
            conds.push(`la.is_active = $${params.length}`);
          } else if (!includeInactive) {
            conds.push("la.is_active = true");
          }
          if (isPostable !== undefined) {
            params.push(isPostable);
            conds.push(`la.is_postable = $${params.length}`);
          }
          if (accountClass) {
            params.push(accountClass);
            conds.push(`la.account_class = $${params.length}`);
          }
          if (search) {
            params.push(`%${search}%`);
            conds.push(`(la.code ILIKE $${params.length} OR la.name ILIKE $${params.length})`);
          }
          const whereSql = conds.join(" AND ");
          const countRes = await tx.query<{ cnt: string }>(
            `SELECT COUNT(*)::text AS cnt
             FROM public.ledger_accounts la
             WHERE ${whereSql}`,
            params
          );
          const totalCount = Number(countRes.rows[0]?.cnt ?? "0");

          params.push(safeLimit, safeOffset);
          const res = await tx.query<Record<string, unknown>>(
            `SELECT la.id, la.accounting_entity_id, la.code, la.name, la.account_class,
                    la.normal_side, la.currency_code, la.parent_id, la.is_postable,
                    la.is_fx_position, la.is_active, la.version, la.created_at_utc,
                    EXISTS (
                      SELECT 1 FROM public.postings p
                      WHERE p.accounting_entity_id = la.accounting_entity_id AND p.account_id = la.id
                    ) AS has_postings
             FROM public.ledger_accounts la
             WHERE ${whereSql}
             ORDER BY la.code ASC, la.id ASC
             LIMIT $${params.length - 1} OFFSET $${params.length}`,
            params
          );
          return {
            accounting_entity_id: aeId,
            total_count: totalCount,
            limit: safeLimit,
            offset: safeOffset,
            items: res.rows.map(mapAccountRow),
          };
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
            const parentRes = await tx.query<{
              id: string;
              code: string;
              is_postable: boolean;
              is_active: boolean;
            }>(
              `SELECT id, code, is_postable, is_active
               FROM public.ledger_accounts
               WHERE accounting_entity_id = $1 AND id = $2
               FOR SHARE`,
              [aeId, payload.parent_id]
            );
            const parent = parentRes.rows[0];
            if (!parent) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Parent account not found in this entity.");
            }
            if (!parent.is_active || parent.is_postable) {
              throw new MizanApiError(
                "CONFLICT",
                `Parent account ${parent.code} must be active and non-postable (header/group account).`,
                { conflict_reason: "INVALID_PARENT_ACCOUNT" }
              );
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
              throw new MizanApiError("CONFLICT", "An account cannot be its own parent.", {
                conflict_reason: "ACCOUNT_CYCLE_DETECTED",
              });
            }
            const pRes = await tx.query<{
              id: string;
              code: string;
              is_postable: boolean;
              is_active: boolean;
            }>(
              `SELECT id, code, is_postable, is_active
               FROM public.ledger_accounts
               WHERE accounting_entity_id = $1 AND id = $2
               FOR SHARE`,
              [aeId, payload.parent_id]
            );
            const parent = pRes.rows[0];
            if (!parent) {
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
              throw new MizanApiError("CONFLICT", "Circular parent account hierarchy is forbidden.", {
                conflict_reason: "ACCOUNT_CYCLE_DETECTED",
              });
            }
            if (!parent.is_active || parent.is_postable) {
              throw new MizanApiError(
                "CONFLICT",
                `Parent account ${parent.code} must be active and non-postable (header/group account).`,
                { conflict_reason: "INVALID_PARENT_ACCOUNT" }
              );
            }
          }

          const hasPostings = Boolean(existing["has_postings"]);
          if (hasPostings && payload.is_postable === false) {
            throw new MizanApiError("CONFLICT", "Cannot mark an account with historical postings as non-postable.", {
              conflict_reason: "ACCOUNT_IN_USE",
            });
          }
          if (payload.is_postable === true) {
            const childCheck = await tx.query<{ exists_child: boolean }>(
              `SELECT EXISTS (
                 SELECT 1 FROM public.ledger_accounts
                 WHERE accounting_entity_id = $1 AND parent_id = $2
               ) AS exists_child`,
              [aeId, accountId]
            );
            if (childCheck.rows[0]?.exists_child) {
              throw new MizanApiError(
                "CONFLICT",
                "Cannot mark an account with child accounts as postable.",
                { conflict_reason: "INVALID_PARENT_ACCOUNT" }
              );
            }
          }
          if (payload.is_fx_position === true) {
            const mapCheck = await tx.query<{ exists_map: boolean }>(
              `SELECT EXISTS (
                 SELECT 1 FROM public.posting_maps
                 WHERE accounting_entity_id = $1 AND account_id = $2 AND is_active = true
               ) AS exists_map`,
              [aeId, accountId]
            );
            if (mapCheck.rows[0]?.exists_map) {
              throw new MizanApiError(
                "CONFLICT",
                "Cannot mark an account referenced by an active posting map as an FX position account.",
                { conflict_reason: "ACCOUNT_IN_USE" }
              );
            }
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
        const outcome = await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdemInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return { kind: "ok" as const, result: replay };

          const accRes = await tx.query<Record<string, unknown>>(
            `SELECT id, code, name, account_class, normal_side, currency_code,
                    is_active, is_postable, is_fx_position,
                    (SELECT c.code FROM public.currencies c
                     WHERE c.accounting_entity_id = $1 AND c.is_base = true
                     LIMIT 1) AS base_currency_code
             FROM public.ledger_accounts
             WHERE accounting_entity_id = $1 AND id = $2
             FOR SHARE`,
            [aeId, payload.account_id]
          );
          const acc = accRes.rows[0];
          if (!acc) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Target ledger account not found in this entity.");
          }

          const baseCurrencyCode = acc["base_currency_code"] ? String(acc["base_currency_code"]) : null;
          const violation = evaluatePostingMapPolicy(
            mappingKey,
            {
              code: String(acc["code"]),
              accountClass: String(acc["account_class"]),
              normalSide: String(acc["normal_side"]),
              currencyCode: String(acc["currency_code"]),
              isActive: Boolean(acc["is_active"]),
              isPostable: Boolean(acc["is_postable"]),
              isFxPosition: Boolean(acc["is_fx_position"]),
            },
            baseCurrencyCode
          );
          if (violation) {
            // Return rejection after appending audit log so the audit row COMMITS
            // while posting_maps / journal_entries / postings remain completely untouched.
            await appendAuditInTx(tx, {
              aeId,
              siteId: ctx.entity.site_id,
              actorUserId: ctx.actor.user_id,
              actorName: ctx.actor.display_name,
              actorRole: ctx.actor.role_code,
              action: "posting_map.rejected",
              entityTable: "posting_maps",
              entityId: payload.account_id,
              documentNumber: mappingKey,
              summary: `Rejected posting map '${mappingKey}' -> ${String(acc["code"])}: ${violation.message}`,
              requestId: meta.request_id,
            });
            return {
              kind: "rejected" as const,
              error: new MizanApiError("VALIDATION_FAILED", violation.message, {
                conflict_reason: "INVALID_POSTING_MAP_ACCOUNT",
                mapping_key: mappingKey,
                policy_violation: violation.reason,
                allowed_signatures: violation.allowedSignatures,
                actual_account: violation.actual,
                ...(baseCurrencyCode ? { expected_base_currency: baseCurrencyCode } : {}),
              }),
            };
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
          return { kind: "ok" as const, result: { statusCode: 200 as const, body } };
        });

        if (outcome.kind === "rejected") {
          throw outcome.error;
        }
        return outcome.result;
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
          const unifiedCte = `
            WITH unified_approvals AS (
              -- 1) Recorded approval_instances reconciled with live source document state
              SELECT
                ai.id::uuid AS id,
                'approval_instance'::text AS source,
                CASE ai.entity_table
                  WHEN 'supplier_invoices' THEN 'supplier_invoice'
                  WHEN 'payments' THEN 'supplier_payment'
                  WHEN 'stock_transfers' THEN 'stock_transfer'
                  WHEN 'expenses' THEN 'expense_claim'
                  WHEN 'depreciation_runs' THEN 'depreciation_run'
                  WHEN 'fx_revaluation_batches' THEN 'fx_revaluation'
                  WHEN 'supplier_remittance_change_requests' THEN 'remittance_change_request'
                  WHEN 'exchange_rate_proposals' THEN 'exchange_rate_proposal'
                  ELSE NULL
                END::text AS document_type,
                ai.entity_table::text AS entity_table,
                ai.entity_id::uuid AS document_id,
                COALESCE(
                  si.document_number,
                  py.document_number,
                  st.document_number,
                  ex.document_number,
                  dr.document_number,
                  fx.document_number,
                  CASE WHEN rc.id IS NOT NULL THEN 'REMIT-' || left(rc.id::text, 8) ELSE NULL END,
                  erp.document_number,
                  left(ai.entity_id::text, 8)
                )::text AS document_number,
                CASE
                  WHEN COALESCE(si.status, py.status, st.status, ex.status, dr.status, fx.status, rc.status, erp.status) IN ('rejected', 'cancelled', 'voided')
                    OR COALESCE(si.workflow_status, py.workflow_status, st.workflow_status, dr.workflow_status) IN ('rejected', 'cancelled', 'voided')
                    THEN 'rejected'
                  WHEN COALESCE(si.status, py.status, st.status, ex.status, dr.status, fx.status, rc.status, erp.status) IN ('approved', 'posted')
                    OR COALESCE(si.workflow_status, py.workflow_status, st.workflow_status, dr.workflow_status) IN ('approved', 'posted', 'reserved', 'in_transit', 'partially_received', 'received', 'closed')
                    THEN 'approved'
                  ELSE ai.status
                END::text AS status,
                COALESCE(
                  si.workflow_status,
                  py.workflow_status,
                  st.workflow_status,
                  ex.status,
                  dr.workflow_status,
                  fx.status,
                  rc.status,
                  erp.status,
                  ai.status
                )::text AS workflow_status,
                COALESCE(
                  CASE WHEN si.id IS NOT NULL THEN 'Supplier invoice ' || si.document_number || ' (' || si.workflow_status || ')' END,
                  CASE WHEN py.id IS NOT NULL THEN 'Supplier payment ' || py.document_number || ' (' || py.workflow_status || ')' END,
                  CASE WHEN st.id IS NOT NULL THEN 'Stock transfer ' || st.document_number || ' (' || st.workflow_status || ')' END,
                  CASE WHEN ex.id IS NOT NULL THEN 'Expense claim ' || ex.document_number || ' (' || ex.status || ')' END,
                  CASE WHEN dr.id IS NOT NULL THEN 'Depreciation run ' || COALESCE(dr.document_number, dr.id::text) || ' (' || dr.workflow_status || ')' END,
                  CASE WHEN fx.id IS NOT NULL THEN 'FX revaluation batch ' || fx.document_number || ' (' || fx.status || ')' END,
                  CASE WHEN rc.id IS NOT NULL THEN 'Supplier remittance change: ' || rc.reason END,
                  CASE WHEN erp.id IS NOT NULL THEN 'FX rate proposal ' || erp.from_currency || '/' || erp.to_currency || ' = ' || erp.proposed_rate::text END,
                  ai.entity_table || ' (' || left(ai.entity_id::text, 8) || ')'
                )::text AS summary,
                CASE ai.entity_table
                  WHEN 'supplier_invoices' THEN 'Approves supplier invoice for posting / AP recognition.'
                  WHEN 'payments' THEN 'Approves outbound payment voucher for posting.'
                  WHEN 'stock_transfers' THEN 'Approves inter-warehouse stock transfer and reserves stock.'
                  WHEN 'expenses' THEN 'Approves or rejects employee/operating expense claim prior to GL posting.'
                  WHEN 'depreciation_runs' THEN 'Approves fixed asset depreciation run for GL posting.'
                  WHEN 'fx_revaluation_batches' THEN 'Approves unrealized FX revaluation batch for GL posting.'
                  WHEN 'supplier_remittance_change_requests' THEN 'Updates supplier verified bank/remittance destination upon approval.'
                  WHEN 'exchange_rate_proposals' THEN 'Appends an immutable exchange_rates revision upon approval.'
                  ELSE 'Updates domain workflow state upon checker decision.'
                END::text AS expected_impact,
                COALESCE(si.currency_code, py.currency_code, ex.currency_code, erp.to_currency)::text AS currency_code,
                COALESCE(
                  si.grand_total_minor,
                  py.amount_minor,
                  CASE WHEN ex.id IS NOT NULL THEN ex.amount_minor + ex.tax_minor ELSE NULL END,
                  dr.total_depreciation_minor,
                  fx.total_gain_loss_base_minor
                )::text AS amount_minor,
                COALESCE(si.version, py.version, st.version, ex.version, dr.version, fx.version)::int AS version,
                ai.maker_user_id::uuid AS maker_user_id,
                COALESCE(mp.display_name, 'Maker')::text AS maker_name,
                ai.checker_user_id::uuid AS checker_user_id,
                cp.display_name::text AS checker_name,
                ai.decision_note::text AS decision_note,
                ai.created_at_utc::timestamptz AS created_at_utc,
                ai.decided_at_utc::timestamptz AS decided_at_utc,
                COALESCE(
                  si.created_by_user_id,
                  py.created_by_user_id,
                  st.created_by_user_id,
                  ex.created_by_user_id,
                  dr.created_by_user_id,
                  fx.created_by_user_id,
                  rc.requested_by_user_id,
                  erp.proposed_by_user_id
                )::uuid AS doc_maker_user_id,
                (
                  CASE
                    WHEN ai.entity_table = 'supplier_invoices' THEN si.status = 'draft' AND si.workflow_status IN ('draft','matched','exception')
                    WHEN ai.entity_table = 'payments' THEN py.status = 'draft' AND py.workflow_status IN ('draft','submitted')
                    WHEN ai.entity_table = 'stock_transfers' THEN st.status = 'draft' AND st.workflow_status = 'draft'
                    WHEN ai.entity_table = 'expenses' THEN ex.status = 'submitted'
                    WHEN ai.entity_table = 'depreciation_runs' THEN dr.workflow_status IN ('calculated','reviewed')
                    WHEN ai.entity_table = 'fx_revaluation_batches' THEN fx.status IN ('calculated','reviewed')
                    WHEN ai.entity_table = 'supplier_remittance_change_requests' THEN rc.status = 'pending'
                    WHEN ai.entity_table = 'exchange_rate_proposals' THEN erp.status = 'pending'
                    ELSE false
                  END
                ) AS doc_is_pending
              FROM public.approval_instances ai
              LEFT JOIN public.principals mp ON mp.id = ai.maker_user_id
              LEFT JOIN public.principals cp ON cp.id = ai.checker_user_id
              LEFT JOIN public.supplier_invoices si
                ON ai.entity_table = 'supplier_invoices' AND si.accounting_entity_id = ai.accounting_entity_id AND si.id = ai.entity_id
              LEFT JOIN public.payments py
                ON ai.entity_table = 'payments' AND py.accounting_entity_id = ai.accounting_entity_id AND py.id = ai.entity_id
              LEFT JOIN public.stock_transfers st
                ON ai.entity_table = 'stock_transfers' AND st.accounting_entity_id = ai.accounting_entity_id AND st.id = ai.entity_id
              LEFT JOIN public.expenses ex
                ON ai.entity_table = 'expenses' AND ex.accounting_entity_id = ai.accounting_entity_id AND ex.id = ai.entity_id
              LEFT JOIN public.depreciation_runs dr
                ON ai.entity_table = 'depreciation_runs' AND dr.accounting_entity_id = ai.accounting_entity_id AND dr.id = ai.entity_id
              LEFT JOIN public.fx_revaluation_batches fx
                ON ai.entity_table = 'fx_revaluation_batches' AND fx.accounting_entity_id = ai.accounting_entity_id AND fx.id = ai.entity_id
              LEFT JOIN public.supplier_remittance_change_requests rc
                ON ai.entity_table = 'supplier_remittance_change_requests' AND rc.accounting_entity_id = ai.accounting_entity_id AND rc.id = ai.entity_id
              LEFT JOIN public.exchange_rate_proposals erp
                ON ai.entity_table = 'exchange_rate_proposals' AND erp.accounting_entity_id = ai.accounting_entity_id AND erp.id = ai.entity_id
              WHERE ai.accounting_entity_id = $1

              UNION ALL

              -- 2) Live pending supplier invoices without a pending approval_instances record
              SELECT
                si.id, 'domain_document', 'supplier_invoice', 'supplier_invoices', si.id,
                si.document_number, 'pending', si.workflow_status,
                'Supplier invoice ' || si.document_number || ' (' || si.workflow_status || ')',
                'Approves supplier invoice for posting / AP recognition.',
                si.currency_code, si.grand_total_minor::text, si.version::int,
                si.created_by_user_id, si.created_by_name,
                NULL::uuid, NULL::text, NULL::text, si.created_at_utc, NULL::timestamptz,
                si.created_by_user_id, true
              FROM public.supplier_invoices si
              WHERE si.accounting_entity_id = $1
                AND si.status = 'draft'
                AND si.workflow_status IN ('draft','matched','exception')
                AND NOT EXISTS (
                  SELECT 1 FROM public.approval_instances ai2
                  WHERE ai2.accounting_entity_id = $1
                    AND ai2.entity_table = 'supplier_invoices'
                    AND ai2.entity_id = si.id
                    AND ai2.status = 'pending'
                )

              UNION ALL

              -- 3) Live pending supplier payments
              SELECT
                py.id, 'domain_document', 'supplier_payment', 'payments', py.id,
                py.document_number, 'pending', py.workflow_status,
                'Supplier payment ' || py.document_number || ' (' || py.workflow_status || ')',
                'Approves outbound payment voucher for posting.',
                py.currency_code, py.amount_minor::text, py.version::int,
                py.created_by_user_id, py.created_by_name,
                NULL::uuid, NULL::text, NULL::text, py.created_at_utc, NULL::timestamptz,
                py.created_by_user_id, true
              FROM public.payments py
              WHERE py.accounting_entity_id = $1
                AND py.status = 'draft'
                AND py.workflow_status IN ('draft','submitted')
                AND NOT EXISTS (
                  SELECT 1 FROM public.approval_instances ai2
                  WHERE ai2.accounting_entity_id = $1
                    AND ai2.entity_table = 'payments'
                    AND ai2.entity_id = py.id
                    AND ai2.status = 'pending'
                )

              UNION ALL

              -- 4) Live pending stock transfers
              SELECT
                st.id, 'domain_document', 'stock_transfer', 'stock_transfers', st.id,
                st.document_number, 'pending', st.workflow_status,
                'Stock transfer ' || st.document_number || ' (' || st.workflow_status || ')',
                'Approves inter-warehouse stock transfer and reserves stock.',
                NULL::text, NULL::text, st.version::int,
                st.created_by_user_id, COALESCE(p.display_name, 'User'),
                NULL::uuid, NULL::text, NULL::text, st.created_at_utc, NULL::timestamptz,
                st.created_by_user_id, true
              FROM public.stock_transfers st
              LEFT JOIN public.principals p ON p.id = st.created_by_user_id
              WHERE st.accounting_entity_id = $1
                AND st.status = 'draft'
                AND st.workflow_status = 'draft'
                AND NOT EXISTS (
                  SELECT 1 FROM public.approval_instances ai2
                  WHERE ai2.accounting_entity_id = $1
                    AND ai2.entity_table = 'stock_transfers'
                    AND ai2.entity_id = st.id
                    AND ai2.status = 'pending'
                )

              UNION ALL

              -- 5) Live pending expense claims
              SELECT
                ex.id, 'domain_document', 'expense_claim', 'expenses', ex.id,
                ex.document_number, 'pending', ex.status,
                'Expense claim ' || ex.document_number || ' (' || ex.status || ')',
                'Approves or rejects employee/operating expense claim prior to GL posting.',
                ex.currency_code, (ex.amount_minor + ex.tax_minor)::text, ex.version::int,
                ex.created_by_user_id, COALESCE(ex.created_by_name, 'User'),
                NULL::uuid, NULL::text, NULL::text, ex.created_at_utc, NULL::timestamptz,
                ex.created_by_user_id, true
              FROM public.expenses ex
              WHERE ex.accounting_entity_id = $1
                AND ex.status = 'submitted'
                AND NOT EXISTS (
                  SELECT 1 FROM public.approval_instances ai2
                  WHERE ai2.accounting_entity_id = $1
                    AND ai2.entity_table = 'expenses'
                    AND ai2.entity_id = ex.id
                    AND ai2.status = 'pending'
                )

              UNION ALL

              -- 6) Live pending depreciation runs
              SELECT
                dr.id, 'domain_document', 'depreciation_run', 'depreciation_runs', dr.id,
                COALESCE(dr.document_number, dr.id::text), 'pending', dr.workflow_status,
                'Depreciation run ' || COALESCE(dr.document_number, dr.id::text) || ' (' || dr.workflow_status || ')',
                'Approves fixed asset depreciation run for GL posting.',
                NULL::text, dr.total_depreciation_minor::text, dr.version::int,
                dr.created_by_user_id, COALESCE(dr.created_by_name, 'User'),
                NULL::uuid, NULL::text, NULL::text, dr.created_at_utc, NULL::timestamptz,
                dr.created_by_user_id, true
              FROM public.depreciation_runs dr
              WHERE dr.accounting_entity_id = $1
                AND dr.workflow_status IN ('calculated','reviewed')
                AND NOT EXISTS (
                  SELECT 1 FROM public.approval_instances ai2
                  WHERE ai2.accounting_entity_id = $1
                    AND ai2.entity_table = 'depreciation_runs'
                    AND ai2.entity_id = dr.id
                    AND ai2.status = 'pending'
                )

              UNION ALL

              -- 7) Live pending FX revaluation batches
              SELECT
                fx.id, 'domain_document', 'fx_revaluation', 'fx_revaluation_batches', fx.id,
                fx.document_number, 'pending', fx.status,
                'FX revaluation batch ' || fx.document_number || ' (' || fx.status || ')',
                'Approves unrealized FX revaluation batch for GL posting.',
                NULL::text, fx.total_gain_loss_base_minor::text, fx.version::int,
                fx.created_by_user_id, fx.created_by_name,
                NULL::uuid, NULL::text, NULL::text, fx.created_at_utc, NULL::timestamptz,
                fx.created_by_user_id, true
              FROM public.fx_revaluation_batches fx
              WHERE fx.accounting_entity_id = $1
                AND fx.status IN ('calculated','reviewed')
                AND NOT EXISTS (
                  SELECT 1 FROM public.approval_instances ai2
                  WHERE ai2.accounting_entity_id = $1
                    AND ai2.entity_table = 'fx_revaluation_batches'
                    AND ai2.entity_id = fx.id
                    AND ai2.status = 'pending'
                )

              UNION ALL

              -- 8) Live pending supplier remittance change requests
              SELECT
                rc.id, 'domain_document', 'remittance_change_request', 'supplier_remittance_change_requests', rc.id,
                'REMIT-' || left(rc.id::text, 8), 'pending', rc.status,
                'Supplier remittance change: ' || rc.reason,
                'Updates supplier verified bank/remittance destination upon approval.',
                NULL::text, NULL::text, NULL::int,
                rc.requested_by_user_id, rc.requested_by_name,
                NULL::uuid, NULL::text, NULL::text, rc.requested_at_utc, NULL::timestamptz,
                rc.requested_by_user_id, true
              FROM public.supplier_remittance_change_requests rc
              WHERE rc.accounting_entity_id = $1
                AND rc.status = 'pending'
                AND NOT EXISTS (
                  SELECT 1 FROM public.approval_instances ai2
                  WHERE ai2.accounting_entity_id = $1
                    AND ai2.entity_table = 'supplier_remittance_change_requests'
                    AND ai2.entity_id = rc.id
                    AND ai2.status = 'pending'
                )

              UNION ALL

              -- 9) Live pending exchange rate proposals
              SELECT
                erp.id, 'domain_document', 'exchange_rate_proposal', 'exchange_rate_proposals', erp.id,
                erp.document_number, 'pending', erp.status,
                'FX rate proposal ' || erp.from_currency || '/' || erp.to_currency || ' = ' || erp.proposed_rate::text,
                'Appends an immutable exchange_rates revision upon approval.',
                erp.to_currency, NULL::text, NULL::int,
                erp.proposed_by_user_id, erp.proposed_by_name,
                NULL::uuid, NULL::text, NULL::text, erp.proposed_at_utc, NULL::timestamptz,
                erp.proposed_by_user_id, true
              FROM public.exchange_rate_proposals erp
              WHERE erp.accounting_entity_id = $1
                AND erp.status = 'pending'
                AND NOT EXISTS (
                  SELECT 1 FROM public.approval_instances ai2
                  WHERE ai2.accounting_entity_id = $1
                    AND ai2.entity_table = 'exchange_rate_proposals'
                    AND ai2.entity_id = erp.id
                    AND ai2.status = 'pending'
                )
            )
          `;

          const params: unknown[] = [aeId];
          const conds: string[] = ["ua.document_type IS NOT NULL"];
          if (status) {
            params.push(status);
            conds.push(`ua.status = $${params.length}`);
          }
          if (documentType) {
            params.push(documentType);
            conds.push(`ua.document_type = $${params.length}`);
          }
          if (mine) {
            params.push(ctx.actor.user_id);
            conds.push(`(ua.maker_user_id = $${params.length}::uuid OR ua.doc_maker_user_id = $${params.length}::uuid)`);
          }
          const whereSql = conds.join(" AND ");

          const countRes = await tx.query<{ cnt: string }>(
            `${unifiedCte}
             SELECT COUNT(*)::text AS cnt
             FROM unified_approvals ua
             WHERE ${whereSql}`,
            params
          );
          const totalCount = Number(countRes.rows[0]?.cnt ?? "0");

          params.push(safeLimit, safeOffset);
          const listRes = await tx.query<Record<string, unknown>>(
            `${unifiedCte}
             SELECT ua.*, ai.workflow_id, ai.chain_id, ai.step_order, ai.total_steps, ai.required_role_code,
                    COALESCE((
                      SELECT jsonb_agg(jsonb_build_object('step_order', pai.step_order, 'user_id', pai.checker_user_id,
                        'name', pp.display_name, 'status', pai.status) ORDER BY pai.step_order)
                      FROM public.approval_instances pai
                      LEFT JOIN public.principals pp ON pp.id = pai.checker_user_id
                      WHERE pai.accounting_entity_id = $1 AND pai.chain_id = ai.chain_id AND pai.status = 'approved' AND pai.step_order < ai.step_order
                    ), '[]'::jsonb) AS prior_approvers
             FROM unified_approvals ua
             LEFT JOIN public.approval_instances ai
               ON ua.source = 'approval_instance' AND ai.accounting_entity_id = $1 AND ai.id = ua.id
             WHERE ${whereSql}
             ORDER BY ua.created_at_utc DESC, ua.id DESC
             LIMIT $${params.length - 1} OFFSET $${params.length}`,
            params
          );

          const items: ApprovalInboxItem[] = listRes.rows.map((r) => {
            const docType = String(r["document_type"]) as ApprovalDocumentType;
            const effStatus = String(r["status"]) as ApprovalInboxItem["status"];
            const makerId = String(r["maker_user_id"]);
            const docMakerId = r["doc_maker_user_id"] ? String(r["doc_maker_user_id"]) : null;
            const docIsPending = Boolean(r["doc_is_pending"]);
            const priorApproversRaw = Array.isArray(r["prior_approvers"]) ? r["prior_approvers"] as Array<Record<string, unknown>> : [];
            const priorApprovers = priorApproversRaw.map((x) => ({ step_order: Number(x["step_order"]), user_id: String(x["user_id"] ?? ""), name: String(x["name"] ?? ""), status: String(x["status"] ?? "") }));
            const requiredRole = r["required_role_code"] ? String(r["required_role_code"]) : null;
            const canDecide =
              effStatus === "pending" &&
              docIsPending &&
              makerId !== ctx.actor.user_id &&
              docMakerId !== ctx.actor.user_id &&
              (requiredRole === null || requiredRole === ctx.actor.role_code) &&
              !priorApprovers.some((x) => String(x["user_id"] ?? "") === ctx.actor.user_id);
            return {
              id: String(r["id"]),
              source: String(r["source"]) as ApprovalInboxItem["source"],
              document_type: docType,
              entity_table: String(r["entity_table"]),
              document_id: String(r["document_id"]),
              document_number: String(r["document_number"]),
              status: effStatus,
              workflow_status: String(r["workflow_status"]),
              summary: String(r["summary"]),
              expected_impact: String(r["expected_impact"]),
              currency_code: r["currency_code"] ? String(r["currency_code"]) : null,
              amount_minor: r["amount_minor"] ? String(r["amount_minor"]) : null,
              version: r["version"] !== null && r["version"] !== undefined ? Number(r["version"]) : null,
              maker_user_id: makerId,
              maker_name: String(r["maker_name"]),
              checker_user_id: r["checker_user_id"] ? String(r["checker_user_id"]) : null,
              checker_name: r["checker_name"] ? String(r["checker_name"]) : null,
              decision_note: r["decision_note"] ? String(r["decision_note"]) : null,
              created_at_utc: normalizeIsoTs(r["created_at_utc"]),
              decided_at_utc: r["decided_at_utc"] ? normalizeIsoTs(r["decided_at_utc"]) : null,
              can_current_actor_decide: canDecide,
              supports_reject: supportsNativeApprovalReject(docType),
              reject_block_reason: getApprovalRejectBlockReason(docType),
              workflow_id: r["workflow_id"] ? String(r["workflow_id"]) : null,
              chain_id: r["chain_id"] ? String(r["chain_id"]) : null,
              step_order: r["step_order"] === null || r["step_order"] === undefined ? undefined : Number(r["step_order"]),
              total_steps: r["total_steps"] === null || r["total_steps"] === undefined ? undefined : Number(r["total_steps"]),
              required_role_code: requiredRole as ApprovalInboxItem["required_role_code"],
              prior_approvers: priorApprovers,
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

    async getApprovalDetail({ ctx, approvalId }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const res = await tx.query<Record<string, unknown>>(
            `SELECT ai.id, ai.entity_table, ai.entity_id, ai.maker_user_id,
                    COALESCE(mp.display_name, 'Maker') AS maker_name,
                    ai.workflow_id, ai.chain_id, ai.step_order, ai.total_steps, ai.required_role_code,
                    ai.checker_user_id, cp.display_name AS checker_name,
                    ai.status, ai.decision_note, ai.created_at_utc, ai.decided_at_utc,
                    COALESCE((
                      SELECT jsonb_agg(jsonb_build_object('step_order', pai.step_order, 'user_id', pai.checker_user_id,
                        'name', pp.display_name, 'status', pai.status) ORDER BY pai.step_order)
                      FROM public.approval_instances pai
                      LEFT JOIN public.principals pp ON pp.id = pai.checker_user_id
                      WHERE pai.accounting_entity_id = ai.accounting_entity_id AND pai.chain_id = ai.chain_id AND pai.status = 'approved' AND pai.step_order < ai.step_order
                    ), '[]'::jsonb) AS prior_approvers
             FROM public.approval_instances ai
             LEFT JOIN public.principals mp ON mp.id = ai.maker_user_id
             LEFT JOIN public.principals cp ON cp.id = ai.checker_user_id
             WHERE ai.accounting_entity_id = $1 AND ai.id = $2`,
            [aeId, approvalId]
          );
          const r = res.rows[0];
          if (r) {
            const docType = mapTableToDocumentType(String(r["entity_table"]));
            if (!docType) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Unsupported approval document type.");
            }
            const docId = String(r["entity_id"]);
            const snap = await loadDocumentSnapshotInTx(tx, aeId, docType, docId);
            const rawStatus = String(r["status"]) as ApprovalInboxItem["status"];
            const effStatus = reconcileApprovalStatus(
              docType,
              rawStatus,
              snap?.docStatus ?? null,
              snap?.workflowStatus ?? null
            );
            const makerId = String(r["maker_user_id"]);
            const priorApproversRaw = Array.isArray(r["prior_approvers"]) ? r["prior_approvers"] as Array<Record<string, unknown>> : [];
            const priorApprovers = priorApproversRaw.map((x) => ({ step_order: Number(x["step_order"]), user_id: String(x["user_id"] ?? ""), name: String(x["name"] ?? ""), status: String(x["status"] ?? "") }));
            const requiredRole = r["required_role_code"] ? String(r["required_role_code"]) : null;
            const docPending = snap ? isDocumentPendingApproval(docType, snap.docStatus, snap.workflowStatus) : false;
            return {
              id: String(r["id"]),
              source: "approval_instance",
              document_type: docType,
              entity_table: String(r["entity_table"]),
              document_id: docId,
              document_number: snap?.documentNumber ?? docId.slice(0, 8),
              status: effStatus,
              workflow_status: snap?.workflowStatus ?? effStatus,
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
              can_current_actor_decide:
                effStatus === "pending" &&
                docPending &&
                makerId !== ctx.actor.user_id &&
                snap?.makerUserId !== ctx.actor.user_id &&
                (requiredRole === null || requiredRole === ctx.actor.role_code) &&
                !priorApprovers.some((x) => String(x["user_id"] ?? "") === ctx.actor.user_id),
              supports_reject: supportsNativeApprovalReject(docType),
              reject_block_reason: getApprovalRejectBlockReason(docType),
              workflow_id: r["workflow_id"] ? String(r["workflow_id"]) : null,
              chain_id: r["chain_id"] ? String(r["chain_id"]) : null,
              step_order: Number(r["step_order"] ?? 1),
              total_steps: Number(r["total_steps"] ?? 1),
              required_role_code: r["required_role_code"] ? String(r["required_role_code"]) as "owner" | "admin" : null,
              prior_approvers: priorApprovers,
            };
          }

          // Fallback: live domain_document surfaced in unified approvals inbox
          const found = await findDomainDocumentByIdInTx(tx, aeId, approvalId);
          if (!found) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Approval item not found.");
          }
          const { docType, entityTable, snap } = found;
          const featureFlag = await tx.query<{enabled:boolean}>(`SELECT COALESCE((feature_flags->>'approval_workflows_enabled')::boolean,true) AS enabled FROM public.accounting_entities WHERE id=$1`,[aeId]);
          if(featureFlag.rows[0]?.enabled){
            let baseAmount=snap.amountMinor;
            if(baseAmount!==null&&snap.currencyCode!==null){
              const base=await tx.query<{base_currency_code:string|null}>(`SELECT base_currency_code FROM public.accounting_entities WHERE id=$1`,[aeId]);
              if(base.rows[0]?.base_currency_code&&base.rows[0].base_currency_code!==snap.currencyCode){
                const rateTable=docType==="supplier_invoice"?"supplier_invoices":docType==="supplier_payment"?"payments":docType==="expense_claim"?"expenses":null;
                if(!rateTable)throw new MizanApiError("CONFLICT","Cannot safely convert document amount to entity base currency.",{conflict_reason:"M50_BASE_CURRENCY_CONVERSION_REQUIRED"});
                const converted=await tx.query<{base_minor:string|null}>(`SELECT round($3::numeric*exchange_rate)::bigint::text AS base_minor FROM public.${rateTable} WHERE accounting_entity_id=$1 AND id=$2::uuid`,[aeId,approvalId,baseAmount]);
                baseAmount=converted.rows[0]?.base_minor??null;
                if(baseAmount===null)throw new MizanApiError("CONFLICT","Base-currency snapshot is unavailable.",{conflict_reason:"M50_BASE_CURRENCY_CONVERSION_REQUIRED"});
              }
            }
            const matching=await tx.query(`SELECT 1 FROM public.approval_workflows WHERE accounting_entity_id=$1 AND document_kind=$2 AND is_active=true AND min_amount_minor<=COALESCE($3::bigint,0) LIMIT 1`,[aeId,docType,baseAmount]);
            if(matching.rows.length)throw new MizanApiError("CONFLICT","An active multi-stage workflow matches this document; submit it to the approvals inbox before deciding.",{conflict_reason:"M50_DIRECT_PATH_BLOCKED"});
          }
          const docPending = isDocumentPendingApproval(docType, snap.docStatus, snap.workflowStatus);
          const effStatus = reconcileApprovalStatus(docType, "pending", snap.docStatus, snap.workflowStatus);
          return {
            id: approvalId,
            source: "domain_document",
            document_type: docType,
            entity_table: entityTable,
            document_id: approvalId,
            document_number: snap.documentNumber,
            status: effStatus,
            workflow_status: snap.workflowStatus,
            summary: snap.summary,
            expected_impact: snap.expectedImpact,
            currency_code: snap.currencyCode,
            amount_minor: snap.amountMinor,
            version: snap.version,
            maker_user_id: snap.makerUserId,
            maker_name: snap.makerName,
            checker_user_id: null,
            checker_name: null,
            decision_note: null,
            created_at_utc: snap.createdAtUtc,
            decided_at_utc: null,
            can_current_actor_decide:
              effStatus === "pending" && docPending && snap.makerUserId !== ctx.actor.user_id,
            supports_reject: supportsNativeApprovalReject(docType),
            reject_block_reason: getApprovalRejectBlockReason(docType),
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
          await tx.query(`SELECT pg_advisory_xact_lock(hashtextextended($1,0))`,[`m50:idem:${aeId}:${idempotencyKey}`]);
          const replay = await lookupIdemInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;

          // Serialize concurrent submissions for the same (entity, table, document_id)
          await acquireApprovalLockInTx(tx, aeId, entityTable, payload.document_id);

          const snap = await loadDocumentSnapshotInTx(
            tx,
            aeId,
            payload.document_type,
            payload.document_id,
            true
          );
          if (!snap) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Target document not found in this entity.");
          }
          if (!isDocumentPendingApproval(payload.document_type, snap.docStatus, snap.workflowStatus)) {
            throw new MizanApiError(
              "CONFLICT",
              `Document ${snap.documentNumber} is in status '${snap.workflowStatus}' and is not eligible for approval submission.`,
              {
                conflict_reason: "DOCUMENT_NOT_PENDING_APPROVAL",
                document_status: snap.docStatus,
                workflow_status: snap.workflowStatus,
              }
            );
          }

          const featureFlag = await tx.query<{ enabled: boolean }>(
            `SELECT COALESCE((feature_flags->>'approval_workflows_enabled')::boolean, true) AS enabled
             FROM public.accounting_entities WHERE id=$1`, [aeId]);
          let snapshotBaseAmount: string | null = snap.amountMinor;
          if (snapshotBaseAmount !== null && snap.currencyCode !== null) {
            const base = await tx.query<{ base_currency_code: string | null }>(
              `SELECT base_currency_code FROM public.accounting_entities WHERE id=$1`, [aeId]);
            const baseCurrency = base.rows[0]?.base_currency_code ?? null;
            if (baseCurrency && baseCurrency !== snap.currencyCode) {
              const rateTable = payload.document_type === "supplier_invoice" ? "supplier_invoices"
                : payload.document_type === "supplier_payment" ? "payments"
                : payload.document_type === "expense_claim" ? "expenses" : null;
              if (rateTable) {
                const converted = await tx.query<{ base_minor: string | null }>(
                  `SELECT round($3::numeric * exchange_rate)::bigint::text AS base_minor
                   FROM public.${rateTable} WHERE accounting_entity_id=$1 AND id=$2::uuid`,
                  [aeId, payload.document_id, snap.amountMinor]);
                snapshotBaseAmount = converted.rows[0]?.base_minor ?? null;
              } else snapshotBaseAmount = null;
            }
          }
          if (!featureFlag.rows[0]?.enabled) snapshotBaseAmount = null;
          const selectedWorkflow = featureFlag.rows[0]?.enabled
            ? await tx.query<{ id: string }>(
                `SELECT id FROM public.approval_workflows
                 WHERE accounting_entity_id=$1 AND document_kind=$2 AND is_active=true
                   AND min_amount_minor <= COALESCE($3::bigint,0)
                 ORDER BY min_amount_minor DESC LIMIT 1`,
                [aeId, payload.document_type, snapshotBaseAmount])
            : { rows: [] as { id: string }[] };
          const workflowId = selectedWorkflow.rows[0]?.id ?? null;
          const workflowSteps = workflowId
            ? await tx.query<{ required_role_code: string }>(
                `SELECT required_role_code FROM public.approval_steps
                 WHERE accounting_entity_id=$1 AND workflow_id=$2::uuid ORDER BY step_order`,
                [aeId, workflowId])
            : { rows: [] as { required_role_code: string }[] };
          if (workflowId && workflowSteps.rows.length === 0) {
            throw new MizanApiError("CONFLICT", "Active approval workflow has no stages.", { conflict_reason: "WORKFLOW_STEPS_REQUIRED" });
          }
          const chainId = workflowId ? randomUUID() : null;
          const totalSteps = workflowId ? workflowSteps.rows.length : 1;
          const requiredRoleCode = workflowId ? workflowSteps.rows[0]!.required_role_code : null;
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
               accounting_entity_id, entity_table, entity_id, maker_user_id, status, decision_note, created_at_utc,
               workflow_id, chain_id, step_order, total_steps, required_role_code,
               snapshot_amount_base_minor, snapshot_document_version, version
             ) VALUES ($1,$2,$3::uuid,$4::uuid,'pending',$5,$6::timestamptz,$7::uuid,$8::uuid,1,$9,$10,$11::bigint,$12::bigint,1)
             RETURNING id`,
            [aeId, entityTable, payload.document_id, ctx.actor.user_id, payload.note ?? null, nowUtcIso,
              workflowId, chainId, totalSteps, requiredRoleCode, snapshotBaseAmount, snap.version]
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
            supports_reject: supportsNativeApprovalReject(payload.document_type),
            reject_block_reason: getApprovalRejectBlockReason(payload.document_type),
            workflow_id: workflowId,
            chain_id: chainId,
            step_order: 1,
            total_steps: totalSteps,
            required_role_code: requiredRoleCode as ApprovalInboxItem["required_role_code"],
            prior_approvers: [],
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
      const intendedStatus: "approved" | "rejected" = payload.decision === "approve" ? "approved" : "rejected";
      const deriveDomainSubIdempotencyKey = (key: string, decision: "approve" | "reject"): string => {
        const candidate = `${key}:domain:${decision}`;
        if (candidate.length <= 128) return candidate;
        return `m45d:${decision}:${createHash("sha256").update(candidate, "utf8").digest("hex")}`;
      };
      const subIdemKey = deriveDomainSubIdempotencyKey(idempotencyKey, payload.decision);
      const computeSubReqHash = (docType: ApprovalDocumentType, docId: string): string =>
        digestJson({ approvalId, docType, docId, decision: payload.decision, requestHash });

      const verifySubIdemRecoveryInTx = async (
        tx: SqlExecutor,
        docType: ApprovalDocumentType,
        docId: string,
        snap: NonNullable<Awaited<ReturnType<typeof loadDocumentSnapshotInTx>>>
      ): Promise<boolean> => {
        const subReqHash = computeSubReqHash(docType, docId);
        await tx.query(`SELECT pg_advisory_xact_lock(hashtextextended($1,0))`,[`m50:idem:${aeId}:${subIdemKey}`]);
        const subReplay = await lookupIdemInTx(tx, aeId, subIdemKey, subReqHash, ctx.actor.user_id);
        if (!subReplay) return false;
        const reconciled = reconcileApprovalStatus(docType, "pending", snap.docStatus, snap.workflowStatus);
        return reconciled === intendedStatus;
      };

      let lastKnownTarget: {
        entityTable: string;
        docType: ApprovalDocumentType;
        docId: string;
        approvalInstanceId: string | null;
      } | null = null;

      const executeDecisionAttempt = async () => {
        // Step 1: Pre-check idempotency + acquire locks in strict canonical global order:
        // pg_advisory_xact_lock(aeId, entityTable, docId) -> approval_instances FOR UPDATE -> source_document FOR UPDATE
        const pre = await withTenantAppTransaction(runner, aeId, async (tx) => {
          await tx.query(`SELECT pg_advisory_xact_lock(hashtextextended($1,0))`,[`m50:idem:${aeId}:${idempotencyKey}`]);
          const replay = await lookupIdemInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return { replay };

          // Unlocked lightweight read to discover immutable (entity_table, entity_id) BEFORE taking any row lock
          const metaRes = await tx.query<{ id: string; entity_table: string; entity_id: string; workflow_id: string | null; chain_id: string | null; step_order: number; total_steps: number; required_role_code: string | null }>(
            `SELECT id, entity_table, entity_id, workflow_id, chain_id, step_order, total_steps, required_role_code
             FROM public.approval_instances
             WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, approvalId]
          );
          const metaRow = metaRes.rows[0];

          if (metaRow) {
            const docType = mapTableToDocumentType(String(metaRow.entity_table));
            if (!docType) {
              throw new MizanApiError("VALIDATION_FAILED", "Unsupported approval document type.");
            }
            const entityTable = String(metaRow.entity_table);
            const docId = String(metaRow.entity_id);
            lastKnownTarget = { entityTable, docType, docId, approvalInstanceId: approvalId };

            // Lock #1: advisory transaction lock
            await acquireApprovalLockInTx(tx, aeId, entityTable, docId);

            // Lock #2: approval_instances row lock
            const res = await tx.query<Record<string, unknown>>(
              `SELECT ai.id, ai.entity_table, ai.entity_id, ai.maker_user_id, ai.workflow_id, ai.chain_id,
                      ai.step_order, ai.total_steps, ai.required_role_code, ai.snapshot_amount_base_minor, ai.snapshot_document_version,
                      COALESCE(mp.display_name, 'Maker') AS maker_name, ai.status,
                      ai.checker_user_id, ai.decision_note, ai.created_at_utc, ai.decided_at_utc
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
            const makerUserId = String(row["maker_user_id"]);
            const workflowId = row["workflow_id"] ? String(row["workflow_id"]) : null;
            const chainId = row["chain_id"] ? String(row["chain_id"]) : null;
            const stepOrder = Number(row["step_order"] ?? 1);
            const totalSteps = Number(row["total_steps"] ?? 1);
            const requiredRoleCode = row["required_role_code"] ? String(row["required_role_code"]) : null;
            const snapshotAmountBaseMinor = row["snapshot_amount_base_minor"] === null ? null : String(row["snapshot_amount_base_minor"]);
            const snapshotDocumentVersion = row["snapshot_document_version"] === null ? null : Number(row["snapshot_document_version"]);
            const isWorkflowIntermediate = Boolean(workflowId && payload.decision === "approve" && stepOrder < totalSteps);


            // Lock #3: source document row lock
            const snap = await loadDocumentSnapshotInTx(tx, aeId, docType, docId, true);
            if (!snap) {
              throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Underlying domain document not found.");
            }
            const aiStatus = String(row["status"]);
            const aiCheckerId = row["checker_user_id"] ? String(row["checker_user_id"]) : null;

            // Case A: approval_instances already finalized — only recover if exact same actor/key/decision/live-state committed Step 2
            if (aiStatus !== "pending") {
              if (
                aiStatus === intendedStatus &&
                aiCheckerId === ctx.actor.user_id &&
                makerUserId !== ctx.actor.user_id &&
                snap.makerUserId !== ctx.actor.user_id &&
                (await verifySubIdemRecoveryInTx(tx, docType, docId, snap))
              ) {
                return {
                  replay: null,
                  recoverOnly: true as const,
                  approvalInstanceId: approvalId,
                  createdAtUtc: normalizeIsoTs(row["created_at_utc"]),
                  decidedAtUtc: row["decided_at_utc"] ? normalizeIsoTs(row["decided_at_utc"]) : nowUtcIso,
                  decisionNote: row["decision_note"] ? String(row["decision_note"]) : (payload.note ?? null),
                  docType,
                  docId,
                  entityTable,
                  makerUserId,
                  makerName: String(row["maker_name"]),
                  snap, workflowId, chainId, stepOrder, totalSteps, requiredRoleCode, snapshotAmountBaseMinor, snapshotDocumentVersion, isWorkflowIntermediate,
                };
              }
              throw new MizanApiError("CONFLICT", "Approval has already been decided.", {
                conflict_reason: "APPROVAL_ALREADY_DECIDED",
              });
            }

            // Case B: approval_instances is still pending, but live source document already transitioned — check partial-failure recovery
            if (!isDocumentPendingApproval(docType, snap.docStatus, snap.workflowStatus)) {
              if (
                makerUserId !== ctx.actor.user_id &&
                snap.makerUserId !== ctx.actor.user_id &&
                (await verifySubIdemRecoveryInTx(tx, docType, docId, snap))
              ) {
                return {
                  replay: null,
                  recoverOnly: true as const,
                  approvalInstanceId: approvalId,
                  createdAtUtc: normalizeIsoTs(row["created_at_utc"]),
                  decidedAtUtc: nowUtcIso,
                  decisionNote: payload.note ?? null,
                  docType,
                  docId,
                  entityTable,
                  makerUserId,
                  makerName: String(row["maker_name"]),
                  snap, workflowId, chainId, stepOrder, totalSteps, requiredRoleCode, snapshotAmountBaseMinor, snapshotDocumentVersion, isWorkflowIntermediate,
                };
              }
              const reconciled = reconcileApprovalStatus(docType, "pending", snap.docStatus, snap.workflowStatus);
              throw new MizanApiError(
                "CONFLICT",
                `Underlying document ${snap.documentNumber} is no longer pending approval (current state: ${snap.workflowStatus}).`,
                {
                  conflict_reason:
                    reconciled === "approved" || reconciled === "rejected"
                      ? "APPROVAL_ALREADY_DECIDED"
                      : "DOCUMENT_NOT_PENDING_APPROVAL",
                  workflow_status: snap.workflowStatus,
                }
              );
            }

            if (
              payload.expected_version !== undefined &&
              snap.version !== null &&
              snap.version !== payload.expected_version
            ) {
              throw new MizanApiError("STALE_VERSION", "Underlying document version conflict.", {}, snap.version);
            }
            if (makerUserId === ctx.actor.user_id || snap.makerUserId === ctx.actor.user_id) {
              throw new MizanApiError("CONFLICT", "Maker-Checker policy forbids approving or rejecting your own submission.", {
                conflict_reason: "SELF_APPROVAL_FORBIDDEN",
              });
            }
            if (workflowId) {
              if (requiredRoleCode !== ctx.actor.role_code) {
                throw new MizanApiError("CONFLICT", "Actor role does not match the required role for this approval stage.", { conflict_reason: "APPROVAL_STAGE_ROLE_MISMATCH" });
              }
              if (snapshotDocumentVersion !== null && snap.version !== snapshotDocumentVersion) {
                throw new MizanApiError("CONFLICT", "Document changed after this approval chain started; restart from stage one.", { conflict_reason: "APPROVAL_DOCUMENT_SNAPSHOT_STALE" });
              }
              const prior = await tx.query<{ checker_user_id: string | null; step_order: number }>(
                `SELECT checker_user_id, step_order FROM public.approval_instances
                 WHERE accounting_entity_id=$1 AND chain_id=$2::uuid AND status='approved' ORDER BY step_order`,
                [aeId, chainId]
              );
              if (prior.rows.some((x) => x.checker_user_id === ctx.actor.user_id)) {
                throw new MizanApiError("CONFLICT", "Each workflow stage requires a different approver.", { conflict_reason: "APPROVER_ALREADY_USED_IN_CHAIN" });
              }
              if (payload.decision === "approve" && prior.rows.filter((x) => Number(x.step_order) < stepOrder).length !== stepOrder - 1) {
                throw new MizanApiError("CONFLICT", "Previous workflow stages are not all approved.", { conflict_reason: "APPROVAL_PREVIOUS_STAGES_INCOMPLETE" });
              }
            }
            if (payload.decision === "reject" && !supportsNativeApprovalReject(docType)) {
              throw new MizanApiError(
                "CONFLICT",
                getApprovalRejectBlockReason(docType) ?? "Rejection is not supported for this document type.",
                {
                  conflict_reason: "REJECTION_NOT_SUPPORTED",
                  document_type: docType,
                }
              );
            }
            return {
              replay: null,
              recoverOnly: false as const,
              approvalInstanceId: approvalId,
              createdAtUtc: normalizeIsoTs(row["created_at_utc"]),
              decidedAtUtc: nowUtcIso,
              decisionNote: payload.note ?? null,
              docType,
              docId,
              entityTable,
              makerUserId,
              makerName: String(row["maker_name"]),
              snap, workflowId, chainId, stepOrder, totalSteps, requiredRoleCode, snapshotAmountBaseMinor, snapshotDocumentVersion, isWorkflowIntermediate,
            };
          }

          // Fallback: direct decision against a live domain_document surfaced in unified approvals inbox
          const located = await findDomainDocumentByIdInTx(tx, aeId, approvalId);
          if (!located) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Approval item not found.");
          }
          lastKnownTarget = {
            entityTable: located.entityTable,
            docType: located.docType,
            docId: approvalId,
            approvalInstanceId: null,
          };

          // Lock #1: advisory transaction lock
          await acquireApprovalLockInTx(tx, aeId, located.entityTable, approvalId);

          // Lock #2: approval_instances row lock (same global order as approval_instances path & Step 3)
          const existingInst = await tx.query<{
            id: string;
            maker_user_id: string;
            checker_user_id: string | null;
            status: string;
            decision_note: string | null;
            created_at_utc: unknown;
            decided_at_utc: unknown;
          }>(
            `SELECT id, maker_user_id, checker_user_id, status, decision_note, created_at_utc, decided_at_utc
             FROM public.approval_instances
             WHERE accounting_entity_id = $1 AND entity_table = $2 AND entity_id = $3::uuid
             ORDER BY (status = 'pending') DESC, created_at_utc DESC
             LIMIT 1
             FOR UPDATE`,
            [aeId, located.entityTable, approvalId]
          );
          const instRow = existingInst.rows[0] ?? null;

          // Lock #3: source document row lock
          const lockedSnap = await loadDocumentSnapshotInTx(tx, aeId, located.docType, approvalId, true);
          if (!lockedSnap) {
            throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Underlying domain document not found.");
          }
          if (instRow && String(instRow.maker_user_id) === ctx.actor.user_id) {
            throw new MizanApiError("CONFLICT", "Maker-Checker policy forbids approving or rejecting your own submission.", {
              conflict_reason: "SELF_APPROVAL_FORBIDDEN",
            });
          }

          if (!isDocumentPendingApproval(located.docType, lockedSnap.docStatus, lockedSnap.workflowStatus)) {
            if (
              lockedSnap.makerUserId !== ctx.actor.user_id &&
              (!instRow ||
                instRow.status === "pending" ||
                (instRow.status === intendedStatus && instRow.checker_user_id === ctx.actor.user_id)) &&
              (await verifySubIdemRecoveryInTx(tx, located.docType, approvalId, lockedSnap))
            ) {
              return {
                replay: null,
                recoverOnly: true as const,
                approvalInstanceId: instRow ? String(instRow.id) : null,
                createdAtUtc: instRow ? normalizeIsoTs(instRow.created_at_utc) : lockedSnap.createdAtUtc,
                decidedAtUtc: instRow?.decided_at_utc ? normalizeIsoTs(instRow.decided_at_utc) : nowUtcIso,
                decisionNote: instRow?.decision_note ? String(instRow.decision_note) : (payload.note ?? null),
                docType: located.docType,
                docId: approvalId,
                entityTable: located.entityTable,
                makerUserId: lockedSnap.makerUserId,
                makerName: lockedSnap.makerName,
                snap: lockedSnap, workflowId: null, chainId: null, stepOrder: 1, totalSteps: 1,
                requiredRoleCode: null, snapshotAmountBaseMinor: null, snapshotDocumentVersion: null, isWorkflowIntermediate: false,
              };
            }
            const reconciled = reconcileApprovalStatus(
              located.docType,
              "pending",
              lockedSnap.docStatus,
              lockedSnap.workflowStatus
            );
            throw new MizanApiError(
              "CONFLICT",
              `Underlying document ${lockedSnap.documentNumber} is no longer pending approval (current state: ${lockedSnap.workflowStatus}).`,
              {
                conflict_reason:
                  reconciled === "approved" || reconciled === "rejected"
                    ? "APPROVAL_ALREADY_DECIDED"
                    : "DOCUMENT_NOT_PENDING_APPROVAL",
                workflow_status: lockedSnap.workflowStatus,
              }
            );
          }
          if (
            payload.expected_version !== undefined &&
            lockedSnap.version !== null &&
            lockedSnap.version !== payload.expected_version
          ) {
            throw new MizanApiError("STALE_VERSION", "Underlying document version conflict.", {}, lockedSnap.version);
          }
          if (lockedSnap.makerUserId === ctx.actor.user_id) {
            throw new MizanApiError("CONFLICT", "Maker-Checker policy forbids approving or rejecting your own submission.", {
              conflict_reason: "SELF_APPROVAL_FORBIDDEN",
            });
          }
          if (payload.decision === "reject" && !supportsNativeApprovalReject(located.docType)) {
            throw new MizanApiError(
              "CONFLICT",
              getApprovalRejectBlockReason(located.docType) ?? "Rejection is not supported for this document type.",
              {
                conflict_reason: "REJECTION_NOT_SUPPORTED",
                document_type: located.docType,
              }
            );
          }
          const pendingInst = instRow && instRow.status === "pending" ? instRow : null;
          return {
            replay: null,
            recoverOnly: false as const,
            approvalInstanceId: pendingInst ? String(pendingInst.id) : null,
            createdAtUtc: pendingInst ? normalizeIsoTs(pendingInst.created_at_utc) : lockedSnap.createdAtUtc,
            decidedAtUtc: nowUtcIso,
            decisionNote: payload.note ?? null,
            docType: located.docType,
            docId: approvalId,
            entityTable: located.entityTable,
            makerUserId: lockedSnap.makerUserId,
            makerName: lockedSnap.makerName,
            snap: lockedSnap, workflowId: null, chainId: null, stepOrder: 1, totalSteps: 1,
            requiredRoleCode: null, snapshotAmountBaseMinor: null, snapshotDocumentVersion: null, isWorkflowIntermediate: false,
          };
        });

        if (pre.replay) return pre.replay;
        const finalizationCtx = pre.workflowId && pre.chainId && !pre.isWorkflowIntermediate
          ? { ...ctx, m50Finalization: { workflowId: pre.workflowId, chainId: pre.chainId, stepOrder: pre.stepOrder, totalSteps: pre.totalSteps, documentType: pre.docType, documentId: pre.docId, rejection: payload.decision === "reject", decisionNote: payload.note ?? null, decidedAtUtc: nowUtcIso } satisfies M50FinalizationMarker }
          : ctx;

        // Step 2: Execute authoritative native domain service ONLY when not recovering a previously committed Step 2
        if (!pre.recoverOnly && !pre.isWorkflowIntermediate) {
          const subReqHash = computeSubReqHash(pre.docType, pre.docId);
          const expectedVersion = payload.expected_version ?? pre.snap.version ?? 1;

          if (payload.decision === "approve") {
            switch (pre.docType) {
              case "supplier_invoice":
                await deps.p2p.approveSupplierInvoice({
                  ctx: finalizationCtx,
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
                  ctx: finalizationCtx,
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
                  ctx: finalizationCtx,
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
                  ctx: finalizationCtx,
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
                  ctx: finalizationCtx,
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
                  ctx: finalizationCtx,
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
                  ctx: finalizationCtx,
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
                  ctx: finalizationCtx,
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
            // Rejections delegated strictly to native domain services (pre-check already blocked unsupported types with 409)
            if (pre.docType === "expense_claim") {
              await deps.batch3.transitionExpenseClaim({
                ctx: finalizationCtx,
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
                ctx: finalizationCtx,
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
                ctx: finalizationCtx,
                proposalId: pre.docId,
                commandId: randomUUID(),
                idempotencyKey: subIdemKey,
                requestHash: subReqHash,
                payload: { decision: "rejected", ...(payload.note ? { review_note: payload.note } : {}) },
                nowUtcIso,
                meta,
              });
            } else {
              throw new MizanApiError(
                "CONFLICT",
                getApprovalRejectBlockReason(pre.docType) ?? "Rejection is not supported for this document type.",
                { conflict_reason: "REJECTION_NOT_SUPPORTED", document_type: pre.docType }
              );
            }
          }
        }

        // Step 3: Idempotently finalize approval_instances + audit + idempotency reconciled against live source document
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          await tx.query(`SELECT pg_advisory_xact_lock(hashtextextended($1,0))`,[`m50:idem:${aeId}:${idempotencyKey}`]);
          await acquireApprovalLockInTx(tx, aeId, pre.entityTable, pre.docId);
          const alreadyCommitted = await lookupIdemInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (alreadyCommitted) return alreadyCommitted;

          const updatedSnap = await loadDocumentSnapshotInTx(tx, aeId, pre.docType, pre.docId, false);
          const finalStatus = pre.isWorkflowIntermediate ? "approved" : reconcileApprovalStatus(
            pre.docType,
            intendedStatus,
            updatedSnap?.docStatus ?? null,
            updatedSnap?.workflowStatus ?? null
          );
          let resolvedInstanceId = pre.approvalInstanceId;
          let resolvedDecidedAtUtc = pre.decidedAtUtc;
          let resolvedNote = pre.decisionNote;

          if (resolvedInstanceId) {
            const upd = await tx.query<{ id: string }>(
              `UPDATE public.approval_instances
               SET status = $3, checker_user_id = $4::uuid, decision_note = $5, decided_at_utc = $6::timestamptz
               WHERE accounting_entity_id = $1 AND id = $2 AND status = 'pending'
               RETURNING id`,
              [aeId, resolvedInstanceId, finalStatus, ctx.actor.user_id, payload.note ?? null, nowUtcIso]
            );
            if (upd.rows.length === 0) {
              const curAi = await tx.query<{
                status: string;
                checker_user_id: string | null;
                decision_note: string | null;
                decided_at_utc: unknown;
              }>(
                `SELECT status, checker_user_id, decision_note, decided_at_utc
                 FROM public.approval_instances
                 WHERE accounting_entity_id = $1 AND id = $2`,
                [aeId, resolvedInstanceId]
              );
              const ai = curAi.rows[0];
              if (!ai || ai.status !== finalStatus || ai.checker_user_id !== ctx.actor.user_id) {
                throw new MizanApiError("CONFLICT", "Approval has already been decided concurrently.", {
                  conflict_reason: "APPROVAL_ALREADY_DECIDED",
                });
              }
              resolvedDecidedAtUtc = ai.decided_at_utc ? normalizeIsoTs(ai.decided_at_utc) : resolvedDecidedAtUtc;
              resolvedNote = ai.decision_note ? String(ai.decision_note) : resolvedNote;
            }
          } else {
            const existingByDoc = await tx.query<{
              id: string;
              status: string;
              checker_user_id: string | null;
              decision_note: string | null;
              decided_at_utc: unknown;
            }>(
              `SELECT id, status, checker_user_id, decision_note, decided_at_utc
               FROM public.approval_instances
               WHERE accounting_entity_id = $1 AND entity_table = $2 AND entity_id = $3::uuid
               ORDER BY (status = $4) DESC, created_at_utc DESC
               LIMIT 1`,
              [aeId, pre.entityTable, pre.docId, finalStatus]
            );
            const found = existingByDoc.rows[0];
            if (found && found.status === finalStatus && found.checker_user_id === ctx.actor.user_id) {
              resolvedInstanceId = String(found.id);
              resolvedDecidedAtUtc = found.decided_at_utc ? normalizeIsoTs(found.decided_at_utc) : resolvedDecidedAtUtc;
              resolvedNote = found.decision_note ? String(found.decision_note) : resolvedNote;
            } else if (found && found.status === "pending") {
              const upd = await tx.query<{ id: string }>(
                `UPDATE public.approval_instances
                 SET status = $3, checker_user_id = $4::uuid, decision_note = $5, decided_at_utc = $6::timestamptz
                 WHERE accounting_entity_id = $1 AND id = $2 AND status = 'pending'
                 RETURNING id`,
                [aeId, found.id, finalStatus, ctx.actor.user_id, payload.note ?? null, nowUtcIso]
              );
              if (upd.rows.length === 0) {
                throw new MizanApiError("CONFLICT", "Approval has already been decided concurrently.", {
                  conflict_reason: "APPROVAL_ALREADY_DECIDED",
                });
              }
              resolvedInstanceId = String(found.id);
            } else if (found) {
              throw new MizanApiError("CONFLICT", "Approval has already been decided concurrently.", {
                conflict_reason: "APPROVAL_ALREADY_DECIDED",
              });
            } else {
              const ins = await tx.query<{ id: string }>(
                `INSERT INTO public.approval_instances (
                   accounting_entity_id, entity_table, entity_id, maker_user_id,
                   checker_user_id, status, decision_note, created_at_utc, decided_at_utc
                 ) VALUES ($1,$2,$3::uuid,$4::uuid,$5::uuid,$6,$7,$8::timestamptz,$9::timestamptz)
                 RETURNING id`,
                [
                  aeId,
                  pre.entityTable,
                  pre.docId,
                  pre.makerUserId,
                  ctx.actor.user_id,
                  finalStatus,
                  payload.note ?? null,
                  pre.createdAtUtc,
                  nowUtcIso,
                ]
              );
              resolvedInstanceId = String(ins.rows[0]!.id);
            }
          }

          if (pre.isWorkflowIntermediate) {
            const next = await tx.query<{ required_role_code: string }>(
              `SELECT required_role_code FROM public.approval_steps
               WHERE accounting_entity_id=$1 AND workflow_id=$2::uuid AND step_order=$3`,
              [aeId, pre.workflowId, pre.stepOrder + 1]
            );
            if (!next.rows[0]) throw new MizanApiError("CONFLICT", "Next approval stage is missing.", { conflict_reason: "APPROVAL_NEXT_STAGE_MISSING" });
            await tx.query(
              `INSERT INTO public.approval_instances(
                accounting_entity_id,entity_table,entity_id,maker_user_id,status,created_at_utc,
                workflow_id,chain_id,step_order,total_steps,required_role_code,
                snapshot_amount_base_minor,snapshot_document_version,version)
               VALUES($1,$2,$3::uuid,$4::uuid,'pending',$5::timestamptz,$6::uuid,$7::uuid,$8,$9,$10,$11::bigint,$12::bigint,1)`,
              [aeId,pre.entityTable,pre.docId,pre.makerUserId,pre.createdAtUtc,pre.workflowId,pre.chainId,
                pre.stepOrder+1,pre.totalSteps,next.rows[0].required_role_code,pre.snapshotAmountBaseMinor,pre.snapshotDocumentVersion]
            );
          }

          const auditAction = `approval.${finalStatus}`;
          const existingAudit = await tx.query(
            `SELECT 1 FROM public.audit_logs
             WHERE accounting_entity_id = $1
               AND entity_table = 'approval_instances'
               AND entity_id = $2::uuid
               AND action = $3
             LIMIT 1`,
            [aeId, resolvedInstanceId, auditAction]
          );
          if (existingAudit.rows.length === 0) {
            await appendAuditInTx(tx, {
              aeId,
              siteId: ctx.entity.site_id,
              actorUserId: ctx.actor.user_id,
              actorName: ctx.actor.display_name,
              actorRole: ctx.actor.role_code,
              action: auditAction,
              entityTable: "approval_instances",
              entityId: resolvedInstanceId,
              documentNumber: updatedSnap?.documentNumber ?? pre.snap.documentNumber,
              summary: `Approval ${finalStatus} for ${pre.docType} ${pre.snap.documentNumber}${resolvedNote ? `: ${resolvedNote}` : ""}`,
              requestId: meta.request_id,
            });
          }

          const item: ApprovalInboxItem = {
            id: resolvedInstanceId,
            source: "approval_instance",
            document_type: pre.docType,
            entity_table: pre.entityTable,
            document_id: pre.docId,
            document_number: updatedSnap?.documentNumber ?? pre.snap.documentNumber,
            status: finalStatus,
            workflow_status: updatedSnap?.workflowStatus ?? finalStatus,
            summary: updatedSnap?.summary ?? pre.snap.summary,
            expected_impact: updatedSnap?.expectedImpact ?? pre.snap.expectedImpact,
            currency_code: updatedSnap?.currencyCode ?? pre.snap.currencyCode,
            amount_minor: updatedSnap?.amountMinor ?? pre.snap.amountMinor,
            version: updatedSnap?.version ?? pre.snap.version,
            maker_user_id: pre.makerUserId,
            maker_name: pre.makerName,
            checker_user_id: ctx.actor.user_id,
            checker_name: ctx.actor.display_name,
            decision_note: resolvedNote,
            created_at_utc: pre.createdAtUtc,
            decided_at_utc: resolvedDecidedAtUtc,
            can_current_actor_decide: false,
            supports_reject: supportsNativeApprovalReject(pre.docType),
            reject_block_reason: getApprovalRejectBlockReason(pre.docType),
            workflow_id: pre.workflowId,
            chain_id: pre.chainId,
            step_order: pre.stepOrder,
            total_steps: pre.totalSteps,
            required_role_code: pre.requiredRoleCode as ApprovalInboxItem["required_role_code"],
            prior_approvers: [],
          };
          const body = {
            ok: true,
            command_id: commandId,
            request_hash_version: REQUEST_HASH_VERSION,
            data: item,
            meta,
          };
          await saveIdemInTx(tx, aeId, idempotencyKey, requestHash, resolvedInstanceId, body, ctx.actor.user_id);
          return { statusCode: 200 as const, body };
        });
      };

      // Defense-in-depth for PostgreSQL SQLSTATE 40P01 (deadlock_detected):
      // NEVER blindly map all 40P01 to 409 in mapClosurePgError. Instead re-check live committed state
      // under the advisory lock: return committed replay (200), throw explicit 409 if already decided,
      // or retry AT MOST ONCE if still pending/recoverable.
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          return await executeDecisionAttempt();
        } catch (err) {
          const pgCode = (err as { code?: string } | null)?.code;
          if (pgCode !== "40P01") {
            mapClosurePgError(err);
          }

          const target = lastKnownTarget as {
            entityTable: string;
            docType: ApprovalDocumentType;
            docId: string;
            approvalInstanceId: string | null;
          } | null;

          const liveOutcome = await withTenantAppTransaction(runner, aeId, async (tx) => {
            if (target) {
              await acquireApprovalLockInTx(tx, aeId, target.entityTable, target.docId);
            }
            const replay = await lookupIdemInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
            if (replay) {
              return { kind: "replay" as const, result: replay };
            }
            if (!target) {
              return { kind: "retry" as const };
            }
            const snap = await loadDocumentSnapshotInTx(tx, aeId, target.docType, target.docId, false);
            if (!snap) {
              return { kind: "retry" as const };
            }
            if (target.approvalInstanceId) {
              const aiRes = await tx.query<{ status: string; checker_user_id: string | null }>(
                `SELECT status, checker_user_id
                 FROM public.approval_instances
                 WHERE accounting_entity_id = $1 AND id = $2`,
                [aeId, target.approvalInstanceId]
              );
              const ai = aiRes.rows[0];
              if (ai && ai.status !== "pending") {
                const recoverable =
                  ai.status === intendedStatus &&
                  ai.checker_user_id === ctx.actor.user_id &&
                  (await verifySubIdemRecoveryInTx(tx, target.docType, target.docId, snap));
                if (!recoverable) {
                  return { kind: "already_decided" as const, reason: "APPROVAL_ALREADY_DECIDED" as const };
                }
                return { kind: "retry" as const };
              }
            }
            if (!isDocumentPendingApproval(target.docType, snap.docStatus, snap.workflowStatus)) {
              const recoverable = await verifySubIdemRecoveryInTx(tx, target.docType, target.docId, snap);
              if (!recoverable) {
                const reconciled = reconcileApprovalStatus(
                  target.docType,
                  "pending",
                  snap.docStatus,
                  snap.workflowStatus
                );
                return {
                  kind: "already_decided" as const,
                  reason:
                    reconciled === "approved" || reconciled === "rejected"
                      ? ("APPROVAL_ALREADY_DECIDED" as const)
                      : ("DOCUMENT_NOT_PENDING_APPROVAL" as const),
                };
              }
            }
            return { kind: "retry" as const };
          }).catch(() => ({ kind: "rethrow" as const }));

          if (liveOutcome.kind === "replay") {
            return liveOutcome.result;
          }
          if (liveOutcome.kind === "already_decided") {
            throw new MizanApiError(
              "CONFLICT",
              liveOutcome.reason === "APPROVAL_ALREADY_DECIDED"
                ? "Approval has already been decided concurrently."
                : "Underlying document is no longer pending approval.",
              { conflict_reason: liveOutcome.reason }
            );
          }
          if (liveOutcome.kind === "retry" && attempt === 0) {
            continue;
          }
          mapClosurePgError(err);
        }
      }
      throw new MizanApiError("INTERNAL", "Approval decision retry limit exhausted.");
    },
  };
}
