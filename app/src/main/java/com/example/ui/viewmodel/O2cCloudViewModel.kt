package com.example.ui.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.example.data.cloud.AndroidExecutionMode
import com.example.data.cloud.MizanBackendClientException
import com.example.data.cloud.MizanBackendRestClient
import com.example.data.cloud.RestApplyAllocationsPayload
import com.example.data.cloud.RestCommandOutcome
import com.example.data.cloud.RestCreateCashReceiptPayload
import com.example.data.cloud.RestCreateCustomerPayload
import com.example.data.cloud.RestCreateItemPayload
import com.example.data.cloud.RestCreateSalesInvoicePayload
import com.example.data.cloud.RestCreateSalesReturnPayload
import com.example.data.cloud.RestCreateWarehousePayload
import com.example.data.cloud.RestEntityContext
import com.example.data.cloud.RestFiscalPeriodInfo
import com.example.data.cloud.RestSubledgerReconciliationReport
import com.example.data.local.entity.CompanyEntity
import com.example.data.prefs.ActiveCloudEntityState
import com.example.data.prefs.AppLaunchMode
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import java.util.UUID

/**
 * Isolated P1 V1.0 O2C Cloud-Linked ViewModel (ADR-023 / CON-11 / TD-06).
 *
 * Keeps MizanErpViewModel and MainActivity lean while exposing real cloud-linked O2C operations
 * strictly via MizanBackendRestClient -> Node.js/Hono -> PostgreSQL.
 *
 * Guarantees:
 * - Zero hardcoded "USD" currency or country defaults (reads authoritative baseCurrency from /context).
 * - Strict mode isolation: STANDALONE_LOCAL & CLOUD_LINKED_LOCAL_DRAFT cannot auto-post to cloud.
 * - Full in-memory cache wipe on entity switch or sign-out.
 */
data class O2cCloudCustomerSummary(
    val id: String,
    val code: String?,
    val displayName: String,
    val partyRole: String,
    val taxNumber: String?,
    val phone: String?,
    val email: String?,
    val creditLimitMinor: String,
    val paymentTermsDays: Int,
    val isActive: Boolean
)

data class O2cCloudItemSummary(
    val id: String,
    val sku: String,
    val name: String,
    val itemType: String,
    val uomId: String,
    val uomCode: String,
    val unitScale: Int?,
    val valuationMethod: String,
    val defaultUnitPriceMinor: String,
    val isActive: Boolean
)

data class O2cCloudWarehouseSummary(
    val id: String,
    val code: String,
    val name: String,
    val status: String,
    val allowNegativeStock: Boolean
)

data class O2cCloudSalesInvoiceSummary(
    val id: String,
    val documentNumber: String,
    val status: String,
    val isValidated: Boolean,
    val partyId: String,
    val customerName: String?,
    val fiscalPeriodId: String,
    val issueDate: String,
    val dueDate: String,
    val currencyCode: String,
    val subtotalMinor: String,
    val taxTotalMinor: String,
    val grandTotalMinor: String,
    val outstandingMinor: String,
    val lineCount: Int
)

data class O2cCloudUiState(
    val isLoading: Boolean = false,
    val isSubmitting: Boolean = false,
    val activeEntityId: String? = null,
    val entityContext: RestEntityContext? = null,
    val customers: List<O2cCloudCustomerSummary> = emptyList(),
    val items: List<O2cCloudItemSummary> = emptyList(),
    val warehouses: List<O2cCloudWarehouseSummary> = emptyList(),
    val salesInvoices: List<O2cCloudSalesInvoiceSummary> = emptyList(),
    val openFiscalPeriods: List<RestFiscalPeriodInfo> = emptyList(),
    val customersCount: Int = 0,
    val itemsCount: Int = 0,
    val warehousesCount: Int = 0,
    val salesInvoicesCount: Int = 0,
    val salesReturnsCount: Int = 0,
    val cashReceiptsCount: Int = 0,
    val allocationsCount: Int = 0,
    val reconciliation: RestSubledgerReconciliationReport? = null,
    val lastOutcome: RestCommandOutcome? = null,
    val errorCode: String? = null,
    val errorMessage: String? = null
) {
    fun hasPermission(permission: String): Boolean =
        entityContext?.actorPermissions?.contains(permission) == true
}

class O2cCloudViewModel(
    private val restClient: MizanBackendRestClient
) : ViewModel() {

    private val _uiState = MutableStateFlow(O2cCloudUiState())
    val uiState: StateFlow<O2cCloudUiState> = _uiState.asStateFlow()

    private var inFlightJob: Job? = null
    private var currentGeneration: Long = 0L
    private var currentUid: String? = null
    private var currentAccountingEntityId: String? = null

    /**
     * Immediately wipes all cached tenant data when switching accounting entity, switching UID, or signing out.
     */
    fun clearOnEntitySwitchOrSignOut() {
        inFlightJob?.cancel()
        inFlightJob = null
        currentGeneration++
        currentUid = null
        currentAccountingEntityId = null
        _uiState.value = O2cCloudUiState()
    }

    suspend fun loadEntityContextAndSummary(
        company: CompanyEntity?,
        accountingEntityId: String,
        uid: String,
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null
    ): Result<RestEntityContext> {
        if (uid.isBlank()) {
            clearOnEntitySwitchOrSignOut()
            val ex = MizanBackendClientException("UNAUTHENTICATED_UID", 401, "Firebase UID is required. Fail-closed.")
            _uiState.update { it.copy(isLoading = false, errorCode = ex.code, errorMessage = ex.message) }
            return Result.failure(ex)
        }
        val effectiveEntityId = accountingEntityId.trim().ifBlank {
            if (launchMode == AppLaunchMode.CLOUD) activeCloudEntity?.accountingEntityId?.trim().orEmpty() else ""
        }
        if (effectiveEntityId.isBlank()) {
            val ex = MizanBackendClientException(
                code = "CLOUD_ENTITY_CONTEXT_REQUIRED",
                httpStatus = 409,
                message = "Valid accountingEntityId is required to load Cloud O2C context."
            )
            _uiState.update { it.copy(isLoading = false, errorCode = ex.code, errorMessage = ex.message) }
            return Result.failure(ex)
        }
        val mode = runCatching {
            MizanBackendRestClient.resolveCloudMode(company, launchMode, activeCloudEntity, isExplicitOnlineAction = true)
        }.getOrElse { err ->
            val apiErr = err as? MizanBackendClientException
            _uiState.update {
                it.copy(
                    isLoading = false,
                    errorCode = apiErr?.code ?: "CLOUD_ENTITY_CONTEXT_REQUIRED",
                    errorMessage = apiErr?.message ?: err.message
                )
            }
            return Result.failure(err)
        }
        if (mode != AndroidExecutionMode.CLOUD_LINKED_ONLINE_CENTRAL) {
            val ex = MizanBackendClientException(
                code = MizanBackendRestClient.ERR_STANDALONE_ISOLATED,
                httpStatus = 409,
                message = "Standalone local company cannot load cloud PostgreSQL O2C context."
            )
            _uiState.update { it.copy(isLoading = false, errorCode = ex.code, errorMessage = ex.message) }
            return Result.failure(ex)
        }

        val targetEntityId = effectiveEntityId
        if ((_uiState.value.activeEntityId != null && _uiState.value.activeEntityId != targetEntityId) ||
            (currentUid != null && currentUid != uid)
        ) {
            clearOnEntitySwitchOrSignOut()
        }

        inFlightJob?.cancel()
        val generation = ++currentGeneration
        currentUid = uid
        currentAccountingEntityId = targetEntityId

        _uiState.update { it.copy(isLoading = true, activeEntityId = targetEntityId, errorCode = null, errorMessage = null) }

        return runCatching {
            val ctx = restClient.getEntityContext(targetEntityId)
            if (currentGeneration != generation || currentUid != uid || currentAccountingEntityId != targetEntityId) {
                throw CancellationException("Stale O2C response ignored after session or entity switch.")
            }
            val customers = restClient.listCustomers(targetEntityId)
            val items = restClient.listItems(targetEntityId)
            val warehouses = restClient.listWarehouses(targetEntityId)
            val invoices = restClient.listSalesInvoices(targetEntityId)
            val returns = restClient.listSalesReturns(targetEntityId)
            val receipts = restClient.listCashReceipts(targetEntityId)
            val allocs = restClient.listAllocations(targetEntityId)
            val recon = restClient.getSubledgerReconciliation(targetEntityId, strict = false)

            // Race condition barrier: verify generation, UID, and entity match exactly
            if (currentGeneration != generation || currentUid != uid || currentAccountingEntityId != targetEntityId) {
                throw CancellationException("Stale O2C response ignored after session or entity switch.")
            }

            val parsedCustomers = parseCustomers(customers)
            val parsedItems = parseItems(items)
            val parsedWarehouses = parseWarehouses(warehouses)
            val parsedInvoices = parseSalesInvoices(invoices)
            val openPeriods = ctx.fiscalPeriods.filter { it.status == "open" }

            _uiState.update {
                it.copy(
                    isLoading = false,
                    isSubmitting = false,
                    activeEntityId = targetEntityId,
                    entityContext = ctx,
                    customers = parsedCustomers,
                    items = parsedItems,
                    warehouses = parsedWarehouses,
                    salesInvoices = parsedInvoices,
                    openFiscalPeriods = openPeriods,
                    customersCount = parsedCustomers.size,
                    itemsCount = parsedItems.size,
                    warehousesCount = parsedWarehouses.size,
                    salesInvoicesCount = parsedInvoices.size,
                    salesReturnsCount = returns.size,
                    cashReceiptsCount = receipts.size,
                    allocationsCount = allocs.size,
                    reconciliation = recon,
                    errorCode = null,
                    errorMessage = null
                )
            }
            ctx
        }.onFailure { err ->
            if (err is CancellationException) throw err
            if (currentGeneration != generation || currentUid != uid || currentAccountingEntityId != targetEntityId) {
                return@onFailure
            }
            val apiErr = err as? MizanBackendClientException
            _uiState.update {
                it.copy(
                    isLoading = false,
                    errorCode = apiErr?.code ?: "O2C_CONTEXT_LOAD_FAILED",
                    errorMessage = apiErr?.message ?: (err.message ?: "Failed to load O2C context.")
                )
            }
        }
    }

    suspend fun createCustomerOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        payload: RestCreateCustomerPayload,
        idempotencyKey: String = "and-cust-${UUID.randomUUID()}",
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null
    ): Result<RestCommandOutcome> = executeOnline(
        company = company,
        launchMode = launchMode,
        activeCloudEntity = activeCloudEntity,
        afterSuccessEntityId = accountingEntityId,
        refreshCustomers = true
    ) { mode ->
        restClient.createCustomer(accountingEntityId, mode, idempotencyKey, payload)
    }

    suspend fun createItemOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        payload: RestCreateItemPayload,
        idempotencyKey: String = "and-item-${UUID.randomUUID()}",
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null
    ): Result<RestCommandOutcome> = executeOnline(company, launchMode = launchMode, activeCloudEntity = activeCloudEntity) { mode ->
        restClient.createItem(accountingEntityId, mode, idempotencyKey, payload)
    }

    suspend fun createWarehouseOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        payload: RestCreateWarehousePayload,
        idempotencyKey: String = "and-wh-${UUID.randomUUID()}",
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null
    ): Result<RestCommandOutcome> = executeOnline(
        company = company,
        launchMode = launchMode,
        activeCloudEntity = activeCloudEntity,
        afterSuccessEntityId = accountingEntityId,
        refreshWarehouses = true
    ) { mode ->
        restClient.createWarehouse(accountingEntityId, mode, idempotencyKey, payload)
    }

    suspend fun createSalesInvoiceDraftOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        payload: RestCreateSalesInvoicePayload,
        idempotencyKey: String = "and-sinv-${UUID.randomUUID()}",
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null
    ): Result<RestCommandOutcome> = executeOnline(
        company = company,
        launchMode = launchMode,
        activeCloudEntity = activeCloudEntity,
        afterSuccessEntityId = accountingEntityId,
        refreshSalesInvoices = true
    ) { mode ->
        restClient.createSalesInvoiceDraft(accountingEntityId, mode, idempotencyKey, payload)
    }

    suspend fun postSalesInvoiceOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        invoiceId: String,
        isExplicitOnlineAction: Boolean = true,
        idempotencyKey: String = "and-sinv-post-${UUID.randomUUID()}",
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null
    ): Result<RestCommandOutcome> = executeOnline(
        company = company,
        isExplicitOnlineAction = isExplicitOnlineAction,
        launchMode = launchMode,
        activeCloudEntity = activeCloudEntity,
        afterSuccessEntityId = accountingEntityId,
        refreshSalesInvoices = true,
        refreshReconciliation = true
    ) { mode ->
        restClient.postSalesInvoice(accountingEntityId, invoiceId, mode, idempotencyKey)
    }

    suspend fun createSalesReturnDraftOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        payload: RestCreateSalesReturnPayload,
        idempotencyKey: String = "and-sret-${UUID.randomUUID()}",
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null
    ): Result<RestCommandOutcome> = executeOnline(company, launchMode = launchMode, activeCloudEntity = activeCloudEntity) { mode ->
        restClient.createSalesReturnDraft(accountingEntityId, mode, idempotencyKey, payload)
    }

    suspend fun postSalesReturnOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        returnId: String,
        idempotencyKey: String = "and-sret-post-${UUID.randomUUID()}",
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null
    ): Result<RestCommandOutcome> = executeOnline(company, launchMode = launchMode, activeCloudEntity = activeCloudEntity) { mode ->
        restClient.postSalesReturn(accountingEntityId, returnId, mode, idempotencyKey)
    }

    suspend fun createCashReceiptDraftOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        payload: RestCreateCashReceiptPayload,
        idempotencyKey: String = "and-cr-${UUID.randomUUID()}",
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null
    ): Result<RestCommandOutcome> = executeOnline(company, launchMode = launchMode, activeCloudEntity = activeCloudEntity) { mode ->
        restClient.createCashReceiptDraft(accountingEntityId, mode, idempotencyKey, payload)
    }

    suspend fun postCashReceiptOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        draftId: String,
        idempotencyKey: String = "and-cr-post-${UUID.randomUUID()}",
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null
    ): Result<RestCommandOutcome> = executeOnline(company, launchMode = launchMode, activeCloudEntity = activeCloudEntity) { mode ->
        restClient.postCashReceipt(accountingEntityId, draftId, mode, idempotencyKey)
    }

    suspend fun applyAllocationsOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        payload: RestApplyAllocationsPayload,
        idempotencyKey: String = "and-alloc-${UUID.randomUUID()}",
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null
    ): Result<RestCommandOutcome> = executeOnline(company, launchMode = launchMode, activeCloudEntity = activeCloudEntity) { mode ->
        restClient.applyAllocations(accountingEntityId, mode, idempotencyKey, payload)
    }

    fun launchRefresh(
        company: CompanyEntity?,
        accountingEntityId: String,
        uid: String,
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null
    ) {
        if (uid.isBlank()) {
            clearOnEntitySwitchOrSignOut()
            _uiState.update { it.copy(isLoading = false, errorCode = "UNAUTHENTICATED_UID", errorMessage = "Firebase UID is required. Fail-closed.") }
            return
        }
        inFlightJob?.cancel()
        inFlightJob = viewModelScope.launch {
            loadEntityContextAndSummary(company, accountingEntityId, uid, launchMode, activeCloudEntity)
        }
    }

    private suspend fun executeOnline(
        company: CompanyEntity?,
        isExplicitOnlineAction: Boolean = true,
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null,
        afterSuccessEntityId: String? = null,
        refreshCustomers: Boolean = false,
        refreshWarehouses: Boolean = false,
        refreshSalesInvoices: Boolean = false,
        refreshReconciliation: Boolean = false,
        block: suspend (AndroidExecutionMode) -> RestCommandOutcome
    ): Result<RestCommandOutcome> {
        val guardGeneration = currentGeneration
        val guardUid = currentUid
        val targetEntityId = afterSuccessEntityId?.trim().orEmpty()
        _uiState.update { it.copy(isLoading = true, isSubmitting = true, errorCode = null, errorMessage = null) }
        return runCatching {
            val mode = MizanBackendRestClient.resolveCloudMode(
                company = company,
                launchMode = launchMode,
                activeCloudEntity = activeCloudEntity,
                isExplicitOnlineAction = isExplicitOnlineAction
            )
            val outcome = block(mode)
            if (targetEntityId.isNotBlank() &&
                guardUid != null &&
                currentGeneration == guardGeneration &&
                currentUid == guardUid &&
                currentAccountingEntityId == targetEntityId
            ) {
                refreshSelectedListsSilently(
                    targetEntityId = targetEntityId,
                    guardGeneration = guardGeneration,
                    guardUid = guardUid,
                    refreshCustomers = refreshCustomers,
                    refreshWarehouses = refreshWarehouses,
                    refreshSalesInvoices = refreshSalesInvoices,
                    refreshReconciliation = refreshReconciliation
                )
            }
            if (guardUid == null || currentGeneration == guardGeneration) {
                _uiState.update {
                    it.copy(
                        isLoading = false,
                        isSubmitting = false,
                        lastOutcome = outcome,
                        errorCode = null,
                        errorMessage = null
                    )
                }
            }
            outcome
        }.onFailure { err ->
            if (err is CancellationException) throw err
            if (guardUid != null && currentGeneration != guardGeneration) {
                return@onFailure
            }
            val apiErr = err as? MizanBackendClientException
            _uiState.update {
                it.copy(
                    isLoading = false,
                    isSubmitting = false,
                    errorCode = apiErr?.code ?: "O2C_COMMAND_FAILED",
                    errorMessage = apiErr?.message ?: (err.message ?: "O2C cloud command failed.")
                )
            }
        }
    }

    private suspend fun refreshSelectedListsSilently(
        targetEntityId: String,
        guardGeneration: Long,
        guardUid: String,
        refreshCustomers: Boolean,
        refreshWarehouses: Boolean,
        refreshSalesInvoices: Boolean,
        refreshReconciliation: Boolean
    ) {
        if (!refreshCustomers && !refreshWarehouses && !refreshSalesInvoices && !refreshReconciliation) return
        try {
            val updatedCustomers = if (refreshCustomers) parseCustomers(restClient.listCustomers(targetEntityId)) else null
            val updatedWarehouses = if (refreshWarehouses) parseWarehouses(restClient.listWarehouses(targetEntityId)) else null
            val updatedInvoices = if (refreshSalesInvoices) parseSalesInvoices(restClient.listSalesInvoices(targetEntityId)) else null
            val updatedRecon = if (refreshReconciliation) {
                restClient.getSubledgerReconciliation(targetEntityId, strict = false)
            } else null

            if (currentGeneration != guardGeneration || currentUid != guardUid || currentAccountingEntityId != targetEntityId) {
                return
            }
            _uiState.update { cur ->
                cur.copy(
                    customers = updatedCustomers ?: cur.customers,
                    customersCount = updatedCustomers?.size ?: cur.customersCount,
                    warehouses = updatedWarehouses ?: cur.warehouses,
                    warehousesCount = updatedWarehouses?.size ?: cur.warehousesCount,
                    salesInvoices = updatedInvoices ?: cur.salesInvoices,
                    salesInvoicesCount = updatedInvoices?.size ?: cur.salesInvoicesCount,
                    reconciliation = updatedRecon ?: cur.reconciliation
                )
            }
        } catch (ce: CancellationException) {
            throw ce
        } catch (_: Throwable) {
            // Preserve successful mutation outcome; user can manually refresh if follow-up GET transiently fails.
        }
    }

    private fun parseCustomers(array: JsonArray): List<O2cCloudCustomerSummary> =
        array.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val id = obj.optString("id")
            if (id.isBlank()) return@mapNotNull null
            O2cCloudCustomerSummary(
                id = id,
                code = obj.optStringOrNull("code"),
                displayName = obj.optString("display_name").ifBlank { id.take(8) },
                partyRole = obj.optString("party_role").ifBlank { "customer" },
                taxNumber = obj.optStringOrNull("tax_number"),
                phone = obj.optStringOrNull("phone"),
                email = obj.optStringOrNull("email"),
                creditLimitMinor = obj.optString("credit_limit_minor").ifBlank { "0" },
                paymentTermsDays = obj.optIntOrNull("payment_terms_days") ?: 0,
                isActive = obj.optBool("is_active") ?: true
            )
        }

    private fun parseItems(array: JsonArray): List<O2cCloudItemSummary> =
        array.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val id = obj.optString("id")
            if (id.isBlank()) return@mapNotNull null
            O2cCloudItemSummary(
                id = id,
                sku = obj.optString("sku"),
                name = obj.optString("name").ifBlank { id.take(8) },
                itemType = obj.optString("item_type").ifBlank { "stock" },
                uomId = obj.optString("uom_id"),
                uomCode = obj.optString("uom_code"),
                unitScale = obj.optIntOrNull("unit_scale"),
                valuationMethod = obj.optString("valuation_method"),
                defaultUnitPriceMinor = obj.optString("default_unit_price_minor").ifBlank { "0" },
                isActive = obj.optBool("is_active") ?: true
            )
        }

    private fun parseWarehouses(array: JsonArray): List<O2cCloudWarehouseSummary> =
        array.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val id = obj.optString("id")
            if (id.isBlank()) return@mapNotNull null
            O2cCloudWarehouseSummary(
                id = id,
                code = obj.optString("code"),
                name = obj.optString("name").ifBlank { id.take(8) },
                status = obj.optString("status").ifBlank { "active" },
                allowNegativeStock = obj.optBool("allow_negative_stock") ?: false
            )
        }

    private fun parseSalesInvoices(array: JsonArray): List<O2cCloudSalesInvoiceSummary> =
        array.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val id = obj.optString("id")
            if (id.isBlank()) return@mapNotNull null
            val linesCount = (obj["lines"] as? JsonArray)?.size ?: 0
            O2cCloudSalesInvoiceSummary(
                id = id,
                documentNumber = obj.optString("document_number").ifBlank { id.take(8) },
                status = obj.optString("status").ifBlank { "draft" },
                isValidated = obj.optBool("is_validated") ?: false,
                partyId = obj.optString("party_id"),
                customerName = obj.optStringOrNull("customer_name"),
                fiscalPeriodId = obj.optString("fiscal_period_id"),
                issueDate = obj.optString("issue_date"),
                dueDate = obj.optString("due_date"),
                currencyCode = obj.optString("currency_code"),
                subtotalMinor = obj.optString("subtotal_minor").ifBlank { "0" },
                taxTotalMinor = obj.optString("tax_total_minor").ifBlank { "0" },
                grandTotalMinor = obj.optString("grand_total_minor").ifBlank { "0" },
                outstandingMinor = obj.optString("outstanding_minor").ifBlank { "0" },
                lineCount = linesCount
            )
        }

    private fun JsonObject.optStringOrNull(key: String): String? =
        (this[key] as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotBlank() }

    private fun JsonObject.optString(key: String): String =
        (this[key] as? JsonPrimitive)?.contentOrNull.orEmpty()

    private fun JsonObject.optIntOrNull(key: String): Int? =
        (this[key] as? JsonPrimitive)?.intOrNull

    private fun JsonObject.optBool(key: String): Boolean? =
        (this[key] as? JsonPrimitive)?.booleanOrNull

    class Factory(
        private val restClient: MizanBackendRestClient
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            require(modelClass.isAssignableFrom(O2cCloudViewModel::class.java))
            return O2cCloudViewModel(restClient) as T
        }
    }
}
