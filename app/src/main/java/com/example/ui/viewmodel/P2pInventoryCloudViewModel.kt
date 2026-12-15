package com.example.ui.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.example.data.cloud.AndroidExecutionMode
import com.example.data.cloud.MizanBackendClientException
import com.example.data.cloud.MizanBackendRestClient
import com.example.data.cloud.RestApplyPayableAllocationsPayload
import com.example.data.cloud.RestApproveOverridePayload
import com.example.data.cloud.RestApprovePaymentPayload
import com.example.data.cloud.RestCommandOutcome
import com.example.data.cloud.RestCreateGoodsReceiptPayload
import com.example.data.cloud.RestCreatePurchaseReturnPayload
import com.example.data.cloud.RestCreateStockAdjustmentPayload
import com.example.data.cloud.RestCreateStockCountPayload
import com.example.data.cloud.RestCreateStockTransferPayload
import com.example.data.cloud.RestCreateSupplierDebitNotePayload
import com.example.data.cloud.RestCreateSupplierInvoicePayload
import com.example.data.cloud.RestCreateSupplierPayload
import com.example.data.cloud.RestCreateSupplierPaymentPayload
import com.example.data.cloud.RestDispatchStockTransferPayload
import com.example.data.cloud.RestEntityContext
import com.example.data.cloud.RestInspectGoodsReceiptPayload
import com.example.data.cloud.RestMatchingTolerancesPayload
import com.example.data.cloud.RestP2pDocumentSummary
import com.example.data.cloud.RestP2pSupplierSummary
import com.example.data.cloud.RestP2pValuationSummary
import com.example.data.cloud.RestQuarantineDecisionPayload
import com.example.data.cloud.RestReceiveStockTransferPayload
import com.example.data.cloud.RestRecordStockCountLinesPayload
import com.example.data.cloud.RestReviewStockCountPayload
import com.example.data.cloud.RestSubledgerReconciliationReport
import com.example.data.cloud.RestSupplierBankChangeDecisionPayload
import com.example.data.cloud.RestSupplierBankChangeRequestPayload
import com.example.data.cloud.RestTransitionPurchaseReturnPayload
import com.example.data.local.entity.CompanyEntity
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.util.UUID

/**
 * Isolated Batch 2 V1.0 P2P & Inventory Cloud-Linked ViewModel (ADR-023 / CON-11 / TD-06).
 *
 * Guarantees:
 * - Room v8 remains strictly frozen (zero local P2P tables or financial outbox).
 * - Strict mode isolation: STANDALONE_LOCAL & CLOUD_LINKED_LOCAL_DRAFT cannot call or auto-post to PostgreSQL.
 * - Zero local accounting or costing calculations (all amounts, statuses, tolerances & valuation come from server).
 * - Full in-memory wipe on accounting entity switch or sign-out.
 */
data class P2pInventoryCloudUiState(
    val isLoading: Boolean = false,
    val activeEntityId: String? = null,
    val entityContext: RestEntityContext? = null,
    val suppliers: List<RestP2pSupplierSummary> = emptyList(),
    val goodsReceipts: List<RestP2pDocumentSummary> = emptyList(),
    val supplierInvoices: List<RestP2pDocumentSummary> = emptyList(),
    val purchaseReturns: List<RestP2pDocumentSummary> = emptyList(),
    val payments: List<RestP2pDocumentSummary> = emptyList(),
    val transfers: List<RestP2pDocumentSummary> = emptyList(),
    val counts: List<RestP2pDocumentSummary> = emptyList(),
    val openPayablesMinor: String = "0",
    val valuation: RestP2pValuationSummary? = null,
    val reconciliation: RestSubledgerReconciliationReport? = null,
    val lastOutcome: RestCommandOutcome? = null,
    val errorCode: String? = null,
    val errorMessage: String? = null
) {
    fun hasPermission(permissionKey: String): Boolean {
        val ctx = entityContext ?: return false
        return ctx.actorPermissions.contains(permissionKey)
    }
}

class P2pInventoryCloudViewModel(
    private val restClient: MizanBackendRestClient
) : ViewModel() {

    private val _uiState = MutableStateFlow(P2pInventoryCloudUiState())
    val uiState: StateFlow<P2pInventoryCloudUiState> = _uiState.asStateFlow()

    fun clearOnEntitySwitchOrSignOut() {
        _uiState.value = P2pInventoryCloudUiState()
    }

    suspend fun loadWorkspace(
        company: CompanyEntity,
        accountingEntityId: String
    ): Result<RestEntityContext> {
        val mode = MizanBackendRestClient.resolveExecutionModeForCompany(company, isExplicitOnlineAction = true)
        if (mode != AndroidExecutionMode.CLOUD_LINKED_ONLINE_CENTRAL) {
            val ex = MizanBackendClientException(
                code = MizanBackendRestClient.ERR_STANDALONE_ISOLATED,
                httpStatus = 409,
                message = "Standalone local company is strictly isolated from Cloud PostgreSQL P2P & Inventory."
            )
            _uiState.update { it.copy(isLoading = false, errorCode = ex.code, errorMessage = ex.message) }
            return Result.failure(ex)
        }

        if (_uiState.value.activeEntityId != null && _uiState.value.activeEntityId != accountingEntityId) {
            clearOnEntitySwitchOrSignOut()
        }
        _uiState.update {
            it.copy(
                isLoading = true,
                activeEntityId = accountingEntityId,
                errorCode = null,
                errorMessage = null
            )
        }

        return runCatching {
            val ctx = restClient.getEntityContext(accountingEntityId)
            val baseCurr = ctx.baseCurrency?.code.orEmpty()
            val suppliersRaw = restClient.listSuppliers(accountingEntityId)
            val grRaw = restClient.listGoodsReceipts(accountingEntityId)
            val sinvRaw = restClient.listSupplierInvoices(accountingEntityId)
            val pretRaw = restClient.listPurchaseReturns(accountingEntityId)
            val payRaw = restClient.listSupplierPayments(accountingEntityId)
            val apAgingRaw = restClient.getPayablesAging(accountingEntityId)
            val trRaw = restClient.listStockTransfers(accountingEntityId)
            val cntRaw = restClient.listStockCounts(accountingEntityId)
            val valRaw = restClient.getInventoryValuation(accountingEntityId)
            val recon = restClient.getSubledgerReconciliation(accountingEntityId, strict = false)

            _uiState.update {
                it.copy(
                    isLoading = false,
                    activeEntityId = accountingEntityId,
                    entityContext = ctx,
                    suppliers = parseSuppliers(suppliersRaw, baseCurr),
                    goodsReceipts = parseDocs(grRaw, "receipt_date", "supplier_name", "total_accepted_base_minor", baseCurr),
                    supplierInvoices = parseDocs(sinvRaw, "issue_date", "supplier_name", "total_minor", baseCurr, extraKey = "match_status"),
                    purchaseReturns = parseDocs(pretRaw, "return_date", "supplier_name", "total_minor", baseCurr, extraKey = "goods_condition"),
                    payments = parseDocs(payRaw, "payment_date", "supplier_name", "amount_minor", baseCurr, extraKey = "payment_method"),
                    transfers = parseDocs(trRaw, "transfer_date", "to_warehouse_name", "total_value_minor", baseCurr, extraKey = "from_warehouse_code"),
                    counts = parseDocs(cntRaw, "count_date", "warehouse_name", "total_variance_minor", baseCurr),
                    openPayablesMinor = apAgingRaw.str("total_open_payable_minor") ?: "0",
                    valuation = parseValuation(valRaw),
                    reconciliation = recon,
                    errorCode = null,
                    errorMessage = null
                )
            }
            ctx
        }.onFailure { err ->
            val apiErr = err as? MizanBackendClientException
            _uiState.update {
                it.copy(
                    isLoading = false,
                    errorCode = apiErr?.code ?: "P2P_WORKSPACE_LOAD_FAILED",
                    errorMessage = apiErr?.message ?: (err.message ?: "Failed to load P2P & Inventory workspace.")
                )
            }
        }
    }

    fun launchRefresh(company: CompanyEntity, accountingEntityId: String) {
        viewModelScope.launch {
            loadWorkspace(company, accountingEntityId)
        }
    }

    // --- Online-Only Mutating Commands (strict mode & idempotency guard) ---

    suspend fun createSupplierOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        payload: RestCreateSupplierPayload,
        isExplicitOnlineAction: Boolean = true,
        idempotencyKey: String = "and-sup-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company, isExplicitOnlineAction) { mode ->
        restClient.createSupplier(accountingEntityId, mode, idempotencyKey, payload)
    }

    suspend fun requestSupplierBankChangeOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        supplierId: String,
        payload: RestSupplierBankChangeRequestPayload,
        idempotencyKey: String = "and-sup-bank-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company) { mode ->
        restClient.requestSupplierBankChange(accountingEntityId, supplierId, mode, idempotencyKey, payload)
    }

    suspend fun approveSupplierBankChangeOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        supplierId: String,
        payload: RestSupplierBankChangeDecisionPayload,
        idempotencyKey: String = "and-sup-bank-app-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company) { mode ->
        restClient.approveSupplierBankChange(accountingEntityId, supplierId, mode, idempotencyKey, payload)
    }

    suspend fun upsertMatchingTolerancesOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        payload: RestMatchingTolerancesPayload,
        idempotencyKey: String = "and-tol-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company) { mode ->
        restClient.upsertMatchingTolerances(accountingEntityId, mode, idempotencyKey, payload)
    }

    suspend fun createGoodsReceiptOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        payload: RestCreateGoodsReceiptPayload,
        idempotencyKey: String = "and-gr-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company) { mode ->
        restClient.createGoodsReceipt(accountingEntityId, mode, idempotencyKey, payload)
    }

    suspend fun inspectGoodsReceiptOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        grId: String,
        payload: RestInspectGoodsReceiptPayload,
        idempotencyKey: String = "and-gr-insp-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company) { mode ->
        restClient.inspectGoodsReceipt(accountingEntityId, grId, mode, idempotencyKey, payload)
    }

    suspend fun decideQuarantineOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        grId: String,
        payload: RestQuarantineDecisionPayload,
        idempotencyKey: String = "and-gr-quar-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company) { mode ->
        restClient.decideGoodsReceiptQuarantine(accountingEntityId, grId, mode, idempotencyKey, payload)
    }

    suspend fun postGoodsReceiptOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        grId: String,
        isExplicitOnlineAction: Boolean = true,
        idempotencyKey: String = "and-gr-post-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company, isExplicitOnlineAction) { mode ->
        restClient.postGoodsReceipt(accountingEntityId, grId, mode, idempotencyKey)
    }

    suspend fun createSupplierInvoiceOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        payload: RestCreateSupplierInvoicePayload,
        idempotencyKey: String = "and-sinv-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company) { mode ->
        restClient.createSupplierInvoice(accountingEntityId, mode, idempotencyKey, payload)
    }

    suspend fun matchSupplierInvoiceOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        invoiceId: String,
        idempotencyKey: String = "and-sinv-match-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company) { mode ->
        restClient.matchSupplierInvoice(accountingEntityId, invoiceId, mode, idempotencyKey)
    }

    suspend fun approveSupplierInvoiceOverrideOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        invoiceId: String,
        payload: RestApproveOverridePayload,
        idempotencyKey: String = "and-sinv-ovr-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company) { mode ->
        restClient.approveSupplierInvoiceOverride(accountingEntityId, invoiceId, mode, idempotencyKey, payload)
    }

    suspend fun postSupplierInvoiceOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        invoiceId: String,
        isExplicitOnlineAction: Boolean = true,
        idempotencyKey: String = "and-sinv-post-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company, isExplicitOnlineAction) { mode ->
        restClient.postSupplierInvoice(accountingEntityId, invoiceId, mode, idempotencyKey)
    }

    suspend fun createPurchaseReturnOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        payload: RestCreatePurchaseReturnPayload,
        idempotencyKey: String = "and-pret-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company) { mode ->
        restClient.createPurchaseReturn(accountingEntityId, mode, idempotencyKey, payload)
    }

    suspend fun transitionPurchaseReturnOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        returnId: String,
        payload: RestTransitionPurchaseReturnPayload,
        idempotencyKey: String = "and-pret-tr-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company) { mode ->
        restClient.transitionPurchaseReturn(accountingEntityId, returnId, mode, idempotencyKey, payload)
    }

    suspend fun postPurchaseReturnOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        returnId: String,
        idempotencyKey: String = "and-pret-post-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company) { mode ->
        restClient.postPurchaseReturn(accountingEntityId, returnId, mode, idempotencyKey)
    }

    suspend fun createSupplierDebitNoteOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        payload: RestCreateSupplierDebitNotePayload,
        idempotencyKey: String = "and-sdn-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company) { mode ->
        restClient.createSupplierDebitNote(accountingEntityId, mode, idempotencyKey, payload)
    }

    suspend fun createSupplierPaymentOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        payload: RestCreateSupplierPaymentPayload,
        idempotencyKey: String = "and-spay-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company) { mode ->
        restClient.createSupplierPayment(accountingEntityId, mode, idempotencyKey, payload)
    }

    suspend fun approveSupplierPaymentOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        paymentId: String,
        payload: RestApprovePaymentPayload,
        idempotencyKey: String = "and-spay-app-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company) { mode ->
        restClient.approveSupplierPayment(accountingEntityId, paymentId, mode, idempotencyKey, payload)
    }

    suspend fun postSupplierPaymentOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        paymentId: String,
        idempotencyKey: String = "and-spay-post-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company) { mode ->
        restClient.postSupplierPayment(accountingEntityId, paymentId, mode, idempotencyKey)
    }

    suspend fun applyPayableAllocationsOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        payload: RestApplyPayableAllocationsPayload,
        idempotencyKey: String = "and-palloc-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company) { mode ->
        restClient.applyPayableAllocations(accountingEntityId, mode, idempotencyKey, payload)
    }

    suspend fun createStockTransferOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        payload: RestCreateStockTransferPayload,
        idempotencyKey: String = "and-tr-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company) { mode ->
        restClient.createStockTransfer(accountingEntityId, mode, idempotencyKey, payload)
    }

    suspend fun approveStockTransferOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        transferId: String,
        idempotencyKey: String = "and-tr-app-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company) { mode ->
        restClient.approveStockTransfer(accountingEntityId, transferId, mode, idempotencyKey)
    }

    suspend fun dispatchStockTransferOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        transferId: String,
        payload: RestDispatchStockTransferPayload,
        idempotencyKey: String = "and-tr-disp-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company) { mode ->
        restClient.dispatchStockTransfer(accountingEntityId, transferId, mode, idempotencyKey, payload)
    }

    suspend fun receiveStockTransferOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        transferId: String,
        payload: RestReceiveStockTransferPayload,
        idempotencyKey: String = "and-tr-recv-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company) { mode ->
        restClient.receiveStockTransfer(accountingEntityId, transferId, mode, idempotencyKey, payload)
    }

    suspend fun createStockCountOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        payload: RestCreateStockCountPayload,
        idempotencyKey: String = "and-cnt-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company) { mode ->
        restClient.createStockCount(accountingEntityId, mode, idempotencyKey, payload)
    }

    suspend fun recordStockCountLinesOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        countId: String,
        payload: RestRecordStockCountLinesPayload,
        idempotencyKey: String = "and-cnt-lines-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company) { mode ->
        restClient.recordStockCountLines(accountingEntityId, countId, mode, idempotencyKey, payload)
    }

    suspend fun reviewOrApproveStockCountOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        countId: String,
        payload: RestReviewStockCountPayload,
        idempotencyKey: String = "and-cnt-rev-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company) { mode ->
        restClient.reviewOrApproveStockCount(accountingEntityId, countId, mode, idempotencyKey, payload)
    }

    suspend fun postStockCountOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        countId: String,
        reason: String,
        idempotencyKey: String = "and-cnt-post-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company) { mode ->
        restClient.postStockCount(accountingEntityId, countId, mode, idempotencyKey, reason)
    }

    suspend fun createStockAdjustmentOnline(
        company: CompanyEntity,
        accountingEntityId: String,
        payload: RestCreateStockAdjustmentPayload,
        idempotencyKey: String = "and-adj-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> = executeOnline(company) { mode ->
        restClient.createStockAdjustment(accountingEntityId, mode, idempotencyKey, payload)
    }

    private suspend fun executeOnline(
        company: CompanyEntity,
        isExplicitOnlineAction: Boolean = true,
        block: suspend (AndroidExecutionMode) -> RestCommandOutcome
    ): Result<RestCommandOutcome> {
        val mode = MizanBackendRestClient.resolveExecutionModeForCompany(company, isExplicitOnlineAction)
        _uiState.update { it.copy(isLoading = true, errorCode = null, errorMessage = null) }
        return runCatching {
            val outcome = block(mode)
            _uiState.update {
                it.copy(
                    isLoading = false,
                    lastOutcome = outcome,
                    errorCode = null,
                    errorMessage = null
                )
            }
            outcome
        }.onFailure { err ->
            val apiErr = err as? MizanBackendClientException
            _uiState.update {
                it.copy(
                    isLoading = false,
                    errorCode = apiErr?.code ?: "P2P_COMMAND_FAILED",
                    errorMessage = apiErr?.message ?: (err.message ?: "P2P cloud command failed.")
                )
            }
        }
    }

    private fun JsonObject.str(key: String): String? =
        this[key]?.takeIf { it !is JsonNull }?.jsonPrimitive?.content

    private fun parseSuppliers(arr: JsonArray, fallbackCurrency: String): List<RestP2pSupplierSummary> =
        arr.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            RestP2pSupplierSummary(
                id = obj.str("id").orEmpty(),
                code = obj.str("code").orEmpty(),
                displayName = obj.str("display_name").orEmpty(),
                partyKind = obj.str("party_kind") ?: "supplier",
                supplierStatus = obj.str("supplier_status") ?: "active",
                taxNumber = obj.str("tax_number"),
                remittanceIbanMasked = obj.str("remittance_iban_masked"),
                duplicateTaxReviewFlag = obj["duplicate_tax_review_flag"]?.jsonPrimitive?.booleanOrNull ?: false,
                openPayableMinor = obj.str("open_payable_minor") ?: "0",
                currencyCode = obj.str("currency_code") ?: fallbackCurrency
            )
        }

    private fun parseDocs(
        arr: JsonArray,
        dateKey: String,
        counterpartyKey: String,
        amountKey: String,
        fallbackCurrency: String,
        extraKey: String? = null
    ): List<RestP2pDocumentSummary> =
        arr.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            RestP2pDocumentSummary(
                id = obj.str("id").orEmpty(),
                documentNumber = obj.str("document_number").orEmpty(),
                status = obj.str("status") ?: "draft",
                workflowStatus = obj.str("workflow_status") ?: obj.str("status") ?: "draft",
                date = obj.str(dateKey).orEmpty(),
                counterpartyName = obj.str(counterpartyKey).orEmpty(),
                amountMinor = obj.str(amountKey) ?: "0",
                currencyCode = obj.str("currency_code") ?: fallbackCurrency,
                extraBadge = extraKey?.let { obj.str(it) }
            )
        }

    private fun parseValuation(obj: JsonObject): RestP2pValuationSummary? {
        if (obj.isEmpty()) return null
        val itemsCount = obj["items"]?.takeIf { it !is JsonNull }?.jsonArray?.size ?: 0
        return RestP2pValuationSummary(
            totalInventoryValueMinor = obj.str("total_inventory_value_minor") ?: "0",
            glInventoryBalanceMinor = obj.str("gl_inventory_balance_minor") ?: "0",
            varianceMinor = obj.str("variance_minor") ?: "0",
            reconciled = obj["reconciled"]?.jsonPrimitive?.booleanOrNull ?: false,
            itemCount = itemsCount
        )
    }

    class Factory(
        private val restClient: MizanBackendRestClient
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            require(modelClass.isAssignableFrom(P2pInventoryCloudViewModel::class.java))
            return P2pInventoryCloudViewModel(restClient) as T
        }
    }
}
