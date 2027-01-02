import {
  assertOnlineForFinancialOperation,
  computeCanonicalRequestHashV1,
  generateIdempotencyKey,
} from "../domain/onlineOnlyGuard";
import {
  validatePureFinancialDebitNotePayload,
  type PureFinancialDebitNoteInput,
} from "../domain/monetary";
import {
  validateApiOrigin,
  UntrustedOriginError,
  isLoopbackHost,
  isLoopbackOrigin,
  type OriginValidationOptions,
  type OriginValidationResult,
} from "../security/originGuard";

export {
  validateApiOrigin,
  UntrustedOriginError,
  isLoopbackHost,
  isLoopbackOrigin,
  type OriginValidationOptions,
  type OriginValidationResult,
};

export interface ApiClientConfig {
  readonly baseUrl: string;
  readonly bearerToken?: string;
  readonly getBearerToken?: (forceRefresh?: boolean) => Promise<string | null>;
  readonly isOnline?: () => boolean;
  readonly fetchImpl?: typeof fetch;
  readonly allowedOrigins?: readonly string[];
  readonly windowOrigin?: string;
}

export class BackendNotConfiguredError extends Error {
  readonly code = "BACKEND_NOT_CONFIGURED";
  constructor() {
    super("VITE_MIZAN_API_BASE_URL is not configured. Fail-closed: no fabricated financial data.");
    this.name = "BackendNotConfiguredError";
  }
}

export interface ApiHttpResult<T> {
  readonly ok: boolean;
  readonly status: number;
  readonly data?: T;
  readonly errorCode?: string;
  readonly errorMessage?: string;
  readonly conflictReason?: string;
}

export type M49AttachmentTargetTable =
  | "sales_invoices" | "supplier_invoices" | "sales_orders" | "purchase_orders"
  | "expenses" | "work_orders" | "projects";

export interface M47SiteRecord {
  readonly id: string;
  readonly code: string;
  readonly display_name: string;
  readonly parent_site_id: string | null;
  readonly is_main: boolean;
  readonly is_active: boolean;
  readonly version: number;
  readonly created_at_utc: string;
  readonly updated_at_utc: string;
}

export interface M49AttachmentRecord {
  readonly id: string;
  readonly target_table: M49AttachmentTargetTable;
  readonly target_id: string;
  readonly file_name: string;
  readonly mime_type: string;
  readonly size_bytes: string;
  readonly sha256_hex: string;
  readonly status: "active" | "archived" | "purge_pending" | "purged";
  readonly purge_stage?: "requested" | "deleting" | null;
  readonly version: number;
  readonly uploaded_at_utc: string;
  readonly archived_at_utc: string | null;
  readonly purge_after_utc: string | null;
  readonly purged_at_utc: string | null;
}

export interface M49StorageUsage {
  readonly used_storage_bytes: string;
  readonly max_storage_bytes: string;
}

export interface TrialBalanceRow {
  readonly account_id: string;
  readonly account_code: string;
  readonly account_name: string;
  readonly normal_side: string;
  readonly total_debit_minor: string;
  readonly total_credit_minor: string;
  readonly net_minor: string;
  readonly account_class?: string;
  readonly currency_code?: string;
}

export interface RawTrialBalanceRow {
  readonly account_id: string;
  readonly account_code: string;
  readonly account_name: string;
  readonly account_class?: string;
  readonly currency_code?: string;
  readonly normal_side?: string;
  readonly debit_minor?: string;
  readonly credit_minor?: string;
  readonly net_base_minor?: string;
  readonly total_debit_minor?: string;
  readonly total_credit_minor?: string;
  readonly net_minor?: string;
}

function deriveNormalSideFromAccountClass(accountClass?: string): string {
  switch (accountClass) {
    case "asset":
    case "expense":
    case "fx_position":
      return "debit";
    case "liability":
    case "equity":
    case "revenue":
      return "credit";
    default:
      return "";
  }
}

export function normalizeTrialBalanceRow(raw: RawTrialBalanceRow): TrialBalanceRow {
  const totalDebit = raw.total_debit_minor ?? raw.debit_minor;
  const totalCredit = raw.total_credit_minor ?? raw.credit_minor;
  const net = raw.net_minor ?? raw.net_base_minor;
  if (
    typeof totalDebit !== "string" ||
    typeof totalCredit !== "string" ||
    typeof net !== "string"
  ) {
    throw new Error(
      `INVALID_TRIAL_BALANCE_ROW: missing minor amount fields for account ${raw.account_code ?? raw.account_id}`
    );
  }
  const normalSide =
    typeof raw.normal_side === "string" && raw.normal_side.length > 0
      ? raw.normal_side
      : deriveNormalSideFromAccountClass(raw.account_class);
  return {
    account_id: raw.account_id,
    account_code: raw.account_code,
    account_name: raw.account_name,
    normal_side: normalSide,
    total_debit_minor: totalDebit,
    total_credit_minor: totalCredit,
    net_minor: net,
    ...(raw.account_class !== undefined ? { account_class: raw.account_class } : {}),
    ...(raw.currency_code !== undefined ? { currency_code: raw.currency_code } : {}),
  };
}

export interface SubledgerReconciliationRow {
  readonly subledger_code: "AR" | "AP" | "INVENTORY" | "CASH" | "FIXED_ASSETS";
  readonly control_account_mapped: boolean;
  readonly subledger_minor: string;
  readonly gl_minor: string;
  readonly variance_minor: string;
  readonly reconciled: boolean;
  readonly fail_closed_reason: string | null;
}

export interface SubledgerReconciliationReport {
  readonly accounting_entity_id: string;
  readonly generated_at_utc: string;
  readonly overall_status: "RECONCILED" | "UNRECONCILED_FAIL_CLOSED";
  readonly rows: readonly SubledgerReconciliationRow[];
}

export interface RbacCatalogPermissionItem {
  readonly key: string;
  readonly resource: string;
  readonly moduleCode: string;
  readonly category: "core" | "media_identity";
}

export interface RbacCatalogResponse {
  readonly canonical_count: number;
  readonly actor_role: string;
  readonly actor_permissions: readonly string[];
  readonly catalog: readonly RbacCatalogPermissionItem[];
}

export interface AuditEventRecord {
  readonly id: string;
  readonly action_type: string;
  readonly target_table: string;
  readonly target_id: string;
  readonly actor_user_id: string;
  readonly created_at: string;
  readonly actor_name?: string;
  readonly actor_role?: string;
  readonly document_number?: string;
  readonly summary?: string;
  readonly request_id?: string;
  readonly site_id?: string;
}

export interface AuditEventFilters {
  readonly action?: string;
  readonly entity_table?: string;
  readonly actor?: string;
  readonly date_from?: string;
  readonly date_to?: string;
}

export interface RawAuditEventRecord {
  readonly id?: unknown;
  readonly action_type?: unknown;
  readonly action?: unknown;
  readonly target_table?: unknown;
  readonly entity_table?: unknown;
  readonly target_id?: unknown;
  readonly entity_id?: unknown;
  readonly actor_user_id?: unknown;
  readonly created_at?: unknown;
  readonly created_at_utc?: unknown;
  readonly actor_name?: unknown;
  readonly actor_role?: unknown;
  readonly document_number?: unknown;
  readonly summary?: unknown;
  readonly request_id?: unknown;
  readonly site_id?: unknown;
}

function requireNonEmptyAuditField(value: unknown, fieldName: string, eventIdHint: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`INVALID_AUDIT_EVENT_RECORD: missing or invalid '${fieldName}' for event ${eventIdHint}`);
  }
  return value.trim();
}

export function normalizeAuditEventRecord(raw: RawAuditEventRecord): AuditEventRecord {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("INVALID_AUDIT_EVENT_RECORD: audit event row must be an object");
  }
  const idHint = typeof raw.id === "string" && raw.id.trim().length > 0 ? raw.id.trim() : "<unknown>";
  const details: Record<string, string> = {};
  for (const key of ["actor_name", "actor_role", "document_number", "summary", "request_id", "site_id"] as const) {
    const value = raw[key];
    if (typeof value === "string" && value.trim().length > 0) details[key] = value;
  }
  return {
    ...details,
    id: requireNonEmptyAuditField(raw.id, "id", idHint),
    action_type: requireNonEmptyAuditField(raw.action_type ?? raw.action, "action_type/action", idHint),
    target_table: requireNonEmptyAuditField(raw.target_table ?? raw.entity_table, "target_table/entity_table", idHint),
    target_id: requireNonEmptyAuditField(raw.target_id ?? raw.entity_id, "target_id/entity_id", idHint),
    actor_user_id: requireNonEmptyAuditField(raw.actor_user_id, "actor_user_id", idHint),
    created_at: requireNonEmptyAuditField(raw.created_at ?? raw.created_at_utc, "created_at/created_at_utc", idHint),
  };
}

// =============================================================================
// P1 V1.0 O2C Authoritative Contracts (1:1 with backend-core/src/contracts/o2c-schemas.ts)
// =============================================================================

export interface EntityContextData {
  readonly accounting_entity_id: string;
  readonly accounting_entity_name: string;
  readonly workspace_id: string;
  readonly legal_entity_id: string | null;
  readonly legal_entity_name: string | null;
  readonly country_code: string | null;
  readonly base_currency: {
    readonly code: string;
    readonly name: string;
    readonly minor_unit_scale: number;
  } | null;
  readonly currencies: readonly {
    readonly code: string;
    readonly name: string;
    readonly minor_unit_scale: number;
    readonly is_base: boolean;
  }[];
  readonly sites: readonly {
    readonly id: string;
    readonly code: string;
    readonly name: string;
    readonly is_active: boolean;
  }[];
  readonly fiscal_periods: readonly {
    readonly id: string;
    readonly period_code: string;
    readonly start_date: string;
    readonly end_date: string;
    readonly status: "open" | "closing" | "closed" | "locked";
  }[];
  readonly tax_rates: readonly {
    readonly id: string;
    readonly code: string;
    readonly name: string;
    readonly rate_bps: number;
    readonly country_code: string | null;
    readonly is_zatca_applicable: boolean;
    readonly is_input_recoverable?: boolean;
    readonly is_active: boolean;
  }[];
  readonly ledger_accounts: readonly {
    readonly id: string;
    readonly code: string;
    readonly name: string;
    readonly account_class: "asset" | "liability" | "equity" | "revenue" | "expense" | "fx_position";
    readonly currency_code: string;
    readonly is_postable: boolean;
  }[];
  readonly cash_accounts: readonly {
    readonly id: string;
    readonly code: string;
    readonly name: string;
    readonly ledger_account_id: string;
    readonly currency_code: string;
    readonly is_active: boolean;
  }[];
  readonly bank_accounts: readonly {
    readonly id: string;
    readonly code: string;
    readonly name: string;
    readonly bank_name: string;
    readonly ledger_account_id: string;
    readonly currency_code: string;
    readonly is_active: boolean;
  }[];
  readonly uoms: readonly {
    readonly id: string;
    readonly code: string;
    readonly name: string;
    readonly unit_scale: number;
  }[];
  readonly posting_maps: Readonly<Record<string, string>>;
  readonly actor: {
    readonly user_id: string;
    readonly username: string;
    readonly display_name: string;
    readonly role_code: "owner" | "admin" | "accountant" | "operator" | "viewer";
    readonly permissions: readonly string[];
  };
}

export interface E3CrmLead {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly lead_code: string;
  readonly contact_name: string;
  readonly organization_name: string | null;
  readonly stage: string;
  readonly owner_user_id: string;
  readonly created_at_utc: string;
  readonly version: number;
}

export interface E3CrmOpportunity {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly lead_id: string | null;
  readonly party_link_id: string | null;
  readonly title: string;
  readonly currency_code: string;
  readonly expected_value_minor: string;
  readonly probability_bps: number;
  readonly stage: string;
  readonly owner_user_id: string;
  readonly created_at_utc: string;
  readonly version: number;
}

export interface E3CrmLeadListResponse {
  readonly items: readonly E3CrmLead[];
}

export interface E3CrmOpportunityListResponse {
  readonly items: readonly E3CrmOpportunity[];
}

export interface M44BookingResource {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly resource_code: string;
  readonly name: string;
  readonly currency_code: string;
  readonly slot_rate_minor: string;
  readonly slot_minutes: number;
  readonly tax_rate_id: string | null;
  readonly tax_category: "exempt" | "zero_rated" | "out_of_scope" | null;
  readonly is_active: boolean;
  readonly version: number;
}
export interface M44Booking {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly booking_resource_id: string;
  readonly party_link_id: string | null;
  readonly starts_at_utc: string;
  readonly ends_at_utc: string;
  readonly status: "tentative" | "confirmed" | "checked_in" | "completed" | "cancelled";
  readonly version: number;
  readonly price_rate_minor: string | null;
  readonly price_currency_code: string | null;
  readonly price_slot_minutes: number | null;
  readonly billable_slots: string | null;
  readonly subtotal_minor: string | null;
  readonly tax_rate_id_snapshot: string | null;
  readonly tax_category_snapshot: string | null;
  readonly tax_rate_bps_snapshot: number | null;
  readonly tax_amount_minor: string | null;
  readonly total_minor: string | null;
  readonly sales_invoice_id: string | null;
  readonly created_at_utc: string;
  readonly updated_at_utc: string;
}
export interface M44BookingResourceListResponse { readonly items: readonly M44BookingResource[]; }
export interface M44BookingListResponse { readonly items: readonly M44Booking[]; }

export interface E3PriceTier {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly item_id: string;
  readonly tier_code: string;
  readonly currency_code: string;
  readonly min_qty_scaled: string;
  readonly unit_price_minor: string;
}

export interface E3PriceTierListResponse {
  readonly items: readonly E3PriceTier[];
}

export type E3PriceTierMutationResponse = E3PriceTier;

export interface E3PriceTierResolveResponse {
  readonly tier: E3PriceTier | null;
}


export interface E3RecurringTemplate {
  readonly id: string; readonly accounting_entity_id: string; readonly template_code: string;
  readonly document_kind: "sales_invoice" | "supplier_invoice";
  readonly cadence: "weekly" | "monthly" | "quarterly" | "annual";
  readonly next_run_date: string; readonly currency_code: string; readonly amount_minor: string;
  readonly document_payload: Record<string, unknown>;
  readonly is_active: boolean; readonly created_by_user_id: string; readonly created_at_utc: string;
}

export interface E3BackupJob {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly status?: string;
  readonly sha256_hex?: string | null;
  readonly checksum_sha256?: string | null;
  readonly encryption_alg?: string;
  readonly row_counts_json?: Record<string, number> | null;
  readonly ledger_fingerprint_json?: Record<string, unknown> | null;
  readonly verification_status?: string | null;
  readonly verified_at_utc?: string | null;
  readonly verification_error_code?: string | null;
  readonly created_at_utc?: string;
}
export interface E3InstallmentSchedule {
  readonly id: string; readonly accounting_entity_id: string;
  readonly source_table: "sales_invoices" | "supplier_invoices";
  readonly source_id: string; readonly installment_no: number; readonly due_date: string;
  readonly currency_code: string; readonly amount_due_minor: string; readonly amount_paid_minor: string;
  readonly status: "pending" | "partial" | "paid";
}

export interface O2cCustomer {
  readonly id: string;
  readonly party_identity_id: string;
  readonly accounting_entity_id: string;
  readonly code: string | null;
  readonly display_name: string;
  readonly party_role: "customer" | "supplier" | "both";
  readonly tax_number: string | null;
  readonly phone: string | null;
  readonly email: string | null;
  readonly credit_limit_minor: string;
  readonly payment_terms_days: number;
  readonly ar_account_id: string | null;
  readonly notes: string | null;
  readonly is_active: boolean;
  readonly version: number;
  readonly created_at_utc: string;
  readonly updated_at_utc: string;
}

export interface O2cUom {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly unit_scale: number;
}

export interface O2cItem {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly sku: string;
  readonly name: string;
  readonly item_type: "stock" | "service";
  readonly uom_id: string;
  readonly uom_code?: string;
  readonly unit_scale?: number;
  readonly valuation_method: "fifo" | "wavg";
  readonly default_unit_price_minor: string;
  readonly inventory_account_id: string | null;
  readonly cogs_account_id: string | null;
  readonly revenue_account_id: string | null;
  readonly is_active: boolean;
  readonly has_stock_movements?: boolean;
  readonly version: number;
  readonly created_at_utc: string;
  readonly updated_at_utc: string;
}

export interface O2cWarehouse {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly site_id: string | null;
  readonly code: string;
  readonly name: string;
  readonly status: "draft" | "active" | "suspended" | "closed";
  readonly allow_negative_stock: boolean;
  readonly version: number;
  readonly created_at_utc: string;
  readonly updated_at_utc: string;
}

export interface O2cSalesInvoiceLine {
  readonly id: string;
  readonly line_no: number;
  readonly item_id: string | null;
  readonly warehouse_id: string | null;
  readonly description: string;
  readonly quantity_scaled: string;
  readonly unit_scale: number;
  readonly unit_price_minor: string;
  readonly line_gross_minor: string;
  readonly tax_rate_id?: string | null;
  readonly tax_category_snapshot?: "standard" | "zero_rated" | "exempt" | "out_of_scope" | null;
  readonly tax_rate_bps: number;
  readonly tax_amount_minor: string;
  readonly unit_cost_minor?: string;
  readonly line_cost_minor?: string;
  readonly returned_qty_scaled?: string;
  readonly remaining_returnable_qty_scaled?: string;
}

export interface O2cSalesInvoice {
  readonly id: string;
  readonly document_number: string;
  readonly status: "draft" | "posted" | "reversed";
  readonly is_validated: boolean;
  readonly validated_at_utc: string | null;
  readonly party_id: string;
  readonly customer_name?: string | null;
  readonly fiscal_period_id: string;
  readonly site_id: string | null;
  readonly issue_date: string;
  readonly due_date: string;
  readonly currency_code: string;
  readonly exchange_rate: string;
  readonly subtotal_minor: string;
  readonly tax_total_minor: string;
  readonly grand_total_minor: string;
  readonly base_amount_minor: string | null;
  readonly returned_total_minor: string;
  readonly allocated_total_minor: string;
  readonly outstanding_minor: string;
  readonly journal_entry_id: string | null;
  readonly version: number;
  readonly notes: string | null;
  readonly total_cost_minor?: string;
  readonly gross_margin_minor?: string;
  readonly lines?: readonly O2cSalesInvoiceLine[];
  readonly created_at_utc: string;
}

export interface O2cSalesReturn {
  readonly id: string;
  readonly document_number: string;
  readonly status: "draft" | "posted" | "reversed";
  readonly sales_invoice_id: string;
  readonly party_id: string;
  readonly fiscal_period_id: string;
  readonly return_date: string;
  readonly currency_code: string;
  readonly exchange_rate: string;
  readonly subtotal_minor: string;
  readonly tax_total_minor: string;
  readonly total_minor: string;
  readonly base_amount_minor: string | null;
  readonly total_cost_minor?: string;
  readonly reason: string;
  readonly journal_entry_id: string | null;
  readonly version: number;
  readonly created_at_utc: string;
}

export interface O2cCashReceipt {
  readonly id: string;
  readonly draft_id: string | null;
  readonly document_number: string;
  readonly status: "draft" | "posted" | "cancelled";
  readonly party_id: string | null;
  readonly fiscal_period_id: string | null;
  readonly receipt_date: string;
  readonly currency_code: string;
  readonly exchange_rate: string;
  readonly amount_minor: string;
  readonly base_amount_minor: string | null;
  readonly allocated_minor: string;
  readonly unallocated_minor: string;
  readonly cash_account_id: string | null;
  readonly bank_account_id: string | null;
  readonly reference: string | null;
  readonly notes: string | null;
  readonly journal_entry_id: string | null;
  readonly version: number;
  readonly created_at_utc: string;
}

export interface O2cAllocation {
  readonly id: string;
  readonly sales_invoice_id: string;
  readonly sales_invoice_number?: string;
  readonly cash_receipt_id: string;
  readonly cash_receipt_number?: string;
  readonly allocated_minor: string;
  readonly base_allocated_minor: string;
  readonly created_by_user_id: string;
  readonly created_at_utc: string;
}

// =============================================================================
// Batch 2 V1.0 P2P & Inventory Authoritative Contracts
// =============================================================================

export interface P2pRemittanceChangeRequest {
  readonly id: string;
  readonly status: "pending" | "approved" | "rejected" | "cancelled";
  readonly proposed_bank_name: string;
  readonly proposed_account_masked: string;
  readonly proposed_iban_protected: string | null;
  readonly proposed_beneficiary_name: string;
  readonly reason: string;
  readonly requested_by_user_id: string;
  readonly requested_by_name: string;
  readonly requested_at_utc: string;
  readonly reviewed_by_user_id: string | null;
  readonly reviewed_by_name: string | null;
  readonly reviewed_at_utc: string | null;
  readonly review_note: string | null;
}

export interface P2pSupplierStatementEntry {
  readonly doc_type: string;
  readonly doc_id: string;
  readonly document_number: string;
  readonly doc_date: string;
  readonly currency_code: string;
  readonly debit_minor: string;
  readonly credit_minor: string;
  readonly running_payable_minor: string;
  readonly reference: string | null;
}

export interface P2pSupplierStatement {
  readonly supplier_id: string;
  readonly supplier_code: string;
  readonly supplier_name: string;
  readonly supplier_status: string;
  readonly currency_code: string;
  readonly closing_payable_minor: string;
  readonly entries: readonly P2pSupplierStatementEntry[];
}

export interface P2pPayableAllocationSuggestion {
  readonly supplier_invoice_id: string;
  readonly document_number: string;
  readonly due_date: string;
  readonly outstanding_minor: string;
  readonly suggested_allocated_minor: string;
}

export interface P2pPayableAllocationPreview {
  readonly party_link_id: string;
  readonly currency_code: string;
  readonly strategy: string;
  readonly requested_amount_minor: string;
  readonly total_suggested_minor: string;
  readonly unallocated_remainder_minor: string;
  readonly allocations: readonly P2pPayableAllocationSuggestion[];
}

export interface P2pSupplier {
  readonly id: string;
  readonly workspace_party_id: string;
  readonly accounting_entity_id: string;
  readonly code: string;
  readonly display_name: string;
  readonly party_kind: "customer" | "supplier" | "both";
  readonly supplier_status: "active" | "suspended" | "on_hold" | "closed";
  readonly is_active: boolean;
  readonly tax_number: string | null;
  readonly phone: string | null;
  readonly email: string | null;
  readonly address_text: string | null;
  readonly currency_code: string;
  readonly payment_terms_days: number;
  readonly ap_account_id: string | null;
  readonly control_account_id: string;
  readonly remittance_bank_name?: string | null;
  readonly remittance_account_masked?: string | null;
  readonly remittance_iban_masked?: string | null;
  readonly remittance_beneficiary_name?: string | null;
  readonly remittance_change_requests?: readonly P2pRemittanceChangeRequest[];
  readonly duplicate_tax_review_flag: boolean;
  readonly duplicate_tax_review_note: string | null;
  readonly open_payable_minor: string;
  readonly open_invoice_count: number;
  readonly notes: string | null;
  readonly version: number;
  readonly created_at_utc: string;
  readonly updated_at_utc: string;
}

export interface P2pMatchingTolerances {
  readonly accounting_entity_id: string;
  readonly configured: boolean;
  readonly qty_tolerance_bps: number | null;
  readonly price_tolerance_bps: number | null;
  readonly tax_tolerance_minor: string | null;
  readonly require_maker_checker_above_minor: string | null;
  readonly block_payment_on_hold: boolean;
  readonly allow_unallocated_supplier_advance: boolean;
  readonly updated_at_utc: string | null;
}

export interface P2pGoodsReceiptLine {
  readonly id: string;
  readonly purchase_order_line_id?: string;
  readonly line_no: number;
  readonly item_id: string;
  readonly sku?: string;
  readonly item_name?: string;
  readonly uom_id: string;
  readonly unit_scale: number;
  readonly received_qty_scaled: string;
  readonly accepted_qty_scaled: string;
  readonly rejected_qty_scaled: string;
  readonly invoiced_qty_scaled?: string;
  readonly returned_qty_scaled?: string;
  readonly unit_cost_minor: string;
  readonly rejection_reason?: string | null;
}

export interface P2pGoodsReceipt {
  readonly id: string;
  readonly document_number: string;
  readonly party_link_id: string;
  readonly supplier_name?: string;
  readonly warehouse_id: string;
  readonly warehouse_code?: string;
  readonly fiscal_period_id: string;
  readonly receipt_date: string;
  readonly currency_code: string;
  readonly status: "draft" | "posted" | "reversed";
  readonly workflow_status: string;
  readonly external_po_reference: string | null;
  readonly total_accepted_base_minor?: string;
  readonly reversal_of_id?: string | null;
  readonly journal_entry_id?: string | null;
  readonly version: number;
  readonly lines?: readonly P2pGoodsReceiptLine[];
  readonly created_at_utc: string;
}

export interface P2pSupplierInvoice {
  readonly id: string;
  readonly document_number: string;
  readonly party_link_id: string;
  readonly supplier_name?: string;
  readonly fiscal_period_id: string;
  readonly supplier_reference: string | null;
  readonly issue_date: string;
  readonly due_date: string;
  readonly currency_code: string;
  readonly subtotal_minor: string;
  readonly tax_total_minor: string;
  readonly grand_total_minor: string;
  readonly outstanding_minor: string;
  readonly status: "draft" | "posted" | "reversed";
  readonly workflow_status: string;
  readonly match_status: string;
  readonly match_exceptions: readonly Record<string, unknown>[];
  readonly journal_entry_id: string | null;
  readonly version: number;
  readonly created_at_utc: string;
}

export interface P2pPurchaseReturn {
  readonly id: string;
  readonly document_number: string;
  readonly party_link_id: string;
  readonly supplier_name?: string;
  readonly goods_receipt_id: string | null;
  readonly supplier_invoice_id: string | null;
  readonly return_date: string;
  readonly currency_code: string;
  readonly total_minor: string;
  readonly status: "draft" | "posted" | "reversed";
  readonly workflow_status: string;
  readonly goods_condition: string;
  readonly reason: string;
  readonly version: number;
  readonly created_at_utc: string;
}

export interface P2pSupplierDebitNote {
  readonly id: string;
  readonly document_number: string;
  readonly party_link_id: string;
  readonly supplier_invoice_id: string | null;
  readonly purchase_return_id: string | null;
  readonly debit_note_kind: string;
  readonly issue_date: string;
  readonly currency_code: string;
  readonly amount_minor: string;
  readonly status: string;
  readonly reason: string;
  readonly created_at_utc: string;
}

export interface P2pSupplierPayment {
  readonly id: string;
  readonly document_number: string;
  readonly party_link_id: string;
  readonly supplier_name?: string;
  readonly payment_date: string;
  readonly currency_code: string;
  readonly amount_minor: string;
  readonly allocated_minor: string;
  readonly unallocated_minor: string;
  readonly payment_method: string;
  readonly status: "draft" | "posted" | "reversed";
  readonly workflow_status: string;
  readonly external_reference: string | null;
  readonly version: number;
  readonly created_at_utc: string;
}

export interface P2pPayablesAgingReport {
  readonly accounting_entity_id: string;
  readonly as_of_date: string;
  readonly total_open_payable_minor: string;
  readonly buckets: {
    readonly current: string;
    readonly days_1_30: string;
    readonly days_31_60: string;
    readonly days_61_90: string;
    readonly days_90_plus: string;
  };
  readonly items: readonly {
    readonly supplier_invoice_id: string;
    readonly document_number: string;
    readonly supplier_reference: string | null;
    readonly supplier_name: string;
    readonly due_date: string;
    readonly currency_code: string;
    readonly days_past_due: number;
    readonly aging_bucket: string;
    readonly outstanding_minor: string;
  }[];
}

export interface P2pStockTransferLine {
  readonly id: string;
  readonly line_no: number;
  readonly item_id: string;
  readonly sku?: string;
  readonly item_name?: string;
  readonly requested_qty_scaled: string;
  readonly dispatched_qty_scaled: string;
  readonly received_qty_scaled: string;
}

export interface P2pStockTransfer {
  readonly id: string;
  readonly document_number: string;
  readonly from_warehouse_id: string;
  readonly from_warehouse_code?: string;
  readonly to_warehouse_id: string;
  readonly to_warehouse_code?: string;
  readonly transfer_date: string;
  readonly status: string;
  readonly workflow_status: string;
  readonly in_transit_location_code: string | null;
  readonly version: number;
  readonly lines?: readonly P2pStockTransferLine[];
  readonly created_at_utc: string;
}

export interface P2pStockCountLine {
  readonly id: string;
  readonly item_id: string;
  readonly sku?: string;
  readonly item_name?: string;
  readonly expected_qty_scaled: string;
  readonly counted_qty_scaled: string;
  readonly first_counted_qty_scaled: string | null;
  readonly second_counted_qty_scaled: string | null;
  readonly recount_count: number;
  readonly variance_qty_scaled: string;
  readonly unit_scale: number;
  readonly reason: string | null;
  readonly unit_cost_minor?: string;
  readonly variance_value_minor?: string;
}

export interface P2pStockCount {
  readonly id: string;
  readonly document_number: string;
  readonly warehouse_id: string;
  readonly warehouse_code?: string;
  readonly fiscal_period_id: string;
  readonly count_date: string;
  readonly status: string;
  readonly workflow_status: string;
  readonly snapshot_taken_at_utc: string;
  readonly snapshot_stale?: boolean;
  readonly version: number;
  readonly lines?: readonly P2pStockCountLine[];
  readonly created_at_utc: string;
}

export interface P2pStockCardReport {
  readonly accounting_entity_id: string;
  readonly balances: readonly {
    readonly warehouse_id: string;
    readonly warehouse_code: string;
    readonly warehouse_name: string;
    readonly item_id: string;
    readonly sku: string;
    readonly item_name: string;
    readonly valuation_method: string;
    readonly uom_code: string;
    readonly unit_scale: number;
    readonly on_hand_qty_scaled: string;
    readonly reserved_qty_scaled: string;
    readonly available_qty_scaled: string;
  }[];
  readonly movements: readonly Record<string, unknown>[];
}

export interface P2pInventoryValuationReport {
  readonly accounting_entity_id: string;
  readonly cost_visible: boolean;
  readonly total_valuation_minor?: string;
  readonly reconciliation: {
    readonly subledger_minor: string | null;
    readonly gl_minor: string | null;
    readonly variance_minor: string;
    readonly reconciled: boolean;
  } | null;
  readonly layers: readonly {
    readonly id: string;
    readonly warehouse_code: string;
    readonly sku: string;
    readonly item_name: string;
    readonly valuation_method: string;
    readonly received_at_utc: string;
    readonly remaining_qty_scaled: string;
    readonly unit_cost_minor?: string;
    readonly layer_value_minor?: string;
  }[];
}

// =============================================================================
// Batch 3 Final V1.0 Authoritative Contracts (Treasury, Expenses, Assets, FX, Close, Reports)
// =============================================================================

export interface Batch3CashAccount {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly ledger_account_id: string;
  readonly ledger_account_code?: string;
  readonly ledger_account_name?: string;
  readonly currency_code: string;
  readonly site_id: string | null;
  readonly opening_balance_minor: string;
  readonly current_balance_minor?: string;
  readonly is_active: boolean;
  readonly version: string;
}

export interface Batch3BankAccount {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly bank_name: string;
  readonly iban_masked: string | null;
  readonly ledger_account_id: string;
  readonly ledger_account_code?: string;
  readonly ledger_account_name?: string;
  readonly currency_code: string;
  readonly site_id: string | null;
  readonly opening_balance_minor: string;
  readonly current_balance_minor?: string;
  readonly is_active: boolean;
  readonly version: string;
}

export interface Batch3TreasuryTransfer {
  readonly id: string;
  readonly document_number: string;
  readonly fiscal_period_id: string;
  readonly transfer_date: string;
  readonly status: "draft" | "posted";
  readonly from_account_type: "cash" | "bank";
  readonly from_cash_account_id: string | null;
  readonly from_bank_account_id: string | null;
  readonly from_currency_code: string;
  readonly from_amount_minor: string;
  readonly from_exchange_rate: string;
  readonly from_base_amount_minor: string;
  readonly to_account_type: "cash" | "bank";
  readonly to_cash_account_id: string | null;
  readonly to_bank_account_id: string | null;
  readonly to_currency_code: string;
  readonly to_amount_minor: string;
  readonly to_exchange_rate: string;
  readonly to_base_amount_minor: string;
  readonly fx_gain_loss_base_minor: string;
  readonly reference: string | null;
  readonly notes: string | null;
  readonly journal_entry_id: string | null;
  readonly reversal_of_id: string | null;
  readonly version: string;
  readonly created_by_name?: string;
  readonly created_at_utc?: string;
}

export interface Batch3BankStatementImport {
  readonly id: string;
  readonly bank_account_id: string;
  readonly document_number: string;
  readonly file_name: string;
  readonly file_sha256: string;
  readonly line_count: number;
  readonly statement_start_date: string;
  readonly statement_end_date: string;
  readonly imported_by_name: string;
  readonly imported_at_utc: string;
}

export interface Batch3BankReconSession {
  readonly id: string;
  readonly document_number: string;
  readonly bank_account_id: string;
  readonly fiscal_period_id: string;
  readonly status: "open" | "reviewed" | "closed" | "reopened";
  readonly statement_start_date: string;
  readonly statement_end_date: string;
  readonly opening_statement_balance_minor: string;
  readonly closing_statement_balance_minor: string;
  readonly ledger_balance_minor: string;
  readonly unmatched_statement_minor: string;
  readonly unmatched_ledger_minor: string;
  readonly variance_minor: string;
  readonly created_by_name?: string;
  readonly reviewed_by_name?: string | null;
  readonly closed_by_name?: string | null;
  readonly version?: string;
}

export interface Batch3BankReconDetail {
  readonly session: Batch3BankReconSession;
  readonly statement_lines: readonly {
    readonly id: string;
    readonly txn_date: string;
    readonly reference: string | null;
    readonly description: string;
    readonly amount_minor: string;
    readonly matched_minor: string;
  }[];
  readonly ledger_postings: readonly {
    readonly posting_id: string;
    readonly journal_entry_id: string;
    readonly je_document_number: string;
    readonly entry_date: string;
    readonly memo: string;
    readonly amount_minor: string;
    readonly matched_minor: string;
  }[];
  readonly matches: readonly {
    readonly id: string;
    readonly statement_line_id: string;
    readonly journal_entry_id: string;
    readonly posting_id: string;
    readonly matched_amount_minor: string;
    readonly is_active: boolean;
  }[];
  readonly adjustments: readonly {
    readonly id: string;
    readonly document_number: string;
    readonly adjustment_date: string;
    readonly adjustment_type: string;
    readonly amount_minor: string;
    readonly base_amount_minor: string;
    readonly description: string;
    readonly journal_entry_id: string;
  }[];
}

export interface Batch3ExpenseClaim {
  readonly id: string;
  readonly document_number: string;
  readonly fiscal_period_id: string;
  readonly expense_date: string;
  readonly payee_name: string;
  readonly payment_source_type: "cash" | "bank" | "payable";
  readonly currency_code: string;
  readonly exchange_rate: string;
  readonly subtotal_minor: string;
  readonly tax_minor: string;
  readonly recoverable_tax_minor: string;
  readonly total_minor: string;
  readonly total_base_minor: string;
  readonly status: "draft" | "submitted" | "approved" | "rejected" | "posted" | "reimbursed";
  readonly duplicate_warning?: boolean;
  readonly duplicate_candidate_ids?: readonly string[];
  readonly reimbursed_minor?: string;
  readonly journal_entry_id: string | null;
  readonly reversal_of_id: string | null;
  readonly version?: string;
  readonly lines?: readonly Record<string, unknown>[];
}

export interface Batch3FixedAssetCategory {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly default_useful_life_months: number;
  readonly asset_account_id: string;
  readonly accum_depr_account_id: string;
  readonly depr_expense_account_id: string;
  readonly disposal_gain_loss_account_id: string;
}

export interface Batch3FixedAsset {
  readonly id: string;
  readonly asset_code: string;
  readonly name: string;
  readonly category_id: string | null;
  readonly status: "proposed" | "capitalized" | "active" | "impaired" | "suspended" | "disposed";
  readonly acquisition_date: string;
  readonly in_service_date: string | null;
  readonly currency_code: string;
  readonly acquisition_cost_minor: string;
  readonly acquisition_cost_base_minor: string;
  readonly salvage_value_minor: string;
  readonly useful_life_months: number;
  readonly accumulated_depreciation_base_minor: string;
  readonly net_book_value_base_minor?: string;
  readonly source_type: string;
  readonly source_id: string | null;
  readonly capitalization_je_id: string | null;
  readonly version?: string;
}

export interface Batch3FixedAssetsReconReport {
  readonly subledger_code: "FIXED_ASSETS";
  readonly gross_cost_minor: string;
  readonly accum_depr_minor: string;
  readonly subledger_minor: string;
  readonly gl_minor: string;
  readonly variance_minor: string;
  readonly reconciled: boolean;
  readonly fail_closed_reason: string | null;
}

export interface Batch3DepreciationRun {
  readonly id: string;
  readonly document_number: string;
  readonly fiscal_period_id: string;
  readonly run_date: string;
  readonly status: string;
  readonly workflow_status?: "calculated" | "reviewed" | "approved" | "posted" | "closed";
  readonly line_count?: number;
  readonly total_depreciation_minor: string;
  readonly journal_entry_id: string | null;
  readonly reversal_of_id: string | null;
  readonly lines?: readonly {
    readonly id: string;
    readonly fixed_asset_id: string;
    readonly asset_code: string;
    readonly asset_name: string;
    readonly depreciation_minor: string;
    readonly is_pro_rata_or_catchup?: boolean;
  }[];
}

export interface Batch3ExchangeRate {
  readonly id: string;
  readonly document_number: string;
  readonly from_currency: string;
  readonly to_currency: string;
  readonly effective_date: string;
  readonly rate: string;
  readonly source: string;
  readonly revision: number;
  readonly created_by_name?: string;
}

export interface Batch3ExchangeRateProposal {
  readonly id: string;
  readonly document_number: string;
  readonly from_currency: string;
  readonly to_currency: string;
  readonly effective_date: string;
  readonly proposed_rate: string;
  readonly source: string;
  readonly status: "pending" | "approved" | "rejected";
  readonly proposed_by_name: string;
  readonly reviewed_by_name: string | null;
  readonly review_note: string | null;
}

export interface Batch3FxRevaluationBatch {
  readonly id: string;
  readonly document_number: string;
  readonly fiscal_period_id: string;
  readonly revaluation_date: string;
  readonly exchange_rate_date: string;
  readonly status: "calculated" | "preview" | "reviewed" | "approved" | "posted";
  readonly reversal_policy: string;
  readonly total_gain_loss_base_minor: string;
  readonly journal_entry_id: string | null;
  readonly reversal_of_id: string | null;
  readonly lines?: readonly {
    readonly id: string;
    readonly account_id: string;
    readonly account_code: string;
    readonly account_name: string;
    readonly account_class: string;
    readonly currency_code: string;
    readonly foreign_balance_minor: string;
    readonly carrying_base_minor: string;
    readonly closing_rate: string;
    readonly revalued_base_minor: string;
    readonly unrealized_delta_base_minor: string;
  }[];
}

export interface Batch3FiscalPeriodDetail {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly start_date: string;
  readonly end_date: string;
  readonly status: "open" | "closing" | "closed" | "locked";
  readonly close_type: string | null;
  readonly close_version: number;
  readonly closed_at_utc: string | null;
  readonly version: string;
  readonly pending_reopen_requests?: readonly {
    readonly id: string;
    readonly reason: string;
    readonly status: string;
    readonly requested_by_name: string;
    readonly requested_at_utc: string;
  }[] | null;
  readonly reopen_logs?: readonly {
    readonly id: string;
    readonly reason: string;
    readonly approved_by_name: string;
    readonly reopened_at_utc: string;
  }[] | null;
}

export interface Batch3PeriodClosePreview {
  readonly period: {
    readonly id: string;
    readonly code: string;
    readonly name: string;
    readonly status: string;
    readonly close_version: number;
  };
  readonly ready_to_close: boolean;
  readonly checklist: {
    readonly unbalanced_entries_count: number;
    readonly trial_balance_balanced: boolean;
    readonly trial_balance_net_minor: string;
    readonly pending_depreciation_assets_count: number;
    readonly foreign_monetary_accounts_count: number;
    readonly fx_revaluation_complete: boolean;
    readonly blocking_documents: readonly { readonly table: string; readonly count: number }[];
    readonly subledger_reconciliations: readonly SubledgerReconciliationRow[];
  };
  readonly variances: readonly Record<string, unknown>[];
}

export interface Batch3ExtendedTrialBalanceReport {
  readonly base_currency_code: string;
  readonly base_currency_scale?: number;
  readonly is_balanced: boolean;
  readonly totals?: {
    readonly opening_debit_minor: string;
    readonly opening_credit_minor: string;
    readonly movement_debit_minor: string;
    readonly movement_credit_minor: string;
    readonly closing_debit_minor: string;
    readonly closing_credit_minor: string;
  };
  readonly rows: readonly {
    readonly account_id: string;
    readonly account_code: string;
    readonly account_name: string;
    readonly account_class: string;
    readonly opening_base_minor?: string;
    readonly period_debit_base_minor?: string;
    readonly period_credit_base_minor?: string;
    readonly closing_base_minor?: string;
    readonly opening_debit_minor?: string;
    readonly opening_credit_minor?: string;
    readonly movement_debit_minor?: string;
    readonly movement_credit_minor?: string;
    readonly closing_debit_minor?: string;
    readonly closing_credit_minor?: string;
  }[];
}

export interface Batch3IncomeStatementReport {
  readonly base_currency_code: string;
  readonly base_currency_scale?: number;
  readonly total_revenue_minor: string;
  readonly total_expense_minor: string;
  readonly net_income_minor: string;
  readonly revenues?: readonly Record<string, unknown>[];
  readonly expenses?: readonly Record<string, unknown>[];
  readonly revenue_accounts?: readonly Record<string, unknown>[];
  readonly expense_accounts?: readonly Record<string, unknown>[];
  readonly unclassified_accounts: readonly Record<string, unknown>[];
}

export interface Batch3BalanceSheetReport {
  readonly base_currency_code: string;
  readonly base_currency_scale?: number;
  readonly as_of_date: string;
  readonly is_balanced: boolean;
  readonly total_assets_minor: string;
  readonly total_liabilities_minor: string;
  readonly total_equity_including_current_pl_minor?: string;
  readonly current_period_earnings_minor?: string;
  readonly current_period_unclosed_earnings_minor?: string;
  readonly total_equity_minor?: string;
  readonly assets: readonly Record<string, unknown>[];
  readonly liabilities: readonly Record<string, unknown>[];
  readonly equity: readonly Record<string, unknown>[];
}

export interface Batch3GeneralLedgerReport {
  readonly base_currency_code: string;
  readonly base_currency_scale?: number;
  readonly opening_balance_minor?: string;
  readonly closing_balance_minor?: string;
  readonly opening_balance_base_minor?: string;
  readonly closing_balance_base_minor?: string;
  readonly lines: readonly {
    readonly entry_date: string;
    readonly document_number?: string;
    readonly je_document_number?: string;
    readonly account_code: string;
    readonly account_name: string;
    readonly memo: string;
    readonly debit_minor?: string;
    readonly credit_minor?: string;
    readonly running_balance_minor?: string;
    readonly debit_base_minor?: string;
    readonly credit_base_minor?: string;
    readonly running_balance_base_minor?: string;
  }[];
}

export interface Batch3CashFlowReport {
  readonly base_currency_code: string;
  readonly base_currency_scale?: number;
  readonly opening_cash_minor: string;
  readonly operating_cash_minor?: string;
  readonly investing_cash_minor?: string;
  readonly financing_cash_minor?: string;
  readonly operating_cash_flow_minor?: string;
  readonly investing_cash_flow_minor?: string;
  readonly financing_cash_flow_minor?: string;
  readonly net_change_cash_minor?: string;
  readonly net_change_in_cash_minor?: string;
  readonly closing_cash_minor: string;
  readonly closing_gl_cash_balance_minor: string;
  readonly is_reconciled_to_gl: boolean;
  readonly internal_transfers_excluded_count: number;
  readonly items?: readonly Record<string, unknown>[];
  readonly lines?: readonly Record<string, unknown>[];
}

export interface Batch3CsvExportResult {
  readonly filename: string;
  readonly csv_content: string;
  readonly row_count: number;
}

export class MizanWebApiClient {
  private readonly baseUrl: string;
  private readonly staticBearerToken: string;
  private readonly getBearerTokenFn?: (forceRefresh?: boolean) => Promise<string | null>;
  private readonly isOnline: () => boolean;
  private readonly fetchFn: typeof fetch;
  private readonly allowedOrigins?: readonly string[];
  private readonly windowOrigin?: string;

  constructor(config: ApiClientConfig) {
    this.baseUrl = config.baseUrl.trim().replace(/\/+$/, "");
    this.staticBearerToken = (config.bearerToken ?? "").trim();
    this.getBearerTokenFn = config.getBearerToken;
    this.isOnline =
      config.isOnline ??
      (() => (typeof navigator !== "undefined" ? navigator.onLine : true));
    this.fetchFn = config.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.allowedOrigins = config.allowedOrigins;
    this.windowOrigin = config.windowOrigin;
  }

  private assertConfigured(): void {
    if (!this.baseUrl) {
      throw new BackendNotConfiguredError();
    }
    const originCheck = validateApiOrigin(this.baseUrl, {
      windowOrigin: this.windowOrigin,
      configuredAllowedOrigins: this.allowedOrigins,
    });
    if (!originCheck.ok) {
      throw new UntrustedOriginError(originCheck.reason ?? "Untrusted API origin");
    }
  }

  private async resolveBearerToken(forceRefresh = false): Promise<string> {
    if (this.getBearerTokenFn) {
      const token = await this.getBearerTokenFn(forceRefresh);
      return (token ?? "").trim();
    }
    return this.staticBearerToken;
  }

  public async hasBearerToken(): Promise<boolean> {
    const token = await this.resolveBearerToken(false);
    return Boolean(token && token.length > 0);
  }

  private async buildHeaders(
    extra?: Record<string, string>,
    forceRefreshToken = false
  ): Promise<Record<string, string>> {
    // Fail-closed: Validate target origin BEFORE fetching or resolving Bearer Token!
    this.assertConfigured();

    const headers: Record<string, string> = {
      Accept: "application/json",
      "X-Mizan-Client-Platform": "WEB_PWA_ONLINE_ONLY",
      "X-Mizan-Ledger-Mode": "CLOUD_LINKED_ONLINE_CENTRAL",
      ...extra,
    };
    const token = await this.resolveBearerToken(forceRefreshToken);
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  }

  private async executeWithAuthRetry(
    url: string,
    method: "GET" | "POST" | "PATCH" | "PUT",
    extraHeaders: Record<string, string>,
    serializedBody?: BodyInit
  ): Promise<Response> {
    const firstResponse = await this.fetchFn(url, {
      method,
      headers: await this.buildHeaders(extraHeaders, false),
      body: serializedBody,
      cache: "no-store",
      redirect: "error",
    });

    if (firstResponse.status === 401 && this.getBearerTokenFn) {
      const refreshedToken = await this.resolveBearerToken(true);
      if (refreshedToken) {
        return this.fetchFn(url, {
          method,
          headers: {
            Accept: "application/json",
            "X-Mizan-Client-Platform": "WEB_PWA_ONLINE_ONLY",
            "X-Mizan-Ledger-Mode": "CLOUD_LINKED_ONLINE_CENTRAL",
            ...extraHeaders,
            Authorization: `Bearer ${refreshedToken}`,
          },
          body: serializedBody,
          cache: "no-store",
          redirect: "error",
        });
      }
    }

    return firstResponse;
  }

  private async requestJson<T>(
    method: "GET" | "POST" | "PATCH" | "PUT",
    path: string,
    options?: {
      readonly accountingEntityId?: string;
      readonly payload?: unknown;
      readonly expectedVersion?: number;
      readonly idempotencyKey?: string;
      readonly wrapCommandEnvelope?: boolean;
    }
  ): Promise<ApiHttpResult<T>> {
    this.assertConfigured();
    assertOnlineForFinancialOperation(this.isOnline());

    const extraHeaders: Record<string, string> = {};
    let serializedBody: string | undefined;

    if (method === "POST" || method === "PATCH" || method === "PUT") {
      const idemKey = options?.idempotencyKey ?? generateIdempotencyKey();
      const rawPayload = options?.payload ?? {};
      extraHeaders["Content-Type"] = "application/json";
      extraHeaders["Idempotency-Key"] = idemKey;

      if (options?.accountingEntityId) {
        extraHeaders["X-Request-Hash"] = await computeCanonicalRequestHashV1({
          method,
          path,
          accountingEntityId: options.accountingEntityId,
          payload: rawPayload,
          ...(options.expectedVersion !== undefined
            ? { expectedVersion: options.expectedVersion }
            : {}),
        });
      }

      if (options?.wrapCommandEnvelope) {
        const envelope: Record<string, unknown> = {
          command_id: generateIdempotencyKey(),
          execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL",
          schema_version: 1,
          payload: rawPayload,
        };
        if (options.expectedVersion !== undefined) {
          envelope.expected_version = options.expectedVersion;
        }
        serializedBody = JSON.stringify(envelope);
      } else {
        serializedBody = JSON.stringify(rawPayload);
      }
    }

    const response = await this.executeWithAuthRetry(
      `${this.baseUrl}${path}`,
      method,
      extraHeaders,
      serializedBody
    );

    const parsed = await response.json().catch(() => undefined);
    if (!response.ok) {
      const errObj = parsed as
        | { error?: { code?: string; message?: string; details?: { conflict_reason?: string } } }
        | undefined;
      return {
        ok: false,
        status: response.status,
        data: parsed as T | undefined,
        errorCode: errObj?.error?.code ?? `HTTP_${response.status}`,
        errorMessage: errObj?.error?.message ?? response.statusText,
        ...(errObj?.error?.details?.conflict_reason
          ? { conflictReason: errObj.error.details.conflict_reason }
          : {}),
      };
    }

    const unwrapped =
      parsed !== null &&
      typeof parsed === "object" &&
      "ok" in (parsed as Record<string, unknown>) &&
      "data" in (parsed as Record<string, unknown>)
        ? ((parsed as { data: T }).data)
        : (parsed as T);

    return {
      ok: true,
      status: response.status,
      data: unwrapped,
    };
  }

  // ===========================================================================
  // Core Entity Context, Ledger, Reconciliation & Governance
  // ===========================================================================

  getEntityContext(aeId: string) {
    return this.requestJson<EntityContextData>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/context`
    );
  }

  getRbacCatalog(aeId: string) {
    return this.requestJson<RbacCatalogResponse>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/rbac/catalog`
    );
  }

  async getTrialBalance(aeId: string): Promise<
    ApiHttpResult<{ accounting_entity_id: string; rows: TrialBalanceRow[] }>
  > {
    const res = await this.requestJson<{
      accounting_entity_id: string;
      rows: RawTrialBalanceRow[];
    }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/reports/trial-balance`
    );
    if (!res.ok || !res.data) {
      return res as ApiHttpResult<{ accounting_entity_id: string; rows: TrialBalanceRow[] }>;
    }
    const rawRows = Array.isArray(res.data.rows) ? res.data.rows : [];
    try {
      return {
        ...res,
        data: {
          accounting_entity_id: res.data.accounting_entity_id,
          rows: rawRows.map(normalizeTrialBalanceRow),
        },
      };
    } catch (err) {
      return {
        ok: false,
        status: res.status,
        errorCode: "INVALID_TRIAL_BALANCE_PAYLOAD",
        errorMessage: err instanceof Error ? err.message : "Invalid trial balance payload",
      };
    }
  }

  getSubledgerReconciliation(aeId: string, strict = false) {
    const query = strict ? "?strict=true" : "";
    return this.requestJson<SubledgerReconciliationReport>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/reconciliation/subledger-to-gl${query}`
    );
  }

  async getAuditEvents(
    aeId: string,
    limit = 100,
    offset = 0,
    filters?: AuditEventFilters
  ): Promise<
    ApiHttpResult<{
      accounting_entity_id?: string;
      events: AuditEventRecord[];
      total_count?: number;
      limit?: number;
      offset?: number;
    }>
  > {
    const params = new URLSearchParams({
      limit: String(limit),
      offset: String(offset),
    });
    if (filters?.action) params.set("action", filters.action);
    if (filters?.entity_table) params.set("entity_table", filters.entity_table);
    if (filters?.actor) params.set("actor", filters.actor);
    if (filters?.date_from) params.set("date_from", filters.date_from);
    if (filters?.date_to) params.set("date_to", filters.date_to);
    const res = await this.requestJson<{
      accounting_entity_id?: string;
      events?: RawAuditEventRecord[];
      total_count?: number;
      limit?: number;
      offset?: number;
    }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/audit-events?${params.toString()}`
    );
    if (!res.ok || !res.data) {
      return res as ApiHttpResult<{
        accounting_entity_id?: string;
        events: AuditEventRecord[];
        total_count?: number;
        limit?: number;
        offset?: number;
      }>;
    }
    if (!Array.isArray(res.data.events)) {
      return {
        ok: false,
        status: res.status,
        errorCode: "INVALID_AUDIT_EVENT_PAYLOAD",
        errorMessage: "Audit events response missing 'events' array.",
      };
    }
    try {
      return {
        ...res,
        data: {
          ...res.data,
          events: res.data.events.map(normalizeAuditEventRecord),
        },
      };
    } catch (err) {
      return {
        ok: false,
        status: res.status,
        errorCode: "INVALID_AUDIT_EVENT_PAYLOAD",
        errorMessage: err instanceof Error ? err.message : "Invalid audit event payload",
      };
    }
  }

  recordAuditCsvExport(
    aeId: string,
    payload: { row_count: number; filters?: AuditEventFilters }
  ) {
    return this.requestJson<{ recorded: boolean }>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/audit-events/export-csv`,
      {
        accountingEntityId: aeId,
        payload,
      }
    );
  }

  postJournalEntry(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Record<string, unknown>>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/journal-entries`,
      {
        accountingEntityId: aeId,
        payload,
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  postDebitNote(
    aeId: string,
    rawPayload: PureFinancialDebitNoteInput & Record<string, unknown>,
    idempotencyKey?: string
  ) {
    const validated = validatePureFinancialDebitNotePayload(rawPayload);
    if (!validated.ok) {
      return Promise.resolve<ApiHttpResult<Record<string, unknown>>>({
        ok: false,
        status: 422,
        errorCode: validated.errors[0],
        errorMessage: `Pure Financial Debit Note validation failed: ${validated.errors.join(", ")}`,
      });
    }
    return this.requestJson<Record<string, unknown>>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/debit-notes`,
      {
        accountingEntityId: aeId,
        payload: validated.payload,
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  checkIdempotencyKey(aeId: string, key: string) {
    return this.requestJson<Record<string, unknown>>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/idempotency/${encodeURIComponent(key)}`
    );
  }

  // ===========================================================================
  // P1 V1.0 O2C — Customers
  // ===========================================================================

  listCustomers(aeId: string, includeInactive = false) {
    const q = includeInactive ? "?include_inactive=true" : "";
    return this.requestJson<{ accounting_entity_id: string; items: O2cCustomer[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/customers${q}`
    );
  }

  createCustomer(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<O2cCustomer>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/customers`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  updateCustomer(
    aeId: string,
    customerId: string,
    expectedVersion: number,
    payload: Record<string, unknown>,
    idempotencyKey?: string
  ) {
    return this.requestJson<O2cCustomer>(
      "PATCH",
      `/api/v1/entities/${encodeURIComponent(aeId)}/customers/${encodeURIComponent(customerId)}`,
      {
        accountingEntityId: aeId,
        payload,
        expectedVersion,
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  archiveCustomer(aeId: string, customerId: string, reason?: string, idempotencyKey?: string) {
    return this.requestJson<O2cCustomer>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/customers/${encodeURIComponent(customerId)}/archive`,
      {
        accountingEntityId: aeId,
        payload: reason ? { reason } : {},
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  activateCustomer(aeId: string, customerId: string, reason?: string, idempotencyKey?: string) {
    return this.requestJson<O2cCustomer>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/customers/${encodeURIComponent(customerId)}/activate`,
      {
        accountingEntityId: aeId,
        payload: reason ? { reason } : {},
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  // ===========================================================================
  // P1 V1.0 O2C — UOMs, Items & Warehouses
  // ===========================================================================

  listUoms(aeId: string) {
    return this.requestJson<{ accounting_entity_id: string; items: O2cUom[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/uoms`
    );
  }

  createUom(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<O2cUom>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/uoms`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  listItems(aeId: string, includeInactive = false) {
    const q = includeInactive ? "?include_inactive=true" : "";
    return this.requestJson<{ accounting_entity_id: string; items: O2cItem[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/items${q}`
    );
  }

  createItem(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<O2cItem>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/items`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  updateItem(
    aeId: string,
    itemId: string,
    expectedVersion: number,
    payload: Record<string, unknown>,
    idempotencyKey?: string
  ) {
    return this.requestJson<O2cItem>(
      "PATCH",
      `/api/v1/entities/${encodeURIComponent(aeId)}/items/${encodeURIComponent(itemId)}`,
      {
        accountingEntityId: aeId,
        payload,
        expectedVersion,
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  deactivateItem(aeId: string, itemId: string, reason?: string, idempotencyKey?: string) {
    return this.requestJson<O2cItem>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/items/${encodeURIComponent(itemId)}/deactivate`,
      {
        accountingEntityId: aeId,
        payload: reason ? { reason } : {},
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  listWarehouses(aeId: string) {
    return this.requestJson<{ accounting_entity_id: string; items: O2cWarehouse[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/warehouses`
    );
  }

  createWarehouse(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<O2cWarehouse>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/warehouses`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  updateWarehouse(
    aeId: string,
    warehouseId: string,
    expectedVersion: number,
    payload: Record<string, unknown>,
    idempotencyKey?: string
  ) {
    return this.requestJson<O2cWarehouse>(
      "PATCH",
      `/api/v1/entities/${encodeURIComponent(aeId)}/warehouses/${encodeURIComponent(warehouseId)}`,
      {
        accountingEntityId: aeId,
        payload,
        expectedVersion,
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  transitionWarehouseLifecycle(
    aeId: string,
    warehouseId: string,
    targetStatus: "active" | "suspended" | "closed",
    reason?: string,
    idempotencyKey?: string
  ) {
    return this.requestJson<O2cWarehouse>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/warehouses/${encodeURIComponent(warehouseId)}/lifecycle`,
      {
        accountingEntityId: aeId,
        payload: reason ? { target_status: targetStatus, reason } : { target_status: targetStatus },
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  // ===========================================================================
  // P1 V1.0 O2C — Sales Invoices
  // ===========================================================================

  listSalesInvoices(aeId: string, status?: "draft" | "posted" | "reversed") {
    const q = status ? `?status=${encodeURIComponent(status)}` : "";
    return this.requestJson<{ accounting_entity_id: string; items: O2cSalesInvoice[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/sales-invoices${q}`
    );
  }

  getSalesInvoice(aeId: string, invoiceId: string) {
    return this.requestJson<O2cSalesInvoice>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/sales-invoices/${encodeURIComponent(invoiceId)}`
    );
  }

  createSalesInvoiceDraft(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Record<string, unknown>>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/sales-invoices`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  updateSalesInvoiceDraft(
    aeId: string,
    invoiceId: string,
    expectedVersion: number,
    payload: Record<string, unknown>,
    idempotencyKey?: string
  ) {
    return this.requestJson<O2cSalesInvoice>(
      "PATCH",
      `/api/v1/entities/${encodeURIComponent(aeId)}/sales-invoices/${encodeURIComponent(invoiceId)}`,
      {
        accountingEntityId: aeId,
        payload,
        expectedVersion,
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  validateSalesInvoice(aeId: string, invoiceId: string, idempotencyKey?: string) {
    return this.requestJson<O2cSalesInvoice>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/sales-invoices/${encodeURIComponent(invoiceId)}/validate`,
      {
        accountingEntityId: aeId,
        payload: { confirm: true },
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  postSalesInvoice(
    aeId: string,
    invoiceId: string,
    payload: Record<string, unknown> = { confirm_post: true },
    idempotencyKey?: string
  ) {
    return this.requestJson<O2cSalesInvoice>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/sales-invoices/${encodeURIComponent(invoiceId)}/post`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  // ===========================================================================
  // P1 V1.0 O2C — Sales Returns
  // ===========================================================================

  listSalesReturns(aeId: string) {
    return this.requestJson<{ accounting_entity_id: string; items: O2cSalesReturn[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/sales-returns`
    );
  }

  createSalesReturnDraft(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<O2cSalesReturn>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/sales-returns`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  postSalesReturn(aeId: string, returnId: string, idempotencyKey?: string) {
    return this.requestJson<O2cSalesReturn>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/sales-returns/${encodeURIComponent(returnId)}/post`,
      {
        accountingEntityId: aeId,
        payload: { confirm_post: true },
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  // ===========================================================================
  // P1 V1.0 O2C — Cash Receipts & Allocations
  // ===========================================================================

  listCashReceipts(aeId: string) {
    return this.requestJson<{ accounting_entity_id: string; items: O2cCashReceipt[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/cash-receipts`
    );
  }

  createCashReceiptDraft(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<O2cCashReceipt>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/cash-receipts`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  updateCashReceiptDraft(
    aeId: string,
    receiptId: string,
    expectedVersion: number,
    payload: Record<string, unknown>,
    idempotencyKey?: string
  ) {
    return this.requestJson<O2cCashReceipt>(
      "PATCH",
      `/api/v1/entities/${encodeURIComponent(aeId)}/cash-receipts/${encodeURIComponent(receiptId)}`,
      {
        accountingEntityId: aeId,
        payload,
        expectedVersion,
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  postCashReceipt(aeId: string, receiptId: string, idempotencyKey?: string) {
    return this.requestJson<O2cCashReceipt>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/cash-receipts/${encodeURIComponent(receiptId)}/post`,
      {
        accountingEntityId: aeId,
        payload: { confirm_post: true },
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  listAllocations(aeId: string, filter?: { salesInvoiceId?: string; cashReceiptId?: string }) {
    const params = new URLSearchParams();
    if (filter?.salesInvoiceId) params.set("sales_invoice_id", filter.salesInvoiceId);
    if (filter?.cashReceiptId) params.set("cash_receipt_id", filter.cashReceiptId);
    const q = params.toString() ? `?${params.toString()}` : "";
    return this.requestJson<{ accounting_entity_id: string; items: O2cAllocation[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/allocations${q}`
    );
  }

  applyAllocations(
    aeId: string,
    payload: {
      readonly cash_receipt_id: string;
      readonly allocations: readonly {
        readonly sales_invoice_id: string;
        readonly allocated_minor: string;
      }[];
    },
    idempotencyKey?: string
  ) {
    return this.requestJson<{
      readonly cash_receipt_id: string;
      readonly receipt_unallocated_minor: string;
      readonly allocations: readonly O2cAllocation[];
    }>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/allocations`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  // ===========================================================================
  // Batch 2 V1.0 — P2P & Inventory (Suppliers, GR, Invoices, Returns, Payments, Transfers, Counts, Valuation)
  // ===========================================================================

  listSuppliers(aeId: string) {
    return this.requestJson<{ accounting_entity_id: string; suppliers: P2pSupplier[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/suppliers`
    );
  }

  getSupplier(aeId: string, supplierId: string) {
    return this.requestJson<P2pSupplier>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/suppliers/${encodeURIComponent(supplierId)}`
    );
  }

  createSupplier(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<P2pSupplier>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/suppliers`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  updateSupplier(
    aeId: string,
    supplierId: string,
    payload: Record<string, unknown>,
    expectedVersion?: number,
    idempotencyKey?: string
  ) {
    return this.requestJson<P2pSupplier>(
      "PATCH",
      `/api/v1/entities/${encodeURIComponent(aeId)}/suppliers/${encodeURIComponent(supplierId)}`,
      {
        accountingEntityId: aeId,
        payload,
        ...(expectedVersion !== undefined ? { expectedVersion } : {}),
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  transitionSupplierLifecycle(
    aeId: string,
    supplierId: string,
    targetStatus: "active" | "suspended" | "on_hold" | "closed",
    reason?: string,
    idempotencyKey?: string
  ) {
    return this.requestJson<P2pSupplier>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/suppliers/${encodeURIComponent(supplierId)}/lifecycle`,
      {
        accountingEntityId: aeId,
        payload: reason ? { target_status: targetStatus, reason } : { target_status: targetStatus },
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  requestSupplierRemittanceChange(
    aeId: string,
    supplierId: string,
    payload: Record<string, unknown>,
    idempotencyKey?: string
  ) {
    return this.requestJson<P2pRemittanceChangeRequest>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/suppliers/${encodeURIComponent(supplierId)}/remittance-change-requests`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  reviewSupplierRemittanceChange(
    aeId: string,
    requestId: string,
    payload: { readonly decision: "approve" | "reject"; readonly review_note: string },
    idempotencyKey?: string
  ) {
    return this.requestJson<P2pRemittanceChangeRequest>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/suppliers/remittance-change-requests/${encodeURIComponent(requestId)}/review`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  getSupplierStatement(aeId: string, supplierId: string) {
    return this.requestJson<P2pSupplierStatement>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/suppliers/${encodeURIComponent(supplierId)}/statement`
    );
  }

  getMatchingTolerances(aeId: string) {
    return this.requestJson<P2pMatchingTolerances>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/matching-tolerances`
    );
  }

  upsertMatchingTolerances(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<P2pMatchingTolerances>(
      "PUT",
      `/api/v1/entities/${encodeURIComponent(aeId)}/matching-tolerances`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  listGoodsReceipts(aeId: string) {
    return this.requestJson<{ accounting_entity_id: string; goods_receipts: P2pGoodsReceipt[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/goods-receipts`
    );
  }

  getGoodsReceipt(aeId: string, receiptId: string) {
    return this.requestJson<P2pGoodsReceipt>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/goods-receipts/${encodeURIComponent(receiptId)}`
    );
  }

  createGoodsReceipt(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<P2pGoodsReceipt>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/goods-receipts`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  inspectGoodsReceipt(
    aeId: string,
    receiptId: string,
    payload: Record<string, unknown>,
    idempotencyKey?: string
  ) {
    return this.requestJson<P2pGoodsReceipt>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/goods-receipts/${encodeURIComponent(receiptId)}/inspect`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  decideGoodsReceipt(
    aeId: string,
    receiptId: string,
    payload: { readonly decision: "accept" | "reject"; readonly rejection_reason?: string; readonly notes?: string },
    idempotencyKey?: string
  ) {
    return this.requestJson<P2pGoodsReceipt>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/goods-receipts/${encodeURIComponent(receiptId)}/decide`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  postGoodsReceipt(aeId: string, receiptId: string, payload: Record<string, unknown> = {}, idempotencyKey?: string) {
    return this.requestJson<P2pGoodsReceipt>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/goods-receipts/${encodeURIComponent(receiptId)}/post`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  reverseGoodsReceipt(
    aeId: string,
    receiptId: string,
    payload: { readonly fiscal_period_id: string; readonly reversal_date: string; readonly reason: string },
    idempotencyKey?: string
  ) {
    return this.requestJson<P2pGoodsReceipt>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/goods-receipts/${encodeURIComponent(receiptId)}/reverse`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  listSupplierInvoices(aeId: string) {
    return this.requestJson<{ accounting_entity_id: string; supplier_invoices: P2pSupplierInvoice[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/supplier-invoices`
    );
  }

  createSupplierInvoice(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<P2pSupplierInvoice>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/supplier-invoices`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  matchSupplierInvoice(aeId: string, invoiceId: string, payload: Record<string, unknown> = {}, idempotencyKey?: string) {
    return this.requestJson<P2pSupplierInvoice>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/supplier-invoices/${encodeURIComponent(invoiceId)}/match`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  approveSupplierInvoice(
    aeId: string,
    invoiceId: string,
    payload: { readonly approval_note?: string } = {},
    idempotencyKey?: string
  ) {
    return this.requestJson<P2pSupplierInvoice>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/supplier-invoices/${encodeURIComponent(invoiceId)}/approve`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  postSupplierInvoice(aeId: string, invoiceId: string, payload: Record<string, unknown> = {}, idempotencyKey?: string) {
    return this.requestJson<P2pSupplierInvoice>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/supplier-invoices/${encodeURIComponent(invoiceId)}/post`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  disputeOrVoidSupplierInvoice(
    aeId: string,
    invoiceId: string,
    payload: Record<string, unknown>,
    idempotencyKey?: string
  ) {
    return this.requestJson<P2pSupplierInvoice>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/supplier-invoices/${encodeURIComponent(invoiceId)}/status-action`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  listPurchaseReturns(aeId: string) {
    return this.requestJson<{ accounting_entity_id: string; purchase_returns: P2pPurchaseReturn[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/purchase-returns`
    );
  }

  createPurchaseReturn(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<P2pPurchaseReturn>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/purchase-returns`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  transitionPurchaseReturn(
    aeId: string,
    returnId: string,
    payload: { readonly target_status: "requested" | "approved" | "dispatched" | "received" | "rejected" | "cancelled"; readonly note?: string },
    idempotencyKey?: string
  ) {
    return this.requestJson<P2pPurchaseReturn>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/purchase-returns/${encodeURIComponent(returnId)}/transition`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  postPurchaseReturn(
    aeId: string,
    returnId: string,
    payload: { readonly supplier_note_reference?: string; readonly notes?: string } = {},
    idempotencyKey?: string
  ) {
    return this.requestJson<P2pPurchaseReturn>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/purchase-returns/${encodeURIComponent(returnId)}/post`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  listSupplierDebitNotes(aeId: string) {
    return this.requestJson<{ accounting_entity_id: string; supplier_debit_notes: P2pSupplierDebitNote[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/supplier-debit-notes`
    );
  }

  createSupplierDebitNote(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<P2pSupplierDebitNote>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/supplier-debit-notes`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  listSupplierPayments(aeId: string) {
    return this.requestJson<{ accounting_entity_id: string; payments: P2pSupplierPayment[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/payments`
    );
  }

  createSupplierPayment(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<P2pSupplierPayment>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/payments`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  approveSupplierPayment(
    aeId: string,
    paymentId: string,
    payload: { readonly approval_note?: string } = {},
    idempotencyKey?: string
  ) {
    return this.requestJson<P2pSupplierPayment>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/payments/${encodeURIComponent(paymentId)}/approve`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  postSupplierPayment(aeId: string, paymentId: string, payload: Record<string, unknown> = {}, idempotencyKey?: string) {
    return this.requestJson<P2pSupplierPayment>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/payments/${encodeURIComponent(paymentId)}/post`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  getPayablesAging(aeId: string, asOfDate?: string) {
    const q = asOfDate ? `?as_of_date=${encodeURIComponent(asOfDate)}` : "";
    return this.requestJson<P2pPayablesAgingReport>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/payables${q}`
    );
  }

  listPayableAllocations(aeId: string) {
    return this.requestJson<{ accounting_entity_id: string; payable_allocations: Record<string, unknown>[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/payable-allocations`
    );
  }

  previewPayableAllocations(
    aeId: string,
    payload: { readonly party_link_id: string; readonly currency_code: string; readonly amount_minor: string; readonly strategy?: "fifo" }
  ) {
    return this.requestJson<P2pPayableAllocationPreview>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/payable-allocations/preview`,
      { payload, wrapCommandEnvelope: false }
    );
  }

  applyPayableAllocations(
    aeId: string,
    payload: {
      readonly payment_id: string;
      readonly allocations: readonly { readonly supplier_invoice_id: string; readonly allocated_minor: string }[];
    },
    idempotencyKey?: string
  ) {
    return this.requestJson<Record<string, unknown>>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/payable-allocations`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  listStockTransfers(aeId: string) {
    return this.requestJson<{ accounting_entity_id: string; transfers: P2pStockTransfer[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/transfers`
    );
  }

  getStockTransfer(aeId: string, transferId: string) {
    return this.requestJson<P2pStockTransfer>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/transfers/${encodeURIComponent(transferId)}`
    );
  }

  createStockTransfer(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<P2pStockTransfer>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/transfers`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  approveStockTransfer(
    aeId: string,
    transferId: string,
    payload: { readonly reserve_stock?: boolean; readonly note?: string } = { reserve_stock: true },
    idempotencyKey?: string
  ) {
    return this.requestJson<P2pStockTransfer>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/transfers/${encodeURIComponent(transferId)}/approve`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  dispatchStockTransfer(aeId: string, transferId: string, payload: Record<string, unknown> = {}, idempotencyKey?: string) {
    return this.requestJson<P2pStockTransfer>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/transfers/${encodeURIComponent(transferId)}/dispatch`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  receiveStockTransfer(aeId: string, transferId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<P2pStockTransfer>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/transfers/${encodeURIComponent(transferId)}/receive`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  cancelStockTransfer(aeId: string, transferId: string, reason: string, idempotencyKey?: string) {
    return this.requestJson<P2pStockTransfer>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/transfers/${encodeURIComponent(transferId)}/cancel`,
      { accountingEntityId: aeId, payload: { reason }, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  listStockCounts(aeId: string) {
    return this.requestJson<{ accounting_entity_id: string; counts: P2pStockCount[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/counts`
    );
  }

  createStockCount(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<P2pStockCount>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/counts`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  recordStockCountLines(aeId: string, countId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<P2pStockCount>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/counts/${encodeURIComponent(countId)}/lines`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  reviewOrApproveStockCount(
    aeId: string,
    countId: string,
    payload: { readonly decision: "review" | "require_recount" | "approve" | "cancel"; readonly note?: string },
    idempotencyKey?: string
  ) {
    return this.requestJson<P2pStockCount>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/counts/${encodeURIComponent(countId)}/review`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  postStockCount(aeId: string, countId: string, reason: string, idempotencyKey?: string) {
    return this.requestJson<P2pStockCount>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/counts/${encodeURIComponent(countId)}/post`,
      { accountingEntityId: aeId, payload: { reason }, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  listStockAdjustments(aeId: string) {
    return this.requestJson<{ accounting_entity_id: string; adjustments: Record<string, unknown>[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/adjustments`
    );
  }

  createStockAdjustment(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Record<string, unknown>>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/adjustments`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  getStockCard(aeId: string, filter?: { warehouseId?: string; itemId?: string }) {
    const params = new URLSearchParams();
    if (filter?.warehouseId) params.set("warehouse_id", filter.warehouseId);
    if (filter?.itemId) params.set("item_id", filter.itemId);
    const q = params.toString() ? `?${params.toString()}` : "";
    return this.requestJson<P2pStockCardReport>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/stock${q}`
    );
  }

  getInventoryValuation(aeId: string, filter?: { warehouseId?: string; itemId?: string }) {
    const params = new URLSearchParams();
    if (filter?.warehouseId) params.set("warehouse_id", filter.warehouseId);
    if (filter?.itemId) params.set("item_id", filter.itemId);
    const q = params.toString() ? `?${params.toString()}` : "";
    return this.requestJson<P2pInventoryValuationReport>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/valuation${q}`
    );
  }

  // ===========================================================================
  // Batch 3 Final V1.0 — Treasury, Bank Recon, Expenses, Fixed Assets, FX, Period Close & Reports
  // ===========================================================================

  listCashAccounts(aeId: string) {
    return this.requestJson<Batch3CashAccount[]>("GET", `/api/v1/entities/${encodeURIComponent(aeId)}/cash-accounts`);
  }

  createCashAccount(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Batch3CashAccount>("POST", `/api/v1/entities/${encodeURIComponent(aeId)}/cash-accounts`, {
      accountingEntityId: aeId,
      payload,
      idempotencyKey,
      wrapCommandEnvelope: true,
    });
  }

  listBankAccounts(aeId: string) {
    return this.requestJson<Batch3BankAccount[]>("GET", `/api/v1/entities/${encodeURIComponent(aeId)}/bank-accounts`);
  }

  createBankAccount(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Batch3BankAccount>("POST", `/api/v1/entities/${encodeURIComponent(aeId)}/bank-accounts`, {
      accountingEntityId: aeId,
      payload,
      idempotencyKey,
      wrapCommandEnvelope: true,
    });
  }

  listTreasuryTransfers(aeId: string) {
    return this.requestJson<Batch3TreasuryTransfer[]>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/treasury-transfers`
    );
  }

  createTreasuryTransfer(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Batch3TreasuryTransfer>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/treasury-transfers`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  postTreasuryTransfer(aeId: string, transferId: string, idempotencyKey?: string) {
    return this.requestJson<Batch3TreasuryTransfer>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/treasury-transfers/${encodeURIComponent(transferId)}/post`,
      { accountingEntityId: aeId, payload: { confirm_post: true }, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  reverseTreasuryTransfer(
    aeId: string,
    transferId: string,
    payload: { readonly reversal_date: string; readonly reason: string },
    idempotencyKey?: string
  ) {
    return this.requestJson<Batch3TreasuryTransfer>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/treasury-transfers/${encodeURIComponent(transferId)}/reverse`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  listBankStatementImports(aeId: string, bankAccountId?: string) {
    const q = bankAccountId ? `?bank_account_id=${encodeURIComponent(bankAccountId)}` : "";
    return this.requestJson<Batch3BankStatementImport[]>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/bank-reconciliations/imports${q}`
    );
  }

  importBankStatement(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Batch3BankStatementImport>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/bank-reconciliations/imports`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  listBankReconciliations(aeId: string) {
    return this.requestJson<Batch3BankReconSession[]>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/bank-reconciliations`
    );
  }

  createBankReconciliation(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Batch3BankReconSession>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/bank-reconciliations`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  getBankReconciliationDetail(aeId: string, sessionId: string) {
    return this.requestJson<Batch3BankReconDetail>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/bank-reconciliations/${encodeURIComponent(sessionId)}`
    );
  }

  matchBankStatementLine(aeId: string, sessionId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Record<string, unknown>>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/bank-reconciliations/${encodeURIComponent(sessionId)}/match`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  unmatchBankStatementLine(
    aeId: string,
    sessionId: string,
    payload: { readonly match_id: string; readonly reason: string },
    idempotencyKey?: string
  ) {
    return this.requestJson<Record<string, unknown>>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/bank-reconciliations/${encodeURIComponent(sessionId)}/unmatch`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  createBankReconAdjustment(aeId: string, sessionId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Record<string, unknown>>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/bank-reconciliations/${encodeURIComponent(sessionId)}/adjustments`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  transitionBankReconciliation(
    aeId: string,
    sessionId: string,
    payload: { readonly action: "review" | "close" | "reopen"; readonly reason?: string },
    idempotencyKey?: string
  ) {
    return this.requestJson<Batch3BankReconSession>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/bank-reconciliations/${encodeURIComponent(sessionId)}/transition`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  listExpenses(aeId: string) {
    return this.requestJson<Batch3ExpenseClaim[]>("GET", `/api/v1/entities/${encodeURIComponent(aeId)}/expenses`);
  }

  createExpense(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Batch3ExpenseClaim>("POST", `/api/v1/entities/${encodeURIComponent(aeId)}/expenses`, {
      accountingEntityId: aeId,
      payload,
      idempotencyKey,
      wrapCommandEnvelope: true,
    });
  }

  getExpense(aeId: string, expenseId: string) {
    return this.requestJson<Batch3ExpenseClaim>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/expenses/${encodeURIComponent(expenseId)}`
    );
  }

  transitionExpense(
    aeId: string,
    expenseId: string,
    payload: { readonly action: "submit" | "approve" | "reject" | "post"; readonly reason?: string; readonly confirm_post?: boolean },
    idempotencyKey?: string
  ) {
    return this.requestJson<Batch3ExpenseClaim>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/expenses/${encodeURIComponent(expenseId)}/transition`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  reimburseExpense(aeId: string, expenseId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Record<string, unknown>>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/expenses/${encodeURIComponent(expenseId)}/reimburse`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  reverseExpense(
    aeId: string,
    expenseId: string,
    payload: { readonly reversal_date: string; readonly reason: string },
    idempotencyKey?: string
  ) {
    return this.requestJson<Record<string, unknown>>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/expenses/${encodeURIComponent(expenseId)}/reverse`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  listFixedAssetCategories(aeId: string) {
    return this.requestJson<Batch3FixedAssetCategory[]>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/fixed-assets/categories`
    );
  }

  createFixedAssetCategory(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Batch3FixedAssetCategory>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/fixed-assets/categories`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  listFixedAssets(aeId: string) {
    return this.requestJson<Batch3FixedAsset[]>("GET", `/api/v1/entities/${encodeURIComponent(aeId)}/fixed-assets`);
  }

  createFixedAsset(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Batch3FixedAsset>("POST", `/api/v1/entities/${encodeURIComponent(aeId)}/fixed-assets`, {
      accountingEntityId: aeId,
      payload,
      idempotencyKey,
      wrapCommandEnvelope: true,
    });
  }

  capitalizeFixedAsset(aeId: string, assetId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Batch3FixedAsset>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/fixed-assets/${encodeURIComponent(assetId)}/capitalize`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  transitionFixedAssetStatus(aeId: string, assetId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Batch3FixedAsset>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/fixed-assets/${encodeURIComponent(assetId)}/status`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  disposeFixedAsset(aeId: string, assetId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Record<string, unknown>>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/fixed-assets/${encodeURIComponent(assetId)}/dispose`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  getFixedAssetsReconciliation(aeId: string) {
    return this.requestJson<Batch3FixedAssetsReconReport>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/reports/fixed-assets-reconciliation`
    );
  }

  listDepreciationRuns(aeId: string) {
    return this.requestJson<Batch3DepreciationRun[]>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/depreciation-runs`
    );
  }

  createDepreciationRun(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Batch3DepreciationRun>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/depreciation-runs`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  getDepreciationRun(aeId: string, runId: string) {
    return this.requestJson<Batch3DepreciationRun>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/depreciation-runs/${encodeURIComponent(runId)}`
    );
  }

  transitionDepreciationRun(
    aeId: string,
    runId: string,
    payload: { readonly action: "review" | "approve" | "post" | "close"; readonly confirm_post?: boolean },
    idempotencyKey?: string
  ) {
    return this.requestJson<Batch3DepreciationRun>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/depreciation-runs/${encodeURIComponent(runId)}/transition`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  reverseDepreciationRun(
    aeId: string,
    runId: string,
    payload: { readonly reversal_date: string; readonly reason: string },
    idempotencyKey?: string
  ) {
    return this.requestJson<Record<string, unknown>>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/depreciation-runs/${encodeURIComponent(runId)}/reverse`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  listExchangeRates(aeId: string) {
    return this.requestJson<Batch3ExchangeRate[]>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/exchange-rates`
    );
  }

  listExchangeRateProposals(aeId: string) {
    return this.requestJson<Batch3ExchangeRateProposal[]>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/exchange-rate-proposals`
    );
  }

  proposeExchangeRate(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Batch3ExchangeRateProposal>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/exchange-rate-proposals`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  reviewExchangeRateProposal(
    aeId: string,
    proposalId: string,
    payload: { readonly decision: "approved" | "rejected"; readonly review_note?: string },
    idempotencyKey?: string
  ) {
    return this.requestJson<Record<string, unknown>>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/exchange-rate-proposals/${encodeURIComponent(proposalId)}/review`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  listFxRevaluations(aeId: string) {
    return this.requestJson<Batch3FxRevaluationBatch[]>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/fx-revaluations`
    );
  }

  createFxRevaluation(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Batch3FxRevaluationBatch>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/fx-revaluations`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  getFxRevaluation(aeId: string, batchId: string) {
    return this.requestJson<Batch3FxRevaluationBatch>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/fx-revaluations/${encodeURIComponent(batchId)}`
    );
  }

  transitionFxRevaluation(
    aeId: string,
    batchId: string,
    payload: { readonly action: "review" | "approve" | "post"; readonly confirm_post?: boolean },
    idempotencyKey?: string
  ) {
    return this.requestJson<Batch3FxRevaluationBatch>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/fx-revaluations/${encodeURIComponent(batchId)}/transition`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  reverseFxRevaluation(
    aeId: string,
    batchId: string,
    payload: { readonly reversal_date: string; readonly reason: string },
    idempotencyKey?: string
  ) {
    return this.requestJson<Record<string, unknown>>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/fx-revaluations/${encodeURIComponent(batchId)}/reverse`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  listFiscalPeriodsDetail(aeId: string) {
    return this.requestJson<Batch3FiscalPeriodDetail[]>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/fiscal-periods`
    );
  }

  previewFiscalPeriodClose(aeId: string, periodId: string) {
    return this.requestJson<Batch3PeriodClosePreview>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/fiscal-periods/${encodeURIComponent(periodId)}/close-preview`
    );
  }

  closeFiscalPeriod(
    aeId: string,
    periodId: string,
    payload: { readonly exception_override?: { readonly reason: string; readonly expires_at_utc: string } } = {},
    idempotencyKey?: string
  ) {
    return this.requestJson<Record<string, unknown>>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/fiscal-periods/${encodeURIComponent(periodId)}/close`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  annualCloseFiscalPeriod(
    aeId: string,
    periodId: string,
    payload: { readonly closing_date: string; readonly description?: string },
    idempotencyKey?: string
  ) {
    return this.requestJson<Record<string, unknown>>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/fiscal-periods/${encodeURIComponent(periodId)}/annual-close`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  requestReopenFiscalPeriod(aeId: string, periodId: string, reason: string, idempotencyKey?: string) {
    return this.requestJson<Record<string, unknown>>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/fiscal-periods/${encodeURIComponent(periodId)}/reopen-requests`,
      { accountingEntityId: aeId, payload: { reason }, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  reopenFiscalPeriod(
    aeId: string,
    periodId: string,
    payload: { readonly reopen_request_id?: string; readonly reason: string },
    idempotencyKey?: string
  ) {
    return this.requestJson<Record<string, unknown>>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/fiscal-periods/${encodeURIComponent(periodId)}/reopen`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  lockFiscalPeriod(aeId: string, periodId: string, idempotencyKey?: string) {
    return this.requestJson<Record<string, unknown>>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/fiscal-periods/${encodeURIComponent(periodId)}/lock`,
      { accountingEntityId: aeId, payload: { confirm_lock: true }, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  getExtendedTrialBalance(aeId: string, params?: { fiscalPeriodId?: string; startDate?: string; endDate?: string; asOfDate?: string }) {
    const q = new URLSearchParams();
    if (params?.fiscalPeriodId) q.set("fiscal_period_id", params.fiscalPeriodId);
    if (params?.startDate) q.set("start_date", params.startDate);
    if (params?.endDate) q.set("end_date", params.endDate);
    if (params?.asOfDate) q.set("as_of_date", params.asOfDate);
    const qs = q.toString() ? `?${q.toString()}` : "";
    return this.requestJson<Batch3ExtendedTrialBalanceReport>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/reports/trial-balance/extended${qs}`
    );
  }

  getIncomeStatement(aeId: string, params?: { fiscalPeriodId?: string; startDate?: string; endDate?: string }) {
    const q = new URLSearchParams();
    if (params?.fiscalPeriodId) q.set("fiscal_period_id", params.fiscalPeriodId);
    if (params?.startDate) q.set("start_date", params.startDate);
    if (params?.endDate) q.set("end_date", params.endDate);
    const qs = q.toString() ? `?${q.toString()}` : "";
    return this.requestJson<Batch3IncomeStatementReport>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/reports/income-statement${qs}`
    );
  }

  getBalanceSheet(aeId: string, params?: { fiscalPeriodId?: string; asOfDate?: string }) {
    const q = new URLSearchParams();
    if (params?.fiscalPeriodId) q.set("fiscal_period_id", params.fiscalPeriodId);
    if (params?.asOfDate) q.set("as_of_date", params.asOfDate);
    const qs = q.toString() ? `?${q.toString()}` : "";
    return this.requestJson<Batch3BalanceSheetReport>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/reports/balance-sheet${qs}`
    );
  }

  getGeneralLedgerStatement(aeId: string, params?: { accountId?: string; startDate?: string; endDate?: string }) {
    const q = new URLSearchParams();
    if (params?.accountId) q.set("account_id", params.accountId);
    if (params?.startDate) q.set("start_date", params.startDate);
    if (params?.endDate) q.set("end_date", params.endDate);
    const qs = q.toString() ? `?${q.toString()}` : "";
    return this.requestJson<Batch3GeneralLedgerReport>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/reports/general-ledger${qs}`
    );
  }

  getCashFlowStatement(aeId: string, params?: { fiscalPeriodId?: string; startDate?: string; endDate?: string }) {
    const q = new URLSearchParams();
    if (params?.fiscalPeriodId) q.set("fiscal_period_id", params.fiscalPeriodId);
    if (params?.startDate) q.set("start_date", params.startDate);
    if (params?.endDate) q.set("end_date", params.endDate);
    const qs = q.toString() ? `?${q.toString()}` : "";
    return this.requestJson<Batch3CashFlowReport>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/reports/cash-flow${qs}`
    );
  }

  exportFinancialReportCsv(
    aeId: string,
    payload: {
      readonly report_type: "trial_balance" | "income_statement" | "balance_sheet" | "general_ledger" | "cash_flow";
      readonly locale: "ar" | "en";
      readonly fiscal_period_id?: string;
      readonly start_date?: string;
      readonly end_date?: string;
      readonly as_of_date?: string;
      readonly account_id?: string;
    }
  ) {
    return this.requestJson<Batch3CsvExportResult>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/reports/export-csv`,
      { accountingEntityId: aeId, payload, wrapCommandEnvelope: false }
    );
  }

  // --- Wave 2A: Onboarding, Workspaces & Invitations ---
  async getMeWorkspaces() {
    const token = await this.resolveBearerToken();
    if (!token) {
      return {
        ok: false,
        status: 401,
        errorMessage: "Unauthenticated: No Firebase ID Token available",
      };
    }
    const res = await this.requestJson<MeWorkspacesResult>("GET", "/api/v1/me/workspaces");
    if (res.ok && res.data) {
      const raw = res.data as any;
      const rawWorkspaces = Array.isArray(raw.workspaces) ? raw.workspaces : [];
      const normalizedWorkspaces: WorkspaceItemSummary[] = rawWorkspaces.map((ws: any) => {
        const wsId = ws.id ?? ws.workspace_id ?? "";
        const wsName = ws.display_name ?? ws.workspace_name ?? "";
        const rawEntities = Array.isArray(ws.accounting_entities)
          ? ws.accounting_entities
          : Array.isArray(ws.entities)
          ? ws.entities
          : [];
        const entities = rawEntities.map((ent: any) => ({
          id: ent.id ?? ent.accounting_entity_id ?? "",
          accounting_entity_id: ent.id ?? ent.accounting_entity_id ?? "",
          entity_code: ent.entity_code ?? (ent.id ? String(ent.id).substring(0, 8) : ""),
          legal_name: ent.legal_name ?? ent.display_name ?? ent.entity_name ?? "",
          display_name: ent.display_name ?? ent.entity_name ?? ent.legal_name ?? "",
          entity_role: ent.role_code ?? ent.entity_role ?? "viewer",
          role_code: ent.role_code ?? ent.entity_role ?? "viewer",
          base_currency_code: ent.base_currency_code ?? "",
          profile_mode: ent.entity_profile_mode ?? ent.profile_mode ?? "PERSONAL",
          entity_profile_mode: ent.entity_profile_mode ?? ent.profile_mode ?? "PERSONAL",
        }));
        return {
          id: wsId,
          workspace_id: wsId,
          display_name: wsName,
          workspace_name: wsName,
          workspace_type: ws.workspace_type ?? "personal",
          workspace_role: ws.role_code ?? ws.workspace_role ?? "viewer",
          role_code: ws.role_code ?? ws.workspace_role ?? "viewer",
          accounting_entities: entities,
          entities,
        };
      });

      return {
        ...res,
        data: {
          ...raw,
          workspaces: normalizedWorkspaces,
        },
      };
    }
    return res;
  }

  async onboardBootstrap(payload: OnboardBootstrapRequest) {
    const res = await this.requestJson<OnboardBootstrapResult>("POST", "/api/v1/onboarding/bootstrap", {
      payload,
      wrapCommandEnvelope: false,
    });
    if (res.ok && res.data) {
      const d = res.data as any;
      const wsId = d.workspace?.id ?? d.workspace_id ?? "";
      const wsName = d.workspace?.display_name ?? d.workspace_name ?? "";
      const aeId = d.accounting_entity?.id ?? d.accounting_entity_id ?? "";
      const lName = d.accounting_entity?.display_name ?? d.accounting_entity?.entity_name ?? d.legal_name ?? wsName;
      const pMode = d.accounting_entity?.entity_profile_mode ?? d.profile_mode ?? "PERSONAL";
      const bCurr = d.accounting_entity?.base_currency_code ?? d.base_currency ?? "";
      return {
        ...res,
        data: {
          ...d,
          workspace_id: wsId,
          workspace_name: wsName,
          accounting_entity_id: aeId,
          legal_name: lName,
          profile_mode: pMode,
          base_currency: bCurr,
        },
      };
    }
    return res;
  }

  updateEntityProfileMode(
    aeId: string,
    payload: {
      readonly entity_profile_mode: EntityProfileMode;
    }
  ) {
    return this.requestJson<{ readonly ok: boolean; readonly data?: Record<string, unknown> }>(
      "PATCH",
      `/api/v1/entities/${encodeURIComponent(aeId)}/profile-mode`,
      { accountingEntityId: aeId, payload, wrapCommandEnvelope: false }
    );
  }

  switchProfileMode(payload: {
    readonly target_profile_mode: EntityProfileMode | "FREELANCER_MICRO" | "DISTRIBUTED_RETAIL_ENTERPRISE" | "HOLDING_CONGLOMERATE";
    readonly reason?: string;
  }) {
    return this.requestJson<{ readonly updated: boolean; readonly active_profile_mode: string }>(
      "POST",
      "/api/v1/me/profile-mode",
      { payload, wrapCommandEnvelope: false }
    );
  }

  createInvitation(
    aeId: string,
    payload: {
      readonly invited_email: string;
      readonly role_code: "owner" | "admin" | "accountant" | "operator" | "viewer";
    }
  ) {
    return this.requestJson<EntityInvitationItem & { readonly invite_token?: string }>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/invitations`,
      { accountingEntityId: aeId, payload, wrapCommandEnvelope: false }
    );
  }

  listInvitations(aeId: string) {
    return this.requestJson<{ readonly invitations: readonly EntityInvitationItem[] } | readonly EntityInvitationItem[]>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/invitations`
    );
  }

  revokeInvitation(aeId: string, invitationId: string) {
    return this.requestJson<EntityInvitationItem>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/invitations/${encodeURIComponent(invitationId)}/revoke`,
      { accountingEntityId: aeId, wrapCommandEnvelope: false }
    );
  }

  acceptInvitation(payload: { readonly invite_token: string }) {
    return this.requestJson<{ readonly accepted: boolean; readonly membership_id: string }>(
      "POST",
      "/api/v1/invitations/accept",
      { payload, wrapCommandEnvelope: false }
    );
  }

  listEntityMembers(aeId: string) {
    return this.requestJson<{ readonly members: readonly EntityMemberItem[] } | readonly EntityMemberItem[]>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/members`
    );
  }

  updateEntityMember(
    aeId: string,
    membershipId: string,
    payload: {
      readonly role_code?: "owner" | "admin" | "accountant" | "operator" | "viewer";
      readonly status?: "active" | "suspended" | "revoked";
    }
  ) {
    return this.requestJson<EntityMemberItem>(
      "PATCH",
      `/api/v1/entities/${encodeURIComponent(aeId)}/members/${encodeURIComponent(membershipId)}`,
      { accountingEntityId: aeId, payload, wrapCommandEnvelope: false }
    );
  }

  // --- Wave 2B: Barcodes, Batches & Notifications ---
  lookupBarcode(aeId: string, barcode: string) {
    return this.requestJson<BarcodeLookupResult>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/items/by-barcode/${encodeURIComponent(barcode)}`
    );
  }

  createBarcode(
    aeId: string,
    itemId: string,
    payload: {
      readonly barcode: string;
      readonly barcode_format?: string;
      readonly is_primary?: boolean;
      readonly package_name?: string | null;
      readonly uom_id?: string | null;
      readonly conversion_numerator?: string;
      readonly conversion_denominator?: string;
      readonly unit_price_minor?: string | null;
      readonly unit_cost_minor?: string | null;
      readonly is_active?: boolean;
    }
  ) {
    return this.requestJson<WebItemBarcode>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/items/${encodeURIComponent(itemId)}/barcodes`,
      { accountingEntityId: aeId, payload, wrapCommandEnvelope: false }
    );
  }

  listBatches(
    aeId: string,
    filters?: {
      readonly itemId?: string;
      readonly warehouseId?: string;
      readonly status?: string;
    }
  ) {
    const q = new URLSearchParams();
    if (filters?.itemId) q.set("item_id", filters.itemId);
    if (filters?.warehouseId) q.set("warehouse_id", filters.warehouseId);
    if (filters?.status) q.set("status", filters.status);
    const qs = q.toString() ? `?${q.toString()}` : "";
    return this.requestJson<readonly WebItemBatch[]>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/batches${qs}`
    );
  }

  createBatch(
    aeId: string,
    payload: {
      readonly item_id: string;
      readonly warehouse_id: string;
      readonly lot_number: string;
      readonly status?: BatchStatus;
      readonly quantity_on_hand_scaled: string;
      readonly reserved_quantity_scaled?: string;
      readonly unit_scale?: number;
      readonly production_date?: string | null;
      readonly received_date: string;
      readonly expiry_date?: string | null;
      readonly supplier_party_id?: string | null;
      readonly source_document_type?: string | null;
      readonly source_document_id?: string | null;
    }
  ) {
    return this.requestJson<WebItemBatch>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/batches`,
      { accountingEntityId: aeId, payload, wrapCommandEnvelope: false }
    );
  }

  updateBatch(
    aeId: string,
    batchId: string,
    payload: {
      readonly status?: BatchStatus;
      readonly production_date?: string | null;
      readonly expiry_date?: string | null;
      readonly quantity_on_hand_scaled?: string;
      readonly reserved_quantity_scaled?: string;
      readonly supplier_party_id?: string | null;
      readonly source_document_type?: string | null;
      readonly source_document_id?: string | null;
    }
  ) {
    return this.requestJson<WebItemBatch>(
      "PATCH",
      `/api/v1/entities/${encodeURIComponent(aeId)}/batches/${encodeURIComponent(batchId)}`,
      { accountingEntityId: aeId, payload, wrapCommandEnvelope: false }
    );
  }

  fefoAllocatePreview(
    aeId: string,
    payload: {
      readonly item_id: string;
      readonly warehouse_id?: string;
      readonly requested_quantity_scaled: string;
      readonly as_of_date?: string;
    }
  ) {
    return this.requestJson<FefoAllocatePreviewResult>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/batches/fefo-allocate-preview`,
      { accountingEntityId: aeId, payload, wrapCommandEnvelope: false }
    );
  }

  async getMyNotificationPreferences(accountingEntityId?: string | null) {
    const token = await this.resolveBearerToken();
    if (!token) {
      return {
        ok: false,
        status: 401,
        errorMessage: "Unauthenticated: No Firebase ID Token available",
      };
    }
    const qs = accountingEntityId
      ? `?accounting_entity_id=${encodeURIComponent(accountingEntityId)}`
      : "";
    return this.requestJson<WebNotificationPreferences>(
      "GET",
      `/api/v1/me/notification-preferences${qs}`
    );
  }

  updateMyNotificationPreferences(
    payload: Partial<WebNotificationPreferences>,
    accountingEntityId?: string | null
  ) {
    const qs = accountingEntityId
      ? `?accounting_entity_id=${encodeURIComponent(accountingEntityId)}`
      : "";
    return this.requestJson<WebNotificationPreferences>(
      "PUT",
      `/api/v1/me/notification-preferences${qs}`,
      { payload, wrapCommandEnvelope: false }
    );
  }

  async listMyNotifications(params?: {
    readonly accountingEntityId?: string;
    readonly category?: string;
    readonly status?: string;
    readonly limit?: number;
  }) {
    const token = await this.resolveBearerToken();
    if (!token) {
      return {
        ok: false,
        status: 401,
        errorMessage: "Unauthenticated: No Firebase ID Token available",
      };
    }
    const q = new URLSearchParams();
    if (params?.accountingEntityId) q.set("accounting_entity_id", params.accountingEntityId);
    if (params?.category) q.set("category", params.category);
    if (params?.status) q.set("status", params.status);
    if (params?.limit) q.set("limit", String(params.limit));
    const qs = q.toString() ? `?${q.toString()}` : "";
    return this.requestJson<readonly WebNotification[]>("GET", `/api/v1/me/notifications${qs}`);
  }

  markMyNotificationRead(notificationId: string) {
    return this.requestJson<WebNotification>(
      "POST",
      `/api/v1/me/notifications/${encodeURIComponent(notificationId)}/read`,
      { wrapCommandEnvelope: false }
    );
  }

  dismissMyNotification(notificationId: string) {
    return this.requestJson<WebNotification>(
      "POST",
      `/api/v1/me/notifications/${encodeURIComponent(notificationId)}/dismiss`,
      { wrapCommandEnvelope: false }
    );
  }

  markAllMyNotificationsRead() {
    return this.requestJson<{ readonly updated_count: number }>(
      "POST",
      "/api/v1/me/notifications/read-all",
      { wrapCommandEnvelope: false }
    );
  }

  // --- E3 Commercial: Price Tiers (neutral domain label; module numbering remains owner-governed) ---
  listPriceTiers(aeId: string, itemId?: string) {
    const query = new URLSearchParams();
    if (itemId) query.set("item_id", itemId);
    const suffix = query.toString() ? "?" + query.toString() : "";
    return this.requestJson<E3PriceTierListResponse>(
      "GET",
      "/api/v1/entities/" + encodeURIComponent(aeId) + "/price-tiers" + suffix
    );
  }

  createPriceTier(
    aeId: string,
    payload: {
      readonly item_id: string;
      readonly tier_code: string;
      readonly currency_code: string;
      readonly min_qty_scaled: string;
      readonly unit_price_minor: string;
    },
    idempotencyKey?: string
  ) {
    return this.requestJson<E3PriceTier>(
      "POST",
      "/api/v1/entities/" + encodeURIComponent(aeId) + "/price-tiers",
      {
        accountingEntityId: aeId,
        payload,
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  resolvePriceTier(
    aeId: string,
    params: {
      readonly itemId: string;
      readonly currencyCode: string;
      readonly qtyScaled: string;
      readonly tierCode?: string;
    }
  ) {
    const query = new URLSearchParams({
      item_id: params.itemId,
      currency_code: params.currencyCode,
      qty_scaled: params.qtyScaled,
    });
    if (params.tierCode?.trim()) query.set("tier_code", params.tierCode.trim());
    return this.requestJson<E3PriceTierResolveResponse>(
      "GET",
      "/api/v1/entities/" + encodeURIComponent(aeId) + "/price-tiers/resolve?" + query.toString()
    );
  }


  // --- E3 M13: Recurring Billing & Installment Schedules ---
  listRecurringTemplates(aeId: string) {
    return this.requestJson<{ readonly items: readonly E3RecurringTemplate[] }>("GET", "/api/v1/entities/" + encodeURIComponent(aeId) + "/recurring-templates");
  }
  createRecurringTemplate(aeId: string, payload: {
    readonly template_code: string;
    readonly document_kind: E3RecurringTemplate["document_kind"];
    readonly cadence: E3RecurringTemplate["cadence"];
    readonly next_run_date: string;
    readonly currency_code: string;
    readonly amount_minor: string;
    readonly document_payload: Record<string, unknown>;
  }, idempotencyKey?: string) {
    return this.requestJson<E3RecurringTemplate>("POST", "/api/v1/entities/" + encodeURIComponent(aeId) + "/recurring-templates", { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }
  runDueRecurringTemplates(aeId: string, payload: { readonly as_of_date?: string; readonly limit?: number }, idempotencyKey?: string) {
    return this.requestJson<{ readonly claimed: number; readonly results: readonly Record<string, unknown>[] }>("POST", "/api/v1/entities/" + encodeURIComponent(aeId) + "/recurring-templates/run-due", { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }
  listInstallmentSchedules(aeId: string, filter?: { readonly sourceTable?: E3InstallmentSchedule["source_table"]; readonly sourceId?: string }) {
    const query = new URLSearchParams();
    if (filter?.sourceTable) query.set("source_table", filter.sourceTable);
    if (filter?.sourceId) query.set("source_id", filter.sourceId);
    const suffix = query.toString() ? "?" + query.toString() : "";
    return this.requestJson<{ readonly items: readonly E3InstallmentSchedule[] }>("GET", "/api/v1/entities/" + encodeURIComponent(aeId) + "/installment-schedules" + suffix);
  }
  createInstallmentSchedule(aeId: string, payload: { readonly source_table: E3InstallmentSchedule["source_table"]; readonly source_id: string; readonly installment_no: number; readonly due_date: string; readonly currency_code: string; readonly amount_due_minor: string }, idempotencyKey?: string) {
    return this.requestJson<E3InstallmentSchedule>("POST", "/api/v1/entities/" + encodeURIComponent(aeId) + "/installment-schedules", { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }
  recordInstallmentPayment(aeId: string, scheduleId: string, payload: {
    readonly amount_paid_minor: string;
    readonly fiscal_period_id: string;
    readonly payment_date: string;
    readonly exchange_rate?: string;
    readonly cash_account_id?: string | null;
    readonly bank_account_id?: string | null;
    readonly payment_method?: "cash" | "bank_transfer" | "cheque" | "card" | "other";
    readonly reference?: string | null;
    readonly provider_confirmation_status?: "not_applicable" | "pending_confirmation" | "confirmed" | "failed";
    readonly notes?: string | null;
  }, idempotencyKey?: string) {
    return this.requestJson<E3InstallmentSchedule>("POST", "/api/v1/entities/" + encodeURIComponent(aeId) + "/installment-schedules/" + encodeURIComponent(scheduleId) + "/pay", { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }

  // --- E3 M07/M08/M09/M11/M14/M56 tenant-scoped workspaces ---
  listQuotations(aeId: string) {
    return this.requestJson<{ readonly items: readonly Record<string, unknown>[] }>("GET", "/api/v1/entities/" + encodeURIComponent(aeId) + "/quotations");
  }
  createQuotation(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Record<string, unknown>>("POST", "/api/v1/entities/" + encodeURIComponent(aeId) + "/quotations", { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }
  createQuotationRevision(aeId: string, quotationId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Record<string, unknown>>("POST", "/api/v1/entities/" + encodeURIComponent(aeId) + "/quotations/" + encodeURIComponent(quotationId) + "/revisions", { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }
  transitionQuotation(aeId: string, quotationId: string, payload: { readonly target_status: "sent" | "accepted" | "expired" }, idempotencyKey?: string) {
    return this.requestJson<Record<string, unknown>>("POST", "/api/v1/entities/" + encodeURIComponent(aeId) + "/quotations/" + encodeURIComponent(quotationId) + "/transition", { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }
  convertQuotationToOrder(aeId: string, quotationId: string, payload: { readonly order_date: string }, idempotencyKey?: string) {
    return this.requestJson<Record<string, unknown>>("POST", "/api/v1/entities/" + encodeURIComponent(aeId) + "/quotations/" + encodeURIComponent(quotationId) + "/convert-to-order", { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }
  listSalesOrders(aeId: string) {
    return this.requestJson<{ readonly items: readonly Record<string, unknown>[] }>("GET", "/api/v1/entities/" + encodeURIComponent(aeId) + "/sales-orders");
  }
  createSalesOrder(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Record<string, unknown>>("POST", "/api/v1/entities/" + encodeURIComponent(aeId) + "/sales-orders", { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }
  transitionSalesOrder(aeId: string, orderId: string, payload: { readonly target_status: "open" | "cancelled" }, idempotencyKey?: string) {
    return this.requestJson<Record<string, unknown>>("POST", "/api/v1/entities/" + encodeURIComponent(aeId) + "/sales-orders/" + encodeURIComponent(orderId) + "/transition", { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }
  listPosSessions(aeId: string) {
    return this.requestJson<{ readonly items: readonly Record<string, unknown>[] }>("GET", "/api/v1/entities/" + encodeURIComponent(aeId) + "/pos/sessions");
  }
  listPosOrders(aeId: string, sessionId?: string) {
    const query = sessionId ? "?pos_session_id=" + encodeURIComponent(sessionId) : "";
    return this.requestJson<{ readonly items: readonly Record<string, unknown>[] }>("GET", "/api/v1/entities/" + encodeURIComponent(aeId) + "/pos/orders" + query);
  }
  openPosSession(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Record<string, unknown>>("POST", "/api/v1/entities/" + encodeURIComponent(aeId) + "/pos/sessions", { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }
  closePosSession(aeId: string, sessionId: string, payload: { readonly closing_counted_minor: string }, idempotencyKey?: string) {
    return this.requestJson<Record<string, unknown>>("POST", "/api/v1/entities/" + encodeURIComponent(aeId) + "/pos/sessions/" + encodeURIComponent(sessionId) + "/close", { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }
  checkoutPosOrder(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Record<string, unknown>>("POST", "/api/v1/entities/" + encodeURIComponent(aeId) + "/pos/checkout", { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }
  createSalesDelivery(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Record<string, unknown>>("POST", "/api/v1/entities/" + encodeURIComponent(aeId) + "/sales-deliveries", { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }
  listPurchaseOrders(aeId: string) {
    return this.requestJson<{ readonly items: readonly Record<string, unknown>[] }>("GET", "/api/v1/entities/" + encodeURIComponent(aeId) + "/purchase-orders");
  }
  createPurchaseOrder(aeId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return this.requestJson<Record<string, unknown>>("POST", "/api/v1/entities/" + encodeURIComponent(aeId) + "/purchase-orders", { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }
  transitionPurchaseOrder(aeId: string, orderId: string, payload: { readonly target_status: "approved" | "open" | "received" | "cancelled" }, idempotencyKey?: string) {
    return this.requestJson<Record<string, unknown>>("POST", "/api/v1/entities/" + encodeURIComponent(aeId) + "/purchase-orders/" + encodeURIComponent(orderId) + "/transition", { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }
  listBackupJobs(aeId: string) {
    return this.requestJson<{ readonly items: readonly E3BackupJob[] }>("GET", "/api/v1/entities/" + encodeURIComponent(aeId) + "/backup-jobs");
  }
  getBackupJob(aeId: string, jobId: string) {
    return this.requestJson<E3BackupJob>("GET", "/api/v1/entities/" + encodeURIComponent(aeId) + "/backup-jobs/" + encodeURIComponent(jobId));
  }
  createBackupJob(aeId: string, payload: { readonly notes?: string | null }, idempotencyKey?: string) {
    return this.requestJson<E3BackupJob>("POST", "/api/v1/entities/" + encodeURIComponent(aeId) + "/backup-jobs", { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }
  verifyBackupRestore(aeId: string, jobId: string, payload: { readonly notes?: string | null }, idempotencyKey?: string) {
    return this.requestJson<Record<string, unknown>>("POST", "/api/v1/entities/" + encodeURIComponent(aeId) + "/backup-jobs/" + encodeURIComponent(jobId) + "/verify-restore", { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }

  // --- E3 CRM: lead and opportunity intake (read/create contract only) ---
  listCrmLeads(aeId: string) {
    return this.requestJson<E3CrmLeadListResponse>(
      "GET",
      "/api/v1/entities/" + encodeURIComponent(aeId) + "/crm/leads"
    );
  }

  createCrmLead(
    aeId: string,
    payload: {
      readonly lead_code?: string;
      readonly contact_name: string;
      readonly organization_name?: string;
    },
    idempotencyKey?: string
  ) {
    return this.requestJson<E3CrmLead>(
      "POST",
      "/api/v1/entities/" + encodeURIComponent(aeId) + "/crm/leads",
      {
        accountingEntityId: aeId,
        payload,
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  listCrmOpportunities(aeId: string) {
    return this.requestJson<E3CrmOpportunityListResponse>(
      "GET",
      "/api/v1/entities/" + encodeURIComponent(aeId) + "/crm/opportunities"
    );
  }

  createCrmOpportunity(
    aeId: string,
    payload: {
      readonly lead_id?: string;
      readonly party_link_id?: string;
      readonly title: string;
      readonly currency_code: string;
      readonly expected_value_minor: string;
      readonly probability_bps?: number;
    },
    idempotencyKey?: string
  ) {
    return this.requestJson<E3CrmOpportunity>(
      "POST",
      "/api/v1/entities/" + encodeURIComponent(aeId) + "/crm/opportunities",
      {
        accountingEntityId: aeId,
        payload,
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  // --- M44 Resource Bookings ---
  listBookingResources(aeId: string, includeInactive = false) {
    const query = includeInactive ? "?include_inactive=true" : "";
    return this.requestJson<M44BookingResourceListResponse>("GET", `/api/v1/entities/${encodeURIComponent(aeId)}/booking-resources${query}`);
  }
  createBookingResource(aeId: string, payload: {
    readonly resource_code: string; readonly name: string; readonly currency_code: string;
    readonly slot_rate_minor: string; readonly slot_minutes?: number;
    readonly tax_rate_id?: string; readonly tax_category?: "exempt" | "zero_rated" | "out_of_scope";
  }, idempotencyKey?: string) {
    return this.requestJson<M44BookingResource>("POST", `/api/v1/entities/${encodeURIComponent(aeId)}/booking-resources`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }
  updateBookingResource(aeId: string, resourceId: string, payload: {
    readonly name?: string; readonly currency_code?: string; readonly slot_rate_minor?: string;
    readonly slot_minutes?: number; readonly tax_rate_id?: string | null;
    readonly tax_category?: "exempt" | "zero_rated" | "out_of_scope" | null;
  }, expectedVersion: number, idempotencyKey?: string) {
    return this.requestJson<M44BookingResource>("PATCH", `/api/v1/entities/${encodeURIComponent(aeId)}/booking-resources/${encodeURIComponent(resourceId)}`,
      { accountingEntityId: aeId, payload, expectedVersion, idempotencyKey, wrapCommandEnvelope: true });
  }
  deactivateBookingResource(aeId: string, resourceId: string, expectedVersion: number, idempotencyKey?: string) {
    return this.requestJson<M44BookingResource>("POST", `/api/v1/entities/${encodeURIComponent(aeId)}/booking-resources/${encodeURIComponent(resourceId)}/deactivate`,
      { accountingEntityId: aeId, payload: {}, expectedVersion, idempotencyKey, wrapCommandEnvelope: true });
  }
  listBookings(aeId: string, params: { readonly from_utc?: string; readonly to_utc?: string } = {}) {
    const q = new URLSearchParams();
    if (params.from_utc) q.set("from_utc", params.from_utc);
    if (params.to_utc) q.set("to_utc", params.to_utc);
    const query = q.toString() ? `?${q.toString()}` : "";
    return this.requestJson<M44BookingListResponse>("GET", `/api/v1/entities/${encodeURIComponent(aeId)}/bookings${query}`);
  }
  createBooking(aeId: string, payload: {
    readonly booking_resource_id: string; readonly party_link_id?: string;
    readonly starts_at_utc: string; readonly ends_at_utc: string; readonly status?: "tentative" | "confirmed";
  }, idempotencyKey?: string) {
    return this.requestJson<M44Booking>("POST", `/api/v1/entities/${encodeURIComponent(aeId)}/bookings`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }
  updateBooking(aeId: string, bookingId: string, payload: {
    readonly booking_resource_id?: string; readonly party_link_id?: string | null;
    readonly starts_at_utc?: string; readonly ends_at_utc?: string; readonly status?: "confirmed";
  }, expectedVersion: number, idempotencyKey?: string) {
    return this.requestJson<M44Booking>("PATCH", `/api/v1/entities/${encodeURIComponent(aeId)}/bookings/${encodeURIComponent(bookingId)}`,
      { accountingEntityId: aeId, payload, expectedVersion, idempotencyKey, wrapCommandEnvelope: true });
  }
  transitionBooking(aeId: string, bookingId: string, action: "check-in" | "check-out" | "cancel", expectedVersion: number, reason?: string, idempotencyKey?: string) {
    return this.requestJson<M44Booking>("POST", `/api/v1/entities/${encodeURIComponent(aeId)}/bookings/${encodeURIComponent(bookingId)}/${action}`,
      { accountingEntityId: aeId, payload: reason ? { reason } : {}, expectedVersion, idempotencyKey, wrapCommandEnvelope: true });
  }
  createBookingDraftInvoice(aeId: string, bookingId: string, payload: { readonly due_date: string; readonly notes?: string }, idempotencyKey?: string) {
    return this.requestJson<Record<string, unknown>>("POST", `/api/v1/bookings/${encodeURIComponent(bookingId)}/draft-invoice?ae_id=${encodeURIComponent(aeId)}`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }

  updateCrmLead(aeId: string, leadId: string, payload: { readonly contact_name?: string; readonly organization_name?: string | null; readonly stage?: "new" | "qualified" | "disqualified" }, expectedVersion: number, idempotencyKey?: string) {
    return this.requestJson<E3CrmLead>("PATCH", `/api/v1/entities/${encodeURIComponent(aeId)}/crm/leads/${encodeURIComponent(leadId)}`,
      { accountingEntityId: aeId, payload, expectedVersion, idempotencyKey, wrapCommandEnvelope: true });
  }
  convertCrmLead(aeId: string, leadId: string, payload: {
    readonly existing_party_link_id?: string;
    readonly new_party?: { readonly display_name: string; readonly tax_identifier?: string; readonly phone?: string; readonly email?: string; readonly currency_code?: string; readonly control_account_id?: string };
    readonly opportunity?: { readonly title: string; readonly currency_code: string; readonly expected_value_minor: string; readonly probability_bps?: number };
  }, expectedVersion: number, idempotencyKey?: string) {
    return this.requestJson<Record<string, unknown>>("POST", `/api/v1/entities/${encodeURIComponent(aeId)}/crm/leads/${encodeURIComponent(leadId)}/convert`,
      { accountingEntityId: aeId, payload, expectedVersion, idempotencyKey, wrapCommandEnvelope: true });
  }
  updateCrmOpportunity(aeId: string, opportunityId: string, payload: {
    readonly title?: string; readonly currency_code?: string; readonly expected_value_minor?: string;
    readonly probability_bps?: number; readonly stage?: "discovery" | "proposal" | "negotiation";
  }, expectedVersion: number, idempotencyKey?: string) {
    return this.requestJson<E3CrmOpportunity>("PATCH", `/api/v1/entities/${encodeURIComponent(aeId)}/crm/opportunities/${encodeURIComponent(opportunityId)}`,
      { accountingEntityId: aeId, payload, expectedVersion, idempotencyKey, wrapCommandEnvelope: true });
  }
  closeCrmOpportunity(aeId: string, opportunityId: string, targetStage: "won" | "lost", expectedVersion: number, idempotencyKey?: string) {
    return this.requestJson<E3CrmOpportunity>("POST", `/api/v1/entities/${encodeURIComponent(aeId)}/crm/opportunities/${encodeURIComponent(opportunityId)}/close`,
      { accountingEntityId: aeId, payload: { target_stage: targetStage }, expectedVersion, idempotencyKey, wrapCommandEnvelope: true });
  }

  evaluateAlerts(
    aeId: string,
    payload?: {
      readonly as_of_date?: string;
      readonly channel_dispatch?: "in_app_only" | "all_configured";
    }
  ) {
    return this.requestJson<EvaluateAlertsResult>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/notifications/evaluate-alerts`,
      { accountingEntityId: aeId, payload: payload ?? {}, wrapCommandEnvelope: false }
    );
  }

  // ===========================================================================
  // Wave 3 V1.0 Operational Closure (M01, M02, M03, AR/AP Aging, Statements, M45)
  // ===========================================================================

  listJournalEntries(
    aeId: string,
    params: {
      readonly from_date?: string;
      readonly to_date?: string;
      readonly fiscal_period_id?: string;
      readonly document_number?: string;
      readonly search?: string;
      readonly status?: "posted" | "reversal" | "reversed";
      readonly limit?: number;
      readonly offset?: number;
    } = {}
  ) {
    const q = new URLSearchParams();
    if (params.from_date) q.set("from_date", params.from_date);
    if (params.to_date) q.set("to_date", params.to_date);
    if (params.fiscal_period_id) q.set("fiscal_period_id", params.fiscal_period_id);
    if (params.document_number) q.set("document_number", params.document_number);
    if (params.search) q.set("search", params.search);
    if (params.status) q.set("status", params.status);
    if (params.limit !== undefined) q.set("limit", String(params.limit));
    if (params.offset !== undefined) q.set("offset", String(params.offset));
    const qs = q.toString() ? `?${q.toString()}` : "";
    return this.requestJson<Wave3JournalRegisterResponse>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/journal-entries${qs}`
    );
  }

  getJournalEntryDetail(aeId: string, entryId: string) {
    return this.requestJson<Wave3JournalEntryDetail>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/journal-entries/${encodeURIComponent(entryId)}`
    );
  }

  listAccounts(
    aeId: string,
    params: {
      readonly includeInactive?: boolean;
      readonly isActive?: boolean;
      readonly isPostable?: boolean;
      readonly accountClass?: string;
      readonly search?: string;
      readonly limit?: number;
      readonly offset?: number;
    } = {}
  ) {
    const q = new URLSearchParams();
    if (params.includeInactive) q.set("include_inactive", "true");
    if (params.isActive !== undefined) q.set("is_active", String(params.isActive));
    if (params.isPostable !== undefined) q.set("is_postable", String(params.isPostable));
    if (params.accountClass) q.set("account_class", params.accountClass);
    if (params.search) q.set("search", params.search);
    if (params.limit !== undefined) q.set("limit", String(params.limit));
    if (params.offset !== undefined) q.set("offset", String(params.offset));
    const qs = q.toString() ? `?${q.toString()}` : "";
    return this.requestJson<{
      accounting_entity_id: string;
      total_count: number;
      limit: number;
      offset: number;
      items: Wave3LedgerAccount[];
    }>("GET", `/api/v1/entities/${encodeURIComponent(aeId)}/accounts${qs}`);
  }

  createAccount(
    aeId: string,
    payload: {
      readonly code: string;
      readonly name: string;
      readonly account_class: Wave3LedgerAccount["account_class"];
      readonly normal_side: Wave3LedgerAccount["normal_side"];
      readonly currency_code: string;
      readonly parent_id?: string | null;
      readonly is_postable?: boolean;
      readonly is_fx_position?: boolean;
    },
    idempotencyKey?: string
  ) {
    return this.requestJson<Wave3LedgerAccount>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/accounts`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: false }
    );
  }

  updateAccount(
    aeId: string,
    accountId: string,
    payload: {
      readonly expected_version: number;
      readonly name?: string;
      readonly parent_id?: string | null;
      readonly is_postable?: boolean;
      readonly is_fx_position?: boolean;
    },
    idempotencyKey?: string
  ) {
    return this.requestJson<Wave3LedgerAccount>(
      "PATCH",
      `/api/v1/entities/${encodeURIComponent(aeId)}/accounts/${encodeURIComponent(accountId)}`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: false }
    );
  }

  deactivateAccount(
    aeId: string,
    accountId: string,
    payload: { readonly expected_version: number; readonly reason?: string },
    idempotencyKey?: string
  ) {
    return this.requestJson<Wave3LedgerAccount>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/accounts/${encodeURIComponent(accountId)}/deactivate`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: false }
    );
  }

  listPostingMaps(aeId: string) {
    return this.requestJson<{ accounting_entity_id: string; items: Wave3PostingMap[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/posting-maps`
    );
  }

  upsertPostingMap(
    aeId: string,
    mappingKey: string,
    payload: { readonly account_id: string; readonly is_active?: boolean },
    idempotencyKey?: string
  ) {
    return this.requestJson<Wave3PostingMap>(
      "PUT",
      `/api/v1/entities/${encodeURIComponent(aeId)}/posting-maps/${encodeURIComponent(mappingKey)}`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: false }
    );
  }

  createFiscalPeriod(
    aeId: string,
    payload: {
      readonly code: string;
      readonly name: string;
      readonly start_date: string;
      readonly end_date: string;
    },
    idempotencyKey?: string
  ) {
    return this.requestJson<Record<string, unknown>>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/fiscal-periods`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: false }
    );
  }

  listReceivables(
    aeId: string,
    params: { readonly as_of_date?: string; readonly party_link_id?: string; readonly limit?: number; readonly offset?: number } = {}
  ) {
    const q = new URLSearchParams();
    if (params.as_of_date) q.set("as_of_date", params.as_of_date);
    if (params.party_link_id) q.set("party_link_id", params.party_link_id);
    if (params.limit !== undefined) q.set("limit", String(params.limit));
    if (params.offset !== undefined) q.set("offset", String(params.offset));
    const qs = q.toString() ? `?${q.toString()}` : "";
    return this.requestJson<Wave3ReceivablesResponse>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/receivables${qs}`
    );
  }

  getCustomerStatement(aeId: string, customerId: string, params: { readonly from_date?: string; readonly to_date?: string } = {}) {
    const q = new URLSearchParams();
    if (params.from_date) q.set("from_date", params.from_date);
    if (params.to_date) q.set("to_date", params.to_date);
    const qs = q.toString() ? `?${q.toString()}` : "";
    return this.requestJson<Wave3CustomerStatement>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/customers/${encodeURIComponent(customerId)}/statement${qs}`
    );
  }

  getUnifiedAgingReport(
    aeId: string,
    params: {
      readonly ledger_type: "ar" | "ap";
      readonly as_of_date?: string;
      readonly party_link_id?: string;
      readonly limit?: number;
      readonly offset?: number;
    }
  ) {
    const q = new URLSearchParams({ ledger_type: params.ledger_type });
    if (params.as_of_date) q.set("as_of_date", params.as_of_date);
    if (params.party_link_id) q.set("party_link_id", params.party_link_id);
    if (params.limit !== undefined) q.set("limit", String(params.limit));
    if (params.offset !== undefined) q.set("offset", String(params.offset));
    return this.requestJson<Wave3UnifiedAgingReport>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/reports/aging?${q.toString()}`
    );
  }

  listApprovals(
    aeId: string,
    params: {
      readonly status?: "pending" | "approved" | "rejected" | "expired";
      readonly document_type?: string;
      readonly mine?: boolean;
      readonly limit?: number;
      readonly offset?: number;
    } = {}
  ) {
    const q = new URLSearchParams();
    if (params.status) q.set("status", params.status);
    if (params.document_type) q.set("document_type", params.document_type);
    if (params.mine) q.set("mine", "true");
    if (params.limit !== undefined) q.set("limit", String(params.limit));
    if (params.offset !== undefined) q.set("offset", String(params.offset));
    const qs = q.toString() ? `?${q.toString()}` : "";
    return this.requestJson<Wave3ApprovalsListResponse>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/approvals${qs}`
    );
  }

  submitApprovalRequest(
    aeId: string,
    payload: { readonly document_type: string; readonly document_id: string; readonly note?: string },
    idempotencyKey?: string
  ) {
    return this.requestJson<Wave3ApprovalItem>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/approvals/submit`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: false }
    );
  }

  getApprovalDetail(aeId: string, approvalId: string) {
    return this.requestJson<Wave3ApprovalItem>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/approvals/${encodeURIComponent(approvalId)}`
    );
  }

  decideApproval(
    aeId: string,
    approvalId: string,
    payload: { readonly decision: "approve" | "reject"; readonly note?: string; readonly expected_version?: number },
    idempotencyKey?: string
  ) {
    return this.requestJson<Wave3ApprovalItem>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/approvals/${encodeURIComponent(approvalId)}/decide`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: false }
    );
  }


  listApprovalWorkflows(aeId: string) {
    return this.requestJson<ApprovalWorkflowListResponse>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/approval-workflows`
    );
  }

  createApprovalWorkflow(aeId: string, payload: {
    readonly workflow_code: string;
    readonly document_type: string;
    readonly min_amount_minor: string;
    readonly steps: readonly { readonly required_role_code: "owner" | "admin" }[];
  }) {
    return this.requestJson<ApprovalWorkflowRecord>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/approval-workflows`,
      { accountingEntityId: aeId, payload, idempotencyKey: generateIdempotencyKey(), wrapCommandEnvelope: false }
    );
  }

  updateApprovalWorkflow(aeId: string, workflowId: string, payload: {
    readonly expected_version: number;
    readonly workflow_code: string;
    readonly document_type: string;
    readonly min_amount_minor: string;
    readonly steps: readonly { readonly required_role_code: "owner" | "admin" }[];
  }) {
    return this.requestJson<ApprovalWorkflowRecord>(
      "PATCH",
      `/api/v1/entities/${encodeURIComponent(aeId)}/approval-workflows/${encodeURIComponent(workflowId)}`,
      { accountingEntityId: aeId, payload, idempotencyKey: generateIdempotencyKey(), expectedVersion: payload.expected_version, wrapCommandEnvelope: false }
    );
  }

  setApprovalWorkflowActive(aeId: string, workflowId: string, expectedVersion: number, active: boolean) {
    return this.requestJson<ApprovalWorkflowRecord>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/approval-workflows/${encodeURIComponent(workflowId)}/${active ? "activate" : "deactivate"}`,
      { accountingEntityId: aeId, payload: { expected_version: expectedVersion }, idempotencyKey: generateIdempotencyKey(), expectedVersion, wrapCommandEnvelope: false }
    );
  }

  // --- Phase 2-D: Live V1.0 33-Module RBAC Manifest ---
  getV1ModuleManifest(aeId: string) {
    return this.requestJson<V1ModuleManifestResponse>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/modules/v1-manifest`
    );
  }

  // --- OD-2026-12-13-04: Private Profile Avatar & Entity Media Assets ---
  async getProfileAvatar(): Promise<ApiHttpResult<ProfileAvatarBinary>> {
    this.assertConfigured();
    assertOnlineForFinancialOperation(this.isOnline());
    const response = await this.executeWithAuthRetry(
      `${this.baseUrl}/api/v1/profile/avatar`,
      "GET",
      { Accept: "image/jpeg, image/png, image/webp, application/json" }
    );
    if (!response.ok) {
      const parsed = await response.json().catch(() => undefined);
      return {
        ok: false,
        status: response.status,
        errorCode:
          (parsed as { error?: { code?: string } } | undefined)?.error?.code ??
          `HTTP_${response.status}`,
        errorMessage:
          (parsed as { error?: { message?: string } } | undefined)?.error?.message ??
          response.statusText,
      };
    }
    const blob = await response.blob();
    const mimeType =
      response.headers.get("content-type")?.split(";")[0]?.trim() ||
      blob.type ||
      "application/octet-stream";
    return {
      ok: true,
      status: response.status,
      data: { blob, mimeType },
    };
  }

  uploadProfileAvatar(payload: UploadMediaImagePayload) {
    return this.requestJson<MediaAssetOutput>("PUT", "/api/v1/profile/avatar", {
      payload,
      wrapCommandEnvelope: false,
    });
  }

  uploadEntityLogo(aeId: string, payload: UploadEntityLogoPayload) {
    return this.requestJson<MediaAssetOutput>(
      "PUT",
      `/api/v1/entities/${encodeURIComponent(aeId)}/logo`,
      { accountingEntityId: aeId, payload, wrapCommandEnvelope: false }
    );
  }

  async getPrivateMediaAsset(
    aeId: string,
    assetId: string
  ): Promise<ApiHttpResult<PrivateMediaAssetResult>> {
    this.assertConfigured();
    assertOnlineForFinancialOperation(this.isOnline());
    const response = await this.executeWithAuthRetry(
      `${this.baseUrl}/api/v1/entities/${encodeURIComponent(aeId)}/media-assets/${encodeURIComponent(assetId)}`,
      "GET",
      {}
    );
    const parsed = (await response.json().catch(() => undefined)) as
      | {
          readonly data?: MediaAssetOutput;
          readonly content_base64?: string | null;
          readonly error?: { readonly code?: string; readonly message?: string };
        }
      | undefined;
    if (!response.ok || !parsed?.data) {
      return {
        ok: false,
        status: response.status,
        errorCode: parsed?.error?.code ?? `HTTP_${response.status}`,
        errorMessage: parsed?.error?.message ?? response.statusText,
      };
    }
    return {
      ok: true,
      status: response.status,
      data: {
        asset: parsed.data,
        content_base64: parsed.content_base64 ?? null,
      },
    };
  }

  // ===========================================================================
  // Wave E1 — Universal Foundation & Configuration Studio
  // ===========================================================================

  getUniversalCatalog(aeId: string) {
    return this.requestJson<UniversalCatalogResponse>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/modules/universal-catalog`
    );
  }

  setModuleEntitlement(
    aeId: string,
    moduleCode: string,
    payload: UpdateModuleEntitlementPayload,
    idempotencyKey?: string
  ) {
    return this.requestJson<ModuleEntitlementUpdateResult>(
      "PUT",
      `/api/v1/entities/${encodeURIComponent(aeId)}/modules/${encodeURIComponent(moduleCode)}/entitlement`,
      {
        accountingEntityId: aeId,
        payload,
        ...(idempotencyKey ? { idempotencyKey } : {}),
      }
    );
  }

  listConfigurations(aeId: string) {
    return this.requestJson<readonly ConfigurationEntryResponse[]>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/config`
    );
  }

  putConfiguration(
    aeId: string,
    payload: PutConfigurationEntryPayload,
    idempotencyKey?: string
  ) {
    return this.requestJson<ConfigurationEntryResponse>(
      "PUT",
      `/api/v1/entities/${encodeURIComponent(aeId)}/config`,
      {
        accountingEntityId: aeId,
        payload,
        ...(idempotencyKey ? { idempotencyKey } : {}),
      }
    );
  }

  resolveEffectiveConfig(aeId: string, namespace: string, key: string, siteId?: string | null) {
    const query = new URLSearchParams({ namespace, key });
    if (siteId) query.set("site_id", siteId);
    return this.requestJson<EffectiveConfigurationResponse>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/config/resolve?${query.toString()}`
    );
  }

  getQuotaStatus(aeId: string) {
    return this.requestJson<QuotaUsageStatusResponse>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/quotas/status`
    );
  }

  reserveQuota(aeId: string, payload: ReserveQuotaPayload, idempotencyKey?: string) {
    return this.requestJson<QuotaReservationResponse>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/quotas/reserve`,
      {
        accountingEntityId: aeId,
        payload,
        ...(idempotencyKey ? { idempotencyKey } : {}),
      }
    );
  }

  consumeQuota(aeId: string, payload: ConsumeQuotaPayload, idempotencyKey?: string) {
    return this.requestJson<{ readonly balance_after: string; readonly recorded_at_utc: string }>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/quotas/consume`,
      {
        accountingEntityId: aeId,
        payload,
        ...(idempotencyKey ? { idempotencyKey } : {}),
      }
    );
  }

  releaseQuota(aeId: string, reservationId: string, idempotencyKey?: string) {
    return this.requestJson<{ readonly released: boolean }>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/quotas/release/${encodeURIComponent(reservationId)}`,
      {
        accountingEntityId: aeId,
        payload: {},
        ...(idempotencyKey ? { idempotencyKey } : {}),
      }
    );
  }

  listCustomFieldDefs(aeId: string, targetEntityType: CustomFieldTargetEntity) {
    const query = new URLSearchParams({ target_entity_type: targetEntityType });
    return this.requestJson<readonly CustomFieldDefResponse[]>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/custom-fields/definitions?${query.toString()}`
    );
  }

  createCustomFieldDef(
    aeId: string,
    payload: CreateCustomFieldDefPayload,
    idempotencyKey?: string
  ) {
    return this.requestJson<CustomFieldDefResponse>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/custom-fields/definitions`,
      {
        accountingEntityId: aeId,
        payload,
        ...(idempotencyKey ? { idempotencyKey } : {}),
      }
    );
  }

  setCustomFieldValue(aeId: string, payload: SetCustomFieldValuePayload) {
    return this.requestJson<{ readonly success: boolean }>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/custom-fields/values`,
      {
        accountingEntityId: aeId,
        payload,
      }
    );
  }

  getCustomFieldValues(aeId: string, targetId: string) {
    return this.requestJson<Record<string, unknown>>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/custom-fields/values/${encodeURIComponent(targetId)}`
    );
  }

  listDeclarativeRules(aeId: string, targetEvent?: RuleTargetEvent) {
    const suffix = targetEvent
      ? `?${new URLSearchParams({ target_event: targetEvent }).toString()}`
      : "";
    return this.requestJson<readonly DeclarativeRuleResponse[]>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/rules${suffix}`
    );
  }

  createDeclarativeRule(
    aeId: string,
    payload: CreateDeclarativeRulePayload,
    idempotencyKey?: string
  ) {
    return this.requestJson<DeclarativeRuleResponse>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/rules`,
      {
        accountingEntityId: aeId,
        payload,
        ...(idempotencyKey ? { idempotencyKey } : {}),
      }
    );
  }

  evaluateDeclarativeRules(aeId: string, payload: EvaluateRulePayload) {
    return this.requestJson<readonly EvaluateRuleResult[]>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/rules/evaluate`,
      {
        accountingEntityId: aeId,
        payload,
      }
    );
  }

  listCompliancePacks() {
    return this.requestJson<readonly CompliancePackResponse[]>("GET", "/api/v1/compliance/packs");
  }

  listEntityComplianceSubscriptions(aeId: string) {
    return this.requestJson<readonly EntityComplianceSubscriptionResponse[]>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/compliance/subscriptions`
    );
  }

  subscribeCompliancePack(
    aeId: string,
    payload: SubscribeCompliancePackPayload,
    idempotencyKey?: string
  ) {
    return this.requestJson<EntityComplianceSubscriptionResponse>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/compliance/subscriptions`,
      {
        accountingEntityId: aeId,
        payload,
        ...(idempotencyKey ? { idempotencyKey } : {}),
      }
    );
  }

  enrollMyDevice(aeId: string, payload: EnrollDevicePayload, idempotencyKey?: string) {
    return this.requestJson<RegisteredDeviceResponse>(
      "POST",
      "/api/v1/profile/devices/enroll",
      {
        accountingEntityId: aeId,
        payload: {
          ...payload,
          accounting_entity_id: aeId,
        },
        ...(idempotencyKey ? { idempotencyKey } : {}),
      }
    );
  }

  listMyDevices() {
    return this.requestJson<readonly RegisteredDeviceResponse[]>("GET", "/api/v1/profile/devices");
  }

  createDeviceChallenge(payload: CreateDeviceChallengePayload) {
    return this.requestJson<DeviceChallengeResponse>("POST", "/api/v1/devices/challenge", {
      payload,
    });
  }

  verifyDeviceSignature(payload: VerifyDeviceSignaturePayload) {
    return this.requestJson<{ readonly valid: boolean; readonly device_id: string }>(
      "POST",
      "/api/v1/devices/verify-signature",
      {
        payload,
      }
    );
  }

  listEntityDevices(aeId: string) {
    return this.requestJson<readonly RegisteredDeviceResponse[]>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/devices`
    );
  }

  updateEntityDeviceStatus(
    aeId: string,
    deviceId: string,
    payload: UpdateDeviceStatusPayload,
    idempotencyKey?: string
  ) {
    return this.requestJson<RegisteredDeviceResponse>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/devices/${encodeURIComponent(deviceId)}/status`,
      {
        accountingEntityId: aeId,
        payload,
        ...(idempotencyKey ? { idempotencyKey } : {}),
      }
    );
  }

  // ===========================================================================
  // Wave E2 — Core Financials Completion (M03 Named Journals, Reversals, M06 Unified Parties)
  // ===========================================================================

  reverseJournalEntry(
    aeId: string,
    entryId: string,
    payload: {
      readonly fiscal_period_id: string;
      readonly reversal_date: string;
      readonly reason: string;
    },
    idempotencyKey?: string
  ) {
    return this.requestJson<Record<string, unknown>>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/journal-entries/${encodeURIComponent(entryId)}/reverse`,
      {
        accountingEntityId: aeId,
        payload,
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  listJournals(aeId: string, options: { readonly active_only?: boolean } = {}) {
    const qs = options.active_only ? "?active_only=true" : "";
    return this.requestJson<{ readonly accounting_entity_id: string; readonly journals: readonly JournalItem[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/journals${qs}`
    );
  }

  createJournal(
    aeId: string,
    payload: {
      readonly code: string;
      readonly name: string;
      readonly journal_type: JournalType;
      readonly is_active?: boolean;
    },
    idempotencyKey?: string
  ) {
    return this.requestJson<JournalItem>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/journals`,
      {
        accountingEntityId: aeId,
        payload,
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  updateJournal(
    aeId: string,
    journalId: string,
    expectedVersion: number | undefined,
    payload: {
      readonly name?: string;
      readonly journal_type?: JournalType;
      readonly is_active?: boolean;
    },
    idempotencyKey?: string
  ) {
    return this.requestJson<JournalItem>(
      "PATCH",
      `/api/v1/entities/${encodeURIComponent(aeId)}/journals/${encodeURIComponent(journalId)}`,
      {
        accountingEntityId: aeId,
        payload,
        expectedVersion,
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  listUnifiedParties(
    aeId: string,
    options: {
      readonly role?: "customer" | "supplier" | "both" | "unlinked";
      readonly q?: string;
    } = {}
  ) {
    const params = new URLSearchParams();
    if (options.role) params.set("role", options.role);
    if (options.q) params.set("q", options.q);
    const qs = params.toString() ? `?${params.toString()}` : "";
    return this.requestJson<{ readonly accounting_entity_id: string; readonly parties: readonly UnifiedPartyItem[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/parties${qs}`
    );
  }

  createUnifiedParty(
    aeId: string,
    payload: Record<string, unknown>,
    idempotencyKey?: string
  ) {
    return this.requestJson<UnifiedPartyItem>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/parties`,
      {
        accountingEntityId: aeId,
        payload,
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  updateUnifiedParty(
    aeId: string,
    partyIdentityId: string,
    expectedVersion: number | undefined,
    payload: Record<string, unknown>,
    idempotencyKey?: string
  ) {
    return this.requestJson<UnifiedPartyItem>(
      "PATCH",
      `/api/v1/entities/${encodeURIComponent(aeId)}/parties/${encodeURIComponent(partyIdentityId)}`,
      {
        accountingEntityId: aeId,
        payload,
        expectedVersion,
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  // ===========================================================================
  // Wave E4 Slice 1 — M35 Cost Centers & Dimensions + M36 Budgets & Variance
  // ===========================================================================

  listAnalyticalDimensions(aeId: string, includeInactive = false) {
    const query = includeInactive ? "?include_inactive=true" : "";
    return this.requestJson<{ items: readonly AnalyticalDimensionItem[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/dimensions${query}`
    );
  }

  createAnalyticalDimension(
    aeId: string,
    payload: CreateAnalyticalDimensionPayload,
    idempotencyKey?: string
  ) {
    return this.requestJson<AnalyticalDimensionItem>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/dimensions`,
      {
        accountingEntityId: aeId,
        payload,
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  updateAnalyticalDimension(
    aeId: string,
    dimensionId: string,
    expectedVersion: number | undefined,
    payload: UpdateAnalyticalDimensionPayload,
    idempotencyKey?: string
  ) {
    return this.requestJson<AnalyticalDimensionItem>(
      "PATCH",
      `/api/v1/entities/${encodeURIComponent(aeId)}/dimensions/${encodeURIComponent(dimensionId)}`,
      {
        accountingEntityId: aeId,
        payload,
        expectedVersion,
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  listCostCenters(aeId: string, includeInactive = false) {
    const query = includeInactive ? "?include_inactive=true" : "";
    return this.requestJson<{ items: readonly CostCenterItem[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/cost-centers${query}`
    );
  }

  getCostCenterSummary(aeId: string, fiscalPeriodId?: string) {
    const query = fiscalPeriodId?.trim()
      ? `?fiscal_period_id=${encodeURIComponent(fiscalPeriodId.trim())}`
      : "";
    return this.requestJson<CostCenterSummaryResponse>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/cost-centers/summary${query}`
    );
  }

  createCostCenter(
    aeId: string,
    payload: CreateCostCenterPayload,
    idempotencyKey?: string
  ) {
    return this.requestJson<CostCenterItem>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/cost-centers`,
      {
        accountingEntityId: aeId,
        payload,
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  updateCostCenter(
    aeId: string,
    costCenterId: string,
    expectedVersion: number | undefined,
    payload: UpdateCostCenterPayload,
    idempotencyKey?: string
  ) {
    return this.requestJson<CostCenterItem>(
      "PATCH",
      `/api/v1/entities/${encodeURIComponent(aeId)}/cost-centers/${encodeURIComponent(costCenterId)}`,
      {
        accountingEntityId: aeId,
        payload,
        expectedVersion,
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  deactivateCostCenter(
    aeId: string,
    costCenterId: string,
    reason?: string,
    idempotencyKey?: string
  ) {
    return this.requestJson<CostCenterItem>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/cost-centers/${encodeURIComponent(costCenterId)}/deactivate`,
      {
        accountingEntityId: aeId,
        payload: reason ? { reason } : {},
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  activateCostCenter(
    aeId: string,
    costCenterId: string,
    reason?: string,
    idempotencyKey?: string
  ) {
    return this.requestJson<CostCenterItem>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/cost-centers/${encodeURIComponent(costCenterId)}/activate`,
      {
        accountingEntityId: aeId,
        payload: reason ? { reason } : {},
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  listBudgets(aeId: string) {
    return this.requestJson<{ items: readonly BudgetItem[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/budgets`
    );
  }

  getBudget(aeId: string, budgetId: string) {
    return this.requestJson<BudgetItem>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/budgets/${encodeURIComponent(budgetId)}`
    );
  }

  getBudgetVariance(aeId: string, budgetId: string) {
    return this.requestJson<BudgetVarianceResponse>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/budgets/${encodeURIComponent(budgetId)}/variance`
    );
  }

  createBudget(
    aeId: string,
    payload: CreateBudgetPayload,
    idempotencyKey?: string
  ) {
    return this.requestJson<BudgetItem>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/budgets`,
      {
        accountingEntityId: aeId,
        payload,
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  updateBudget(
    aeId: string,
    budgetId: string,
    expectedVersion: number | undefined,
    payload: UpdateBudgetPayload,
    idempotencyKey?: string
  ) {
    return this.requestJson<BudgetItem>(
      "PATCH",
      `/api/v1/entities/${encodeURIComponent(aeId)}/budgets/${encodeURIComponent(budgetId)}`,
      {
        accountingEntityId: aeId,
        payload,
        expectedVersion,
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  approveBudget(
    aeId: string,
    budgetId: string,
    reason?: string,
    idempotencyKey?: string
  ) {
    return this.requestJson<BudgetItem>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/budgets/${encodeURIComponent(budgetId)}/approve`,
      {
        accountingEntityId: aeId,
        payload: reason ? { reason } : {},
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  lockBudget(
    aeId: string,
    budgetId: string,
    reason?: string,
    idempotencyKey?: string
  ) {
    return this.requestJson<BudgetItem>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/budgets/${encodeURIComponent(budgetId)}/lock`,
      {
        accountingEntityId: aeId,
        payload: reason ? { reason } : {},
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }
 
  listEmployees(aeId: string, includeInactive = false) {
    const query = includeInactive ? "?include_inactive=true" : "";
    return this.requestJson<{ readonly items: readonly EmployeeItem[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/employees${query}`
    );
  }

  getEmployee(aeId: string, employeeId: string) {
    return this.requestJson<EmployeeItem>("GET", `/api/v1/entities/${encodeURIComponent(aeId)}/employees/${encodeURIComponent(employeeId)}`);
  }

  createEmployee(aeId: string, payload: CreateEmployeePayload, idempotencyKey?: string) {
    return this.requestJson<EmployeeItem>("POST", `/api/v1/entities/${encodeURIComponent(aeId)}/employees`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }

  updateEmployee(aeId: string, employeeId: string, payload: UpdateEmployeePayload, idempotencyKey?: string) {
    return this.requestJson<EmployeeItem>("PATCH", `/api/v1/entities/${encodeURIComponent(aeId)}/employees/${encodeURIComponent(employeeId)}`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }

  changeEmployeeStatus(aeId: string, employeeId: string, payload: ChangeEmployeeStatusPayload, idempotencyKey?: string) {
    return this.requestJson<EmployeeStatusChangeResult>("POST", `/api/v1/entities/${encodeURIComponent(aeId)}/employees/${encodeURIComponent(employeeId)}/status`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }

  listPayrollRuns(aeId: string) {
    return this.requestJson<{ readonly items: readonly PayrollRunItem[] }>("GET", `/api/v1/entities/${encodeURIComponent(aeId)}/payroll-runs`);
  }

  getPayrollRun(aeId: string, runId: string) {
    return this.requestJson<PayrollRunDetail>("GET", `/api/v1/entities/${encodeURIComponent(aeId)}/payroll-runs/${encodeURIComponent(runId)}`);
  }

  createPayrollRun(aeId: string, payload: CreatePayrollRunPayload, idempotencyKey?: string) {
    return this.requestJson<{ readonly id: string; readonly run_code: string; readonly status: PayrollRunStatus }>(
      "POST", `/api/v1/entities/${encodeURIComponent(aeId)}/payroll-runs`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }

  updateDraftPayrollRun(aeId: string, runId: string, payload: UpdateDraftPayrollRunPayload, idempotencyKey?: string) {
    return this.requestJson<{ readonly id: string; readonly status: PayrollRunStatus }>(
      "PATCH", `/api/v1/entities/${encodeURIComponent(aeId)}/payroll-runs/${encodeURIComponent(runId)}`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }

  approvePayrollRun(aeId: string, runId: string, reason?: string, idempotencyKey?: string) {
    return this.requestJson<PayrollRunTransitionResult>("POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/payroll-runs/${encodeURIComponent(runId)}/approve`,
      { accountingEntityId: aeId, payload: reason ? { reason } : {}, idempotencyKey, wrapCommandEnvelope: true });
  }

  cancelPayrollRun(aeId: string, runId: string, reason?: string, idempotencyKey?: string) {
    return this.requestJson<PayrollRunTransitionResult>("POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/payroll-runs/${encodeURIComponent(runId)}/cancel`,
      { accountingEntityId: aeId, payload: reason ? { reason } : {}, idempotencyKey, wrapCommandEnvelope: true });
  }

  postPayrollRun(aeId: string, runId: string, reason?: string, idempotencyKey?: string) {
    return this.requestJson<PayrollRunTransitionResult>("POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/payroll-runs/${encodeURIComponent(runId)}/post`,
      { accountingEntityId: aeId, payload: reason ? { reason } : {}, idempotencyKey, wrapCommandEnvelope: true });
  }

  disbursePayrollRun(aeId: string, runId: string, payload: DisbursePayrollPayload, idempotencyKey?: string) {
    return this.requestJson<PayrollDisbursementResult>("POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/payroll-runs/${encodeURIComponent(runId)}/disburse`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }

  // ===========================================================================
  // E4 Slice 3 — M39 Asset & Property Rental Leases, Deposits & M28 Collections
  // ===========================================================================

  listRentalAssets(aeId: string, status?: RentalAssetStatus) {
    const query = status ? `?status=${encodeURIComponent(status)}` : "";
    return this.requestJson<{ readonly items: readonly RentalAssetItem[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/rental-assets${query}`
    );
  }

  getRentalAsset(aeId: string, assetId: string) {
    return this.requestJson<RentalAssetItem>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/rental-assets/${encodeURIComponent(assetId)}`
    );
  }

  getRentalAssetProfitability(aeId: string, assetId: string) {
    return this.requestJson<RentalAssetProfitability>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/rental-assets/${encodeURIComponent(assetId)}/profitability`
    );
  }

  createRentalAsset(aeId: string, payload: CreateRentalAssetPayload, idempotencyKey?: string) {
    return this.requestJson<RentalAssetItem>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/rental-assets`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  updateRentalAsset(aeId: string, assetId: string, payload: UpdateRentalAssetPayload, idempotencyKey?: string) {
    return this.requestJson<RentalAssetItem>(
      "PATCH",
      `/api/v1/entities/${encodeURIComponent(aeId)}/rental-assets/${encodeURIComponent(assetId)}`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  changeRentalAssetStatus(
    aeId: string,
    assetId: string,
    payload: { readonly status: RentalAssetMutableStatus; readonly reason?: string },
    idempotencyKey?: string
  ) {
    return this.requestJson<{ readonly id: string; readonly asset_code: string; readonly previous_status: RentalAssetStatus; readonly status: RentalAssetStatus }>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/rental-assets/${encodeURIComponent(assetId)}/status`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  listRentalContracts(
    aeId: string,
    filters?: {
      readonly status?: RentalContractStatus;
      readonly expiringWithinDays?: number;
      readonly overdueOnly?: boolean;
    }
  ) {
    const params = new URLSearchParams();
    if (filters?.status) params.set("status", filters.status);
    if (filters?.expiringWithinDays !== undefined) params.set("expiring_within_days", String(filters.expiringWithinDays));
    if (filters?.overdueOnly) params.set("overdue_only", "true");
    const qs = params.toString();
    return this.requestJson<{ readonly items: readonly RentalContractSummary[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/rental-contracts${qs ? `?${qs}` : ""}`
    );
  }

  listRentalMaintenanceRecords(aeId: string, contractId: string) {
    return this.requestJson<{ readonly items: readonly RentalMaintenanceRecord[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/rental-contracts/${encodeURIComponent(contractId)}/maintenance-records`
    );
  }

  createRentalMaintenanceRecord(
    aeId: string,
    contractId: string,
    payload: CreateRentalMaintenanceRecordPayload,
    idempotencyKey?: string
  ) {
    return this.requestJson<RentalMaintenanceRecord>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/rental-contracts/${encodeURIComponent(contractId)}/maintenance-records`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  updateRentalMaintenanceRecord(
    aeId: string,
    contractId: string,
    recordId: string,
    payload: UpdateRentalMaintenanceRecordPayload,
    idempotencyKey?: string
  ) {
    return this.requestJson<RentalMaintenanceRecord>(
      "PATCH",
      `/api/v1/entities/${encodeURIComponent(aeId)}/rental-contracts/${encodeURIComponent(contractId)}/maintenance-records/${encodeURIComponent(recordId)}`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  getRentalContract(aeId: string, contractId: string) {
    return this.requestJson<RentalContractDetail>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/rental-contracts/${encodeURIComponent(contractId)}`
    );
  }

  createRentalContract(aeId: string, payload: CreateRentalContractPayload, idempotencyKey?: string) {
    return this.requestJson<{ readonly id: string; readonly contract_number: string; readonly status: RentalContractStatus }>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/rental-contracts`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  updateDraftRentalContract(
    aeId: string,
    contractId: string,
    payload: UpdateDraftRentalContractPayload,
    idempotencyKey?: string
  ) {
    return this.requestJson<{ readonly id: string; readonly contract_number: string; readonly status: RentalContractStatus }>(
      "PATCH",
      `/api/v1/entities/${encodeURIComponent(aeId)}/rental-contracts/${encodeURIComponent(contractId)}`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  activateRentalContract(
    aeId: string,
    contractId: string,
    payload: { readonly notes?: string } = {},
    idempotencyKey?: string
  ) {
    return this.requestJson<RentalContractDetail>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/rental-contracts/${encodeURIComponent(contractId)}/activate`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  collectRentalDeposit(aeId: string, contractId: string, payload: CollectRentalDepositPayload, idempotencyKey?: string) {
    return this.requestJson<RentalDepositCollectResult>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/rental-contracts/${encodeURIComponent(contractId)}/deposit/collect`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  settleRentalDeposit(aeId: string, contractId: string, payload: SettleRentalDepositPayload, idempotencyKey?: string) {
    return this.requestJson<RentalDepositSettleResult>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/rental-contracts/${encodeURIComponent(contractId)}/deposit/settle`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  closeRentalContract(
    aeId: string,
    contractId: string,
    payload: { readonly next_asset_status?: RentalAssetMutableStatus; readonly notes?: string } = {},
    idempotencyKey?: string
  ) {
    return this.requestJson<{ readonly id: string; readonly status: RentalContractStatus; readonly rental_asset_id: string }>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/rental-contracts/${encodeURIComponent(contractId)}/close`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  terminateRentalContract(
    aeId: string,
    contractId: string,
    payload: { readonly termination_reason: string; readonly next_asset_status?: RentalAssetMutableStatus },
    idempotencyKey?: string
  ) {
    return this.requestJson<{ readonly id: string; readonly status: RentalContractStatus; readonly rental_asset_id: string; readonly waived_installments_count: number }>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/rental-contracts/${encodeURIComponent(contractId)}/terminate`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  accrueRentalInstallment(
    aeId: string,
    contractId: string,
    installmentId: string,
    payload: AccrueRentalInstallmentPayload,
    idempotencyKey?: string
  ) {
    return this.requestJson<{ readonly id: string; readonly journal_entry_id: string; readonly journal_document_number: string; readonly base_amount_minor: string }>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/rental-contracts/${encodeURIComponent(contractId)}/installments/${encodeURIComponent(installmentId)}/accrue`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  collectRentalInstallment(
    aeId: string,
    contractId: string,
    installmentId: string,
    payload: CollectRentalInstallmentPayload,
    idempotencyKey?: string
  ) {
    return this.requestJson<RentalInstallmentCollectResult>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/rental-contracts/${encodeURIComponent(contractId)}/installments/${encodeURIComponent(installmentId)}/collect`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  waiveRentalInstallment(
    aeId: string,
    contractId: string,
    installmentId: string,
    payload: { readonly reason: string },
    idempotencyKey?: string
  ) {
    return this.requestJson<{ readonly id: string; readonly status: RentalInstallmentStatus }>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/rental-contracts/${encodeURIComponent(contractId)}/installments/${encodeURIComponent(installmentId)}/waive`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  // E4 Slice 7 — M43 Production & Manufacturing Orders (Cloud Online-Only).
  getProductionOrderLookupOptions(aeId: string) {
    return this.requestJson<ProductionOrderLookupOptions>("GET", `/api/v1/entities/${encodeURIComponent(aeId)}/production-orders/lookup-options`);
  }
  listProductionOrders(aeId: string, filters?: { readonly status?: ProductionOrderStatus; readonly search?: string }) {
    const params = new URLSearchParams();
    if (filters?.status) params.set("status", filters.status);
    if (filters?.search) params.set("search", filters.search);
    const query = params.toString();
    return this.requestJson<{ readonly items: readonly ProductionOrderRecord[] }>("GET", `/api/v1/entities/${encodeURIComponent(aeId)}/production-orders${query ? `?${query}` : ""}`);
  }
  createProductionOrder(aeId: string, payload: CreateProductionOrderPayload, idempotencyKey?: string) {
    return this.requestJson<{ readonly production_order: ProductionOrderRecord }>("POST", `/api/v1/entities/${encodeURIComponent(aeId)}/production-orders`, { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }
  updateProductionOrder(aeId: string, orderId: string, payload: UpdateProductionOrderPayload, idempotencyKey?: string) {
    return this.requestJson<{ readonly production_order: ProductionOrderRecord }>("PATCH", `/api/v1/entities/${encodeURIComponent(aeId)}/production-orders/${encodeURIComponent(orderId)}`, { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true });
  }
  releaseProductionOrder(aeId: string, orderId: string, idempotencyKey?: string) {
    return this.requestJson<{ readonly production_order: ProductionOrderRecord }>("POST", `/api/v1/entities/${encodeURIComponent(aeId)}/production-orders/${encodeURIComponent(orderId)}/release`, { accountingEntityId: aeId, payload: {}, idempotencyKey, wrapCommandEnvelope: true });
  }
  completeProductionOrder(aeId: string, orderId: string, idempotencyKey?: string) {
    return this.requestJson<{ readonly production_order: ProductionOrderRecord }>("POST", `/api/v1/entities/${encodeURIComponent(aeId)}/production-orders/${encodeURIComponent(orderId)}/complete`, { accountingEntityId: aeId, payload: {}, idempotencyKey, wrapCommandEnvelope: true });
  }
  cancelProductionOrder(aeId: string, orderId: string, cancel_reason: string, idempotencyKey?: string) {
    return this.requestJson<{ readonly production_order: ProductionOrderRecord }>("POST", `/api/v1/entities/${encodeURIComponent(aeId)}/production-orders/${encodeURIComponent(orderId)}/cancel`, { accountingEntityId: aeId, payload: { cancel_reason }, idempotencyKey, wrapCommandEnvelope: true });
  }

  // E4 Slice 6 — M42 BOM. Quantities remain canonical BIGINT decimal strings.
  getBomLookupOptions(aeId: string) {
    return this.requestJson<BomLookupOptions>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/boms/lookup-options`
    );
  }

  listBoms(
    aeId: string,
    filters?: {
      readonly is_active?: boolean;
      readonly finished_item_id?: string;
      readonly search?: string;
    }
  ) {
    const params = new URLSearchParams();
    if (filters?.is_active !== undefined) {
      params.set("is_active", String(filters.is_active));
    }
    if (filters?.finished_item_id) {
      params.set("finished_item_id", filters.finished_item_id);
    }
    if (filters?.search) {
      params.set("search", filters.search);
    }
    const query = params.toString();
    return this.requestJson<{ readonly items: readonly BomItem[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/boms${query ? `?${query}` : ""}`
    );
  }

  getBom(aeId: string, bomId: string) {
    return this.requestJson<{ readonly bom: BomItem }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/boms/${encodeURIComponent(bomId)}`
    );
  }

  createBom(
    aeId: string,
    payload: CreateBomPayload,
    idempotencyKey?: string
  ) {
    return this.requestJson<{ readonly bom: BomItem }>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/boms`,
      {
        accountingEntityId: aeId,
        payload,
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  updateBom(
    aeId: string,
    bomId: string,
    payload: UpdateBomPayload,
    idempotencyKey?: string
  ) {
    return this.requestJson<{ readonly bom: BomItem }>(
      "PATCH",
      `/api/v1/entities/${encodeURIComponent(aeId)}/boms/${encodeURIComponent(bomId)}`,
      {
        accountingEntityId: aeId,
        payload,
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  deactivateBom(
    aeId: string,
    bomId: string,
    deactivationReason: string,
    expectedUpdatedAtUtc: string,
    idempotencyKey?: string
  ) {
    return this.requestJson<{ readonly bom: BomItem }>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/boms/${encodeURIComponent(bomId)}/deactivate`,
      {
        accountingEntityId: aeId,
        payload: {
          deactivation_reason: deactivationReason,
          expected_updated_at_utc: expectedUpdatedAtUtc,
        },
        idempotencyKey,
        wrapCommandEnvelope: true,
      }
    );
  }

  // E4 Slice 5 — M41 Work Orders & Maintenance
  getWorkOrderLookupOptions(aeId: string) {
    return this.requestJson<WorkOrderLookupOptions>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/work-orders/lookup-options`
    );
  }

  listWorkOrders(
    aeId: string,
    filters?: {
      readonly status?: WorkOrderStatus;
      readonly priority?: WorkOrderPriority;
      readonly work_order_type?: WorkOrderType;
      readonly fixed_asset_id?: string;
      readonly assigned_employee_id?: string;
      readonly cost_center_id?: string;
      readonly site_id?: string;
      readonly project_id?: string;
      readonly from_date?: string;
      readonly to_date?: string;
    }
  ) {
    const params = new URLSearchParams();
    if (filters?.status) params.set("status", filters.status);
    if (filters?.priority) params.set("priority", filters.priority);
    if (filters?.work_order_type) params.set("work_order_type", filters.work_order_type);
    if (filters?.fixed_asset_id) params.set("fixed_asset_id", filters.fixed_asset_id);
    if (filters?.assigned_employee_id) params.set("assigned_employee_id", filters.assigned_employee_id);
    if (filters?.cost_center_id) params.set("cost_center_id", filters.cost_center_id);
    if (filters?.site_id) params.set("site_id", filters.site_id);
    if (filters?.project_id) params.set("project_id", filters.project_id);
    if (filters?.from_date) params.set("from_date", filters.from_date);
    if (filters?.to_date) params.set("to_date", filters.to_date);
    const qs = params.toString();
    return this.requestJson<{ readonly items: readonly WorkOrderItem[]; readonly summary: WorkOrderSummary }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/work-orders${qs ? `?${qs}` : ""}`
    );
  }

  getWorkOrder(aeId: string, workOrderId: string) {
    return this.requestJson<{ readonly work_order: WorkOrderItem }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/work-orders/${encodeURIComponent(workOrderId)}`
    );
  }

  createWorkOrder(aeId: string, payload: CreateWorkOrderPayload, idempotencyKey?: string) {
    return this.requestJson<{ readonly work_order: WorkOrderItem }>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/work-orders`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  updateWorkOrder(aeId: string, workOrderId: string, payload: UpdateWorkOrderPayload, idempotencyKey?: string) {
    return this.requestJson<{ readonly work_order: WorkOrderItem }>(
      "PATCH",
      `/api/v1/entities/${encodeURIComponent(aeId)}/work-orders/${encodeURIComponent(workOrderId)}`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  assignWorkOrder(aeId: string, workOrderId: string, payload: AssignWorkOrderPayload, idempotencyKey?: string) {
    return this.requestJson<{ readonly work_order: WorkOrderItem }>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/work-orders/${encodeURIComponent(workOrderId)}/assign`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  startWorkOrder(aeId: string, workOrderId: string, idempotencyKey?: string) {
    return this.requestJson<{ readonly work_order: WorkOrderItem }>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/work-orders/${encodeURIComponent(workOrderId)}/start`,
      { accountingEntityId: aeId, payload: {}, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  completeWorkOrder(aeId: string, workOrderId: string, payload: CompleteWorkOrderPayload, idempotencyKey?: string) {
    return this.requestJson<{ readonly work_order: WorkOrderItem }>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/work-orders/${encodeURIComponent(workOrderId)}/complete`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  cancelWorkOrder(aeId: string, workOrderId: string, payload: CancelWorkOrderPayload, idempotencyKey?: string) {
    return this.requestJson<{ readonly work_order: WorkOrderItem }>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/work-orders/${encodeURIComponent(workOrderId)}/cancel`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  recordWorkOrderActualCost(aeId: string, workOrderId: string, payload: RecordWorkOrderActualCostPayload, idempotencyKey?: string) {
    return this.requestJson<{ readonly work_order: WorkOrderItem }>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/work-orders/${encodeURIComponent(workOrderId)}/actual-cost`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  // E4 Slice 4 — M40 Projects & Time Tracking
  listProjectAssignableEmployees(aeId: string) {
    return this.requestJson<{ readonly items: readonly ProjectAssignableEmployeeItem[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/projects/assignable-employees`
    );
  }

  listProjects(
    aeId: string,
    filters?: {
      readonly status?: ProjectStatus;
      readonly cost_center_id?: string;
      readonly party_link_id?: string;
      readonly manager_employee_id?: string;
    }
  ) {
    const params = new URLSearchParams();
    if (filters?.status) params.set("status", filters.status);
    if (filters?.cost_center_id) params.set("cost_center_id", filters.cost_center_id);
    if (filters?.party_link_id) params.set("party_link_id", filters.party_link_id);
    if (filters?.manager_employee_id) params.set("manager_employee_id", filters.manager_employee_id);
    const qs = params.toString();
    return this.requestJson<{ readonly items: readonly ProjectItem[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/projects${qs ? `?${qs}` : ""}`
    );
  }

  getProjectDetail(aeId: string, projectId: string) {
    return this.requestJson<ProjectDetailResponse>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/projects/${encodeURIComponent(projectId)}`
    );
  }

  createProject(aeId: string, payload: CreateProjectPayload, idempotencyKey?: string) {
    return this.requestJson<{ readonly project: ProjectItem }>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/projects`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  updateProject(aeId: string, projectId: string, payload: UpdateProjectPayload, idempotencyKey?: string) {
    return this.requestJson<{ readonly project: ProjectItem }>(
      "PATCH",
      `/api/v1/entities/${encodeURIComponent(aeId)}/projects/${encodeURIComponent(projectId)}`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  changeProjectStatus(
    aeId: string,
    projectId: string,
    payload: ChangeProjectStatusPayload,
    idempotencyKey?: string
  ) {
    return this.requestJson<{ readonly project: ProjectItem }>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/projects/${encodeURIComponent(projectId)}/status`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  listProjectTimeEntries(
    aeId: string,
    projectId: string,
    filters?: {
      readonly employee_id?: string;
      readonly status?: TimeEntryStatus;
      readonly billable?: boolean;
      readonly from_date?: string;
      readonly to_date?: string;
    }
  ) {
    const params = new URLSearchParams();
    if (filters?.employee_id) params.set("employee_id", filters.employee_id);
    if (filters?.status) params.set("status", filters.status);
    if (filters?.billable !== undefined) params.set("billable", String(filters.billable));
    if (filters?.from_date) params.set("from_date", filters.from_date);
    if (filters?.to_date) params.set("to_date", filters.to_date);
    const qs = params.toString();
    return this.requestJson<{ readonly items: readonly TimeEntryItem[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/projects/${encodeURIComponent(projectId)}/time-entries${qs ? `?${qs}` : ""}`
    );
  }

  listTimeEntries(
    aeId: string,
    filters?: {
      readonly project_id?: string;
      readonly employee_id?: string;
      readonly status?: TimeEntryStatus;
      readonly billable?: boolean;
      readonly from_date?: string;
      readonly to_date?: string;
    }
  ) {
    const params = new URLSearchParams();
    if (filters?.project_id) params.set("project_id", filters.project_id);
    if (filters?.employee_id) params.set("employee_id", filters.employee_id);
    if (filters?.status) params.set("status", filters.status);
    if (filters?.billable !== undefined) params.set("billable", String(filters.billable));
    if (filters?.from_date) params.set("from_date", filters.from_date);
    if (filters?.to_date) params.set("to_date", filters.to_date);
    const qs = params.toString();
    return this.requestJson<{ readonly items: readonly TimeEntryItem[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/time-entries${qs ? `?${qs}` : ""}`
    );
  }

  createTimeEntry(
    aeId: string,
    projectId: string,
    payload: CreateTimeEntryPayload,
    idempotencyKey?: string
  ) {
    return this.requestJson<{ readonly entry: TimeEntryItem }>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/projects/${encodeURIComponent(projectId)}/time-entries`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  updateTimeEntry(
    aeId: string,
    projectId: string,
    entryId: string,
    payload: UpdateTimeEntryPayload,
    idempotencyKey?: string
  ) {
    return this.requestJson<{ readonly entry: TimeEntryItem }>(
      "PATCH",
      `/api/v1/entities/${encodeURIComponent(aeId)}/projects/${encodeURIComponent(projectId)}/time-entries/${encodeURIComponent(entryId)}`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  submitTimeEntry(aeId: string, projectId: string, entryId: string, idempotencyKey?: string) {
    return this.requestJson<{ readonly entry: TimeEntryItem }>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/projects/${encodeURIComponent(projectId)}/time-entries/${encodeURIComponent(entryId)}/submit`,
      { accountingEntityId: aeId, payload: {}, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  approveTimeEntry(aeId: string, projectId: string, entryId: string, idempotencyKey?: string) {
    return this.requestJson<{ readonly entry: TimeEntryItem }>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/projects/${encodeURIComponent(projectId)}/time-entries/${encodeURIComponent(entryId)}/approve`,
      { accountingEntityId: aeId, payload: {}, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  rejectTimeEntry(
    aeId: string,
    projectId: string,
    entryId: string,
    payload: { readonly rejection_reason: string },
    idempotencyKey?: string
  ) {
    return this.requestJson<{ readonly entry: TimeEntryItem }>(
      "POST",
      `/api/v1/entities/${encodeURIComponent(aeId)}/projects/${encodeURIComponent(projectId)}/time-entries/${encodeURIComponent(entryId)}/reject`,
      { accountingEntityId: aeId, payload, idempotencyKey, wrapCommandEnvelope: true }
    );
  }

  private async requestRaw(method: "GET" | "POST", path: string, headers: Record<string, string> = {}, body?: BodyInit): Promise<Response> {
    this.assertConfigured();
    assertOnlineForFinancialOperation(this.isOnline());
    return this.executeWithAuthRetry(`${this.baseUrl}${path}`, method, headers, body);
  }

  private async rawJsonResult<T>(response: Response): Promise<ApiHttpResult<T>> {
    const parsed = await response.json().catch(() => undefined);
    if (!response.ok) {
      const errObj = parsed as { error?: { code?: string; message?: string; details?: { conflict_reason?: string } } } | undefined;
      return {
        ok: false, status: response.status, data: parsed as T | undefined,
        errorCode: errObj?.error?.code ?? `HTTP_${response.status}`,
        errorMessage: errObj?.error?.message ?? response.statusText,
        ...(errObj?.error?.details?.conflict_reason ? { conflictReason: errObj.error.details.conflict_reason } : {}),
      };
    }
    const unwrapped = parsed !== null && typeof parsed === "object" && "ok" in (parsed as Record<string, unknown>) && "data" in (parsed as Record<string, unknown>)
      ? (parsed as { data: T }).data : parsed as T;
    return { ok: true, status: response.status, data: unwrapped };
  }

  listSites(aeId: string) {
    return this.requestJson<{ sites: M47SiteRecord[] }>("GET", `/api/v1/entities/${encodeURIComponent(aeId)}/sites`);
  }

  createSite(aeId: string, payload: { code: string; display_name: string; parent_site_id?: string | null; is_main?: boolean }) {
    return this.requestJson<{ site: M47SiteRecord }>("POST", `/api/v1/entities/${encodeURIComponent(aeId)}/sites`, {
      accountingEntityId: aeId, payload, wrapCommandEnvelope: true,
    });
  }

  updateSite(aeId: string, siteId: string, payload: { code?: string; display_name?: string; parent_site_id?: string | null; is_active?: true; is_main?: true }, expectedVersion: number) {
    return this.requestJson<{ site: M47SiteRecord }>("PATCH", `/api/v1/entities/${encodeURIComponent(aeId)}/sites/${encodeURIComponent(siteId)}`, {
      accountingEntityId: aeId, payload, expectedVersion, wrapCommandEnvelope: true,
    });
  }

  deactivateSite(aeId: string, siteId: string, expectedVersion: number) {
    return this.requestJson<{ site: M47SiteRecord }>("POST", `/api/v1/entities/${encodeURIComponent(aeId)}/sites/${encodeURIComponent(siteId)}/deactivate`, {
      accountingEntityId: aeId, payload: {}, expectedVersion, wrapCommandEnvelope: true,
    });
  }

  listAttachments(aeId: string, targetTable?: M49AttachmentTargetTable, targetId?: string) {
    const query = new URLSearchParams();
    if (targetTable) query.set("target_table", targetTable);
    if (targetId) query.set("target_id", targetId);
    const encodedQuery = query.toString();
    const suffix = encodedQuery ? `?${encodedQuery}` : "";
    return this.requestJson<{ attachments: M49AttachmentRecord[]; storage: M49StorageUsage }>(
      "GET", `/api/v1/entities/${encodeURIComponent(aeId)}/attachments${suffix}`
    );
  }

  async uploadAttachment(aeId: string, targetTable: M49AttachmentTargetTable, targetId: string, file: File): Promise<ApiHttpResult<{ attachment: M49AttachmentRecord }>> {
    const bytes = await file.arrayBuffer();
    const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
    const sha256_hex = Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, "0")).join("");
    const file_name = file.name.trim();
    const payload = { target_table: targetTable, target_id: targetId, file_name, sha256_hex };
    const path = `/api/v1/entities/${encodeURIComponent(aeId)}/attachments`;
    const query = new URLSearchParams({ target_table: targetTable, target_id: targetId, file_name });
    const response = await this.requestRaw("POST", `${path}?${query.toString()}`, {
      "Content-Type": file.type,
      "Idempotency-Key": generateIdempotencyKey(),
      "X-Request-Hash": await computeCanonicalRequestHashV1({ method: "POST", path, accountingEntityId: aeId, payload }),
    }, file);
    return this.rawJsonResult(response);
  }

  async downloadAttachment(aeId: string, attachmentId: string): Promise<ApiHttpResult<Blob>> {
    const response = await this.requestRaw("GET", `/api/v1/entities/${encodeURIComponent(aeId)}/attachments/${encodeURIComponent(attachmentId)}/content`);
    if (!response.ok) return this.rawJsonResult<Blob>(response);
    return { ok: true, status: response.status, data: await response.blob() };
  }

  archiveAttachment(aeId: string, attachmentId: string, expectedVersion: number) {
    return this.requestJson<{ attachment: M49AttachmentRecord }>("POST", `/api/v1/entities/${encodeURIComponent(aeId)}/attachments/${encodeURIComponent(attachmentId)}/archive`, {
      accountingEntityId: aeId, payload: {}, expectedVersion, wrapCommandEnvelope: true,
    });
  }

  purgeAttachment(aeId: string, attachmentId: string, expectedVersion: number, immediate: boolean) {
    return this.requestJson<{ reclaimed_bytes: string; attachment: M49AttachmentRecord }>("POST", `/api/v1/entities/${encodeURIComponent(aeId)}/attachments/${encodeURIComponent(attachmentId)}/purge`, {
      accountingEntityId: aeId, payload: { immediate }, expectedVersion, wrapCommandEnvelope: true,
    });
  }

  cancelAttachmentPurge(aeId: string, attachmentId: string, expectedVersion: number) {
    return this.requestJson<{ attachment: M49AttachmentRecord }>("POST", `/api/v1/entities/${encodeURIComponent(aeId)}/attachments/${encodeURIComponent(attachmentId)}/purge/cancel`, {
      accountingEntityId: aeId, payload: {}, expectedVersion, wrapCommandEnvelope: true,
    });
  }
}

export interface WorkspaceItemSummary {
  readonly id?: string;
  readonly workspace_id: string;
  readonly display_name?: string;
  readonly workspace_name: string;
  readonly workspace_type?: string;
  readonly workspace_role: string;
  readonly role_code?: string;
  readonly accounting_entities?: readonly {
    readonly id: string;
    readonly accounting_entity_id: string;
    readonly entity_code: string;
    readonly legal_name: string;
    readonly display_name: string;
    readonly entity_role: string;
    readonly role_code: string;
    readonly base_currency_code: string;
    readonly profile_mode: string;
    readonly entity_profile_mode: string;
  }[];
  readonly entities: readonly {
    readonly id?: string;
    readonly accounting_entity_id: string;
    readonly entity_code: string;
    readonly legal_name: string;
    readonly display_name?: string;
    readonly entity_role: string;
    readonly role_code?: string;
    readonly base_currency_code: string;
    readonly profile_mode: string;
    readonly entity_profile_mode?: string;
  }[];
}

export interface MeWorkspacesResult {
  readonly requires_onboarding?: boolean;
  readonly principal: {
    readonly principal_id?: string;
    readonly username?: string;
    readonly display_name?: string;
    readonly email: string | null;
    readonly email_verified?: boolean;
    readonly active_role?: string;
    readonly profile_mode?: string;
    readonly is_active?: boolean;
    readonly status?: string;
  } | null;
  readonly workspaces: readonly WorkspaceItemSummary[];
  readonly pending_invitations: readonly {
    readonly id: string;
    readonly accounting_entity_id: string;
    readonly entity_name: string;
    readonly invited_email: string;
    readonly role_code: string;
    readonly expires_at_utc: string;
  }[];
}

export interface OnboardBootstrapResult {
  readonly principal_id: string;
  readonly workspace: {
    readonly id: string;
    readonly display_name: string;
    readonly workspace_type: string;
    readonly created_new: boolean;
  };
  readonly accounting_entity: {
    readonly id: string;
    readonly workspace_id: string;
    readonly entity_name: string;
    readonly display_name: string;
    readonly entity_type: string;
    readonly entity_profile_mode: EntityProfileMode;
    readonly feature_flags: Record<string, boolean>;
    readonly setup_state: string;
    readonly base_currency_code: string;
    readonly base_currency_minor_unit_scale: number;
    readonly entity_timezone: string;
  };
  readonly legal_entity_id: string | null;
  readonly tax_number: string | null;
  readonly main_site_id: string | null;
  readonly coa_accounts_created: number;
  readonly posting_maps_created: number;
  readonly fiscal_periods_created: number;
  readonly role_code: string;
  readonly replayed: boolean;

  // Flattened convenience fields for backward compatibility
  readonly workspace_id?: string;
  readonly workspace_name?: string;
  readonly accounting_entity_id?: string;
  readonly legal_name?: string;
  readonly profile_mode?: string;
  readonly base_currency?: string;
  readonly fiscal_period_id?: string;
}

export interface EntityInvitationItem {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly invited_email: string;
  readonly role_code: string;
  readonly status: "pending" | "accepted" | "revoked" | "expired";
  readonly expires_at_utc: string;
  readonly created_at_utc: string;
}

export interface EntityMemberItem {
  readonly membership_id: string;
  readonly accounting_entity_id: string;
  readonly principal_id: string;
  readonly username: string;
  readonly display_name: string;
  readonly email: string;
  readonly role_code: string;
  readonly status: "active" | "suspended" | "revoked";
  readonly created_at_utc: string;
  readonly updated_at_utc: string;
}

export interface WebItemBarcode {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly item_id: string;
  readonly barcode: string;
  readonly barcode_format: string;
  readonly is_primary: boolean;
  readonly package_name: string | null;
  readonly uom_id: string | null;
  readonly conversion_numerator: string;
  readonly conversion_denominator: string;
  readonly unit_price_minor: string | null;
  readonly unit_cost_minor?: string | null;
  readonly is_active: boolean;
  readonly created_at_utc: string;
}

export interface BarcodeLookupResult {
  readonly barcode: WebItemBarcode;
  readonly item: {
    readonly id: string;
    readonly sku: string;
    readonly name: string;
    readonly uom_id: string;
    readonly valuation_method: string;
    readonly track_batches: boolean;
    readonly track_expiry: boolean;
    readonly expiry_policy: "ALLOW" | "WARN" | "BLOCK";
    readonly min_stock_scaled: string;
    readonly is_active: boolean;
  };
}

export type BatchStatus = "ACTIVE" | "EXPIRED" | "DEPLETED" | "QUARANTINED";

export const APPROVED_NOTIFICATION_CATEGORIES = [
  "BATCH_EXPIRING",
  "BATCH_EXPIRED",
  "STOCK_LOW",
  "INSTALLMENT_DUE",
  "AR_INVOICE_OVERDUE",
  "AP_BILL_DUE",
  "APPROVAL_PENDING",
  "TEAM_INVITATION",
  "TEAM_ROLE_CHANGED",
  "FISCAL_PERIOD_CLOSING",
  "SECURITY_ALERT",
  "SYSTEM_BACKUP",
] as const;

export type NotificationCategory = (typeof APPROVED_NOTIFICATION_CATEGORIES)[number];

export interface WebItemBatch {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly item_id: string;
  readonly warehouse_id: string;
  readonly lot_number: string;
  readonly status: BatchStatus;
  readonly quantity_on_hand_scaled: string;
  readonly reserved_quantity_scaled: string;
  readonly unit_scale: number;
  readonly production_date: string | null;
  readonly received_date: string;
  readonly expiry_date: string | null;
  readonly supplier_party_id: string | null;
  readonly source_document_type: string | null;
  readonly source_document_id: string | null;
  readonly created_at_utc: string;
  readonly updated_at_utc: string;
}

export interface FefoAllocatePreviewResult {
  readonly item_id: string;
  readonly requested_quantity_scaled: string;
  readonly allocated_quantity_scaled: string;
  readonly remaining_unallocated_scaled: string;
  readonly allocations: readonly {
    readonly batch_id: string;
    readonly lot_number: string;
    readonly warehouse_id: string;
    readonly expiry_date: string | null;
    readonly status: string;
    readonly available_quantity_scaled: string;
    readonly allocated_quantity_scaled: string;
    readonly is_expired: boolean;
    readonly warning: string | null;
  }[];
  readonly expiry_policy: "ALLOW" | "WARN" | "BLOCK";
  readonly has_expired_batches: boolean;
  readonly blocked: boolean;
  readonly message: string;
}

export interface WebNotificationPreferences {
  readonly principal_id: string;
  readonly accounting_entity_id: string | null;
  readonly global_enabled: boolean;
  readonly expiry_alerts_enabled: boolean;
  readonly expiry_lead_days: readonly number[];
  readonly reminder_time_local: string;
  readonly timezone: string;
  readonly quiet_hours_start: string | null;
  readonly quiet_hours_end: string | null;
  readonly categories: Record<string, boolean>;
  readonly channels: Record<string, boolean>;
  readonly updated_at_utc: string;
}

export interface WebNotification {
  readonly id: string;
  readonly principal_id: string;
  readonly accounting_entity_id: string | null;
  readonly category: string;
  readonly severity: "INFO" | "WARNING" | "CRITICAL";
  readonly title: string;
  readonly body: string;
  readonly dedupe_key: string;
  readonly status: "unread" | "read" | "dismissed";
  readonly read_at_utc: string | null;
  readonly dismissed_at_utc: string | null;
  readonly metadata: Record<string, unknown>;
  readonly created_at_utc: string;
}

export interface EvaluateAlertsResult {
  readonly accounting_entity_id: string;
  readonly evaluated_at_utc: string;
  readonly alerts_generated_count: number;
  readonly alerts: readonly WebNotification[];
  readonly channel_results: Record<string, { readonly attempted: boolean; readonly status: string; readonly reason?: string }>;
}

// =============================================================================
// Wave 3 V1.0 Operational Closure DTOs
// =============================================================================

export const CANONICAL_POSTING_MAP_KEYS_30 = [
  "ar_control",
  "ap_control",
  "inventory_control",
  "grni_control",
  "cash_control",
  "bank_control",
  "sales_revenue",
  "sales_returns",
  "cogs",
  "purchase_allowance",
  "purchase_expense",
  "purchase_price_variance",
  "tax_output",
  "tax_input",
  "fx_gain_loss",
  "retained_earnings",
  "depreciation_expense",
  "accumulated_depreciation",
  "inventory_variance",
  "inventory_gain",
  "inventory_loss",
  "fixed_asset_control",
  "cip_control",
  "expense_payable",
  "bank_charges",
  "interest_income",
  "asset_disposal_gain_loss",
  "unrealized_fx_gain_loss",
  "realized_fx_gain_loss",
  "fx_clearing",
] as const;

export interface Wave3JournalRegisterItem {
  readonly id: string;
  readonly document_number: string;
  readonly entry_number: string;
  readonly fiscal_period_id: string;
  readonly fiscal_period_code: string | null;
  readonly entry_date: string;
  readonly description: string;
  readonly status: "posted" | "reversal" | "reversed";
  readonly reversal_of_id: string | null;
  readonly reversed_by_id: string | null;
  readonly reversed_by_document_number: string | null;
  readonly total_debit_base_minor: string;
  readonly total_credit_base_minor: string;
  readonly line_count: number;
  readonly created_by_user_id: string;
  readonly created_by_name: string;
  readonly created_at_utc: string;
}

export interface Wave3JournalEntryDetail extends Wave3JournalRegisterItem {
  readonly lines: readonly {
    readonly id: string;
    readonly line_no: number;
    readonly account_id: string;
    readonly account_code: string;
    readonly account_name: string;
    readonly currency_code: string;
    readonly amount_minor: string;
    readonly exchange_rate: string;
    readonly base_amount_minor: string;
    readonly memo: string;
  }[];
}

export interface Wave3JournalRegisterResponse {
  readonly accounting_entity_id: string;
  readonly total_count: number;
  readonly limit: number;
  readonly offset: number;
  readonly items: readonly Wave3JournalRegisterItem[];
}

export interface Wave3LedgerAccount {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly code: string;
  readonly name: string;
  readonly account_class: "asset" | "liability" | "equity" | "revenue" | "expense" | "fx_position";
  readonly normal_side: "debit" | "credit";
  readonly currency_code: string;
  readonly parent_id: string | null;
  readonly is_postable: boolean;
  readonly is_fx_position: boolean;
  readonly is_active: boolean;
  readonly has_postings: boolean;
  readonly version: number;
  readonly created_at_utc: string;
}

export interface Wave3PostingMap {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly mapping_key: string;
  readonly account_id: string;
  readonly account_code: string;
  readonly account_name: string;
  readonly account_class: string;
  readonly is_active: boolean;
  readonly updated_by_user_id: string;
  readonly updated_at_utc: string;
}

export interface Wave3ReceivablesResponse {
  readonly accounting_entity_id: string;
  readonly as_of_date: string;
  readonly total_count: number;
  readonly limit: number;
  readonly offset: number;
  readonly items: readonly {
    readonly sales_invoice_id: string;
    readonly document_number: string;
    readonly party_link_id: string;
    readonly customer_code: string | null;
    readonly customer_name: string;
    readonly issue_date: string;
    readonly due_date: string;
    readonly currency_code: string;
    readonly invoiced_minor: string;
    readonly returned_minor: string;
    readonly allocated_minor: string;
    readonly outstanding_minor: string;
    readonly status: "open" | "partially_paid";
  }[];
}

export interface Wave3CustomerStatement {
  readonly accounting_entity_id: string;
  readonly customer_id: string;
  readonly customer_code: string | null;
  readonly customer_name: string;
  readonly from_date: string;
  readonly to_date: string;
  readonly currencies: readonly {
    readonly currency_code: string;
    readonly opening_balance_minor: string;
    readonly closing_balance_minor: string;
    readonly total_debit_minor: string;
    readonly total_credit_minor: string;
    readonly lines: readonly {
      readonly date: string;
      readonly document_type: string;
      readonly document_id: string;
      readonly document_number: string;
      readonly reference: string | null;
      readonly currency_code: string;
      readonly debit_minor: string;
      readonly credit_minor: string;
      readonly running_balance_minor: string;
    }[];
  }[];
}

export interface Wave3UnifiedAgingReport {
  readonly accounting_entity_id: string;
  readonly ledger_type: "ar" | "ap";
  readonly as_of_date: string;
  readonly total_count: number;
  readonly limit: number;
  readonly offset: number;
  readonly reconciliation_status: "RECONCILED" | "UNRECONCILED";
  readonly by_currency: readonly {
    readonly currency_code: string;
    readonly control_account_id: string | null;
    readonly control_account_code: string | null;
    readonly subledger_balance_minor: string;
    readonly gl_control_balance_minor: string | null;
    readonly variance_minor: string | null;
    readonly status: "RECONCILED" | "UNRECONCILED" | "UNMAPPED_CONTROL_ACCOUNT";
    readonly buckets: {
      readonly current: string;
      readonly days_1_30: string;
      readonly days_31_60: string;
      readonly days_61_90: string;
      readonly days_91_plus: string;
    };
  }[];
  readonly items: readonly {
    readonly document_id: string;
    readonly document_number: string;
    readonly party_link_id: string;
    readonly party_code: string | null;
    readonly party_name: string;
    readonly issue_date: string;
    readonly due_date: string;
    readonly currency_code: string;
    readonly invoiced_minor: string;
    readonly adjusted_minor: string;
    readonly allocated_minor: string;
    readonly outstanding_minor: string;
    readonly days_past_due: number;
    readonly aging_bucket: string;
  }[];
}

export interface Wave3ApprovalItem {
  readonly workflow_id?: string | null;
  readonly chain_id?: string | null;
  readonly step_order?: number;
  readonly total_steps?: number;
  readonly required_role_code?: "owner" | "admin" | null;
  readonly prior_approvers?: readonly { readonly step_order: number; readonly user_id: string | null; readonly name: string | null; readonly status: string }[];
  readonly id: string;
  readonly source: "approval_instance" | "domain_document";
  readonly document_type: string;
  readonly entity_table: string;
  readonly document_id: string;
  readonly document_number: string;
  readonly status: "pending" | "approved" | "rejected" | "expired";
  readonly workflow_status: string;
  readonly summary: string;
  readonly expected_impact: string;
  readonly currency_code: string | null;
  readonly amount_minor: string | null;
  readonly version: number | null;
  readonly maker_user_id: string;
  readonly maker_name: string;
  readonly checker_user_id: string | null;
  readonly checker_name: string | null;
  readonly decision_note: string | null;
  readonly created_at_utc: string;
  readonly decided_at_utc: string | null;
  readonly can_current_actor_decide: boolean;
  readonly supports_reject: boolean;
  readonly reject_block_reason: string | null;
}


export interface ApprovalWorkflowStep {
  readonly step_order: number;
  readonly required_role_code: "owner" | "admin";
  readonly version?: number;
}
export interface ApprovalWorkflowRecord {
  readonly id: string;
  readonly workflow_code: string;
  readonly document_kind?: string;
  readonly document_type?: string;
  readonly min_amount_minor: string;
  readonly is_active: boolean;
  readonly version: number;
  readonly created_at_utc?: string;
  readonly updated_at_utc?: string;
  readonly steps: readonly ApprovalWorkflowStep[];
}
export interface ApprovalWorkflowListResponse {
  readonly accounting_entity_id: string;
  readonly items: readonly ApprovalWorkflowRecord[];
}

export interface Wave3ApprovalsListResponse {
  readonly accounting_entity_id: string;
  readonly total_count: number;
  readonly limit: number;
  readonly offset: number;
  readonly items: readonly Wave3ApprovalItem[];
}

export interface V1ModuleManifestItem {
  readonly code: string;
  readonly priority: string;
  readonly nameEn: string;
  readonly nameAr: string;
  readonly canonicalPath: string;
  readonly requiredReadPermission: string;
  readonly accessible: boolean;
}

export interface V1ModuleManifestResponse {
  readonly accounting_entity_id: string;
  readonly actor_role: string;
  readonly module_count: number;
  readonly modules: readonly V1ModuleManifestItem[];
}

export type AllowedMediaMimeType = "image/jpeg" | "image/png" | "image/webp";

export interface UploadMediaImagePayload {
  readonly mime_type: AllowedMediaMimeType;
  readonly content_base64: string;
  readonly sha256_hex?: string;
  readonly width_px?: number;
  readonly height_px?: number;
}

export interface UploadEntityLogoPayload extends UploadMediaImagePayload {
  readonly target_scope?: "entity_logo" | "legal_entity_logo" | "site_logo";
  readonly site_id?: string;
}

export interface MediaAssetOutput {
  readonly id: string;
  readonly scope_type: "user_avatar" | "entity_logo" | "legal_entity_logo" | "site_logo";
  readonly accounting_entity_id: string | null;
  readonly owner_principal_id: string;
  readonly mime_type: AllowedMediaMimeType;
  readonly size_bytes: number;
  readonly sha256_hex: string;
  readonly width_px: number | null;
  readonly height_px: number | null;
  readonly private_download_path: string;
  readonly created_at_utc: string;
}

export interface ProfileAvatarBinary {
  readonly blob: Blob;
  readonly mimeType: string;
}

export interface PrivateMediaAssetResult {
  readonly asset: MediaAssetOutput;
  readonly content_base64: string | null;
}

// =============================================================================
// Wave E1 — Universal Foundation & Configuration Studio Contracts
// =============================================================================

export type ExecutionWave = "E1" | "E2" | "E3" | "E4" | "E5";

export interface UniversalModuleRuntimeStatus {
  readonly functional_module_id: number;
  readonly module_code: string;
  readonly name_en: string;
  readonly name_ar: string;
  readonly execution_wave: ExecutionWave;
  readonly release_target: string;
  readonly canonical_path: string;
  readonly required_read_permission: string;
  readonly dependencies: readonly string[];
  readonly implemented: boolean;
  readonly enabled: boolean;
  readonly entitled: boolean;
  readonly authorized: boolean;
  readonly released: boolean;
  readonly quota_available: boolean;
}

export interface UniversalCatalogResponse {
  readonly accounting_entity_id: string;
  readonly release_target: "V1.0 Universal";
  readonly total_modules: 60;
  readonly modules: readonly UniversalModuleRuntimeStatus[];
  readonly wave_counts: {
    readonly E1: number;
    readonly E2: number;
    readonly E3: number;
    readonly E4: number;
    readonly E5: number;
  };
}

export interface UpdateModuleEntitlementPayload {
  readonly status: "ENABLED" | "DISABLED" | "SUSPENDED";
  readonly notes?: string;
}

export interface ModuleEntitlementUpdateResult {
  readonly accounting_entity_id: string;
  readonly module_code: string;
  readonly status: "ENABLED" | "DISABLED" | "SUSPENDED";
  readonly updated_at_utc: string;
}

export type ConfigScopeType = "PLATFORM" | "WORKSPACE" | "ACCOUNTING_ENTITY" | "SITE";
export type ConfigValueType = "string" | "integer" | "bigint" | "boolean" | "json" | "currency_code";

export interface PutConfigurationEntryPayload {
  readonly scope_type: ConfigScopeType;
  readonly site_id?: string;
  readonly config_namespace: string;
  readonly config_key: string;
  readonly config_value: unknown;
  readonly value_type: ConfigValueType;
  readonly is_secret?: boolean;
  readonly effective_from_utc?: string;
}

export interface ConfigurationEntryResponse {
  readonly id: string;
  readonly scope_type: ConfigScopeType;
  readonly workspace_id: string | null;
  readonly accounting_entity_id: string | null;
  readonly site_id: string | null;
  readonly config_namespace: string;
  readonly config_key: string;
  readonly config_value: unknown;
  readonly value_type: ConfigValueType;
  readonly is_secret: boolean;
  readonly effective_from_utc: string;
  readonly updated_by_principal_id: string | null;
  readonly created_at_utc: string;
  readonly updated_at_utc: string;
}

export interface EffectiveConfigurationResponse {
  readonly accounting_entity_id: string;
  readonly config_namespace: string;
  readonly config_key: string;
  readonly effective_value: unknown;
  readonly value_type: ConfigValueType;
  readonly resolved_scope: ConfigScopeType;
  readonly effective_from_utc: string;
}

export type QuotaResourceType =
  | "JOURNAL_ENTRY"
  | "STORAGE_BYTES"
  | "USER_SEAT"
  | "SITE_SEAT"
  | "API_CALL";

export interface ReserveQuotaPayload {
  readonly resource_type: QuotaResourceType;
  readonly reserved_amount: string;
  readonly idempotency_key: string;
  readonly ttl_seconds?: number;
}

export interface ConsumeQuotaPayload {
  readonly resource_type: QuotaResourceType;
  readonly delta_amount: string;
  readonly idempotency_key: string;
  readonly reservation_id?: string;
  readonly reference_document_type?: string;
  readonly reference_document_id?: string;
}

export interface QuotaReservationResponse {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly resource_type: QuotaResourceType;
  readonly reserved_amount: string;
  readonly status: "ACTIVE" | "CONSUMED" | "RELEASED" | "EXPIRED";
  readonly idempotency_key: string;
  readonly expires_at_utc: string;
  readonly created_at_utc: string;
}

export interface QuotaResourceBalance {
  readonly limit: string;
  readonly used: string;
  readonly reserved: string;
  readonly available: string;
}

export interface QuotaUsageStatusResponse {
  readonly accounting_entity_id: string;
  readonly plan_code: string;
  readonly resources: Readonly<Record<QuotaResourceType, QuotaResourceBalance>>;
  readonly billing_cycle_start: string;
  readonly billing_cycle_end: string;
}

export type CustomFieldTargetEntity =
  | "CUSTOMER"
  | "SUPPLIER"
  | "ITEM"
  | "SALES_INVOICE"
  | "SUPPLIER_INVOICE"
  | "STOCK_MOVEMENT";

export type CustomFieldDataType =
  | "text"
  | "integer"
  | "bigint"
  | "boolean"
  | "date"
  | "timestamp"
  | "enum";

export type PiiClassification = "NONE" | "INTERNAL" | "CONFIDENTIAL" | "RESTRICTED_PII";

export interface CreateCustomFieldDefPayload {
  readonly target_entity_type: CustomFieldTargetEntity;
  readonly field_key: string;
  readonly field_label_en: string;
  readonly field_label_ar: string;
  readonly data_type: CustomFieldDataType;
  readonly enum_options?: readonly string[];
  readonly is_required?: boolean;
  readonly pii_classification?: PiiClassification;
}

export interface CustomFieldDefResponse {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly target_entity_type: CustomFieldTargetEntity;
  readonly field_key: string;
  readonly field_label_en: string;
  readonly field_label_ar: string;
  readonly data_type: CustomFieldDataType;
  readonly enum_options: readonly string[];
  readonly is_required: boolean;
  readonly pii_classification: PiiClassification;
  readonly version: number;
  readonly is_active: boolean;
  readonly created_at_utc: string;
  readonly updated_at_utc: string;
}

export interface SetCustomFieldValuePayload {
  readonly field_key: string;
  readonly target_entity_id: string;
  readonly value: string | number | boolean | null;
}

export type RuleOperator =
  | "EQ"
  | "NEQ"
  | "GT"
  | "GTE"
  | "LT"
  | "LTE"
  | "IN"
  | "NOT_IN"
  | "AND"
  | "OR"
  | "NOT";

export interface AstNode {
  readonly op: RuleOperator;
  readonly field?: string;
  readonly value?: string | number | boolean | readonly (string | number)[];
  readonly children?: readonly AstNode[];
}

export type RuleTargetEvent =
  | "ON_INVOICE_SUBMIT"
  | "ON_PAYMENT_SUBMIT"
  | "ON_STOCK_MOVEMENT"
  | "ON_APPROVAL_REQUEST";

export type RuleActionType =
  | "VALIDATE"
  | "ROUTE_APPROVAL"
  | "SET_FIELD_VISIBILITY"
  | "ALERT";

export interface CreateDeclarativeRulePayload {
  readonly rule_code: string;
  readonly rule_name_en: string;
  readonly rule_name_ar: string;
  readonly target_event: RuleTargetEvent;
  readonly ast_expression: AstNode;
  readonly action_type: RuleActionType;
  readonly action_payload?: Record<string, unknown>;
  readonly is_enabled?: boolean;
}

export interface DeclarativeRuleResponse {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly rule_code: string;
  readonly rule_name_en: string;
  readonly rule_name_ar: string;
  readonly target_event: RuleTargetEvent;
  readonly ast_expression: AstNode;
  readonly action_type: RuleActionType;
  readonly action_payload: Record<string, unknown>;
  readonly is_enabled: boolean;
  readonly version: number;
  readonly created_at_utc: string;
  readonly updated_at_utc: string;
}

export interface EvaluateRulePayload {
  readonly target_event: RuleTargetEvent;
  readonly context_data: Record<string, unknown>;
}

export interface EvaluateRuleResult {
  readonly rule_code: string;
  readonly matched: boolean;
  readonly action_type: RuleActionType;
  readonly action_payload: Record<string, unknown>;
}

export interface CompliancePackResponse {
  readonly id: string;
  readonly pack_code: string;
  readonly name_en: string;
  readonly name_ar: string;
  readonly country_code: string;
  readonly version: string;
  readonly config_schema: Record<string, unknown>;
  readonly default_enabled: boolean;
  readonly documentation_url: string | null;
  readonly created_at_utc: string;
}

export interface SubscribeCompliancePackPayload {
  readonly pack_code: string;
  readonly status: "ACTIVE" | "INACTIVE" | "SUSPENDED";
  readonly configuration_data?: Record<string, unknown>;
}

export interface EntityComplianceSubscriptionResponse {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly pack_code: string;
  readonly status: "ACTIVE" | "INACTIVE" | "SUSPENDED";
  readonly configuration_data: Record<string, unknown>;
  readonly activated_at_utc: string | null;
  readonly created_at_utc: string;
  readonly updated_at_utc: string;
}

export type DevicePlatform = "android" | "web" | "desktop";
export type DeviceStatus = "ACTIVE" | "SUSPENDED" | "REVOKED";

export interface EnrollDevicePayload {
  readonly accounting_entity_id?: string;
  readonly device_name: string;
  readonly platform: DevicePlatform;
  readonly public_key_spki_base64: string;
}

export interface CreateDeviceChallengePayload {
  readonly device_id: string;
  readonly client_timestamp: string;
}

export interface DeviceChallengeResponse {
  readonly challenge_nonce: string;
  readonly device_id: string;
  readonly server_timestamp: string;
  readonly expires_at_utc: string;
}

export interface VerifyDeviceSignaturePayload {
  readonly device_id: string;
  readonly challenge_nonce: string;
  readonly signature_base64: string;
  readonly payload_canonical_hash: string;
}

export interface RegisteredDeviceResponse {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly user_uid: string;
  readonly device_name: string;
  readonly platform: DevicePlatform;
  readonly public_key_fingerprint: string;
  readonly status: DeviceStatus;
  readonly last_seen_at_utc: string | null;
  readonly enrolled_at_utc: string;
  readonly revoked_at_utc: string | null;
}

export interface UpdateDeviceStatusPayload {
  readonly status: "ACTIVE" | "SUSPENDED" | "REVOKED";
  readonly revocation_reason?: string;
}

// =============================================================================
// Wave E2 — Core Financials Contracts (M03 Named Journals & M06 Unified Parties)
// =============================================================================

export type JournalType = "general" | "sales" | "purchase" | "cash" | "bank" | "adjustment";

export interface JournalItem {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly code: string;
  readonly name: string;
  readonly journal_type: JournalType;
  readonly is_active: boolean;
  readonly version: number;
  readonly created_at_utc: string;
  readonly updated_at_utc: string;
}

export type UnifiedPartyRole = "customer" | "supplier" | "both";

export interface UnifiedPartyItem {
  readonly party_identity_id: string;
  readonly workspace_id: string;
  readonly display_name: string;
  readonly tax_number: string | null;
  readonly phone: string | null;
  readonly email: string | null;
  readonly created_at_utc: string;
  readonly link_id: string | null;
  readonly accounting_entity_id: string;
  readonly party_role: UnifiedPartyRole | null;
  readonly code: string | null;
  readonly credit_limit_minor: string;
  readonly payment_terms_days: number;
  readonly control_account_id: string | null;
  readonly notes: string | null;
  readonly is_active: boolean | null;
  readonly version: number | null;
}

// =============================================================================
// Wave E4 Slice 1 — M35 Cost Centers & Dimensions + M36 Budgets & Variance Control
// =============================================================================

export interface AnalyticalDimensionItem {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly code: string;
  readonly name: string;
  readonly description: string;
  readonly is_active: boolean;
  readonly version: number;
  readonly created_at_utc: string;
  readonly updated_at_utc: string;
}

export interface CreateAnalyticalDimensionPayload {
  readonly code: string;
  readonly name: string;
  readonly description?: string;
}

export interface UpdateAnalyticalDimensionPayload {
  readonly name?: string;
  readonly description?: string;
  readonly is_active?: boolean;
}

export interface CostCenterItem {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly code: string;
  readonly name: string;
  readonly parent_id: string | null;
  readonly dimension_id: string | null;
  readonly dimension_code?: string | null;
  readonly dimension_name?: string | null;
  readonly description: string;
  readonly is_active: boolean;
  readonly version: number;
  readonly created_at_utc: string;
  readonly updated_at_utc: string;
}

export interface CreateCostCenterPayload {
  readonly code: string;
  readonly name: string;
  readonly parent_id?: string | null;
  readonly dimension_id?: string | null;
  readonly description?: string;
}

export interface UpdateCostCenterPayload {
  readonly name?: string;
  readonly parent_id?: string | null;
  readonly dimension_id?: string | null;
  readonly description?: string;
  readonly is_active?: boolean;
}

export interface CostCenterSummaryRow {
  readonly cost_center_id: string;
  readonly code: string;
  readonly name: string;
  readonly parent_id: string | null;
  readonly dimension_id: string | null;
  readonly is_active: boolean;
  readonly debit_base_minor: string;
  readonly credit_base_minor: string;
  readonly net_base_minor: string;
  readonly posting_count: number;
}

export interface CostCenterSummaryResponse {
  readonly accounting_entity_id: string;
  readonly currency_code: string;
  readonly fiscal_period_id: string | null;
  readonly items: readonly CostCenterSummaryRow[];
}

export type BudgetStatus = "draft" | "approved" | "locked";
export type BudgetEnforcementMode = "advisory" | "block_over_budget";
export type BudgetVarianceStatus =
  | "under_budget"
  | "on_budget"
  | "over_budget"
  | "over_zero_budget";

export interface BudgetLineInput {
  readonly fiscal_period_id: string;
  readonly account_id: string;
  readonly cost_center_id?: string | null;
  readonly budgeted_minor: string;
  readonly notes?: string;
}

export interface BudgetLineItem {
  readonly id: string;
  readonly budget_id: string;
  readonly line_no: number;
  readonly fiscal_period_id: string;
  readonly fiscal_period_code?: string;
  readonly account_id: string;
  readonly account_code?: string;
  readonly account_name?: string;
  readonly cost_center_id: string | null;
  readonly cost_center_code?: string | null;
  readonly cost_center_name?: string | null;
  readonly budgeted_minor: string;
  readonly notes: string;
}

export interface BudgetItem {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly code: string;
  readonly name: string;
  readonly fiscal_year_label: string;
  readonly currency_code: string;
  readonly version_no: number;
  readonly status: BudgetStatus;
  readonly enforcement_mode: BudgetEnforcementMode;
  readonly notes: string;
  readonly version: number;
  readonly approved_by_user_id?: string | null;
  readonly approved_at_utc?: string | null;
  readonly locked_by_user_id?: string | null;
  readonly locked_at_utc?: string | null;
  readonly created_at_utc: string;
  readonly updated_at_utc: string;
  readonly lines?: readonly BudgetLineItem[];
}

export interface CreateBudgetPayload {
  readonly code: string;
  readonly name: string;
  readonly fiscal_year_label?: string;
  readonly currency_code: string;
  readonly version_no?: number;
  readonly enforcement_mode?: BudgetEnforcementMode;
  readonly notes?: string;
  readonly lines: readonly BudgetLineInput[];
}

export interface UpdateBudgetPayload {
  readonly name?: string;
  readonly fiscal_year_label?: string;
  readonly enforcement_mode?: BudgetEnforcementMode;
  readonly notes?: string;
  readonly lines?: readonly BudgetLineInput[];
}

export interface BudgetVarianceMetrics {
  readonly budgeted_minor: string;
  readonly actual_amount_minor: string;
  readonly variance_minor: string;
  readonly utilization_bps: string | null;
  readonly variance_status: BudgetVarianceStatus;
}

export interface BudgetVarianceLineItem extends BudgetVarianceMetrics {
  readonly id: string;
  readonly line_no: number;
  readonly fiscal_period_id: string;
  readonly fiscal_period_code: string;
  readonly account_id: string;
  readonly account_code: string;
  readonly account_name: string;
  readonly account_class: string;
  readonly normal_side: string;
  readonly cost_center_id: string | null;
  readonly cost_center_code: string | null;
  readonly cost_center_name: string | null;
}

export interface BudgetVarianceResponse {
  readonly budget: BudgetItem;
  readonly totals: BudgetVarianceMetrics;
  readonly lines: readonly BudgetVarianceLineItem[];
}


export type EmployeeStatus = "active" | "on_leave" | "suspended" | "terminated";

export interface EmployeeItem {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly employee_code: string;
  readonly full_name: string;
  readonly job_title?: string | null;
  readonly department?: string | null;
  readonly cost_center_id: string | null;
  readonly currency_code: string;
  readonly base_salary_minor?: string;
  readonly allowances_minor?: string;
  readonly deductions_minor?: string;
  readonly hire_date: string;
  readonly status: EmployeeStatus;
  readonly created_at_utc?: string;
  readonly updated_at_utc?: string;
}

export interface CreateEmployeePayload {
  readonly employee_code: string;
  readonly full_name: string;
  readonly job_title?: string | null;
  readonly department?: string | null;
  readonly cost_center_id?: string | null;
  readonly currency_code: string;
  readonly base_salary_minor: string;
  readonly allowances_minor?: string;
  readonly deductions_minor?: string;
  readonly hire_date: string;
  readonly status?: EmployeeStatus;
}

export interface UpdateEmployeePayload {
  readonly full_name?: string;
  readonly job_title?: string | null;
  readonly department?: string | null;
  readonly cost_center_id?: string | null;
  readonly currency_code?: string;
  readonly base_salary_minor?: string;
  readonly allowances_minor?: string;
  readonly deductions_minor?: string;
  readonly hire_date?: string;
}

export interface ChangeEmployeeStatusPayload {
  readonly status: EmployeeStatus;
  readonly reason?: string;
}

export type PayrollRunStatus = "draft" | "approved" | "posted" | "cancelled";
export type PayrollDisbursementStatus = "unpaid" | "partially_paid" | "paid";

export interface PayrollRunItem {
  readonly id: string;
  readonly fiscal_period_id: string;
  readonly run_code: string;
  readonly currency_code: string;
  readonly exchange_rate: string;
  readonly gross_total_minor: string;
  readonly deductions_total_minor: string;
  readonly net_total_minor: string;
  readonly status: PayrollRunStatus;
  readonly journal_entry_id: string | null;
  readonly paid_total_minor: string;
  readonly disbursement_status: PayrollDisbursementStatus;
  readonly created_at_utc?: string;
}

export interface PayrollLineItem {
  readonly id: string;
  readonly employee_id: string;
  readonly employee_code: string;
  readonly employee_name: string;
  readonly cost_center_id: string | null;
  readonly base_salary_minor?: string;
  readonly allowances_minor?: string;
  readonly gross_minor: string;
  readonly deductions_minor: string;
  readonly net_minor: string;
  readonly paid_minor: string;
  readonly is_active: boolean;
  readonly disbursement_status: PayrollDisbursementStatus;
}

export interface PayrollRunDetail extends PayrollRunItem {
  readonly lines: readonly PayrollLineItem[];
  readonly approved_by_user_id?: string | null;
  readonly approved_at_utc?: string | null;
  readonly posted_by_user_id?: string | null;
  readonly posted_at_utc?: string | null;
  readonly cancelled_by_user_id?: string | null;
  readonly cancelled_at_utc?: string | null;
}

export interface CreatePayrollRunPayload {
  readonly run_code: string;
  readonly fiscal_period_id: string;
  readonly currency_code: string;
  readonly exchange_rate: string;
  readonly salary_expense_account_id: string;
  readonly payroll_payable_account_id: string;
  readonly deductions_payable_account_id: string;
  readonly employee_ids: readonly string[];
}

export interface UpdateDraftPayrollRunPayload {
  readonly currency_code?: string;
  readonly exchange_rate?: string;
  readonly salary_expense_account_id?: string;
  readonly payroll_payable_account_id?: string;
  readonly deductions_payable_account_id?: string;
  readonly employee_ids?: readonly string[];
}

export interface PayrollTransitionPayload {
  readonly reason?: string;
}

export interface PayrollDisbursementAllocation {
  readonly payroll_line_id: string;
  readonly amount_minor: string;
}

export interface DisbursePayrollPayload {
  readonly payment_date: string;
  readonly exchange_rate: string;
  readonly payment_source_type: "cash" | "bank";
  readonly cash_account_id?: string | null;
  readonly bank_account_id?: string | null;
  readonly payment_method: "cash" | "bank_transfer" | "cheque" | "card" | "other";
  readonly external_reference?: string | null;
  readonly allocations: readonly PayrollDisbursementAllocation[];
}

export interface PayrollRunTransitionResult {
  readonly id: string;
  readonly status: PayrollRunStatus;
  readonly journal_entry_id?: string | null;
}

export interface PayrollDisbursementResult {
  readonly id: string;
  readonly payment_id: string;
  readonly payment_document_number: string;
  readonly journal_entry_id: string;
  readonly disbursement_amount_minor: string;
  readonly paid_total_minor: string;
  readonly disbursement_status: PayrollDisbursementStatus;
}

export interface EmployeeStatusChangeResult {
  readonly id: string;
  readonly employee_code: string;
  readonly previous_status: EmployeeStatus;
  readonly status: EmployeeStatus;
}

export type RentalAssetStatus = "available" | "leased" | "maintenance" | "retired";
export type RentalAssetMutableStatus = "available" | "maintenance" | "retired";
export type LeaseType = "operating" | "lease_to_own";
export type BillingFrequency = "monthly" | "quarterly" | "semiannual" | "annual" | "custom";
export type RentalContractStatus = "draft" | "active" | "closed" | "terminated";
export type RentalInstallmentStatus = "due" | "partial" | "paid" | "waived";

export interface RentalAssetItem {
  readonly id: string;
  readonly asset_code: string;
  readonly name: string;
  readonly asset_category: string;
  readonly currency_code: string;
  readonly standard_rate_minor: string;
  readonly status: RentalAssetStatus;
  readonly description: string | null;
  readonly location: string | null;
  readonly cost_center_id: string | null;
  readonly cost_center_code?: string | null;
  readonly fixed_asset_id: string | null;
  readonly updated_at_utc: string | null;
}

export interface RentalAssetProfitability {
  readonly asset_id: string;
  readonly asset_code: string;
  readonly asset_name: string;
  readonly asset_category: string;
  readonly status: RentalAssetStatus;
  readonly asset_currency_code: string;
  readonly base_currency_code: string;
  readonly standard_rate_minor: string;
  readonly total_contracts_count: number;
  readonly active_contracts_count: number;
  readonly accrued_installments_minor: string;
  readonly collected_installments_minor: string;
  readonly collected_installments_base_minor: string;
  readonly deposit_collected_minor: string;
  readonly deposit_refunded_minor: string;
  readonly deposit_forfeited_minor: string;
  readonly deposit_held_minor: string;
  readonly deposit_forfeited_base_minor: string;
  readonly gl_recognized_revenue_base_minor: string;
  readonly total_cash_inflow_base_minor: string;
}

export interface CreateRentalAssetPayload {
  readonly asset_code: string;
  readonly name: string;
  readonly asset_category: string;
  readonly currency_code: string;
  readonly standard_rate_minor: string;
  readonly description?: string | null;
  readonly location?: string | null;
  readonly cost_center_id?: string | null;
  readonly fixed_asset_id?: string | null;
}

export interface UpdateRentalAssetPayload {
  readonly name?: string;
  readonly asset_category?: string;
  readonly currency_code?: string;
  readonly standard_rate_minor?: string;
  readonly description?: string | null;
  readonly location?: string | null;
  readonly cost_center_id?: string | null;
  readonly fixed_asset_id?: string | null;
}

export interface CustomInstallmentScheduleItem {
  readonly due_date: string;
  readonly amount_due_minor: string;
}

export interface RentalContractSummary {
  readonly id: string;
  readonly rental_asset_id: string;
  readonly asset_code: string;
  readonly asset_name: string;
  readonly party_link_id: string;
  readonly tenant_code: string;
  readonly tenant_name: string;
  readonly contract_number: string;
  readonly lease_type: LeaseType;
  readonly billing_frequency: BillingFrequency;
  readonly start_date: string;
  readonly end_date: string;
  readonly first_due_date: string | null;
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
  readonly status: RentalContractStatus;
  readonly notes: string | null;
  readonly deposit_collected_minor: string;
  readonly deposit_refunded_minor: string;
  readonly deposit_forfeited_minor: string;
  readonly deposit_held_minor: string;
  readonly total_due_minor: string;
  readonly total_collected_minor: string;
  readonly overdue_installments_count: number;
  readonly overdue_amount_minor: string;
  readonly created_at_utc: string;
  readonly activated_at_utc: string | null;
  readonly closed_at_utc: string | null;
  readonly terminated_at_utc: string | null;
  readonly termination_reason: string | null;
}

export type RentalMaintenanceType = "preventive" | "corrective" | "inspection" | "repair" | "other";
export type RentalMaintenanceStatus = "planned" | "in_progress" | "completed" | "cancelled";

export interface RentalMaintenanceRecord {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly rental_contract_id: string;
  readonly record_code: string;
  readonly maintenance_type: RentalMaintenanceType;
  readonly status: RentalMaintenanceStatus;
  readonly title: string;
  readonly maintenance_date: string;
  readonly description: string | null;
  readonly vendor_name: string | null;
  readonly expense_amount_minor: string;
  readonly currency_code: string;
  readonly completion_notes: string | null;
  readonly created_by_user_id: string;
  readonly updated_by_user_id: string;
  readonly completed_by_user_id: string | null;
  readonly completed_at_utc: string | null;
  readonly cancelled_by_user_id: string | null;
  readonly cancelled_at_utc: string | null;
  readonly created_at_utc: string;
  readonly updated_at_utc: string;
}

export interface CreateRentalMaintenanceRecordPayload {
  readonly record_code: string;
  readonly maintenance_type: RentalMaintenanceType;
  readonly title: string;
  readonly maintenance_date: string;
  readonly description?: string | null;
  readonly vendor_name?: string | null;
  readonly expense_amount_minor?: string;
}

export interface UpdateRentalMaintenanceRecordPayload {
  readonly maintenance_type?: RentalMaintenanceType;
  readonly title?: string;
  readonly maintenance_date?: string;
  readonly description?: string | null;
  readonly vendor_name?: string | null;
  readonly expense_amount_minor?: string;
  readonly completion_notes?: string | null;
  readonly status?: RentalMaintenanceStatus;
}

export interface RentalInstallmentItem {
  readonly id: string;
  readonly installment_no: number;
  readonly due_date: string;
  readonly currency_code: string | null;
  readonly amount_due_minor: string;
  readonly amount_collected_minor: string;
  readonly status: RentalInstallmentStatus;
  readonly journal_entry_id: string | null;
  readonly accrual_exchange_rate: string | null;
  readonly accrued_at_utc: string | null;
  readonly waived_at_utc: string | null;
  readonly waived_reason: string | null;
  readonly is_overdue: boolean;
}

export interface RentalInstallmentCollectionItem {
  readonly id: string;
  readonly rental_installment_id: string;
  readonly cash_receipt_id: string;
  readonly cash_receipt_document_number: string;
  readonly currency_code: string;
  readonly exchange_rate: string;
  readonly amount_minor: string;
  readonly base_amount_minor: string;
  readonly journal_entry_id: string;
  readonly created_at_utc: string;
}

export interface RentalDepositTransactionItem {
  readonly id: string;
  readonly kind: "collect" | "refund" | "forfeit";
  readonly amount_minor: string;
  readonly base_amount_minor: string;
  readonly liability_base_amount_minor: string;
  readonly currency_code: string;
  readonly exchange_rate: string;
  readonly cash_receipt_id: string | null;
  readonly payment_id: string | null;
  readonly journal_entry_id: string;
  readonly notes: string | null;
  readonly created_at_utc: string;
}

export interface RentalContractDetail extends RentalContractSummary {
  readonly custom_schedule_json?: readonly CustomInstallmentScheduleItem[] | null;
  readonly installments: readonly RentalInstallmentItem[];
  readonly collections: readonly RentalInstallmentCollectionItem[];
  readonly deposit_transactions: readonly RentalDepositTransactionItem[];
}

export interface CreateRentalContractPayload {
  readonly rental_asset_id: string;
  readonly party_link_id: string;
  readonly contract_number: string;
  readonly lease_type: LeaseType;
  readonly billing_frequency: BillingFrequency;
  readonly start_date: string;
  readonly end_date: string;
  readonly first_due_date?: string;
  readonly installment_count: number;
  readonly currency_code: string;
  readonly exchange_rate: string;
  readonly periodic_rent_minor: string;
  readonly security_deposit_minor?: string;
  readonly down_payment_minor?: string;
  readonly balloon_payment_minor?: string;
  readonly guarantor_name?: string | null;
  readonly guarantor_phone?: string | null;
  readonly cost_center_id?: string | null;
  readonly rental_receivable_account_id: string;
  readonly rental_revenue_account_id: string;
  readonly security_deposit_liability_account_id: string;
  readonly deposit_forfeiture_income_account_id?: string | null;
  readonly notes?: string | null;
  readonly custom_schedule?: readonly CustomInstallmentScheduleItem[];
}

export interface UpdateDraftRentalContractPayload {
  readonly rental_asset_id?: string;
  readonly party_link_id?: string;
  readonly contract_number?: string;
  readonly lease_type?: LeaseType;
  readonly billing_frequency?: BillingFrequency;
  readonly start_date?: string;
  readonly end_date?: string;
  readonly first_due_date?: string;
  readonly installment_count?: number;
  readonly currency_code?: string;
  readonly exchange_rate?: string;
  readonly periodic_rent_minor?: string;
  readonly security_deposit_minor?: string;
  readonly down_payment_minor?: string;
  readonly balloon_payment_minor?: string;
  readonly guarantor_name?: string | null;
  readonly guarantor_phone?: string | null;
  readonly cost_center_id?: string | null;
  readonly rental_receivable_account_id?: string;
  readonly rental_revenue_account_id?: string;
  readonly security_deposit_liability_account_id?: string;
  readonly deposit_forfeiture_income_account_id?: string | null;
  readonly notes?: string | null;
  readonly custom_schedule?: readonly CustomInstallmentScheduleItem[] | null;
}

export interface CollectRentalDepositPayload {
  readonly fiscal_period_id: string;
  readonly receipt_date: string;
  readonly amount_minor: string;
  readonly exchange_rate: string;
  readonly payment_source_type: "cash" | "bank";
  readonly cash_account_id?: string | null;
  readonly bank_account_id?: string | null;
  readonly reference?: string | null;
  readonly notes?: string | null;
}

export interface SettleRentalDepositPayload {
  readonly fiscal_period_id: string;
  readonly settlement_date: string;
  readonly exchange_rate: string;
  readonly refund_minor?: string;
  readonly forfeit_minor?: string;
  readonly payment_source_type?: "cash" | "bank" | null;
  readonly cash_account_id?: string | null;
  readonly bank_account_id?: string | null;
  readonly payment_method?: "cash" | "bank_transfer" | "cheque" | "card" | "other";
  readonly external_reference?: string | null;
  readonly notes?: string | null;
}

export interface AccrueRentalInstallmentPayload {
  readonly fiscal_period_id: string;
  readonly accrual_date: string;
  readonly exchange_rate: string;
  readonly notes?: string | null;
}

export interface CollectRentalInstallmentPayload {
  readonly fiscal_period_id: string;
  readonly receipt_date: string;
  readonly amount_minor: string;
  readonly exchange_rate: string;
  readonly payment_source_type: "cash" | "bank";
  readonly cash_account_id?: string | null;
  readonly bank_account_id?: string | null;
  readonly reference?: string | null;
  readonly notes?: string | null;
}

export interface RentalDepositCollectResult {
  readonly id: string;
  readonly rental_contract_id: string;
  readonly cash_receipt_id: string;
  readonly cash_receipt_document_number: string;
  readonly journal_entry_id: string;
  readonly amount_minor: string;
  readonly base_amount_minor: string;
  readonly deposit_collected_minor: string;
}

export interface RentalDepositSettleResult {
  readonly rental_contract_id: string;
  readonly refund_minor: string;
  readonly forfeit_minor: string;
  readonly payment_id: string | null;
  readonly payment_document_number: string | null;
  readonly refund_journal_entry_id: string | null;
  readonly forfeit_journal_entry_id: string | null;
  readonly remaining_deposit_held_minor: string;
}

export interface RentalInstallmentCollectResult {
  readonly id: string;
  readonly rental_contract_id: string;
  readonly rental_installment_id: string;
  readonly cash_receipt_id: string;
  readonly cash_receipt_document_number: string;
  readonly journal_entry_id: string;
  readonly currency_code: string;
  readonly exchange_rate: string;
  readonly collected_minor: string;
  readonly base_amount_minor: string;
  readonly amount_collected_minor: string;
  readonly amount_due_minor: string;
  readonly installment_status: RentalInstallmentStatus;
}


export type ProductionOrderStatus = "planned" | "released" | "completed" | "cancelled";
export interface ProductionOrderRecord {
  readonly id: string; readonly accounting_entity_id: string; readonly order_number: string;
  readonly bom_header_id: string; readonly finished_item_id: string; readonly finished_item_name: string;
  readonly warehouse_id: string; readonly warehouse_code: string; readonly planned_qty_scaled: string;
  readonly completed_qty_scaled: string; readonly unit_scale: number; readonly status: ProductionOrderStatus;
  readonly released_at_utc: string | null; readonly released_by_user_id: string | null;
  readonly completed_at_utc: string | null; readonly completed_by_user_id: string | null;
  readonly cancelled_at_utc: string | null; readonly cancelled_by_user_id: string | null;
  readonly cancel_reason: string | null; readonly total_material_cost_minor: string | null;
  readonly currency_code: string | null; readonly journal_entry_id: string | null;
  readonly created_at_utc: string; readonly updated_at_utc: string | null;
}
export interface ProductionOrderLookupOptions {
  readonly boms: readonly { readonly id: string; readonly bom_code: string; readonly finished_item_id: string; readonly finished_item_name: string; readonly output_qty_scaled: string; readonly unit_scale: number }[];
  readonly warehouses: readonly { readonly id: string; readonly code: string; readonly name: string }[];
}
export interface CreateProductionOrderPayload {
  readonly order_number: string; readonly bom_header_id: string; readonly warehouse_id: string;
  readonly planned_qty_scaled: string; readonly unit_scale: number;
}
export interface UpdateProductionOrderPayload {
  readonly order_number?: string; readonly warehouse_id?: string; readonly planned_qty_scaled?: string;
}

export interface BomLineItem {
  readonly component_item_id: string;
  readonly line_no: number;
  readonly required_qty_scaled: string;
  readonly unit_scale: number;
}

export interface BomItem {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly bom_code: string;
  readonly finished_item_id: string;
  readonly output_qty_scaled: string;
  readonly unit_scale: number;
  readonly is_active: boolean;
  readonly version_number: number;
  readonly supersedes_bom_header_id: string | null;
  readonly effective_from: string | null;
  readonly effective_to: string | null;
  readonly notes: string | null;
  readonly deactivation_reason: string | null;
  readonly deactivated_at_utc: string | null;
  readonly created_at_utc: string;
  readonly updated_at_utc: string;
  readonly lines: readonly BomLineItem[];
}

export interface BomLookupOptions {
  readonly items: readonly {
    readonly id: string;
    readonly sku: string;
    readonly name: string;
    readonly uom_id: string;
  }[];
  readonly boms: readonly {
    readonly id: string;
    readonly bom_code: string;
    readonly version_number: number;
    readonly finished_item_id: string;
  }[];
}

export interface CreateBomPayload {
  readonly bom_code: string;
  readonly finished_item_id: string;
  readonly output_qty_scaled: string;
  readonly unit_scale: number;
  readonly supersedes_bom_header_id?: string | null;
  readonly effective_from?: string | null;
  readonly effective_to?: string | null;
  readonly notes?: string | null;
  readonly lines: readonly BomLineItem[];
}

export interface UpdateBomPayload {
  readonly bom_code?: string;
  readonly output_qty_scaled?: string;
  readonly unit_scale?: number;
  readonly effective_from?: string | null;
  readonly effective_to?: string | null;
  readonly notes?: string | null;
  readonly lines?: readonly BomLineItem[];
  readonly expected_updated_at_utc: string;
}

export type WorkOrderStatus = "open" | "in_progress" | "completed" | "cancelled";
export type WorkOrderPriority = "low" | "medium" | "high" | "critical";
export type WorkOrderType = "preventive" | "corrective" | "inspection" | "calibration" | "general";

export interface WorkOrderItem {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly project_id: string | null;
  readonly work_order_number: string;
  readonly title: string;
  readonly work_order_type: WorkOrderType;
  readonly priority: WorkOrderPriority;
  readonly description: string | null;
  readonly scheduled_date: string;
  readonly currency_code: string;
  readonly estimated_cost_minor: string | null;
  readonly actual_cost_minor: string | null;
  readonly actual_cost_recorded: boolean;
  readonly cost_variance_minor: string | null;
  readonly status: WorkOrderStatus;
  readonly fixed_asset_id: string | null;
  readonly assigned_employee_id: string | null;
  readonly cost_center_id: string | null;
  readonly site_id: string | null;
  readonly completion_notes: string | null;
  readonly cancellation_reason: string | null;
  readonly created_at_utc: string;
  readonly updated_at_utc: string;
  readonly assigned_at_utc: string | null;
  readonly started_at_utc: string | null;
  readonly completed_at_utc: string | null;
  readonly cancelled_at_utc: string | null;
}

export interface WorkOrderSummary {
  readonly open_count: number;
  readonly in_progress_count: number;
  readonly completed_count: number;
  readonly cancelled_count: number;
  readonly completed_pending_pricing_count: number;
  readonly cost_currency_code: string | null;
  readonly totals_by_currency: readonly WorkOrderCurrencyTotals[];
  readonly ongoing_totals_by_currency: readonly WorkOrderOngoingCurrencyTotals[];
  readonly cancelled_actuals_by_currency: readonly WorkOrderCancelledCurrencyActuals[];
  readonly total_estimated_cost_minor: string | null;
  readonly total_actual_cost_minor: string | null;
  readonly total_cost_variance_minor: string | null;
}

export interface WorkOrderCurrencyTotals {
  readonly currency_code: string;
  readonly total_estimated_cost_minor: string | null;
  readonly total_actual_cost_minor: string | null;
  readonly total_cost_variance_minor: string | null;
}

export interface WorkOrderOngoingCurrencyTotals {
  readonly currency_code: string;
  readonly open_count: number;
  readonly in_progress_count: number;
  readonly total_estimated_cost_minor: string | null;
  readonly total_actual_cost_minor: string | null;
  readonly indicative_cost_variance_minor: string | null;
}

export interface WorkOrderCancelledCurrencyActuals {
  readonly currency_code: string;
  readonly cancelled_count: number;
  readonly actual_spent_minor: string | null;
}

export interface WorkOrderLookupOptions {
  readonly employees: readonly { readonly id: string; readonly employee_code: string; readonly full_name: string; readonly status: string }[];
  readonly fixed_assets: readonly { readonly id: string; readonly asset_code: string; readonly name: string; readonly status: string }[];
  readonly cost_centers: readonly { readonly id: string; readonly code: string; readonly name: string; readonly is_active: boolean }[];
}

export interface CreateWorkOrderPayload {
  readonly work_order_number: string;
  readonly title: string;
  readonly work_order_type?: WorkOrderType;
  readonly priority?: WorkOrderPriority;
  readonly description?: string | null;
  readonly scheduled_date: string;
  readonly currency_code: string;
  readonly estimated_cost_minor?: string;
  readonly project_id?: string | null;
  readonly fixed_asset_id?: string | null;
  readonly assigned_employee_id?: string | null;
  readonly cost_center_id?: string | null;
  readonly site_id?: string | null;
}

export interface UpdateWorkOrderPayload {
  readonly work_order_number?: string;
  readonly title?: string;
  readonly work_order_type?: WorkOrderType;
  readonly priority?: WorkOrderPriority;
  readonly description?: string | null;
  readonly scheduled_date?: string;
  readonly currency_code?: string;
  readonly estimated_cost_minor?: string;
  readonly actual_cost_minor?: string;
  readonly project_id?: string | null;
  readonly fixed_asset_id?: string | null;
  readonly cost_center_id?: string | null;
  readonly site_id?: string | null;
}

export interface AssignWorkOrderPayload { readonly employee_id: string; }
export interface CompleteWorkOrderPayload { readonly actual_cost_minor?: string; readonly completion_notes?: string | null; }
export interface RecordWorkOrderActualCostPayload { readonly actual_cost_minor: string; }
export interface CancelWorkOrderPayload { readonly cancellation_reason: string; readonly actual_cost_minor?: string; }

export type ProjectStatus = "planned" | "active" | "on_hold" | "completed" | "cancelled";
export type ProjectBillingType = "time_and_materials" | "fixed_fee" | "internal";
export type TimeEntryStatus = "draft" | "submitted" | "approved" | "rejected";

export interface ProjectAssignableEmployeeItem {
  readonly id: string;
  readonly employee_code: string;
  readonly full_name: string;
  readonly status: string;
}

export interface ProjectItem {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly project_code: string;
  readonly name: string;
  readonly party_link_id: string | null;
  readonly cost_center_id: string | null;
  readonly manager_employee_id: string | null;
  readonly currency_code: string;
  readonly budget_minor: string;
  readonly status: ProjectStatus;
  readonly billing_type: ProjectBillingType;
  readonly description: string | null;
  readonly start_date: string | null;
  readonly target_end_date: string | null;
  readonly actual_end_date: string | null;
  readonly created_by_user_id: string | null;
  readonly updated_by_user_id: string | null;
  readonly created_at_utc: string;
  readonly updated_at_utc: string;
  readonly completed_by_user_id: string | null;
  readonly completed_at_utc: string | null;
  readonly cancelled_by_user_id: string | null;
  readonly cancelled_at_utc: string | null;
  readonly cancellation_reason: string | null;
}

export interface ProjectSummary {
  readonly total_minutes: number;
  readonly billable_minutes: number;
  readonly non_billable_minutes: number;
  readonly approved_minutes: number;
  readonly draft_or_submitted_minutes: number;
  readonly rejected_count: number;
  readonly approved_cost_minor: string | null;
  readonly approved_billable_minor: string | null;
  readonly budget_remaining_minor: string | null;
  readonly budget_overrun_minor: string | null;
  readonly utilization_bps: string | null;
}

export interface ProjectDetailResponse {
  readonly project: ProjectItem;
  readonly summary: ProjectSummary;
}

export interface TimeEntryItem {
  readonly id: string;
  readonly accounting_entity_id: string;
  readonly project_id: string;
  readonly employee_id: string;
  readonly work_date: string;
  readonly duration_minutes: number;
  readonly billable: boolean;
  readonly hourly_rate_minor: string | null;
  readonly currency_code: string;
  readonly task_name: string | null;
  readonly description: string | null;
  readonly status: TimeEntryStatus;
  readonly computed_amount_minor: string | null;
  readonly created_by_user_id: string | null;
  readonly updated_by_user_id: string | null;
  readonly submitted_by_user_id: string | null;
  readonly submitted_at_utc: string | null;
  readonly approved_by_user_id: string | null;
  readonly approved_at_utc: string | null;
  readonly rejected_by_user_id: string | null;
  readonly rejected_at_utc: string | null;
  readonly rejection_reason: string | null;
  readonly created_at_utc: string;
  readonly updated_at_utc: string;

}

export type EntityProfileMode = "PERSONAL" | "SMALL_BUSINESS" | "ENTERPRISE";

export interface OnboardBootstrapRequest {
  readonly entity_name: string;
  readonly entity_profile_mode: EntityProfileMode;
  readonly base_currency_code: string;
  readonly workspace_id?: string;
  readonly workspace_name?: string;
  readonly entity_timezone?: string;
  readonly legal_name?: string;
  readonly tax_number?: string;
  readonly country_code?: string;
  readonly fiscal_year_code?: string;
  readonly fiscal_period_start_date?: string;
  readonly fiscal_period_end_date?: string;
  readonly display_name?: string;


}

export interface CreateProjectPayload {
  readonly project_code: string;
  readonly name: string;
  readonly currency_code: string;
  readonly budget_minor?: string;
  readonly status?: "planned" | "active";
  readonly billing_type?: ProjectBillingType;
  readonly party_link_id?: string | null;
  readonly cost_center_id?: string | null;
  readonly manager_employee_id?: string | null;
  readonly description?: string | null;
  readonly start_date?: string | null;
  readonly target_end_date?: string | null;
}

export interface UpdateProjectPayload {
  readonly project_code?: string;
  readonly name?: string;
  readonly currency_code?: string;
  readonly budget_minor?: string;
  readonly billing_type?: ProjectBillingType;
  readonly party_link_id?: string | null;
  readonly cost_center_id?: string | null;
  readonly manager_employee_id?: string | null;
  readonly description?: string | null;
  readonly start_date?: string | null;
  readonly target_end_date?: string | null;
}

export interface ChangeProjectStatusPayload {
  readonly target_status: "active" | "on_hold" | "completed" | "cancelled";
  readonly actual_end_date?: string | null;
  readonly cancellation_reason?: string | null;
}

export interface CreateTimeEntryPayload {
  readonly employee_id: string;
  readonly work_date: string;
  readonly duration_minutes: number;
  readonly billable?: boolean;
  readonly hourly_rate_minor?: string;
  readonly task_name?: string | null;
  readonly description?: string | null;
}

export interface UpdateTimeEntryPayload {
  readonly employee_id?: string;
  readonly work_date?: string;
  readonly duration_minutes?: number;
  readonly billable?: boolean;
  readonly hourly_rate_minor?: string;
  readonly task_name?: string | null;
  readonly description?: string | null;
}
