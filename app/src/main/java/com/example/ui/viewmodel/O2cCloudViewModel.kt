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
import com.example.data.cloud.RestCustomerLifecyclePayload
import com.example.data.cloud.RestWarehouseLifecyclePayload
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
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
    val isActive: Boolean,
    val version: Int? = null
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
    val allowNegativeStock: Boolean,
    val version: Int? = null
)

// --- C2 Part 2: Receivables, Customer Statement & AR Aging Reports Models ---

data class O2cReceivableItemSummary(
    val salesInvoiceId: String,
    val documentNumber: String,
    val partyLinkId: String,
    val customerCode: String?,
    val customerName: String,
    val issueDate: String,
    val dueDate: String,
    val currencyCode: String,
    val invoicedMinor: String,
    val returnedMinor: String,
    val allocatedMinor: String,
    val outstandingMinor: String,
    val status: String
)

data class O2cReceivablesReportState(
    val asOfDate: String = "",
    val totalCount: Int = 0,
    val items: List<O2cReceivableItemSummary> = emptyList()
)

data class O2cCustomerStatementLineSummary(
    val date: String,
    val documentType: String,
    val documentId: String,
    val documentNumber: String,
    val reference: String?,
    val currencyCode: String,
    val debitMinor: String,
    val creditMinor: String,
    val runningBalanceMinor: String
)

data class O2cCustomerStatementCurrencySection(
    val currencyCode: String,
    val openingBalanceMinor: String,
    val closingBalanceMinor: String,
    val totalDebitMinor: String,
    val totalCreditMinor: String,
    val lines: List<O2cCustomerStatementLineSummary> = emptyList()
)

data class O2cCustomerStatementReportState(
    val customerId: String = "",
    val customerCode: String? = null,
    val customerName: String = "",
    val fromDate: String = "",
    val toDate: String = "",
    val currencies: List<O2cCustomerStatementCurrencySection> = emptyList()
)

data class O2cArAgingBuckets(
    val current: String,
    val days1To30: String,
    val days31To60: String,
    val days61To90: String,
    val days91Plus: String
)

data class O2cArAgingCurrencyReconciliation(
    val currencyCode: String,
    val controlAccountId: String?,
    val controlAccountCode: String?,
    val subledgerBalanceMinor: String,
    val glControlBalanceMinor: String?,
    val varianceMinor: String?,
    val status: String,
    val buckets: O2cArAgingBuckets
)

data class O2cArAgingItemSummary(
    val documentId: String,
    val documentNumber: String,
    val partyLinkId: String,
    val partyCode: String?,
    val partyName: String,
    val issueDate: String,
    val dueDate: String,
    val currencyCode: String,
    val invoicedMinor: String,
    val adjustedMinor: String,
    val allocatedMinor: String,
    val outstandingMinor: String,
    val daysPastDue: Int,
    val agingBucket: String
)

data class O2cArAgingReportState(
    val asOfDate: String = "",
    val totalCount: Int = 0,
    val reconciliationStatus: String = "",
    val byCurrency: List<O2cArAgingCurrencyReconciliation> = emptyList(),
    val items: List<O2cArAgingItemSummary> = emptyList()
)

data class O2cIdempotencyLookupSummary(
    val idempotencyKey: String,
    val statusCode: Int,
    val isSuccess: Boolean,
    val resourceId: String? = null,
    val documentNumber: String? = null,
    val responseBodyJson: String = ""
)

data class O2cCloudSalesInvoiceLineSummary(
    val id: String,
    val itemId: String? = null,
    val warehouseId: String? = null,
    val description: String = "",
    val quantityScaled: String = "0",
    val unitScale: Int? = null,
    val returnedQuantityScaled: String? = null,
    val unitPriceMinor: String = "0",
    val taxRateBps: Int? = null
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
    val lineCount: Int,
    val lines: List<O2cCloudSalesInvoiceLineSummary> = emptyList()
)

data class O2cCloudSalesReturnSummary(
    val id: String,
    val documentNumber: String,
    val status: String,
    val salesInvoiceId: String,
    val invoiceDocumentNumber: String? = null,
    val partyId: String = "",
    val customerName: String? = null,
    val fiscalPeriodId: String = "",
    val returnDate: String = "",
    val reason: String = "",
    val currencyCode: String = "",
    val subtotalMinor: String? = null,
    val taxTotalMinor: String? = null,
    val grandTotalMinor: String? = null,
    val lineCount: Int = 0
)

data class O2cCloudCashReceiptSummary(
    val id: String,
    val documentNumber: String,
    val status: String,
    val partyId: String,
    val customerName: String? = null,
    val fiscalPeriodId: String = "",
    val receiptDate: String = "",
    val currencyCode: String = "",
    val exchangeRate: String? = null,
    val amountMinor: String = "0",
    val allocatedMinor: String? = null,
    val unallocatedMinor: String? = null,
    val cashAccountId: String? = null,
    val bankAccountId: String? = null,
    val reference: String? = null,
    val notes: String? = null
)

data class O2cCloudAllocationSummary(
    val id: String,
    val cashReceiptId: String,
    val salesInvoiceId: String,
    val allocatedMinor: String,
    val currencyCode: String? = null,
    val receiptDocumentNumber: String? = null,
    val invoiceDocumentNumber: String? = null,
    val createdAt: String? = null,
    val status: String? = null
)

data class O2cCloudTreasuryAccountSummary(
    val id: String,
    val code: String,
    val name: String,
    val status: String,
    val currencyCode: String,
    val currentBalanceMinor: String? = null,
    val accountType: String // "cash" or "bank"
)

data class O2cCloudUomSummary(
    val id: String,
    val code: String,
    val name: String,
    val unitScale: Int?
)

data class O2cCloudAccountSummary(
    val id: String,
    val code: String,
    val name: String,
    val accountClass: String,
    val normalSide: String,
    val currencyCode: String,
    val isPostable: Boolean,
    val isActive: Boolean
)

data class O2cCloudUiState(
    val isLoading: Boolean = false,
    val isSubmitting: Boolean = false,
    val isLoadingInvoiceDetail: Boolean = false,
    val activeEntityId: String? = null,
    val entityContext: RestEntityContext? = null,
    val customers: List<O2cCloudCustomerSummary> = emptyList(),
    val items: List<O2cCloudItemSummary> = emptyList(),
    val uoms: List<O2cCloudUomSummary> = emptyList(),
    val ledgerAccounts: List<O2cCloudAccountSummary> = emptyList(),
    val warehouses: List<O2cCloudWarehouseSummary> = emptyList(),
    val salesInvoices: List<O2cCloudSalesInvoiceSummary> = emptyList(),
    val salesReturns: List<O2cCloudSalesReturnSummary> = emptyList(),
    val cashReceipts: List<O2cCloudCashReceiptSummary> = emptyList(),
    val allocations: List<O2cCloudAllocationSummary> = emptyList(),
    val cashAccounts: List<O2cCloudTreasuryAccountSummary> = emptyList(),
    val bankAccounts: List<O2cCloudTreasuryAccountSummary> = emptyList(),
    val invoiceLinesById: Map<String, List<O2cCloudSalesInvoiceLineSummary>> = emptyMap(),
    val treasuryAccountsError: String? = null,
    val uomsError: String? = null,
    val ledgerAccountsError: String? = null,
    val invoiceDetailError: String? = null,
    val refreshWarning: String? = null,
    val openFiscalPeriods: List<RestFiscalPeriodInfo> = emptyList(),
    val customersCount: Int = 0,
    val itemsCount: Int = 0,
    val uomsCount: Int = 0,
    val warehousesCount: Int = 0,
    val salesInvoicesCount: Int = 0,
    val salesReturnsCount: Int = 0,
    val cashReceiptsCount: Int = 0,
    val allocationsCount: Int = 0,
    val reconciliation: RestSubledgerReconciliationReport? = null,
    val lastOutcome: RestCommandOutcome? = null,
    val errorCode: String? = null,
    val errorMessage: String? = null,

    // C2 Part 2: Receivables, Statement, AR Aging & Idempotency Recovery State
    val receivablesReport: O2cReceivablesReportState? = null,
    val isReceivablesLoading: Boolean = false,
    val receivablesError: String? = null,

    val customerStatementReport: O2cCustomerStatementReportState? = null,
    val isStatementLoading: Boolean = false,
    val statementError: String? = null,

    val arAgingReport: O2cArAgingReportState? = null,
    val isArAgingLoading: Boolean = false,
    val arAgingError: String? = null,

    val idempotencyLookup: O2cIdempotencyLookupSummary? = null,
    val isIdempotencyLoading: Boolean = false,
    val idempotencyLookupError: String? = null
) {
    fun hasPermission(permission: String): Boolean =
        entityContext?.actorPermissions?.contains(permission) == true
}

class O2cCloudViewModel(
    private val restClient: MizanBackendRestClient
) : ViewModel() {

    private val jsonParser = Json { ignoreUnknownKeys = true }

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
        if (launchMode == AppLaunchMode.CLOUD && (activeCloudEntity == null || !activeCloudEntity.isValid || activeCloudEntity.ownerUid != uid)) {
            clearOnEntitySwitchOrSignOut()
            val ex = MizanBackendClientException(
                code = "CLOUD_ENTITY_OWNER_MISMATCH",
                httpStatus = 403,
                message = "Active cloud accounting entity does not belong to the current signed-in user."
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

        _uiState.update {
            it.copy(
                isLoading = true,
                activeEntityId = targetEntityId,
                errorCode = null,
                errorMessage = null,
                refreshWarning = null,
                invoiceDetailError = null
            )
        }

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

            // Treasury accounts are fetched defensively because some O2C-only roles may not hold treasury read permissions.
            val treasuryWarnings = mutableListOf<String>()
            val cashAccountsRaw = try {
                restClient.listCashAccounts(targetEntityId)
            } catch (ce: CancellationException) {
                throw ce
            } catch (apiErr: MizanBackendClientException) {
                if (apiErr.httpStatus == 401) throw apiErr
                treasuryWarnings += "Cash accounts unavailable (${apiErr.code}: HTTP ${apiErr.httpStatus})"
                JsonArray(emptyList())
            } catch (err: Throwable) {
                treasuryWarnings += "Cash accounts unavailable (${err.message ?: "error"})"
                JsonArray(emptyList())
            }
            val bankAccountsRaw = try {
                restClient.listBankAccounts(targetEntityId)
            } catch (ce: CancellationException) {
                throw ce
            } catch (apiErr: MizanBackendClientException) {
                if (apiErr.httpStatus == 401) throw apiErr
                treasuryWarnings += "Bank accounts unavailable (${apiErr.code}: HTTP ${apiErr.httpStatus})"
                JsonArray(emptyList())
            } catch (err: Throwable) {
                treasuryWarnings += "Bank accounts unavailable (${err.message ?: "error"})"
                JsonArray(emptyList())
            }

            // UOMs & Chart of Accounts are loaded defensively so O2C-only roles without uom.read/account.read
            // do not break the screen; item creation remains strictly fail-closed when missing.
            var uomsError: String? = null
            val uomsRaw = try {
                restClient.listUoms(targetEntityId)
            } catch (ce: CancellationException) {
                throw ce
            } catch (apiErr: MizanBackendClientException) {
                if (apiErr.httpStatus == 401) throw apiErr
                uomsError = "UOMs unavailable (${apiErr.code}: HTTP ${apiErr.httpStatus})"
                JsonArray(emptyList())
            } catch (err: Throwable) {
                uomsError = "UOMs unavailable (${err.message ?: "error"})"
                JsonArray(emptyList())
            }
            var accountsError: String? = null
            val accountsRaw = try {
                val data = restClient.listAccounts(accountingEntityId = targetEntityId, includeInactive = false, limit = 200, offset = 0)
                data["items"] as? JsonArray ?: JsonArray(emptyList())
            } catch (ce: CancellationException) {
                throw ce
            } catch (apiErr: MizanBackendClientException) {
                if (apiErr.httpStatus == 401) throw apiErr
                accountsError = "Accounts unavailable (${apiErr.code}: HTTP ${apiErr.httpStatus})"
                JsonArray(emptyList())
            } catch (err: Throwable) {
                accountsError = "Accounts unavailable (${err.message ?: "error"})"
                JsonArray(emptyList())
            }

            // Race condition barrier: verify generation, UID, and entity match exactly
            if (currentGeneration != generation || currentUid != uid || currentAccountingEntityId != targetEntityId) {
                throw CancellationException("Stale O2C response ignored after session or entity switch.")
            }

            val parsedCustomers = parseCustomers(customers)
            val parsedItems = parseItems(items)
            val parsedUoms = parseUoms(uomsRaw)
            val parsedLedgerAccounts = parseLedgerAccounts(accountsRaw)
            val parsedWarehouses = parseWarehouses(warehouses)
            val parsedInvoices = parseSalesInvoices(invoices)
            val parsedReturns = parseSalesReturns(returns)
            val parsedReceipts = parseCashReceipts(receipts)
            val parsedAllocations = parseAllocations(allocs)
            val parsedCashAccounts = parseTreasuryAccounts(cashAccountsRaw, "cash")
            val parsedBankAccounts = parseTreasuryAccounts(bankAccountsRaw, "bank")
            val embeddedLinesById = parsedInvoices
                .filter { it.lines.isNotEmpty() }
                .associate { it.id to it.lines }
            val openPeriods = ctx.fiscalPeriods.filter { it.status == "open" }

            _uiState.update { cur ->
                val mergedLines = cur.invoiceLinesById.filterKeys { id -> parsedInvoices.any { it.id == id } } + embeddedLinesById
                cur.copy(
                    isLoading = false,
                    isSubmitting = false,
                    activeEntityId = targetEntityId,
                    entityContext = ctx,
                    customers = parsedCustomers,
                    items = parsedItems,
                    uoms = parsedUoms,
                    ledgerAccounts = parsedLedgerAccounts,
                    warehouses = parsedWarehouses,
                    salesInvoices = parsedInvoices,
                    salesReturns = parsedReturns,
                    cashReceipts = parsedReceipts,
                    allocations = parsedAllocations,
                    cashAccounts = parsedCashAccounts,
                    bankAccounts = parsedBankAccounts,
                    invoiceLinesById = mergedLines,
                    treasuryAccountsError = treasuryWarnings.takeIf { w -> w.isNotEmpty() }?.joinToString(" | "),
                    uomsError = uomsError,
                    ledgerAccountsError = accountsError,
                    refreshWarning = null,
                    openFiscalPeriods = openPeriods,
                    customersCount = parsedCustomers.size,
                    itemsCount = parsedItems.size,
                    uomsCount = parsedUoms.size,
                    warehousesCount = parsedWarehouses.size,
                    salesInvoicesCount = parsedInvoices.size,
                    salesReturnsCount = parsedReturns.size,
                    cashReceiptsCount = parsedReceipts.size,
                    allocationsCount = parsedAllocations.size,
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

    suspend fun activateCustomerOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        customerId: String,
        expectedVersion: Int?,
        reason: String? = null,
        idempotencyKey: String = "and-cust-act-${UUID.randomUUID()}",
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null
    ): Result<RestCommandOutcome> {
        if (expectedVersion == null) {
            val ex = MizanBackendClientException(
                code = "STALE_VERSION",
                httpStatus = 409,
                message = "Customer version is required for lifecycle mutation (fail-closed, CON-13)."
            )
            _uiState.update { it.copy(errorCode = ex.code, errorMessage = ex.message) }
            return Result.failure(ex)
        }
        return executeOnline(
            company = company,
            launchMode = launchMode,
            activeCloudEntity = activeCloudEntity,
            afterSuccessEntityId = accountingEntityId,
            refreshCustomers = true
        ) { mode ->
            restClient.activateCustomer(
                accountingEntityId = accountingEntityId,
                customerId = customerId,
                executionMode = mode,
                idempotencyKey = idempotencyKey,
                expectedVersion = expectedVersion,
                payload = RestCustomerLifecyclePayload(reason = reason)
            )
        }
    }

    suspend fun archiveCustomerOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        customerId: String,
        expectedVersion: Int?,
        reason: String? = null,
        idempotencyKey: String = "and-cust-arc-${UUID.randomUUID()}",
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null
    ): Result<RestCommandOutcome> {
        if (expectedVersion == null) {
            val ex = MizanBackendClientException(
                code = "STALE_VERSION",
                httpStatus = 409,
                message = "Customer version is required for lifecycle mutation (fail-closed, CON-13)."
            )
            _uiState.update { it.copy(errorCode = ex.code, errorMessage = ex.message) }
            return Result.failure(ex)
        }
        return executeOnline(
            company = company,
            launchMode = launchMode,
            activeCloudEntity = activeCloudEntity,
            afterSuccessEntityId = accountingEntityId,
            refreshCustomers = true
        ) { mode ->
            restClient.archiveCustomer(
                accountingEntityId = accountingEntityId,
                customerId = customerId,
                executionMode = mode,
                idempotencyKey = idempotencyKey,
                expectedVersion = expectedVersion,
                payload = RestCustomerLifecyclePayload(reason = reason)
            )
        }
    }

    suspend fun createItemOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        payload: RestCreateItemPayload,
        idempotencyKey: String = "and-item-${UUID.randomUUID()}",
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null
    ): Result<RestCommandOutcome> {
        val cleanSku = payload.sku.trim()
        val cleanName = payload.name.trim()
        val cleanUomId = payload.uom_id.trim()
        val cleanRevAccId = payload.revenue_account_id.trim()
        val cleanPrice = payload.default_unit_price_minor.trim()
        if (cleanSku.isBlank() || cleanName.isBlank() || cleanUomId.isBlank() || cleanRevAccId.isBlank()) {
            val ex = MizanBackendClientException(
                code = "INVALID_ITEM_PAYLOAD",
                httpStatus = 422,
                message = "SKU, name, explicit server UOM, and explicit revenue account are required (CON-13)."
            )
            _uiState.update { it.copy(errorCode = ex.code, errorMessage = ex.message) }
            return Result.failure(ex)
        }
        if (payload.item_type !in setOf("stock", "service") || payload.valuation_method !in setOf("fifo", "wavg")) {
            val ex = MizanBackendClientException(
                code = "INVALID_ITEM_PAYLOAD",
                httpStatus = 422,
                message = "Valid item_type (stock/service) and valuation_method (fifo/wavg) are required."
            )
            _uiState.update { it.copy(errorCode = ex.code, errorMessage = ex.message) }
            return Result.failure(ex)
        }
        if (!Regex("^\\d+$").matches(cleanPrice)) {
            val ex = MizanBackendClientException(
                code = "INVALID_ITEM_PRICE",
                httpStatus = 422,
                message = "default_unit_price_minor must be a non-negative integer string (zero floats)."
            )
            _uiState.update { it.copy(errorCode = ex.code, errorMessage = ex.message) }
            return Result.failure(ex)
        }
        val curState = _uiState.value
        if (curState.uoms.isEmpty()) {
            val detail = curState.uomsError?.takeIf { it.isNotBlank() }?.let { " ($it)" }.orEmpty()
            val ex = MizanBackendClientException(
                code = "UOM_OPTIONS_REQUIRED",
                httpStatus = 422,
                message = "Server UOM list must be loaded before creating an item (fail-closed, CON-13)$detail."
            )
            _uiState.update { it.copy(errorCode = ex.code, errorMessage = ex.message) }
            return Result.failure(ex)
        }
        val matchedUom = curState.uoms.firstOrNull { it.id == cleanUomId }
        if (matchedUom == null || matchedUom.unitScale == null || matchedUom.unitScale !in 0..6) {
            val ex = MizanBackendClientException(
                code = "INVALID_UOM_SELECTION",
                httpStatus = 422,
                message = "Selected UOM must exist on the server with a valid integer unit_scale (0..6)."
            )
            _uiState.update { it.copy(errorCode = ex.code, errorMessage = ex.message) }
            return Result.failure(ex)
        }
        if (curState.ledgerAccounts.isEmpty()) {
            val detail = curState.ledgerAccountsError?.takeIf { it.isNotBlank() }?.let { " ($it)" }.orEmpty()
            val ex = MizanBackendClientException(
                code = "ACCOUNTS_REQUIRED",
                httpStatus = 422,
                message = "Server chart of accounts must be loaded before creating an item (fail-closed, CON-13)$detail."
            )
            _uiState.update { it.copy(errorCode = ex.code, errorMessage = ex.message) }
            return Result.failure(ex)
        }
        val matchedRev = curState.ledgerAccounts.firstOrNull {
            it.id == cleanRevAccId &&
                it.isActive &&
                it.isPostable &&
                it.accountClass.equals("revenue", ignoreCase = true)
        }
        if (matchedRev == null) {
            val ex = MizanBackendClientException(
                code = "INVALID_ACCOUNT_SELECTION",
                httpStatus = 422,
                message = "Selected revenue account must be an active postable server revenue account."
            )
            _uiState.update { it.copy(errorCode = ex.code, errorMessage = ex.message) }
            return Result.failure(ex)
        }
        val cleanInvAccId = payload.inventory_account_id?.trim()?.takeIf { it.isNotEmpty() }
        if (cleanInvAccId != null) {
            val matchedInv = curState.ledgerAccounts.firstOrNull {
                it.id == cleanInvAccId && it.isActive && it.isPostable
            }
            if (matchedInv == null) {
                val ex = MizanBackendClientException(
                    code = "INVALID_ACCOUNT_SELECTION",
                    httpStatus = 422,
                    message = "Selected inventory account must be an active postable server account."
                )
                _uiState.update { it.copy(errorCode = ex.code, errorMessage = ex.message) }
                return Result.failure(ex)
            }
        }
        val cleanCogsAccId = payload.cogs_account_id?.trim()?.takeIf { it.isNotEmpty() }
        if (cleanCogsAccId != null) {
            val matchedCogs = curState.ledgerAccounts.firstOrNull {
                it.id == cleanCogsAccId && it.isActive && it.isPostable
            }
            if (matchedCogs == null) {
                val ex = MizanBackendClientException(
                    code = "INVALID_ACCOUNT_SELECTION",
                    httpStatus = 422,
                    message = "Selected COGS account must be an active postable server account."
                )
                _uiState.update { it.copy(errorCode = ex.code, errorMessage = ex.message) }
                return Result.failure(ex)
            }
        }
        val cleanPayload = payload.copy(
            sku = cleanSku,
            name = cleanName,
            uom_id = cleanUomId,
            revenue_account_id = cleanRevAccId,
            default_unit_price_minor = cleanPrice,
            inventory_account_id = cleanInvAccId,
            cogs_account_id = cleanCogsAccId
        )
        return executeOnline(
            company = company,
            launchMode = launchMode,
            activeCloudEntity = activeCloudEntity,
            afterSuccessEntityId = accountingEntityId,
            refreshItems = true
        ) { mode ->
            restClient.createItem(accountingEntityId, mode, idempotencyKey, cleanPayload)
        }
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

    suspend fun transitionWarehouseLifecycleOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        warehouseId: String,
        targetStatus: String,
        expectedVersion: Int?,
        reason: String? = null,
        idempotencyKey: String = "and-wh-lc-${UUID.randomUUID()}",
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null
    ): Result<RestCommandOutcome> {
        if (expectedVersion == null) {
            val ex = MizanBackendClientException(
                code = "STALE_VERSION",
                httpStatus = 409,
                message = "Warehouse version is required for lifecycle transition (fail-closed, CON-13)."
            )
            _uiState.update { it.copy(errorCode = ex.code, errorMessage = ex.message) }
            return Result.failure(ex)
        }
        val cleanStatus = targetStatus.trim().lowercase()
        if (cleanStatus !in setOf("active", "suspended", "closed")) {
            val ex = MizanBackendClientException(
                code = "INVALID_WAREHOUSE_TARGET_STATUS",
                httpStatus = 422,
                message = "target_status must be 'active', 'suspended', or 'closed' (strictly NO archived)."
            )
            _uiState.update { it.copy(errorCode = ex.code, errorMessage = ex.message) }
            return Result.failure(ex)
        }
        return executeOnline(
            company = company,
            launchMode = launchMode,
            activeCloudEntity = activeCloudEntity,
            afterSuccessEntityId = accountingEntityId,
            refreshWarehouses = true
        ) { mode ->
            restClient.transitionWarehouseLifecycle(
                accountingEntityId = accountingEntityId,
                warehouseId = warehouseId,
                executionMode = mode,
                idempotencyKey = idempotencyKey,
                expectedVersion = expectedVersion,
                payload = RestWarehouseLifecyclePayload(
                    target_status = cleanStatus,
                    reason = reason
                )
            )
        }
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

    suspend fun loadSalesInvoiceDetailOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        invoiceId: String,
        uid: String,
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null
    ): Result<List<O2cCloudSalesInvoiceLineSummary>> {
        val cleanEntityId = accountingEntityId.trim()
        val cleanInvoiceId = invoiceId.trim()
        if (uid.isBlank()) {
            return Result.failure(MizanBackendClientException("UNAUTHENTICATED_UID", 401, "Firebase UID is required."))
        }
        if (cleanEntityId.isBlank() || cleanInvoiceId.isBlank()) {
            return Result.failure(MizanBackendClientException("INVALID_INVOICE_REQUEST", 422, "Valid accountingEntityId and invoiceId are required."))
        }
        if (launchMode == AppLaunchMode.CLOUD && (activeCloudEntity == null || !activeCloudEntity.isValid || activeCloudEntity.ownerUid != uid)) {
            return Result.failure(MizanBackendClientException("CLOUD_ENTITY_OWNER_MISMATCH", 403, "Active cloud entity does not belong to current user."))
        }
        val mode = runCatching {
            MizanBackendRestClient.resolveCloudMode(company, launchMode, activeCloudEntity, isExplicitOnlineAction = true)
        }.getOrElse { return Result.failure(it) }
        if (mode != AndroidExecutionMode.CLOUD_LINKED_ONLINE_CENTRAL) {
            return Result.failure(MizanBackendClientException(MizanBackendRestClient.ERR_STANDALONE_ISOLATED, 409, "Standalone local mode cannot fetch cloud invoice details."))
        }
        val guardGeneration = currentGeneration
        val guardUid = currentUid
        _uiState.update { it.copy(isLoadingInvoiceDetail = true, invoiceDetailError = null) }
        return runCatching {
            val detail = restClient.getSalesInvoice(cleanEntityId, cleanInvoiceId)
            val linesArr = detail["lines"] as? JsonArray ?: JsonArray(emptyList())
            val parsedLines = parseSalesInvoiceLines(linesArr)
            if (currentGeneration != guardGeneration ||
                (guardUid != null && currentUid != guardUid) ||
                (currentAccountingEntityId != null && currentAccountingEntityId != cleanEntityId)
            ) {
                throw CancellationException("Stale invoice detail response ignored.")
            }
            _uiState.update { cur ->
                cur.copy(
                    isLoadingInvoiceDetail = false,
                    invoiceLinesById = cur.invoiceLinesById + (cleanInvoiceId to parsedLines),
                    invoiceDetailError = if (parsedLines.isEmpty()) {
                        "Invoice detail returned no selectable lines with line IDs from server."
                    } else null
                )
            }
            parsedLines
        }.onFailure { err ->
            if (err is CancellationException) throw err
            if (currentGeneration != guardGeneration || (guardUid != null && currentUid != guardUid)) {
                return@onFailure
            }
            val apiErr = err as? MizanBackendClientException
            _uiState.update {
                it.copy(
                    isLoadingInvoiceDetail = false,
                    invoiceDetailError = "${apiErr?.code ?: "INVOICE_DETAIL_FAILED"}: ${apiErr?.message ?: err.message}"
                )
            }
        }
    }

    suspend fun createSalesReturnDraftOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        payload: RestCreateSalesReturnPayload,
        idempotencyKey: String = "and-sret-${UUID.randomUUID()}",
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null
    ): Result<RestCommandOutcome> = executeOnline(
        company = company,
        launchMode = launchMode,
        activeCloudEntity = activeCloudEntity,
        afterSuccessEntityId = accountingEntityId,
        refreshSalesReturns = true
    ) { mode ->
        restClient.createSalesReturnDraft(accountingEntityId, mode, idempotencyKey, payload)
    }

    suspend fun postSalesReturnOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        returnId: String,
        isExplicitOnlineAction: Boolean = true,
        idempotencyKey: String = "and-sret-post-${UUID.randomUUID()}",
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null
    ): Result<RestCommandOutcome> = executeOnline(
        company = company,
        isExplicitOnlineAction = isExplicitOnlineAction,
        launchMode = launchMode,
        activeCloudEntity = activeCloudEntity,
        afterSuccessEntityId = accountingEntityId,
        refreshSalesReturns = true,
        refreshSalesInvoices = true,
        refreshReconciliation = true
    ) { mode ->
        restClient.postSalesReturn(accountingEntityId, returnId, mode, idempotencyKey)
    }

    suspend fun createCashReceiptDraftOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        payload: RestCreateCashReceiptPayload,
        idempotencyKey: String = "and-cr-${UUID.randomUUID()}",
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null
    ): Result<RestCommandOutcome> = executeOnline(
        company = company,
        launchMode = launchMode,
        activeCloudEntity = activeCloudEntity,
        afterSuccessEntityId = accountingEntityId,
        refreshCashReceipts = true
    ) { mode ->
        restClient.createCashReceiptDraft(accountingEntityId, mode, idempotencyKey, payload)
    }

    suspend fun postCashReceiptOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        draftId: String,
        isExplicitOnlineAction: Boolean = true,
        idempotencyKey: String = "and-cr-post-${UUID.randomUUID()}",
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null
    ): Result<RestCommandOutcome> = executeOnline(
        company = company,
        isExplicitOnlineAction = isExplicitOnlineAction,
        launchMode = launchMode,
        activeCloudEntity = activeCloudEntity,
        afterSuccessEntityId = accountingEntityId,
        refreshCashReceipts = true,
        refreshReconciliation = true
    ) { mode ->
        restClient.postCashReceipt(accountingEntityId, draftId, mode, idempotencyKey)
    }

    suspend fun applyAllocationsOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        payload: RestApplyAllocationsPayload,
        idempotencyKey: String = "and-alloc-${UUID.randomUUID()}",
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null
    ): Result<RestCommandOutcome> = executeOnline(
        company = company,
        launchMode = launchMode,
        activeCloudEntity = activeCloudEntity,
        afterSuccessEntityId = accountingEntityId,
        refreshAllocations = true,
        refreshCashReceipts = true,
        refreshSalesInvoices = true,
        refreshReconciliation = true
    ) { mode ->
        restClient.applyAllocations(accountingEntityId, mode, idempotencyKey, payload)
    }

    suspend fun loadReceivablesOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        asOfDate: String? = null,
        partyLinkId: String? = null,
        limit: Int = 50,
        offset: Int = 0,
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null
    ): Result<O2cReceivablesReportState> {
        val mode = runCatching {
            MizanBackendRestClient.resolveCloudMode(company, launchMode, activeCloudEntity, isExplicitOnlineAction = true)
        }.getOrElse { err ->
            val apiErr = err as? MizanBackendClientException
            val code = apiErr?.code ?: "CLOUD_ENTITY_CONTEXT_REQUIRED"
            val msg = apiErr?.message ?: (err.message ?: "Failed to resolve cloud mode.")
            _uiState.update { it.copy(isReceivablesLoading = false, receivablesError = msg, errorCode = code, errorMessage = msg) }
            return Result.failure(err)
        }
        if (mode != AndroidExecutionMode.CLOUD_LINKED_ONLINE_CENTRAL) {
            val ex = MizanBackendClientException(
                code = MizanBackendRestClient.ERR_STANDALONE_ISOLATED,
                httpStatus = 409,
                message = "Standalone local mode cannot query cloud receivables report."
            )
            _uiState.update { it.copy(isReceivablesLoading = false, receivablesError = ex.message, errorCode = ex.code, errorMessage = ex.message) }
            return Result.failure(ex)
        }
        _uiState.update { it.copy(isReceivablesLoading = true, receivablesError = null) }
        return runCatching {
            val raw = restClient.listReceivables(
                accountingEntityId = accountingEntityId,
                asOfDate = asOfDate,
                partyLinkId = partyLinkId,
                limit = limit,
                offset = offset
            )
            val parsed = parseReceivablesReport(raw)
            _uiState.update { it.copy(isReceivablesLoading = false, receivablesReport = parsed, receivablesError = null) }
            parsed
        }.onFailure { err ->
            if (err is CancellationException) throw err
            val apiErr = err as? MizanBackendClientException
            val code = apiErr?.code ?: "RECEIVABLES_LOAD_FAILED"
            val msg = apiErr?.message ?: (err.message ?: "Failed to load receivables report.")
            _uiState.update { it.copy(isReceivablesLoading = false, receivablesError = msg, errorCode = code, errorMessage = msg) }
        }
    }

    suspend fun loadCustomerStatementOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        customerId: String,
        fromDate: String? = null,
        toDate: String? = null,
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null
    ): Result<O2cCustomerStatementReportState> {
        val mode = runCatching {
            MizanBackendRestClient.resolveCloudMode(company, launchMode, activeCloudEntity, isExplicitOnlineAction = true)
        }.getOrElse { err ->
            val apiErr = err as? MizanBackendClientException
            val code = apiErr?.code ?: "CLOUD_ENTITY_CONTEXT_REQUIRED"
            val msg = apiErr?.message ?: (err.message ?: "Failed to resolve cloud mode.")
            _uiState.update { it.copy(isStatementLoading = false, statementError = msg, errorCode = code, errorMessage = msg) }
            return Result.failure(err)
        }
        if (mode != AndroidExecutionMode.CLOUD_LINKED_ONLINE_CENTRAL) {
            val ex = MizanBackendClientException(
                code = MizanBackendRestClient.ERR_STANDALONE_ISOLATED,
                httpStatus = 409,
                message = "Standalone local mode cannot query cloud customer statement."
            )
            _uiState.update { it.copy(isStatementLoading = false, statementError = ex.message, errorCode = ex.code, errorMessage = ex.message) }
            return Result.failure(ex)
        }
        if (!fromDate.isNullOrBlank() && !toDate.isNullOrBlank() && fromDate > toDate) {
            val ex = MizanBackendClientException(
                code = "INVALID_DATE_RANGE",
                httpStatus = 422,
                message = "fromDate must be less than or equal to toDate."
            )
            _uiState.update { it.copy(isStatementLoading = false, statementError = ex.message, errorCode = ex.code, errorMessage = ex.message) }
            return Result.failure(ex)
        }
        _uiState.update { it.copy(isStatementLoading = true, statementError = null) }
        return runCatching {
            val raw = restClient.getCustomerStatement(
                accountingEntityId = accountingEntityId,
                customerId = customerId,
                fromDate = fromDate,
                toDate = toDate
            )
            val parsed = parseCustomerStatementReport(raw)
            _uiState.update { it.copy(isStatementLoading = false, customerStatementReport = parsed, statementError = null) }
            parsed
        }.onFailure { err ->
            if (err is CancellationException) throw err
            val apiErr = err as? MizanBackendClientException
            val code = apiErr?.code ?: "STATEMENT_LOAD_FAILED"
            val msg = apiErr?.message ?: (err.message ?: "Failed to load customer statement.")
            _uiState.update { it.copy(isStatementLoading = false, statementError = msg, errorCode = code, errorMessage = msg) }
        }
    }

    suspend fun loadArAgingOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        asOfDate: String? = null,
        partyLinkId: String? = null,
        limit: Int = 50,
        offset: Int = 0,
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null
    ): Result<O2cArAgingReportState> {
        val mode = runCatching {
            MizanBackendRestClient.resolveCloudMode(company, launchMode, activeCloudEntity, isExplicitOnlineAction = true)
        }.getOrElse { err ->
            val apiErr = err as? MizanBackendClientException
            val code = apiErr?.code ?: "CLOUD_ENTITY_CONTEXT_REQUIRED"
            val msg = apiErr?.message ?: (err.message ?: "Failed to resolve cloud mode.")
            _uiState.update { it.copy(isArAgingLoading = false, arAgingError = msg, errorCode = code, errorMessage = msg) }
            return Result.failure(err)
        }
        if (mode != AndroidExecutionMode.CLOUD_LINKED_ONLINE_CENTRAL) {
            val ex = MizanBackendClientException(
                code = MizanBackendRestClient.ERR_STANDALONE_ISOLATED,
                httpStatus = 409,
                message = "Standalone local mode cannot query cloud AR aging report."
            )
            _uiState.update { it.copy(isArAgingLoading = false, arAgingError = ex.message, errorCode = ex.code, errorMessage = ex.message) }
            return Result.failure(ex)
        }
        _uiState.update { it.copy(isArAgingLoading = true, arAgingError = null) }
        return runCatching {
            val raw = restClient.getArAgingReport(
                accountingEntityId = accountingEntityId,
                asOfDate = asOfDate,
                partyLinkId = partyLinkId,
                limit = limit,
                offset = offset
            )
            val parsed = parseArAgingReport(raw)
            _uiState.update { it.copy(isArAgingLoading = false, arAgingReport = parsed, arAgingError = null) }
            parsed
        }.onFailure { err ->
            if (err is CancellationException) throw err
            val apiErr = err as? MizanBackendClientException
            val code = apiErr?.code ?: "AR_AGING_LOAD_FAILED"
            val msg = apiErr?.message ?: (err.message ?: "Failed to load AR aging report.")
            _uiState.update { it.copy(isArAgingLoading = false, arAgingError = msg, errorCode = code, errorMessage = msg) }
        }
    }

    suspend fun lookupIdempotencyOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        idempotencyKey: String,
        launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
        activeCloudEntity: ActiveCloudEntityState? = null
    ): Result<O2cIdempotencyLookupSummary> {
        val cleanKey = idempotencyKey.trim()
        if (cleanKey.isBlank()) {
            val ex = MizanBackendClientException(
                code = "INVALID_IDEMPOTENCY_KEY",
                httpStatus = 400,
                message = "Idempotency key must not be blank."
            )
            _uiState.update { it.copy(isIdempotencyLoading = false, idempotencyLookupError = ex.message, errorCode = ex.code, errorMessage = ex.message) }
            return Result.failure(ex)
        }
        val mode = runCatching {
            MizanBackendRestClient.resolveCloudMode(company, launchMode, activeCloudEntity, isExplicitOnlineAction = true)
        }.getOrElse { err ->
            val apiErr = err as? MizanBackendClientException
            val code = apiErr?.code ?: "CLOUD_ENTITY_CONTEXT_REQUIRED"
            val msg = apiErr?.message ?: (err.message ?: "Failed to resolve cloud mode.")
            _uiState.update { it.copy(isIdempotencyLoading = false, idempotencyLookupError = msg, errorCode = code, errorMessage = msg) }
            return Result.failure(err)
        }
        if (mode != AndroidExecutionMode.CLOUD_LINKED_ONLINE_CENTRAL) {
            val ex = MizanBackendClientException(
                code = MizanBackendRestClient.ERR_STANDALONE_ISOLATED,
                httpStatus = 409,
                message = "Standalone local mode cannot query cloud idempotency status."
            )
            _uiState.update { it.copy(isIdempotencyLoading = false, idempotencyLookupError = ex.message, errorCode = ex.code, errorMessage = ex.message) }
            return Result.failure(ex)
        }
        _uiState.update { it.copy(isIdempotencyLoading = true, idempotencyLookupError = null) }
        return runCatching {
            val response = restClient.lookupIdempotencyStatus(accountingEntityId, cleanKey)
            if (response.statusCode !in 200..299) {
                throw restClient.parseApiError(response)
            }
            val parsed = parseIdempotencyLookup(cleanKey, response.statusCode, response.body)
            _uiState.update { it.copy(isIdempotencyLoading = false, idempotencyLookup = parsed, idempotencyLookupError = null) }
            parsed
        }.onFailure { err ->
            if (err is CancellationException) throw err
            val apiErr = err as? MizanBackendClientException
            val code = apiErr?.code ?: "IDEMPOTENCY_LOOKUP_FAILED"
            val msg = apiErr?.message ?: (err.message ?: "Failed to lookup idempotency record.")
            _uiState.update { it.copy(isIdempotencyLoading = false, idempotencyLookupError = msg, errorCode = code, errorMessage = msg) }
        }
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
        refreshItems: Boolean = false,
        refreshWarehouses: Boolean = false,
        refreshSalesInvoices: Boolean = false,
        refreshSalesReturns: Boolean = false,
        refreshCashReceipts: Boolean = false,
        refreshAllocations: Boolean = false,
        refreshReconciliation: Boolean = false,
        block: suspend (AndroidExecutionMode) -> RestCommandOutcome
    ): Result<RestCommandOutcome> {
        val guardGeneration = currentGeneration
        val guardUid = currentUid
        val targetEntityId = afterSuccessEntityId?.trim().orEmpty()
        _uiState.update { it.copy(isLoading = true, isSubmitting = true, errorCode = null, errorMessage = null, refreshWarning = null) }
        return runCatching {
            if (launchMode == AppLaunchMode.CLOUD && (activeCloudEntity == null || !activeCloudEntity.isValid || (guardUid != null && activeCloudEntity.ownerUid != guardUid))) {
                throw MizanBackendClientException(
                    code = "CLOUD_ENTITY_OWNER_MISMATCH",
                    httpStatus = 403,
                    message = "Active cloud accounting entity does not belong to the current signed-in user."
                )
            }
            val mode = MizanBackendRestClient.resolveCloudMode(
                company = company,
                launchMode = launchMode,
                activeCloudEntity = activeCloudEntity,
                isExplicitOnlineAction = isExplicitOnlineAction
            )
            val outcome = block(mode)
            if (guardUid != null &&
                (currentGeneration != guardGeneration ||
                    currentUid != guardUid ||
                    (targetEntityId.isNotBlank() && currentAccountingEntityId != targetEntityId))
            ) {
                throw CancellationException("Stale O2C mutation response ignored after session or entity switch.")
            }
            if (targetEntityId.isNotBlank() &&
                guardUid != null &&
                currentGeneration == guardGeneration &&
                currentUid == guardUid &&
                currentAccountingEntityId == targetEntityId
            ) {
                refreshSelectedListsAfterSuccess(
                    targetEntityId = targetEntityId,
                    guardGeneration = guardGeneration,
                    guardUid = guardUid,
                    refreshCustomers = refreshCustomers,
                    refreshItems = refreshItems,
                    refreshWarehouses = refreshWarehouses,
                    refreshSalesInvoices = refreshSalesInvoices,
                    refreshSalesReturns = refreshSalesReturns,
                    refreshCashReceipts = refreshCashReceipts,
                    refreshAllocations = refreshAllocations,
                    refreshReconciliation = refreshReconciliation
                )
            }
            if (guardUid == null || (currentGeneration == guardGeneration && currentUid == guardUid)) {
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
            if (guardUid != null && (currentGeneration != guardGeneration || currentUid != guardUid)) {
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

    private suspend fun refreshSelectedListsAfterSuccess(
        targetEntityId: String,
        guardGeneration: Long,
        guardUid: String,
        refreshCustomers: Boolean,
        refreshItems: Boolean,
        refreshWarehouses: Boolean,
        refreshSalesInvoices: Boolean,
        refreshSalesReturns: Boolean,
        refreshCashReceipts: Boolean,
        refreshAllocations: Boolean,
        refreshReconciliation: Boolean
    ) {
        if (!refreshCustomers &&
            !refreshItems &&
            !refreshWarehouses &&
            !refreshSalesInvoices &&
            !refreshSalesReturns &&
            !refreshCashReceipts &&
            !refreshAllocations &&
            !refreshReconciliation
        ) return
        try {
            val updatedCustomers = if (refreshCustomers) parseCustomers(restClient.listCustomers(targetEntityId)) else null
            val updatedItems = if (refreshItems) parseItems(restClient.listItems(targetEntityId)) else null
            val updatedWarehouses = if (refreshWarehouses) parseWarehouses(restClient.listWarehouses(targetEntityId)) else null
            val updatedInvoices = if (refreshSalesInvoices) parseSalesInvoices(restClient.listSalesInvoices(targetEntityId)) else null
            val updatedReturns = if (refreshSalesReturns) parseSalesReturns(restClient.listSalesReturns(targetEntityId)) else null
            val updatedReceipts = if (refreshCashReceipts) parseCashReceipts(restClient.listCashReceipts(targetEntityId)) else null
            val updatedAllocs = if (refreshAllocations) parseAllocations(restClient.listAllocations(targetEntityId)) else null
            val updatedRecon = if (refreshReconciliation) {
                restClient.getSubledgerReconciliation(targetEntityId, strict = false)
            } else null

            if (currentGeneration != guardGeneration || currentUid != guardUid || currentAccountingEntityId != targetEntityId) {
                return
            }
            _uiState.update { cur ->
                val embeddedLines = updatedInvoices
                    ?.filter { it.lines.isNotEmpty() }
                    ?.associate { it.id to it.lines }
                    .orEmpty()
                cur.copy(
                    customers = updatedCustomers ?: cur.customers,
                    customersCount = updatedCustomers?.size ?: cur.customersCount,
                    items = updatedItems ?: cur.items,
                    itemsCount = updatedItems?.size ?: cur.itemsCount,
                    warehouses = updatedWarehouses ?: cur.warehouses,
                    warehousesCount = updatedWarehouses?.size ?: cur.warehousesCount,
                    salesInvoices = updatedInvoices ?: cur.salesInvoices,
                    salesInvoicesCount = updatedInvoices?.size ?: cur.salesInvoicesCount,
                    salesReturns = updatedReturns ?: cur.salesReturns,
                    salesReturnsCount = updatedReturns?.size ?: cur.salesReturnsCount,
                    cashReceipts = updatedReceipts ?: cur.cashReceipts,
                    cashReceiptsCount = updatedReceipts?.size ?: cur.cashReceiptsCount,
                    allocations = updatedAllocs ?: cur.allocations,
                    allocationsCount = updatedAllocs?.size ?: cur.allocationsCount,
                    invoiceLinesById = if (embeddedLines.isNotEmpty()) cur.invoiceLinesById + embeddedLines else cur.invoiceLinesById,
                    reconciliation = updatedRecon ?: cur.reconciliation,
                    refreshWarning = null
                )
            }
        } catch (ce: CancellationException) {
            throw ce
        } catch (err: Throwable) {
            if (currentGeneration != guardGeneration || currentUid != guardUid || currentAccountingEntityId != targetEntityId) {
                return
            }
            val apiErr = err as? MizanBackendClientException
            val detail = "${apiErr?.code ?: "REFRESH_FAILED"}: ${apiErr?.message ?: (err.message ?: "Follow-up GET failed")}"
            // Preserve successful mutation outcome while warning honestly that lists could not be refreshed.
            _uiState.update { cur ->
                cur.copy(
                    refreshWarning = "Command succeeded on server, but list refresh failed ($detail). Tap Refresh before retrying."
                )
            }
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
                isActive = obj.optBool("is_active") ?: true,
                version = obj.optIntOrNull("version")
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

    private fun parseUoms(array: JsonArray): List<O2cCloudUomSummary> =
        array.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val id = obj.optString("id")
            if (id.isBlank()) return@mapNotNull null
            O2cCloudUomSummary(
                id = id,
                code = obj.optString("code"),
                name = obj.optString("name").ifBlank { obj.optString("code").ifBlank { id.take(8) } },
                unitScale = obj.optIntOrNull("unit_scale")?.takeIf { it in 0..6 }
            )
        }

    private fun parseLedgerAccounts(array: JsonArray): List<O2cCloudAccountSummary> =
        array.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val id = obj.optString("id")
            if (id.isBlank()) return@mapNotNull null
            O2cCloudAccountSummary(
                id = id,
                code = obj.optString("code"),
                name = obj.optString("name").ifBlank { id.take(8) },
                accountClass = obj.optString("account_class"),
                normalSide = obj.optString("normal_side"),
                currencyCode = obj.optString("currency_code"),
                isPostable = obj.optBool("is_postable") ?: false,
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
                allowNegativeStock = obj.optBool("allow_negative_stock") ?: false,
                version = obj.optIntOrNull("version")
            )
        }

    private fun parseSalesInvoiceLines(array: JsonArray): List<O2cCloudSalesInvoiceLineSummary> =
        array.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val id = obj.optString("id").ifBlank { obj.optString("sales_invoice_line_id") }
            if (id.isBlank()) return@mapNotNull null
            O2cCloudSalesInvoiceLineSummary(
                id = id,
                itemId = obj.optStringOrNull("item_id"),
                warehouseId = obj.optStringOrNull("warehouse_id"),
                description = obj.optString("description"),
                quantityScaled = obj.optString("quantity_scaled").ifBlank { "0" },
                unitScale = obj.optIntOrNull("unit_scale"),
                returnedQuantityScaled = obj.optStringOrNull("returned_quantity_scaled"),
                unitPriceMinor = obj.optString("unit_price_minor").ifBlank { "0" },
                taxRateBps = obj.optIntOrNull("tax_rate_bps")
            )
        }

    private fun parseSalesInvoices(array: JsonArray): List<O2cCloudSalesInvoiceSummary> =
        array.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val id = obj.optString("id")
            if (id.isBlank()) return@mapNotNull null
            val linesArray = obj["lines"] as? JsonArray
            val parsedLines = linesArray?.let { parseSalesInvoiceLines(it) }.orEmpty()
            val linesCount = linesArray?.size ?: 0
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
                lineCount = linesCount,
                lines = parsedLines
            )
        }

    private fun parseSalesReturns(array: JsonArray): List<O2cCloudSalesReturnSummary> =
        array.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val id = obj.optString("id")
            if (id.isBlank()) return@mapNotNull null
            val linesCount = (obj["lines"] as? JsonArray)?.size ?: 0
            O2cCloudSalesReturnSummary(
                id = id,
                documentNumber = obj.optString("document_number").ifBlank { id.take(8) },
                status = obj.optString("status").ifBlank { "draft" },
                salesInvoiceId = obj.optString("sales_invoice_id"),
                invoiceDocumentNumber = obj.optStringOrNull("invoice_document_number"),
                partyId = obj.optString("party_id"),
                customerName = obj.optStringOrNull("customer_name"),
                fiscalPeriodId = obj.optString("fiscal_period_id"),
                returnDate = obj.optString("return_date"),
                reason = obj.optString("reason"),
                currencyCode = obj.optString("currency_code"),
                subtotalMinor = obj.optStringOrNull("subtotal_minor"),
                taxTotalMinor = obj.optStringOrNull("tax_total_minor"),
                grandTotalMinor = obj.optStringOrNull("grand_total_minor") ?: obj.optStringOrNull("total_minor"),
                lineCount = linesCount
            )
        }

    private fun parseCashReceipts(array: JsonArray): List<O2cCloudCashReceiptSummary> =
        array.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val id = obj.optString("id")
            if (id.isBlank()) return@mapNotNull null
            O2cCloudCashReceiptSummary(
                id = id,
                documentNumber = obj.optString("document_number").ifBlank { id.take(8) },
                status = obj.optString("status").ifBlank { "draft" },
                partyId = obj.optString("party_id"),
                customerName = obj.optStringOrNull("customer_name"),
                fiscalPeriodId = obj.optString("fiscal_period_id"),
                receiptDate = obj.optString("receipt_date"),
                currencyCode = obj.optString("currency_code"),
                exchangeRate = obj.optStringOrNull("exchange_rate"),
                amountMinor = obj.optString("amount_minor").ifBlank { "0" },
                allocatedMinor = obj.optStringOrNull("allocated_minor"),
                unallocatedMinor = obj.optStringOrNull("unallocated_minor"),
                cashAccountId = obj.optStringOrNull("cash_account_id"),
                bankAccountId = obj.optStringOrNull("bank_account_id"),
                reference = obj.optStringOrNull("reference"),
                notes = obj.optStringOrNull("notes")
            )
        }

    private fun parseAllocations(array: JsonArray): List<O2cCloudAllocationSummary> =
        array.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val id = obj.optString("id").ifBlank { obj.optString("allocation_id") }
            if (id.isBlank()) return@mapNotNull null
            O2cCloudAllocationSummary(
                id = id,
                cashReceiptId = obj.optString("cash_receipt_id"),
                salesInvoiceId = obj.optString("sales_invoice_id"),
                allocatedMinor = obj.optString("allocated_minor").ifBlank { "0" },
                currencyCode = obj.optStringOrNull("currency_code"),
                receiptDocumentNumber = obj.optStringOrNull("receipt_document_number"),
                invoiceDocumentNumber = obj.optStringOrNull("invoice_document_number"),
                createdAt = obj.optStringOrNull("created_at_utc")
                    ?: obj.optStringOrNull("allocated_at")
                    ?: obj.optStringOrNull("created_at"),
                status = obj.optStringOrNull("status")
            )
        }

    private fun parseTreasuryAccounts(array: JsonArray, accountType: String): List<O2cCloudTreasuryAccountSummary> =
        array.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val id = obj.optString("id")
            if (id.isBlank()) return@mapNotNull null
            O2cCloudTreasuryAccountSummary(
                id = id,
                code = obj.optString("code"),
                name = obj.optString("name").ifBlank { id.take(8) },
                status = obj.optString("status").ifBlank { "active" },
                currencyCode = obj.optString("currency_code"),
                currentBalanceMinor = obj.optStringOrNull("current_balance_minor"),
                accountType = accountType
            )
        }

    private fun parseReceivablesReport(data: JsonObject): O2cReceivablesReportState {
        val asOfDate = data.optString("as_of_date")
        val totalCount = data.optIntOrNull("total_count") ?: 0
        val itemsArray = data["items"] as? JsonArray ?: JsonArray(emptyList())
        val items = itemsArray.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val salesInvoiceId = obj.optString("sales_invoice_id")
            if (salesInvoiceId.isBlank()) return@mapNotNull null
            O2cReceivableItemSummary(
                salesInvoiceId = salesInvoiceId,
                documentNumber = obj.optString("document_number").ifBlank { salesInvoiceId.take(8) },
                partyLinkId = obj.optString("party_link_id"),
                customerCode = obj.optStringOrNull("customer_code"),
                customerName = obj.optString("customer_name").ifBlank { obj.optString("party_link_id").take(8) },
                issueDate = obj.optString("issue_date"),
                dueDate = obj.optString("due_date"),
                currencyCode = obj.optString("currency_code"),
                invoicedMinor = obj.optString("invoiced_minor").ifBlank { "0" },
                returnedMinor = obj.optString("returned_minor").ifBlank { "0" },
                allocatedMinor = obj.optString("allocated_minor").ifBlank { "0" },
                outstandingMinor = obj.optString("outstanding_minor").ifBlank { "0" },
                status = obj.optString("status").ifBlank { "open" }
            )
        }
        return O2cReceivablesReportState(
            asOfDate = asOfDate,
            totalCount = totalCount,
            items = items
        )
    }

    private fun parseCustomerStatementReport(data: JsonObject): O2cCustomerStatementReportState {
        val customerId = data.optString("customer_id")
        val customerCode = data.optStringOrNull("customer_code")
        val customerName = data.optString("customer_name")
        val fromDate = data.optString("from_date")
        val toDate = data.optString("to_date")
        val curArray = data["currencies"] as? JsonArray ?: JsonArray(emptyList())
        val currencies = curArray.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val code = obj.optString("currency_code")
            if (code.isBlank()) return@mapNotNull null
            val linesArray = obj["lines"] as? JsonArray ?: JsonArray(emptyList())
            val lines = linesArray.mapNotNull { lineEl ->
                val lineObj = lineEl as? JsonObject ?: return@mapNotNull null
                val docId = lineObj.optString("document_id")
                if (docId.isBlank()) return@mapNotNull null
                O2cCustomerStatementLineSummary(
                    date = lineObj.optString("date"),
                    documentType = lineObj.optString("document_type"),
                    documentId = docId,
                    documentNumber = lineObj.optString("document_number").ifBlank { docId.take(8) },
                    reference = lineObj.optStringOrNull("reference"),
                    currencyCode = lineObj.optString("currency_code").ifBlank { code },
                    debitMinor = lineObj.optString("debit_minor").ifBlank { "0" },
                    creditMinor = lineObj.optString("credit_minor").ifBlank { "0" },
                    runningBalanceMinor = lineObj.optString("running_balance_minor").ifBlank { "0" }
                )
            }
            O2cCustomerStatementCurrencySection(
                currencyCode = code,
                openingBalanceMinor = obj.optString("opening_balance_minor").ifBlank { "0" },
                closingBalanceMinor = obj.optString("closing_balance_minor").ifBlank { "0" },
                totalDebitMinor = obj.optString("total_debit_minor").ifBlank { "0" },
                totalCreditMinor = obj.optString("total_credit_minor").ifBlank { "0" },
                lines = lines
            )
        }
        return O2cCustomerStatementReportState(
            customerId = customerId,
            customerCode = customerCode,
            customerName = customerName,
            fromDate = fromDate,
            toDate = toDate,
            currencies = currencies
        )
    }

    private fun parseArAgingReport(data: JsonObject): O2cArAgingReportState {
        val asOfDate = data.optString("as_of_date")
        val totalCount = data.optIntOrNull("total_count") ?: 0
        val reconStatus = data.optString("reconciliation_status")
        val byCurArray = data["by_currency"] as? JsonArray ?: JsonArray(emptyList())
        val byCurrency = byCurArray.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val code = obj.optString("currency_code")
            if (code.isBlank()) return@mapNotNull null
            val bucketsObj = obj["buckets"] as? JsonObject ?: JsonObject(emptyMap())
            val buckets = O2cArAgingBuckets(
                current = bucketsObj.optString("current").ifBlank { "0" },
                days1To30 = bucketsObj.optString("days_1_30").ifBlank { "0" },
                days31To60 = bucketsObj.optString("days_31_60").ifBlank { "0" },
                days61To90 = bucketsObj.optString("days_61_90").ifBlank { "0" },
                days91Plus = bucketsObj.optString("days_91_plus").ifBlank { "0" }
            )
            O2cArAgingCurrencyReconciliation(
                currencyCode = code,
                controlAccountId = obj.optStringOrNull("control_account_id"),
                controlAccountCode = obj.optStringOrNull("control_account_code"),
                subledgerBalanceMinor = obj.optString("subledger_balance_minor").ifBlank { "0" },
                glControlBalanceMinor = obj.optStringOrNull("gl_control_balance_minor"),
                varianceMinor = obj.optStringOrNull("variance_minor"),
                status = obj.optString("status").ifBlank { "UNKNOWN" },
                buckets = buckets
            )
        }
        val itemsArray = data["items"] as? JsonArray ?: JsonArray(emptyList())
        val items = itemsArray.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val docId = obj.optString("document_id")
            if (docId.isBlank()) return@mapNotNull null
            O2cArAgingItemSummary(
                documentId = docId,
                documentNumber = obj.optString("document_number").ifBlank { docId.take(8) },
                partyLinkId = obj.optString("party_link_id"),
                partyCode = obj.optStringOrNull("party_code"),
                partyName = obj.optString("party_name").ifBlank { obj.optString("party_link_id").take(8) },
                issueDate = obj.optString("issue_date"),
                dueDate = obj.optString("due_date"),
                currencyCode = obj.optString("currency_code"),
                invoicedMinor = obj.optString("invoiced_minor").ifBlank { "0" },
                adjustedMinor = obj.optString("adjusted_minor").ifBlank { "0" },
                allocatedMinor = obj.optString("allocated_minor").ifBlank { "0" },
                outstandingMinor = obj.optString("outstanding_minor").ifBlank { "0" },
                daysPastDue = obj.optIntOrNull("days_past_due") ?: 0,
                agingBucket = obj.optString("aging_bucket").ifBlank { "current" }
            )
        }
        return O2cArAgingReportState(
            asOfDate = asOfDate,
            totalCount = totalCount,
            reconciliationStatus = reconStatus,
            byCurrency = byCurrency,
            items = items
        )
    }

    private fun parseIdempotencyLookup(key: String, statusCode: Int, body: String): O2cIdempotencyLookupSummary {
        val root: JsonObject? = runCatching { jsonParser.parseToJsonElement(body).jsonObject }.getOrNull()
        val record: JsonObject? = root?.get("record") as? JsonObject
        val data: JsonObject? = record?.get("data") as? JsonObject
        val docNum: String? = data?.optStringOrNull("document_number")
        val resId: String? = data?.optStringOrNull("id") ?: data?.optStringOrNull("sales_invoice_id")
        return O2cIdempotencyLookupSummary(
            idempotencyKey = key,
            statusCode = statusCode,
            isSuccess = statusCode in 200..299,
            resourceId = resId,
            documentNumber = docNum,
            responseBodyJson = body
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
