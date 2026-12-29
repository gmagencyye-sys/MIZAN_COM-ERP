import type { ResponseMeta } from "../contracts/error-catalog.js";
import type {
  CreateBackupJobPayload,
  CreateCrmLeadPayload,
  CreateCrmOpportunityPayload,
  UpdateCrmLeadPayload,
  ConvertCrmLeadPayload,
  UpdateCrmOpportunityPayload,
  CloseCrmOpportunityPayload,
  CreateInstallmentSchedulePayload,
  CreatePriceTierPayload,
  CreatePurchaseOrderPayload,
  CreateQuotationPayload,
  CreateQuotationRevisionPayload,
  CreateRecurringTemplatePayload,
  CreateSalesDeliveryPayload,
  CreateSalesOrderPayload,
  ClosePosSessionPayload,
  OpenPosSessionPayload,
  PosCheckoutPayload,
  RecordInstallmentPaymentPayload,
  RunRecurringTemplatesPayload,
  TransitionPurchaseOrderPayload,
  TransitionQuotationPayload,
  TransitionSalesOrderPayload,
  VerifyBackupRestorePayload,
} from "../contracts/e3-schemas.js";
import type { TrustedRequestContext } from "../security/trusted-context.js";

export interface E3CommandResult {
  readonly statusCode: 200 | 201;
  readonly body: Record<string, unknown>;
}

export interface E3CrmLeadListRow extends Record<string, unknown> {
  readonly id: string;
  readonly version: number;
}

export interface E3CrmOpportunityListRow extends Record<string, unknown> {
  readonly id: string;
  readonly version: number;
}

export interface E3CommandParams<T> {
  readonly ctx: TrustedRequestContext;
  readonly commandId: string;
  readonly idempotencyKey: string;
  readonly requestHash: string;
  readonly expectedVersion?: number;
  readonly payload: T;
  readonly nowUtcIso: string;
  readonly meta: ResponseMeta;
}

export interface MizanE3PersistencePort {
  // M07 Quotations, Price Tiers & CRM
  listQuotations(params: { readonly ctx: TrustedRequestContext }): Promise<readonly Record<string, unknown>[]>;
  createQuotation(params: E3CommandParams<CreateQuotationPayload>): Promise<E3CommandResult>;
  createQuotationRevision(
    params: E3CommandParams<CreateQuotationRevisionPayload> & { readonly quotationId: string }
  ): Promise<E3CommandResult>;
  transitionQuotation(
    params: E3CommandParams<TransitionQuotationPayload> & { readonly quotationId: string }
  ): Promise<E3CommandResult>;
  convertQuotationToOrder(
    params: Omit<E3CommandParams<Record<string, never>>, "payload"> & { readonly quotationId: string; readonly orderDate: string }
  ): Promise<E3CommandResult>;

  listPriceTiers(params: { readonly ctx: TrustedRequestContext; readonly itemId?: string | undefined }): Promise<readonly Record<string, unknown>[]>;
  createPriceTier(params: E3CommandParams<CreatePriceTierPayload>): Promise<E3CommandResult>;
  resolvePriceTier(params: {
    readonly ctx: TrustedRequestContext;
    readonly itemId: string;
    readonly currencyCode: string;
    readonly qtyScaled: string;
    readonly tierCode?: string | undefined;
  }): Promise<Record<string, unknown> | null>;

  listCrmLeads(params: { readonly ctx: TrustedRequestContext }): Promise<readonly E3CrmLeadListRow[]>;
  createCrmLead(params: E3CommandParams<CreateCrmLeadPayload>): Promise<E3CommandResult>;
  updateCrmLead(params: E3CommandParams<UpdateCrmLeadPayload> & { readonly leadId: string; readonly expectedVersion: number }): Promise<E3CommandResult>;
  convertCrmLead(params: E3CommandParams<ConvertCrmLeadPayload> & { readonly leadId: string; readonly expectedVersion: number }): Promise<E3CommandResult>;
  listCrmOpportunities(params: { readonly ctx: TrustedRequestContext }): Promise<readonly E3CrmOpportunityListRow[]>;
  createCrmOpportunity(params: E3CommandParams<CreateCrmOpportunityPayload>): Promise<E3CommandResult>;
  updateCrmOpportunity(params: E3CommandParams<UpdateCrmOpportunityPayload> & { readonly opportunityId: string; readonly expectedVersion: number }): Promise<E3CommandResult>;
  closeCrmOpportunity(params: E3CommandParams<CloseCrmOpportunityPayload> & { readonly opportunityId: string; readonly expectedVersion: number }): Promise<E3CommandResult>;

  // M08 Sales Orders
  listSalesOrders(params: { readonly ctx: TrustedRequestContext }): Promise<readonly Record<string, unknown>[]>;
  createSalesOrder(params: E3CommandParams<CreateSalesOrderPayload>): Promise<E3CommandResult>;
  transitionSalesOrder(
    params: E3CommandParams<TransitionSalesOrderPayload> & { readonly salesOrderId: string }
  ): Promise<E3CommandResult>;

  // M09 POS Sessions & Retail Checkout
  listPosSessions(params: { readonly ctx: TrustedRequestContext }): Promise<readonly Record<string, unknown>[]>;
  openPosSession(params: E3CommandParams<OpenPosSessionPayload>): Promise<E3CommandResult>;
  closePosSession(
    params: E3CommandParams<ClosePosSessionPayload> & { readonly posSessionId: string }
  ): Promise<E3CommandResult>;
  listPosOrders(params: { readonly ctx: TrustedRequestContext; readonly posSessionId?: string | undefined }): Promise<readonly Record<string, unknown>[]>;
  checkoutPosOrder(params: E3CommandParams<PosCheckoutPayload>): Promise<E3CommandResult>;

  // M11 Sales Delivery
  createSalesDelivery(params: E3CommandParams<CreateSalesDeliveryPayload>): Promise<E3CommandResult>;

  // M13 Recurring Templates & Installments
  listRecurringTemplates(params: { readonly ctx: TrustedRequestContext }): Promise<readonly Record<string, unknown>[]>;
  createRecurringTemplate(params: E3CommandParams<CreateRecurringTemplatePayload>): Promise<E3CommandResult>;
  claimDueRecurringTemplateRuns(params: {
    readonly ctx: TrustedRequestContext;
    readonly payload: RunRecurringTemplatesPayload;
    readonly allowedDocumentKinds: readonly ("sales_invoice" | "supplier_invoice")[];
  }): Promise<readonly Record<string, unknown>[]>;
  completeRecurringTemplateRun(params: {
    readonly ctx: TrustedRequestContext;
    readonly runId: string;
    readonly documentTable: "sales_invoices" | "supplier_invoices";
    readonly documentId: string;
    readonly generatedAmountMinor: string;
    readonly meta: ResponseMeta;
  }): Promise<void>;
  failRecurringTemplateRun(params: {
    readonly ctx: TrustedRequestContext;
    readonly runId: string;
    readonly errorCode: string;
    readonly meta: ResponseMeta;
  }): Promise<void>;
  listInstallmentSchedules(params: {
    readonly ctx: TrustedRequestContext;
    readonly sourceTable?: string | undefined;
    readonly sourceId?: string | undefined;
  }): Promise<readonly Record<string, unknown>[]>;
  getInstallmentScheduleSource(params: {
    readonly ctx: TrustedRequestContext;
    readonly scheduleId: string;
  }): Promise<{ readonly id: string; readonly source_table: string; readonly source_id: string } | null>;
  createInstallmentSchedule(params: E3CommandParams<CreateInstallmentSchedulePayload>): Promise<E3CommandResult>;
  recordInstallmentPayment(
    params: E3CommandParams<RecordInstallmentPaymentPayload> & { readonly scheduleId: string }
  ): Promise<E3CommandResult>;
  attachInstallmentM28Document(params: {
    readonly ctx: TrustedRequestContext;
    readonly linkId: string;
    readonly documentTable: "cash_receipts" | "supplier_payments";
    readonly documentId: string;
    readonly awaitingApproval: boolean;
  }): Promise<void>;
  failInstallmentM28Link(params: {
    readonly ctx: TrustedRequestContext;
    readonly linkId: string;
    readonly errorCode: string;
  }): Promise<void>;
  finalizeInstallmentM28Idempotency(params: {
    readonly ctx: TrustedRequestContext;
    readonly linkId: string;
    readonly idempotencyKey: string;
    readonly requestHash: string;
    readonly responseBody: Record<string, unknown>;
  }): Promise<void>;

  // M14 Purchase Orders
  listPurchaseOrders(params: { readonly ctx: TrustedRequestContext }): Promise<readonly Record<string, unknown>[]>;
  createPurchaseOrder(params: E3CommandParams<CreatePurchaseOrderPayload>): Promise<E3CommandResult>;
  transitionPurchaseOrder(
    params: E3CommandParams<TransitionPurchaseOrderPayload> & { readonly purchaseOrderId: string }
  ): Promise<E3CommandResult>;

  // M56 Encrypted Backup Jobs & Non-Destructive Restore Verification
  listBackupJobs(params: { readonly ctx: TrustedRequestContext }): Promise<readonly Record<string, unknown>[]>;
  getBackupJob(params: { readonly ctx: TrustedRequestContext; readonly jobId: string }): Promise<Record<string, unknown> | null>;
  createBackupJob(params: E3CommandParams<CreateBackupJobPayload>): Promise<E3CommandResult>;
  verifyBackupRestore(
    params: E3CommandParams<VerifyBackupRestorePayload> & { readonly jobId: string }
  ): Promise<E3CommandResult>;
}
