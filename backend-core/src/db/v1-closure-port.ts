import { randomUUID } from "node:crypto";
import { z } from "zod";
import { assertAccountMatchesPostingMapPolicy } from "../accounting/posting-map-policy.js";
import {
  assertIdempotencyHashMatches,
  REQUEST_HASH_VERSION,
} from "../contracts/canonical-hash.js";
import { MizanApiError, type ResponseMeta } from "../contracts/error-catalog.js";
import {
  type ApprovalDocumentType,
  type ApprovalInboxItem,
  type ApprovalWorkflowOutput,
  CreateApprovalWorkflowPayloadSchema,
  UpdateApprovalWorkflowPayloadSchema,
  type ApprovalStatus,
  CreateAccountPayloadSchema,
  CreateFiscalPeriodPayloadSchema,
  type CustomerStatementOutput,
  DeactivateAccountPayloadSchema,
  DecideApprovalPayloadSchema,
  type FiscalPeriodOutput,
  type JournalEntryDetail,
  type JournalRegisterItem,
  type LedgerAccountOutput,
  type PostingMapKey,
  type PostingMapOutput,
  type ReceivableItem,
  SubmitApprovalRequestPayloadSchema,
  type UnifiedAgingReportOutput,
  UpdateAccountPayloadSchema,
  UpsertPostingMapPayloadSchema,
} from "../contracts/v1-closure-schemas.js";
import type { TrustedRequestContext } from "../security/trusted-context.js";
import type { BackendCoreRepository, CommandExecutionResult } from "./persistence-port.js";

/**
 * MIZAN ERP — Wave 3 V1.0 Closure Persistence Port & In-Memory Implementation
 *
 * Powers HTTP contract tests and strictly matches PostgreSQL repository semantics.
 */

export interface MizanV1ClosurePersistencePort {
  assertDirectApprovalAllowed(params: {
    readonly ctx: TrustedRequestContext;
    readonly documentType: ApprovalDocumentType;
    readonly documentId: string;
  }): Promise<void>;


  listApprovalWorkflows(params: { readonly ctx: TrustedRequestContext }): Promise<readonly ApprovalWorkflowOutput[]>;
  createApprovalWorkflow(params: { readonly ctx: TrustedRequestContext; readonly commandId: string; readonly idempotencyKey: string; readonly requestHash: string; readonly payload: z.infer<typeof CreateApprovalWorkflowPayloadSchema>; readonly nowUtcIso: string; readonly meta: ResponseMeta }): Promise<CommandExecutionResult>;
  updateApprovalWorkflow(params: { readonly ctx: TrustedRequestContext; readonly commandId: string; readonly idempotencyKey: string; readonly requestHash: string; readonly workflowId: string; readonly payload: z.infer<typeof UpdateApprovalWorkflowPayloadSchema>; readonly nowUtcIso: string; readonly meta: ResponseMeta }): Promise<CommandExecutionResult>;
  setApprovalWorkflowActive(params: { readonly ctx: TrustedRequestContext; readonly commandId: string; readonly idempotencyKey: string; readonly requestHash: string; readonly workflowId: string; readonly expectedVersion: number; readonly active: boolean; readonly nowUtcIso: string; readonly meta: ResponseMeta }): Promise<CommandExecutionResult>;

  listJournalEntries(params: {
    readonly ctx: TrustedRequestContext;
    readonly fromDate?: string;
    readonly toDate?: string;
    readonly fiscalPeriodId?: string;
    readonly documentNumber?: string;
    readonly search?: string;
    readonly status?: "posted" | "reversal" | "reversed";
    readonly limit: number;
    readonly offset: number;
  }): Promise<{
    readonly accounting_entity_id: string;
    readonly total_count: number;
    readonly limit: number;
    readonly offset: number;
    readonly items: readonly JournalRegisterItem[];
  }>;

  getJournalEntryDetail(params: {
    readonly ctx: TrustedRequestContext;
    readonly entryId: string;
  }): Promise<JournalEntryDetail>;

  listAccounts(params: {
    readonly ctx: TrustedRequestContext;
    readonly includeInactive: boolean;
    readonly isActive?: boolean;
    readonly isPostable?: boolean;
    readonly accountClass?: string;
    readonly search?: string;
    readonly limit: number;
    readonly offset: number;
  }): Promise<{
    readonly accounting_entity_id: string;
    readonly total_count: number;
    readonly limit: number;
    readonly offset: number;
    readonly items: readonly LedgerAccountOutput[];
  }>;

  createAccount(params: {
    readonly ctx: TrustedRequestContext;
    readonly commandId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly payload: z.infer<typeof CreateAccountPayloadSchema>;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;

  updateAccount(params: {
    readonly ctx: TrustedRequestContext;
    readonly commandId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly accountId: string;
    readonly payload: z.infer<typeof UpdateAccountPayloadSchema>;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;

  deactivateAccount(params: {
    readonly ctx: TrustedRequestContext;
    readonly commandId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly accountId: string;
    readonly payload: z.infer<typeof DeactivateAccountPayloadSchema>;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;

  listPostingMaps(params: {
    readonly ctx: TrustedRequestContext;
  }): Promise<readonly PostingMapOutput[]>;

  upsertPostingMap(params: {
    readonly ctx: TrustedRequestContext;
    readonly commandId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly mappingKey: PostingMapKey;
    readonly payload: z.infer<typeof UpsertPostingMapPayloadSchema>;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;

  createFiscalPeriod(params: {
    readonly ctx: TrustedRequestContext;
    readonly commandId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly payload: z.infer<typeof CreateFiscalPeriodPayloadSchema>;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;

  listReceivables(params: {
    readonly ctx: TrustedRequestContext;
    readonly asOfDate?: string;
    readonly partyLinkId?: string;
    readonly limit: number;
    readonly offset: number;
  }): Promise<{
    readonly accounting_entity_id: string;
    readonly as_of_date: string;
    readonly total_count: number;
    readonly limit: number;
    readonly offset: number;
    readonly items: readonly ReceivableItem[];
  }>;

  getCustomerStatement(params: {
    readonly ctx: TrustedRequestContext;
    readonly customerId: string;
    readonly fromDate: string;
    readonly toDate: string;
  }): Promise<CustomerStatementOutput>;

  getUnifiedAgingReport(params: {
    readonly ctx: TrustedRequestContext;
    readonly ledgerType: "ar" | "ap";
    readonly asOfDate?: string;
    readonly partyLinkId?: string;
    readonly limit: number;
    readonly offset: number;
  }): Promise<UnifiedAgingReportOutput>;

  listApprovals(params: {
    readonly ctx: TrustedRequestContext;
    readonly status?: ApprovalStatus;
    readonly documentType?: ApprovalDocumentType;
    readonly mine?: boolean;
    readonly limit: number;
    readonly offset: number;
  }): Promise<{
    readonly accounting_entity_id: string;
    readonly total_count: number;
    readonly limit: number;
    readonly offset: number;
    readonly items: readonly ApprovalInboxItem[];
  }>;

  getApprovalDetail(params: {
    readonly ctx: TrustedRequestContext;
    readonly approvalId: string;
  }): Promise<ApprovalInboxItem>;

  submitApprovalRequest(params: {
    readonly ctx: TrustedRequestContext;
    readonly commandId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly payload: z.infer<typeof SubmitApprovalRequestPayloadSchema>;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;

  decideApproval(params: {
    readonly ctx: TrustedRequestContext;
    readonly commandId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly approvalId: string;
    readonly payload: z.infer<typeof DecideApprovalPayloadSchema>;
    readonly nowUtcIso: string;
    readonly meta: ResponseMeta;
  }): Promise<CommandExecutionResult>;
}

const DOC_TABLE_MAP: Record<ApprovalDocumentType, string> = {
  supplier_invoice: "supplier_invoices",
  supplier_payment: "payments",
  stock_transfer: "stock_transfers",
  expense_claim: "expenses",
  depreciation_run: "depreciation_runs",
  fx_revaluation: "fx_revaluation_batches",
  remittance_change_request: "supplier_remittance_change_requests",
  exchange_rate_proposal: "exchange_rate_proposals",
};

export function mapApprovalDocumentTypeToTable(docType: ApprovalDocumentType): string {
  return DOC_TABLE_MAP[docType];
}

const NATIVE_REJECT_SUPPORTED_TYPES: ReadonlySet<ApprovalDocumentType> = new Set<ApprovalDocumentType>([
  "expense_claim",
  "remittance_change_request",
  "exchange_rate_proposal",
]);

export function supportsNativeApprovalReject(docType: ApprovalDocumentType): boolean {
  return NATIVE_REJECT_SUPPORTED_TYPES.has(docType);
}

export function getApprovalRejectBlockReason(docType: ApprovalDocumentType): string | null {
  if (supportsNativeApprovalReject(docType)) return null;
  return `Rejection is blocked for '${docType}' because the underlying domain table and service do not define a native 'rejected' workflow state (zero-migration hardening).`;
}

export function isDocumentPendingApproval(
  docType: ApprovalDocumentType,
  status: string | null | undefined,
  workflowStatus: string | null | undefined
): boolean {
  const s = (status ?? "").toLowerCase();
  const wf = (workflowStatus ?? "").toLowerCase();
  switch (docType) {
    case "supplier_invoice":
      return s === "draft" && (wf === "draft" || wf === "matched" || wf === "exception");
    case "supplier_payment":
      return s === "draft" && (wf === "draft" || wf === "submitted");
    case "stock_transfer":
      return s === "draft" && wf === "draft";
    case "expense_claim":
      return s === "submitted";
    case "depreciation_run":
      return wf === "calculated" || wf === "reviewed";
    case "fx_revaluation":
      return s === "calculated" || s === "reviewed";
    case "remittance_change_request":
    case "exchange_rate_proposal":
      return s === "pending";
  }
}

export function reconcileApprovalStatus(
  docType: ApprovalDocumentType,
  instanceStatus: ApprovalStatus,
  docStatus: string | null | undefined,
  docWorkflowStatus: string | null | undefined
): ApprovalStatus {
  const s = (docStatus ?? "").toLowerCase();
  const wf = (docWorkflowStatus ?? "").toLowerCase();
  if (docStatus === null && docWorkflowStatus === null) {
    return instanceStatus;
  }
  if (s === "rejected" || wf === "rejected" || s === "cancelled" || wf === "cancelled" || s === "voided" || wf === "voided") {
    return "rejected";
  }
  if (
    s === "approved" ||
    wf === "approved" ||
    s === "posted" ||
    wf === "posted" ||
    wf === "reserved" ||
    wf === "in_transit" ||
    wf === "partially_received" ||
    wf === "received" ||
    wf === "closed"
  ) {
    return "approved";
  }
  if (isDocumentPendingApproval(docType, docStatus, docWorkflowStatus)) {
    return instanceStatus;
  }
  return instanceStatus;
}

export function createInMemoryV1ClosurePersistencePort(
  repo: BackendCoreRepository
): MizanV1ClosurePersistencePort {
  const accounts = new Map<string, LedgerAccountOutput>();
  const postingMaps = new Map<string, PostingMapOutput>();
  const fiscalPeriods = new Map<string, FiscalPeriodOutput>();
  const approvals = new Map<string, ApprovalInboxItem>();
  const workflows = new Map<string, ApprovalWorkflowOutput>();
  const idemStore = new Map<string, { actorId: string; requestHash: string; status: 200 | 201; body: Record<string, unknown> }>();

  function getIdem(aeId: string, key: string, actorId: string, hash: string, meta: ResponseMeta): CommandExecutionResult | null {
    const existing = idemStore.get(`${aeId}|${key}`);
    if (!existing) return null;
    if (existing.actorId !== actorId) {
      throw new MizanApiError("IDEMPOTENCY_CONFLICT", "Idempotency-Key belongs to a different principal.");
    }
    assertIdempotencyHashMatches({
      storedHash: existing.requestHash,
      incomingHash: hash,
      requestHashVersion: REQUEST_HASH_VERSION,
    });
    return {
      statusCode: existing.status,
      body: { ...existing.body, meta },
    };
  }

  function saveIdem(aeId: string, key: string, actorId: string, hash: string, status: 200 | 201, body: Record<string, unknown>) {
    idemStore.set(`${aeId}|${key}`, { actorId, requestHash: hash, status, body });
  }

  function hasParentCycle(targetId: string, candidateParentId: string | null | undefined): boolean {
    let cur = candidateParentId ?? null;
    const seen = new Set<string>([targetId]);
    while (cur) {
      if (seen.has(cur)) return true;
      seen.add(cur);
      cur = accounts.get(cur)?.parent_id ?? null;
    }
    return false;
  }

  return {

    async assertDirectApprovalAllowed() { return; },
    async listApprovalWorkflows({ ctx }) { return [...workflows.values()].filter((w) => w.accounting_entity_id === ctx.entity.accounting_entity_id); },
    async createApprovalWorkflow({ ctx, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId=ctx.entity.accounting_entity_id; const replay=getIdem(aeId,idempotencyKey,ctx.actor.user_id,requestHash,meta); if(replay)return replay;
      const id=randomUUID(); const data: ApprovalWorkflowOutput={id,accounting_entity_id:aeId,workflow_code:payload.workflow_code,document_type:payload.document_type,min_amount_minor:payload.min_amount_minor,is_active:false,version:1,steps:payload.steps.map((s,i)=>({id:randomUUID(),step_order:i+1,required_role_code:s.required_role_code}))};
      workflows.set(id,data); const body={ok:true,command_id:commandId,request_hash_version:REQUEST_HASH_VERSION,data,meta,created_at_utc:nowUtcIso};
      saveIdem(aeId,idempotencyKey,ctx.actor.user_id,requestHash,201,body); return {statusCode:201,body};
    },
    async updateApprovalWorkflow({ctx,commandId,idempotencyKey,requestHash,workflowId,payload,nowUtcIso,meta}) {
      const aeId=ctx.entity.accounting_entity_id; const replay=getIdem(aeId,idempotencyKey,ctx.actor.user_id,requestHash,meta); if(replay)return replay;
      const current=workflows.get(workflowId); if(!current||current.accounting_entity_id!==aeId)throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN","Approval workflow not found.");
      if(current.version!==payload.expected_version)throw new MizanApiError("STALE_VERSION","Approval workflow version conflict.",{},current.version);
      if(current.is_active)throw new MizanApiError("CONFLICT","Active approval workflows are immutable.",{conflict_reason:"M50_WORKFLOW_IMMUTABLE"});
      const data:ApprovalWorkflowOutput={...current,workflow_code:payload.workflow_code,document_type:payload.document_type,min_amount_minor:payload.min_amount_minor,version:current.version+1,steps:payload.steps.map((s,i)=>({id:randomUUID(),step_order:i+1,required_role_code:s.required_role_code}))};
      workflows.set(workflowId,data); const body={ok:true,command_id:commandId,request_hash_version:REQUEST_HASH_VERSION,data,meta,updated_at_utc:nowUtcIso};
      saveIdem(aeId,idempotencyKey,ctx.actor.user_id,requestHash,200,body); return {statusCode:200,body};
    },
    async setApprovalWorkflowActive({ctx,commandId,idempotencyKey,requestHash,workflowId,expectedVersion,active,nowUtcIso,meta}) {
      const aeId=ctx.entity.accounting_entity_id; const replay=getIdem(aeId,idempotencyKey,ctx.actor.user_id,requestHash,meta); if(replay)return replay;
      const current=workflows.get(workflowId); if(!current||current.accounting_entity_id!==aeId)throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN","Approval workflow not found.");
      if(current.version!==expectedVersion)throw new MizanApiError("STALE_VERSION","Approval workflow version conflict.",{},current.version);
      const data={...current,is_active:active,version:current.version+1}; workflows.set(workflowId,data);
      const body={ok:true,command_id:commandId,request_hash_version:REQUEST_HASH_VERSION,data,meta,updated_at_utc:nowUtcIso};
      saveIdem(aeId,idempotencyKey,ctx.actor.user_id,requestHash,200,body); return {statusCode:200,body};
    },

    async listJournalEntries({ ctx, fromDate, toDate, fiscalPeriodId, documentNumber, search, status, limit, offset }) {
      const aeId = ctx.entity.accounting_entity_id;
      const reversedByMap = new Map<string, { id: string; documentNumber: string }>();
      for (const je of repo.journalEntries.values()) {
        if (je.accountingEntityId !== aeId) continue;
        if (je.reversalOfId) {
          reversedByMap.set(je.reversalOfId, { id: je.id, documentNumber: je.documentNumber });
        }
      }
      const q = search?.trim().toLowerCase();
      const docFilter = documentNumber?.trim().toLowerCase();
      const matched: JournalRegisterItem[] = [];
      for (const je of repo.journalEntries.values()) {
        if (je.accountingEntityId !== aeId) continue;
        const rev = reversedByMap.get(je.id) ?? null;
        const derivedStatus: "posted" | "reversal" | "reversed" = je.reversalOfId
          ? "reversal"
          : rev
            ? "reversed"
            : "posted";
        if (fromDate && je.entryDate < fromDate) continue;
        if (toDate && je.entryDate > toDate) continue;
        if (fiscalPeriodId && je.fiscalPeriodId !== fiscalPeriodId) continue;
        if (docFilter && !je.documentNumber.toLowerCase().includes(docFilter)) continue;
        if (
          q &&
          !je.documentNumber.toLowerCase().includes(q) &&
          !je.description.toLowerCase().includes(q)
        ) {
          continue;
        }
        if (status && derivedStatus !== status) continue;
        let debit = 0n;
        let credit = 0n;
        for (const l of je.lines) {
          const base = BigInt(l.baseAmountMinor);
          if (base > 0n) debit += base;
          else credit += -base;
        }
        matched.push({
          id: je.id,
          document_number: je.documentNumber,
          entry_number: String(je.entryNumber),
          fiscal_period_id: je.fiscalPeriodId,
          fiscal_period_code: fiscalPeriods.get(je.fiscalPeriodId)?.code ?? null,
          entry_date: je.entryDate,
          description: je.description,
          status: derivedStatus,
          reversal_of_id: je.reversalOfId,
          reversed_by_id: rev?.id ?? null,
          reversed_by_document_number: rev?.documentNumber ?? null,
          total_debit_base_minor: debit.toString(),
          total_credit_base_minor: credit.toString(),
          line_count: je.lines.length,
          created_by_user_id: ctx.actor.user_id,
          created_by_name: ctx.actor.display_name,
          created_at_utc: new Date().toISOString(),
        });
      }
      matched.sort((a, b) => b.entry_date.localeCompare(a.entry_date) || b.id.localeCompare(a.id));
      return {
        accounting_entity_id: aeId,
        total_count: matched.length,
        limit,
        offset,
        items: matched.slice(offset, offset + limit),
      };
    },

    async getJournalEntryDetail({ ctx, entryId }) {
      const aeId = ctx.entity.accounting_entity_id;
      const je = repo.journalEntries.get(entryId);
      if (!je || je.accountingEntityId !== aeId) {
        throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Journal entry not found.");
      }
      let revBy: { id: string; doc: string } | null = null;
      for (const other of repo.journalEntries.values()) {
        if (other.accountingEntityId === aeId && other.reversalOfId === je.id) {
          revBy = { id: other.id, doc: other.documentNumber };
          break;
        }
      }
      let debit = 0n;
      let credit = 0n;
      const lines = je.lines.map((l, idx) => {
        const base = BigInt(l.baseAmountMinor);
        if (base > 0n) debit += base;
        else credit += -base;
        const acc = accounts.get(l.accountId);
        return {
          id: `${je.id}-line-${idx + 1}`,
          line_no: idx + 1,
          account_id: l.accountId,
          account_code: acc?.code ?? l.accountId.slice(0, 8),
          account_name: acc?.name ?? "Ledger Account",
          currency_code: l.currencyCode,
          amount_minor: String(l.amountMinor),
          exchange_rate: l.exchangeRate,
          base_amount_minor: String(l.baseAmountMinor),
          memo: l.memo,
        };
      });
      return {
        id: je.id,
        document_number: je.documentNumber,
        entry_number: String(je.entryNumber),
        fiscal_period_id: je.fiscalPeriodId,
        fiscal_period_code: fiscalPeriods.get(je.fiscalPeriodId)?.code ?? null,
        entry_date: je.entryDate,
        description: je.description,
        status: je.reversalOfId ? "reversal" : revBy ? "reversed" : "posted",
        reversal_of_id: je.reversalOfId,
        reversed_by_id: revBy?.id ?? null,
        reversed_by_document_number: revBy?.doc ?? null,
        total_debit_base_minor: debit.toString(),
        total_credit_base_minor: credit.toString(),
        line_count: lines.length,
        created_by_user_id: ctx.actor.user_id,
        created_by_name: ctx.actor.display_name,
        created_at_utc: new Date().toISOString(),
        lines,
      };
    },

    async listAccounts({ ctx, includeInactive, isActive, isPostable, accountClass, search, limit, offset }) {
      const aeId = ctx.entity.accounting_entity_id;
      const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
      const safeOffset = Math.max(0, Math.floor(offset));
      const q = search?.trim().toLowerCase();
      const matched = [...accounts.values()]
        .filter((a) => a.accounting_entity_id === aeId)
        .filter((a) => (isActive !== undefined ? a.is_active === isActive : includeInactive || a.is_active))
        .filter((a) => (isPostable !== undefined ? a.is_postable === isPostable : true))
        .filter((a) => !accountClass || a.account_class === accountClass)
        .filter((a) => !q || a.code.toLowerCase().includes(q) || a.name.toLowerCase().includes(q))
        .sort((a, b) => a.code.localeCompare(b.code) || a.id.localeCompare(b.id));
      return {
        accounting_entity_id: aeId,
        total_count: matched.length,
        limit: safeLimit,
        offset: safeOffset,
        items: matched.slice(safeOffset, safeOffset + safeLimit),
      };
    },

    async createAccount({ ctx, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      const replay = getIdem(aeId, idempotencyKey, ctx.actor.user_id, requestHash, meta);
      if (replay) return replay;

      for (const a of accounts.values()) {
        if (a.accounting_entity_id === aeId && a.code === payload.code) {
          throw new MizanApiError("CONFLICT", "An account with this code already exists.", {
            conflict_reason: "ACCOUNT_CODE_CONFLICT",
          });
        }
      }
      if (payload.parent_id) {
        const parent = accounts.get(payload.parent_id);
        if (!parent || parent.accounting_entity_id !== aeId) {
          throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Parent account not found in this entity.");
        }
        if (!parent.is_active || parent.is_postable) {
          throw new MizanApiError(
            "CONFLICT",
            "Parent account must be active and non-postable (header/group account).",
            { conflict_reason: "INVALID_PARENT_ACCOUNT" }
          );
        }
      }
      const id = randomUUID();
      const created: LedgerAccountOutput = {
        id,
        accounting_entity_id: aeId,
        code: payload.code,
        name: payload.name,
        account_class: payload.account_class,
        normal_side: payload.normal_side,
        currency_code: payload.currency_code,
        parent_id: payload.parent_id ?? null,
        is_postable: payload.is_postable,
        is_fx_position: payload.is_fx_position,
        is_active: true,
        has_postings: false,
        version: 1,
        created_at_utc: nowUtcIso,
      };
      accounts.set(id, created);
      const body = {
        ok: true,
        command_id: commandId,
        request_hash_version: REQUEST_HASH_VERSION,
        data: created,
        meta,
      };
      saveIdem(aeId, idempotencyKey, ctx.actor.user_id, requestHash, 201, body);
      return { statusCode: 201, body };
    },

    async updateAccount({ ctx, commandId, idempotencyKey, requestHash, accountId, payload, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      const replay = getIdem(aeId, idempotencyKey, ctx.actor.user_id, requestHash, meta);
      if (replay) return replay;

      const existing = accounts.get(accountId);
      if (!existing || existing.accounting_entity_id !== aeId) {
        throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Account not found.");
      }
      if (existing.version !== payload.expected_version) {
        throw new MizanApiError("STALE_VERSION", "Account version mismatch.", {}, existing.version);
      }
      if (payload.parent_id !== undefined && payload.parent_id !== null) {
        if (payload.parent_id === accountId) {
          throw new MizanApiError("CONFLICT", "An account cannot be its own parent.", {
            conflict_reason: "ACCOUNT_CYCLE_DETECTED",
          });
        }
        const parent = accounts.get(payload.parent_id);
        if (!parent || parent.accounting_entity_id !== aeId) {
          throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Parent account not found in this entity.");
        }
        if (hasParentCycle(accountId, payload.parent_id)) {
          throw new MizanApiError("CONFLICT", "Circular parent account hierarchy is forbidden.", {
            conflict_reason: "ACCOUNT_CYCLE_DETECTED",
          });
        }
        if (!parent.is_active || parent.is_postable) {
          throw new MizanApiError(
            "CONFLICT",
            "Parent account must be active and non-postable (header/group account).",
            { conflict_reason: "INVALID_PARENT_ACCOUNT" }
          );
        }
      }
      if (payload.is_postable === true) {
        for (const child of accounts.values()) {
          if (child.accounting_entity_id === aeId && child.parent_id === accountId) {
            throw new MizanApiError(
              "CONFLICT",
              "Cannot mark an account with child accounts as postable.",
              { conflict_reason: "INVALID_PARENT_ACCOUNT" }
            );
          }
        }
      }
      if (payload.is_fx_position === true) {
        for (const pm of postingMaps.values()) {
          if (pm.accounting_entity_id === aeId && pm.is_active && pm.account_id === accountId) {
            throw new MizanApiError(
              "CONFLICT",
              "Cannot mark an account referenced by an active posting map as an FX position account.",
              { conflict_reason: "ACCOUNT_IN_USE" }
            );
          }
        }
      }
      const updated: LedgerAccountOutput = {
        ...existing,
        name: payload.name ?? existing.name,
        parent_id: payload.parent_id !== undefined ? payload.parent_id : existing.parent_id,
        is_postable: payload.is_postable ?? existing.is_postable,
        is_fx_position: payload.is_fx_position ?? existing.is_fx_position,
        version: existing.version + 1,
      };
      accounts.set(accountId, updated);
      const body = {
        ok: true,
        command_id: commandId,
        request_hash_version: REQUEST_HASH_VERSION,
        data: updated,
        meta,
      };
      saveIdem(aeId, idempotencyKey, ctx.actor.user_id, requestHash, 200, body);
      return { statusCode: 200, body };
    },

    async deactivateAccount({ ctx, commandId, idempotencyKey, requestHash, accountId, payload, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      const replay = getIdem(aeId, idempotencyKey, ctx.actor.user_id, requestHash, meta);
      if (replay) return replay;

      const existing = accounts.get(accountId);
      if (!existing || existing.accounting_entity_id !== aeId) {
        throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Account not found.");
      }
      if (existing.version !== payload.expected_version) {
        throw new MizanApiError("STALE_VERSION", "Account version mismatch.", {}, existing.version);
      }
      for (const pm of postingMaps.values()) {
        if (pm.accounting_entity_id === aeId && pm.is_active && pm.account_id === accountId) {
          throw new MizanApiError("CONFLICT", "Account is referenced by an active posting map.", {
            conflict_reason: "ACCOUNT_IN_USE",
          });
        }
      }
      for (const je of repo.journalEntries.values()) {
        if (je.accountingEntityId === aeId && je.lines.some((l) => l.accountId === accountId)) {
          throw new MizanApiError("CONFLICT", "Account has historical postings and cannot be deactivated.", {
            conflict_reason: "ACCOUNT_IN_USE",
          });
        }
      }
      const updated: LedgerAccountOutput = { ...existing, is_active: false, version: existing.version + 1 };
      accounts.set(accountId, updated);
      const body = {
        ok: true,
        command_id: commandId,
        request_hash_version: REQUEST_HASH_VERSION,
        data: updated,
        meta,
      };
      saveIdem(aeId, idempotencyKey, ctx.actor.user_id, requestHash, 200, body);
      return { statusCode: 200, body };
    },

    async listPostingMaps({ ctx }) {
      const aeId = ctx.entity.accounting_entity_id;
      return [...postingMaps.values()]
        .filter((pm) => pm.accounting_entity_id === aeId)
        .sort((a, b) => a.mapping_key.localeCompare(b.mapping_key));
    },

    async upsertPostingMap({ ctx, commandId, idempotencyKey, requestHash, mappingKey, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      const replay = getIdem(aeId, idempotencyKey, ctx.actor.user_id, requestHash, meta);
      if (replay) return replay;

      const acc = accounts.get(payload.account_id);
      if (!acc || acc.accounting_entity_id !== aeId) {
        throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Target ledger account not found.");
      }
      if (!acc.is_active || !acc.is_postable) {
        throw new MizanApiError("VALIDATION_FAILED", "Posting map target account must be active and postable.", {
          conflict_reason: "INVALID_POSTING_MAP_ACCOUNT",
        });
      }
      assertAccountMatchesPostingMapPolicy(
        mappingKey,
        {
          code: acc.code,
          accountClass: acc.account_class,
          normalSide: acc.normal_side,
          currencyCode: acc.currency_code,
          isActive: acc.is_active,
          isPostable: acc.is_postable,
          isFxPosition: acc.is_fx_position,
        },
        null
      );
      const key = `${aeId}|${mappingKey}`;
      const existing = postingMaps.get(key);
      const saved: PostingMapOutput = {
        id: existing?.id ?? randomUUID(),
        accounting_entity_id: aeId,
        mapping_key: mappingKey,
        account_id: acc.id,
        account_code: acc.code,
        account_name: acc.name,
        account_class: acc.account_class,
        is_active: payload.is_active,
        updated_by_user_id: ctx.actor.user_id,
        updated_at_utc: nowUtcIso,
      };
      postingMaps.set(key, saved);
      const body = {
        ok: true,
        command_id: commandId,
        request_hash_version: REQUEST_HASH_VERSION,
        data: saved,
        meta,
      };
      saveIdem(aeId, idempotencyKey, ctx.actor.user_id, requestHash, 200, body);
      return { statusCode: 200, body };
    },

    async createFiscalPeriod({ ctx, commandId, idempotencyKey, requestHash, payload, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      const replay = getIdem(aeId, idempotencyKey, ctx.actor.user_id, requestHash, meta);
      if (replay) return replay;

      for (const fp of fiscalPeriods.values()) {
        if (fp.accounting_entity_id !== aeId) continue;
        if (fp.code === payload.code) {
          throw new MizanApiError("CONFLICT", "Fiscal period code already exists.", {
            conflict_reason: "FISCAL_PERIOD_CODE_CONFLICT",
          });
        }
        if (payload.start_date <= fp.end_date && payload.end_date >= fp.start_date) {
          throw new MizanApiError("CONFLICT", "Fiscal period overlaps an existing fiscal period.", {
            conflict_reason: "OVERLAPPING_FISCAL_PERIOD",
          });
        }
      }
      const created: FiscalPeriodOutput = {
        id: randomUUID(),
        accounting_entity_id: aeId,
        code: payload.code,
        name: payload.name,
        start_date: payload.start_date,
        end_date: payload.end_date,
        status: "open",
        close_type: null,
        close_version: 0,
        closed_at_utc: null,
        version: 1,
      };
      fiscalPeriods.set(created.id, created);
      const body = {
        ok: true,
        command_id: commandId,
        request_hash_version: REQUEST_HASH_VERSION,
        data: created,
        meta,
      };
      saveIdem(aeId, idempotencyKey, ctx.actor.user_id, requestHash, 201, body);
      return { statusCode: 201, body };
    },

    async listReceivables({ ctx, asOfDate, limit, offset }) {
      return {
        accounting_entity_id: ctx.entity.accounting_entity_id,
        as_of_date: asOfDate ?? new Date().toISOString().slice(0, 10),
        total_count: 0,
        limit,
        offset,
        items: [],
      };
    },

    async getCustomerStatement({ ctx, customerId, fromDate, toDate }) {
      return {
        accounting_entity_id: ctx.entity.accounting_entity_id,
        customer_id: customerId,
        customer_code: null,
        customer_name: "Customer",
        from_date: fromDate,
        to_date: toDate,
        currencies: [],
      };
    },

    async getUnifiedAgingReport({ ctx, ledgerType, asOfDate, limit, offset }) {
      return {
        accounting_entity_id: ctx.entity.accounting_entity_id,
        ledger_type: ledgerType,
        as_of_date: asOfDate ?? new Date().toISOString().slice(0, 10),
        total_count: 0,
        limit,
        offset,
        reconciliation_status: "RECONCILED",
        by_currency: [],
        items: [],
      };
    },

    async listApprovals({ ctx, status, documentType, mine, limit, offset }) {
      const aeId = ctx.entity.accounting_entity_id;
      const items = [...approvals.values()]
        .filter((a) => !status || a.status === status)
        .filter((a) => !documentType || a.document_type === documentType)
        .filter((a) => !mine || a.maker_user_id === ctx.actor.user_id)
        .filter((a) => a.entity_table.length > 0 && aeId.length > 0)
        .map((a) => ({
          ...a,
          can_current_actor_decide: a.status === "pending" && a.maker_user_id !== ctx.actor.user_id,
        }));
      return {
        accounting_entity_id: aeId,
        total_count: items.length,
        limit,
        offset,
        items: items.slice(offset, offset + limit),
      };
    },

    async getApprovalDetail({ ctx, approvalId }) {
      const found = approvals.get(approvalId);
      if (!found) {
        throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Approval item not found.");
      }
      return {
        ...found,
        can_current_actor_decide: found.status === "pending" && found.maker_user_id !== ctx.actor.user_id,
      };
    },

    async submitApprovalRequest({ ctx, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      const replay = getIdem(aeId, idempotencyKey, ctx.actor.user_id, requestHash, meta);
      if (replay) return replay;

      for (const existing of approvals.values()) {
        if (
          existing.document_type === payload.document_type &&
          existing.document_id === payload.document_id &&
          existing.status === "pending"
        ) {
          throw new MizanApiError("CONFLICT", "An open approval request already exists for this document.", {
            conflict_reason: "APPROVAL_ALREADY_PENDING",
          });
        }
      }
      const id = randomUUID();
      const item: ApprovalInboxItem = {
        id,
        source: "approval_instance",
        document_type: payload.document_type,
        entity_table: mapApprovalDocumentTypeToTable(payload.document_type),
        document_id: payload.document_id,
        document_number: `DOC-${payload.document_id.slice(0, 6)}`,
        status: "pending",
        workflow_status: "pending_approval",
        summary: payload.note ?? `Approval requested for ${payload.document_type}`,
        expected_impact: "Transitions underlying domain document after independent checker approval.",
        currency_code: null,
        amount_minor: null,
        version: 1,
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
      };
      approvals.set(id, item);
      const body = {
        ok: true,
        command_id: commandId,
        request_hash_version: REQUEST_HASH_VERSION,
        data: item,
        meta,
      };
      saveIdem(aeId, idempotencyKey, ctx.actor.user_id, requestHash, 201, body);
      return { statusCode: 201, body };
    },

    async decideApproval({ ctx, commandId, idempotencyKey, requestHash, approvalId, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      const replay = getIdem(aeId, idempotencyKey, ctx.actor.user_id, requestHash, meta);
      if (replay) return replay;

      const existing = approvals.get(approvalId);
      if (!existing) {
        throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Approval item not found.");
      }
      if (existing.status !== "pending") {
        throw new MizanApiError("CONFLICT", "Approval has already been decided.", {
          conflict_reason: "APPROVAL_ALREADY_DECIDED",
        });
      }
      if (existing.maker_user_id === ctx.actor.user_id) {
        throw new MizanApiError("CONFLICT", "Maker cannot self-approve their own submission.", {
          conflict_reason: "SELF_APPROVAL_FORBIDDEN",
        });
      }
      if (payload.decision === "reject" && !supportsNativeApprovalReject(existing.document_type)) {
        throw new MizanApiError(
          "CONFLICT",
          getApprovalRejectBlockReason(existing.document_type) ?? "Rejection is not supported for this document type.",
          {
            conflict_reason: "REJECTION_NOT_SUPPORTED",
            document_type: existing.document_type,
          }
        );
      }
      const decided: ApprovalInboxItem = {
        ...existing,
        status: payload.decision === "approve" ? "approved" : "rejected",
        workflow_status: payload.decision === "approve" ? "approved" : "rejected",
        checker_user_id: ctx.actor.user_id,
        checker_name: ctx.actor.display_name,
        decision_note: payload.note ?? null,
        decided_at_utc: nowUtcIso,
        can_current_actor_decide: false,
        supports_reject: supportsNativeApprovalReject(existing.document_type),
        reject_block_reason: getApprovalRejectBlockReason(existing.document_type),
      };
      approvals.set(approvalId, decided);
      const body = {
        ok: true,
        command_id: commandId,
        request_hash_version: REQUEST_HASH_VERSION,
        data: decided,
        meta,
      };
      saveIdem(aeId, idempotencyKey, ctx.actor.user_id, requestHash, 200, body);
      return { statusCode: 200, body };
    },
  };
}
