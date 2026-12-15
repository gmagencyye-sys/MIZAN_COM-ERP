package com.example.data.cloud

import kotlinx.serialization.Serializable

/**
 * Batch 2 V1.0 P2P & Inventory REST Payload Contracts for MizanBackendRestClient.
 *
 * All monetary amounts (`*_minor`) and scaled quantities (`*_scaled`) are strictly
 * serialized as decimal integer strings (ZERO Float/Double).
 *
 * Room v8 remains strictly frozen (no local Room entities for cloud P2P documents).
 */

// --- A. Suppliers & Matching Tolerances ---

@Serializable
data class RestCreateSupplierPayload(
    val code: String,
    val display_name: String,
    val party_role: String = "supplier",
    val tax_number: String? = null,
    val phone: String? = null,
    val email: String? = null,
    val address_text: String? = null,
    val preferred_currency_code: String? = null,
    val payment_terms_days: Int = 30,
    val remittance_bank_name: String? = null,
    val remittance_account_number: String? = null,
    val remittance_iban: String? = null,
    val remittance_beneficiary_name: String? = null,
    val notes: String? = null
)

@Serializable
data class RestUpdateSupplierPayload(
    val display_name: String? = null,
    val party_role: String? = null,
    val supplier_status: String? = null,
    val tax_number: String? = null,
    val payment_terms_days: Int? = null,
    val notes: String? = null
)

@Serializable
data class RestSupplierBankChangeRequestPayload(
    val remittance_bank_name: String,
    val remittance_account_number: String? = null,
    val remittance_iban: String,
    val remittance_beneficiary_name: String,
    val change_reason: String
)

@Serializable
data class RestSupplierBankChangeDecisionPayload(
    val request_id: String,
    val decision: String, // "approve" | "reject"
    val review_note: String? = null
)

@Serializable
data class RestMatchingTolerancesPayload(
    val qty_tolerance_bps: Int,
    val price_tolerance_bps: Int,
    val tax_tolerance_minor: String,
    val require_maker_checker_above_minor: String,
    val block_payment_on_hold: Boolean = true
)

// --- B. Goods Receipts (GRNI) ---

@Serializable
data class RestGoodsReceiptLineInput(
    val item_id: String,
    val uom_id: String,
    val received_qty_scaled: String,
    val unit_cost_minor: String,
    val notes: String? = null
)

@Serializable
data class RestCreateGoodsReceiptPayload(
    val party_link_id: String,
    val warehouse_id: String,
    val fiscal_period_id: String,
    val receipt_date: String,
    val currency_code: String,
    val exchange_rate: String = "1.000000",
    val external_po_reference: String? = null,
    val notes: String? = null,
    val lines: List<RestGoodsReceiptLineInput>
)

@Serializable
data class RestInspectGoodsReceiptLineInput(
    val goods_receipt_line_id: String,
    val accepted_qty_scaled: String,
    val rejected_qty_scaled: String = "0",
    val quarantine_qty_scaled: String = "0",
    val inspection_notes: String? = null
)

@Serializable
data class RestInspectGoodsReceiptPayload(
    val lines: List<RestInspectGoodsReceiptLineInput>
)

@Serializable
data class RestQuarantineDecisionPayload(
    val goods_receipt_line_id: String,
    val decision: String, // "release_to_stock" | "reject_to_supplier"
    val quantity_scaled: String,
    val reason: String
)

@Serializable
data class RestReasonPayload(
    val reason: String
)

// --- C. Supplier Invoices & Matching ---

@Serializable
data class RestSupplierInvoiceLineInput(
    val line_kind: String, // "stock" | "service" | "expense" | "asset"
    val goods_receipt_line_id: String? = null,
    val item_id: String? = null,
    val uom_id: String? = null,
    val unit_scale: Int = 2,
    val description: String,
    val quantity_scaled: String,
    val unit_cost_minor: String,
    val tax_rate_id: String? = null,
    val expense_account_id: String? = null
)

@Serializable
data class RestCreateSupplierInvoicePayload(
    val party_link_id: String,
    val fiscal_period_id: String,
    val supplier_reference: String,
    val supplier_invoice_date: String,
    val issue_date: String,
    val due_date: String,
    val currency_code: String,
    val exchange_rate: String = "1.000000",
    val notes: String? = null,
    val lines: List<RestSupplierInvoiceLineInput>
)

@Serializable
data class RestMatchSupplierInvoicePayload(
    val confirm_match: Boolean = true
)

@Serializable
data class RestApproveOverridePayload(
    val decision: String = "approve",
    val approval_note: String
)

// --- D & E. Purchase Returns & Supplier Debit Notes ---

@Serializable
data class RestPurchaseReturnLineInput(
    val goods_receipt_line_id: String? = null,
    val item_id: String,
    val warehouse_id: String,
    val quantity_scaled: String,
    val unit_scale: Int = 2,
    val reason: String? = null
)

@Serializable
data class RestCreatePurchaseReturnPayload(
    val party_link_id: String,
    val goods_receipt_id: String? = null,
    val supplier_invoice_id: String? = null,
    val fiscal_period_id: String,
    val return_date: String,
    val currency_code: String,
    val exchange_rate: String = "1.000000",
    val goods_condition: String, // "defective" | "damaged" | "excess" | "expired"
    val reason: String,
    val lines: List<RestPurchaseReturnLineInput>
)

@Serializable
data class RestTransitionPurchaseReturnPayload(
    val target_status: String, // "requested" | "approved" | "dispatched" | "received" | "cancelled"
    val note: String? = null
)

@Serializable
data class RestCreateSupplierDebitNotePayload(
    val party_link_id: String,
    val supplier_invoice_id: String? = null,
    val purchase_return_id: String? = null,
    val fiscal_period_id: String,
    val debit_note_kind: String, // "return_linked" | "price_variance" | "tax_variance" | "qty_variance"
    val issue_date: String,
    val currency_code: String,
    val exchange_rate: String = "1.000000",
    val amount_minor: String,
    val tax_minor: String = "0",
    val is_tax_recoverable: Boolean = false,
    val reason: String
)

// --- F. Supplier Payments & Payable Allocations (separate from O2C /allocations) ---

@Serializable
data class RestCreateSupplierPaymentPayload(
    val party_link_id: String,
    val fiscal_period_id: String,
    val payment_date: String,
    val payment_method: String, // "cash" | "bank_transfer" | "cheque" | "card"
    val currency_code: String,
    val exchange_rate: String = "1.000000",
    val amount_minor: String,
    val cash_account_id: String? = null,
    val bank_account_id: String? = null,
    val reference_number: String? = null,
    val notes: String? = null
)

@Serializable
data class RestApprovePaymentPayload(
    val decision: String = "approve",
    val approval_note: String? = null
)

@Serializable
data class RestPayableAllocationItemInput(
    val supplier_invoice_id: String,
    val allocated_minor: String
)

@Serializable
data class RestApplyPayableAllocationsPayload(
    val payment_id: String,
    val allocations: List<RestPayableAllocationItemInput>
)

// --- G. Stock Transfers ---

@Serializable
data class RestStockTransferLineInput(
    val item_id: String,
    val uom_id: String,
    val unit_scale: Int = 2,
    val requested_qty_scaled: String
)

@Serializable
data class RestCreateStockTransferPayload(
    val from_warehouse_id: String,
    val to_warehouse_id: String,
    val fiscal_period_id: String,
    val transfer_date: String,
    val in_transit_location_code: String? = null,
    val notes: String? = null,
    val lines: List<RestStockTransferLineInput>
)

@Serializable
data class RestDispatchTransferLineInput(
    val transfer_line_id: String,
    val dispatched_qty_scaled: String
)

@Serializable
data class RestDispatchStockTransferPayload(
    val lines: List<RestDispatchTransferLineInput>
)

@Serializable
data class RestReceiveTransferLineInput(
    val transfer_line_id: String,
    val received_qty_scaled: String,
    val discrepancy_reason: String? = null
)

@Serializable
data class RestReceiveStockTransferPayload(
    val lines: List<RestReceiveTransferLineInput>
)

// --- H. Stock Counts & Append-Only Adjustments ---

@Serializable
data class RestCreateStockCountPayload(
    val warehouse_id: String,
    val fiscal_period_id: String,
    val count_date: String,
    val notes: String? = null
)

@Serializable
data class RestStockCountLineInput(
    val item_id: String,
    val counted_qty_scaled: String,
    val reason: String? = null
)

@Serializable
data class RestRecordStockCountLinesPayload(
    val pass: String = "first", // "first" | "second" | "recount"
    val refresh_snapshot_if_recount: Boolean = false,
    val lines: List<RestStockCountLineInput>
)

@Serializable
data class RestReviewStockCountPayload(
    val decision: String, // "review" | "approve"
    val note: String? = null
)

@Serializable
data class RestStockAdjustmentLineInput(
    val item_id: String,
    val quantity_delta_scaled: String,
    val unit_cost_minor: String? = null
)

@Serializable
data class RestCreateStockAdjustmentPayload(
    val warehouse_id: String,
    val fiscal_period_id: String,
    val adjustment_date: String,
    val reason: String,
    val lines: List<RestStockAdjustmentLineInput>
)

// --- Read Summary Models for Compose UI ---

data class RestP2pSupplierSummary(
    val id: String,
    val code: String,
    val displayName: String,
    val partyKind: String,
    val supplierStatus: String,
    val taxNumber: String?,
    val remittanceIbanMasked: String?,
    val duplicateTaxReviewFlag: Boolean,
    val openPayableMinor: String,
    val currencyCode: String
)

data class RestP2pDocumentSummary(
    val id: String,
    val documentNumber: String,
    val status: String,
    val workflowStatus: String,
    val date: String,
    val counterpartyName: String,
    val amountMinor: String,
    val currencyCode: String,
    val extraBadge: String? = null
)

data class RestP2pValuationSummary(
    val totalInventoryValueMinor: String,
    val glInventoryBalanceMinor: String,
    val varianceMinor: String,
    val reconciled: Boolean,
    val itemCount: Int
)
