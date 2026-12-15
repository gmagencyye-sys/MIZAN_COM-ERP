import {
  assertOnlineForFinancialOperation,
  computeCanonicalRequestHashV1,
  generateIdempotencyKey,
} from "../domain/onlineOnlyGuard";
import {
  validatePureFinancialDebitNotePayload,
  type PureFinancialDebitNoteInput,
} from "../domain/monetary";

export interface ApiClientConfig {
  readonly baseUrl: string;
  readonly bearerToken?: string;
  readonly getBearerToken?: (forceRefresh?: boolean) => Promise<string | null>;
  readonly isOnline?: () => boolean;
  readonly fetchImpl?: typeof fetch;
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
}

export interface TrialBalanceRow {
  readonly account_id: string;
  readonly account_code: string;
  readonly account_name: string;
  readonly normal_side: string;
  readonly total_debit_minor: string;
  readonly total_credit_minor: string;
  readonly net_minor: string;
}

export interface SubledgerReconciliationRow {
  readonly subledger_code: "AR" | "AP" | "INVENTORY" | "CASH";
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

export interface RbacCatalogResponse {
  readonly canonical_count: number;
  readonly core_count: number;
  readonly media_identity_count: number;
  readonly permissions: readonly {
    readonly key: string;
    readonly resource: string;
    readonly moduleCode: string;
    readonly category: "core" | "media_identity";
  }[];
}

export interface AuditEventRecord {
  readonly id: string;
  readonly action_type: string;
  readonly target_table: string;
  readonly target_id: string;
  readonly actor_user_id: string;
  readonly created_at: string;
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
    readonly account_class: "asset" | "liability" | "equity" | "revenue" | "expense";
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

export class MizanWebApiClient {
  private readonly baseUrl: string;
  private readonly staticBearerToken: string;
  private readonly getBearerTokenFn?: (forceRefresh?: boolean) => Promise<string | null>;
  private readonly isOnline: () => boolean;
  private readonly fetchFn: typeof fetch;

  constructor(config: ApiClientConfig) {
    this.baseUrl = config.baseUrl.trim().replace(/\/+$/, "");
    this.staticBearerToken = (config.bearerToken ?? "").trim();
    this.getBearerTokenFn = config.getBearerToken;
    this.isOnline =
      config.isOnline ??
      (() => (typeof navigator !== "undefined" ? navigator.onLine : true));
    this.fetchFn = config.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  private assertConfigured(): void {
    if (!this.baseUrl) {
      throw new BackendNotConfiguredError();
    }
  }

  private async resolveBearerToken(forceRefresh = false): Promise<string> {
    if (this.getBearerTokenFn) {
      const token = await this.getBearerTokenFn(forceRefresh);
      return (token ?? "").trim();
    }
    return this.staticBearerToken;
  }

  private async buildHeaders(
    extra?: Record<string, string>,
    forceRefreshToken = false
  ): Promise<Record<string, string>> {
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
    serializedBody?: string
  ): Promise<Response> {
    const firstResponse = await this.fetchFn(url, {
      method,
      headers: await this.buildHeaders(extraHeaders, false),
      body: serializedBody,
      cache: "no-store",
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
      return {
        ok: false,
        status: response.status,
        data: parsed as T | undefined,
        errorCode:
          (parsed as { error?: { code?: string } } | undefined)?.error?.code ??
          `HTTP_${response.status}`,
        errorMessage:
          (parsed as { error?: { message?: string } } | undefined)?.error?.message ??
          response.statusText,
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

  getTrialBalance(aeId: string) {
    return this.requestJson<{ accounting_entity_id: string; rows: TrialBalanceRow[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/reports/trial-balance`
    );
  }

  getSubledgerReconciliation(aeId: string, strict = false) {
    const query = strict ? "?strict=true" : "";
    return this.requestJson<SubledgerReconciliationReport>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/reconciliation/subledger-to-gl${query}`
    );
  }

  getAuditEvents(aeId: string, limit = 50) {
    return this.requestJson<{ events: AuditEventRecord[] }>(
      "GET",
      `/api/v1/entities/${encodeURIComponent(aeId)}/audit-events?limit=${limit}`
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
}
