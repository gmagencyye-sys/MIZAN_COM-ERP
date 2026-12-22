package com.example.ui.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.example.data.cloud.AndroidExecutionMode
import com.example.data.cloud.MizanBackendClientException
import com.example.data.cloud.MizanBackendRestClient
import com.example.data.cloud.RestCommandOutcome
import com.example.data.cloud.RestCreateAccountPayload
import com.example.data.cloud.RestDeactivateAccountPayload
import com.example.data.cloud.RestEntityContext
import com.example.data.cloud.RestFiscalPeriodInfo
import com.example.data.cloud.RestPostDebitNotePayload
import com.example.data.cloud.RestReverseJournalPayload
import com.example.data.cloud.RestSubledgerReconciliationReport
import com.example.data.cloud.RestUpdateAccountPayload
import com.example.data.cloud.RestUpsertPostingMapPayload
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
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import java.math.BigInteger
import java.util.UUID

/**
 * Batch C1 — Android Cloud Ledger, Chart of Accounts, Posting Maps, Journal Reversal,
 * Debit Notes & Subledger Reconciliation ViewModel (ADR-023 / CON-01..15 / TD-06).
 *
 * Guarantees:
 * - Zero Room/local writes in CLOUD mode; PostgreSQL REST is the sole source of truth.
 * - Zero Float/Double math; monetary amounts remain integer minor-unit strings (BigInteger checks only).
 * - Zero default currency, tax, scale, account, or fiscal period (CON-13 fail-closed).
 * - Strict session fencing: generation + uid + accountingEntityId + ownerUid == uid + CLOUD launchMode.
 * - Separate isLoading vs isSubmitting; refreshWorkspace() runs strictly after mutation Result.isSuccess.
 */

val CANONICAL_POSTING_MAP_KEYS_30: List<String> = listOf(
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
    "fx_clearing"
)

val LEDGER_ACCOUNT_CLASSES: List<String> = listOf(
    "asset",
    "liability",
    "equity",
    "revenue",
    "expense",
    "fx_position"
)

val LEDGER_NORMAL_SIDES: List<String> = listOf("debit", "credit")

private val ISO_DATE_PATTERN = Regex("""^\d{4}-\d{2}-\d{2}$""")
private val POSITIVE_MINOR_PATTERN = Regex("""^[1-9]\d*$""")
private val POSITIVE_FX_RATE_PATTERN = Regex("""^\d+(\.\d{1,6})?$""")
private val CURRENCY_CODE_PATTERN = Regex("""^[A-Z]{3}$""")

data class LedgerCloudAccountSummary(
    val id: String,
    val code: String,
    val name: String,
    val accountClass: String,
    val normalSide: String,
    val currencyCode: String,
    val parentId: String?,
    val isPostable: Boolean,
    val isFxPosition: Boolean,
    val isActive: Boolean,
    val hasPostings: Boolean,
    val version: Int
)

data class LedgerCloudPostingMapSummary(
    val id: String,
    val mappingKey: String,
    val accountId: String,
    val accountCode: String,
    val accountName: String,
    val accountClass: String,
    val isActive: Boolean,
    val updatedAtUtc: String
)

data class LedgerCloudJournalLineSummary(
    val id: String,
    val lineNo: Int,
    val accountId: String,
    val accountCode: String,
    val accountName: String,
    val currencyCode: String,
    val amountMinor: String,
    val exchangeRate: String,
    val baseAmountMinor: String,
    val memo: String
)

data class LedgerCloudJournalEntrySummary(
    val id: String,
    val documentNumber: String,
    val entryNumber: String,
    val fiscalPeriodId: String,
    val fiscalPeriodCode: String?,
    val entryDate: String,
    val description: String,
    val status: String,
    val reversalOfId: String?,
    val reversedById: String?,
    val reversedByDocumentNumber: String?,
    val totalDebitBaseMinor: String,
    val totalCreditBaseMinor: String,
    val lineCount: Int,
    val createdByName: String,
    val createdAtUtc: String
) {
    val isBalanced: Boolean
        get() = runCatching {
            BigInteger(totalDebitBaseMinor) == BigInteger(totalCreditBaseMinor)
        }.getOrDefault(false)
}

data class LedgerCloudDebitNoteSummary(
    val id: String,
    val documentNumber: String,
    val partyLinkId: String,
    val supplierCode: String,
    val supplierName: String,
    val debitNoteKind: String,
    val issueDate: String,
    val currencyCode: String,
    val amountMinor: String,
    val taxMinor: String,
    val status: String,
    val reason: String,
    val journalEntryId: String
)

data class LedgerCloudSupplierSummary(
    val id: String,
    val code: String,
    val displayName: String,
    val isActive: Boolean
)

data class LedgerCloudUiState(
    val isLoading: Boolean = false,
    val isSubmitting: Boolean = false,
    val isLoadingEntryDetail: Boolean = false,
    val loadingEntryDetailId: String? = null,
    val activeEntityId: String? = null,
    val entityContext: RestEntityContext? = null,
    val openFiscalPeriods: List<RestFiscalPeriodInfo> = emptyList(),
    val journalEntries: List<LedgerCloudJournalEntrySummary> = emptyList(),
    val journalTotalCount: Int = 0,
    val entryLinesById: Map<String, List<LedgerCloudJournalLineSummary>> = emptyMap(),
    val accounts: List<LedgerCloudAccountSummary> = emptyList(),
    val accountsTotalCount: Int = 0,
    val postingMaps: List<LedgerCloudPostingMapSummary> = emptyList(),
    val supplierDebitNotes: List<LedgerCloudDebitNoteSummary> = emptyList(),
    val suppliers: List<LedgerCloudSupplierSummary> = emptyList(),
    val reconciliation: RestSubledgerReconciliationReport? = null,
    val journalEntriesError: String? = null,
    val entryDetailError: String? = null,
    val entryDetailErrorsById: Map<String, String> = emptyMap(),
    val accountsError: String? = null,
    val postingMapsError: String? = null,
    val debitNotesError: String? = null,
    val suppliersError: String? = null,
    val reconciliationError: String? = null,
    val refreshWarning: String? = null,
    val lastOutcome: RestCommandOutcome? = null,
    val lastSuccessMessage: String? = null,
    val errorCode: String? = null,
    val errorMessage: String? = null
) {
    fun hasPermission(permission: String): Boolean =
        entityContext?.actorPermissions?.contains(permission) == true
}

class LedgerCloudViewModel(
    private val restClient: MizanBackendRestClient
) : ViewModel() {

    private val _uiState = MutableStateFlow(LedgerCloudUiState())
    val uiState: StateFlow<LedgerCloudUiState> = _uiState.asStateFlow()

    private var inFlightJob: Job? = null
    private var detailJob: Job? = null
    private var currentGeneration: Long = 0L
    private var currentUid: String? = null
    private var currentAccountingEntityId: String? = null

    fun clearOnEntitySwitchOrSignOut() {
        inFlightJob?.cancel()
        inFlightJob = null
        detailJob?.cancel()
        detailJob = null
        currentGeneration++
        currentUid = null
        currentAccountingEntityId = null
        _uiState.value = LedgerCloudUiState()
    }

    fun clearTransientFeedback() {
        _uiState.update {
            it.copy(
                errorCode = null,
                errorMessage = null,
                lastSuccessMessage = null,
                refreshWarning = null
            )
        }
    }

    private fun validateCloudGuard(
        company: CompanyEntity?,
        accountingEntityId: String,
        uid: String,
        launchMode: AppLaunchMode,
        activeCloudEntity: ActiveCloudEntityState?
    ): Pair<String, AndroidExecutionMode> {
        if (uid.isBlank()) {
            clearOnEntitySwitchOrSignOut()
            throw MizanBackendClientException("UNAUTHENTICATED_UID", 401, "Firebase UID is required (fail-closed).")
        }
        if (launchMode == AppLaunchMode.LOCAL || launchMode == AppLaunchMode.DEMO) {
            clearOnEntitySwitchOrSignOut()
            throw MizanBackendClientException(
                code = MizanBackendRestClient.ERR_STANDALONE_ISOLATED,
                httpStatus = 409,
                message = "Standalone local/demo mode cannot access Cloud PostgreSQL ledger."
            )
        }
        if (launchMode == AppLaunchMode.UNCONFIGURED) {
            if (company != null && (company.isDemo || company.cloudWorkspaceId.isNullOrBlank())) {
                clearOnEntitySwitchOrSignOut()
                throw MizanBackendClientException(
                    code = MizanBackendRestClient.ERR_STANDALONE_ISOLATED,
                    httpStatus = 409,
                    message = "Local/demo company is isolated from Cloud PostgreSQL."
                )
            }
            clearOnEntitySwitchOrSignOut()
            throw MizanBackendClientException(
                code = "CLOUD_ENTITY_CONTEXT_REQUIRED",
                httpStatus = 409,
                message = "Cloud launch mode and active accounting entity are required (fail-closed)."
            )
        }
        val cleanReqAe = accountingEntityId.trim()
        val cleanActiveAe = activeCloudEntity?.accountingEntityId?.trim().orEmpty()
        if (activeCloudEntity == null || cleanActiveAe.isBlank()) {
            clearOnEntitySwitchOrSignOut()
            throw MizanBackendClientException(
                code = "CLOUD_ENTITY_CONTEXT_REQUIRED",
                httpStatus = 409,
                message = "Active cloud accountingEntityId is required (fail-closed)."
            )
        }
        if (cleanReqAe.isNotBlank() && cleanReqAe != cleanActiveAe) {
            clearOnEntitySwitchOrSignOut()
            throw MizanBackendClientException(
                code = "CLOUD_ENTITY_CONTEXT_REQUIRED",
                httpStatus = 409,
                message = "Requested accountingEntityId does not match active cloud entity (fail-closed)."
            )
        }
        if (activeCloudEntity.ownerUid.isBlank()) {
            clearOnEntitySwitchOrSignOut()
            throw MizanBackendClientException(
                code = "UNAUTHENTICATED_UID",
                httpStatus = 401,
                message = "Active cloud entity is missing owner UID (fail-closed)."
            )
        }
        if (activeCloudEntity.ownerUid != uid) {
            clearOnEntitySwitchOrSignOut()
            throw MizanBackendClientException(
                code = "CLOUD_ENTITY_OWNER_MISMATCH",
                httpStatus = 403,
                message = "Active cloud accounting entity does not belong to current signed-in user."
            )
        }
        if (!activeCloudEntity.isValid) {
            clearOnEntitySwitchOrSignOut()
            throw MizanBackendClientException(
                code = "CLOUD_ENTITY_CONTEXT_REQUIRED",
                httpStatus = 409,
                message = "Active cloud entity context is incomplete (workspaceId/accountingEntityId/ownerUid)."
            )
        }
        val mode = MizanBackendRestClient.resolveCloudMode(
            company = company,
            launchMode = launchMode,
            activeCloudEntity = activeCloudEntity,
            isExplicitOnlineAction = true
        )
        if (mode != AndroidExecutionMode.CLOUD_LINKED_ONLINE_CENTRAL) {
            clearOnEntitySwitchOrSignOut()
            throw MizanBackendClientException(
                code = MizanBackendRestClient.ERR_STANDALONE_ISOLATED,
                httpStatus = 409,
                message = "Only CLOUD_LINKED_ONLINE_CENTRAL mode can execute cloud ledger requests."
            )
        }
        return cleanActiveAe to mode
    }

    private fun isStale(generation: Long, uid: String, targetEntityId: String): Boolean =
        currentGeneration != generation || currentUid != uid || currentAccountingEntityId != targetEntityId

    fun launchRefresh(
        company: CompanyEntity?,
        accountingEntityId: String,
        uid: String,
        launchMode: AppLaunchMode,
        activeCloudEntity: ActiveCloudEntityState?,
        journalSearch: String? = null,
        journalStatus: String? = null,
        includeInactiveAccounts: Boolean = true
    ) {
        if (uid.isBlank()) {
            clearOnEntitySwitchOrSignOut()
            _uiState.update {
                it.copy(
                    isLoading = false,
                    errorCode = "UNAUTHENTICATED_UID",
                    errorMessage = "Firebase UID is required (fail-closed)."
                )
            }
            return
        }
        inFlightJob?.cancel()
        inFlightJob = viewModelScope.launch {
            loadWorkspace(
                company = company,
                accountingEntityId = accountingEntityId,
                uid = uid,
                launchMode = launchMode,
                activeCloudEntity = activeCloudEntity,
                journalSearch = journalSearch,
                journalStatus = journalStatus,
                includeInactiveAccounts = includeInactiveAccounts
            )
        }
    }

    suspend fun loadWorkspace(
        company: CompanyEntity?,
        accountingEntityId: String,
        uid: String,
        launchMode: AppLaunchMode,
        activeCloudEntity: ActiveCloudEntityState?,
        journalSearch: String? = null,
        journalStatus: String? = null,
        includeInactiveAccounts: Boolean = true
    ): Result<RestEntityContext> {
        val (targetEntityId, _) = runCatching {
            validateCloudGuard(company, accountingEntityId, uid, launchMode, activeCloudEntity)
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
                refreshWarning = null
            )
        }

        return runCatching {
            val ctx = restClient.getEntityContext(targetEntityId)
            if (isStale(generation, uid, targetEntityId)) {
                throw CancellationException("Stale ledger context response ignored.")
            }

            var journalEntries = emptyList<LedgerCloudJournalEntrySummary>()
            var journalTotalCount = 0
            var journalError: String? = null
            if (ctx.actorPermissions.contains("journal_entry.read")) {
                try {
                    val data = restClient.listJournalEntries(
                        accountingEntityId = targetEntityId,
                        search = journalSearch,
                        status = journalStatus,
                        limit = 100,
                        offset = 0
                    )
                    journalEntries = parseJournalEntries(data["items"] as? JsonArray ?: JsonArray(emptyList()))
                    journalTotalCount = (data["total_count"] as? JsonPrimitive)?.intOrNull ?: journalEntries.size
                } catch (ce: CancellationException) {
                    throw ce
                } catch (apiErr: MizanBackendClientException) {
                    if (apiErr.httpStatus == 401) throw apiErr
                    journalError = "${apiErr.code}: ${apiErr.message}"
                } catch (err: Throwable) {
                    journalError = err.message ?: "Failed to load journal entries."
                }
            }

            var accounts = emptyList<LedgerCloudAccountSummary>()
            var accountsTotalCount = 0
            var accountsError: String? = null
            var postingMaps = emptyList<LedgerCloudPostingMapSummary>()
            var postingMapsError: String? = null
            if (ctx.actorPermissions.contains("account.read")) {
                try {
                    val data = restClient.listAccounts(
                        accountingEntityId = targetEntityId,
                        includeInactive = includeInactiveAccounts,
                        limit = 200,
                        offset = 0
                    )
                    accounts = parseAccounts(data["items"] as? JsonArray ?: JsonArray(emptyList()))
                    accountsTotalCount = (data["total_count"] as? JsonPrimitive)?.intOrNull ?: accounts.size
                } catch (ce: CancellationException) {
                    throw ce
                } catch (apiErr: MizanBackendClientException) {
                    if (apiErr.httpStatus == 401) throw apiErr
                    accountsError = "${apiErr.code}: ${apiErr.message}"
                } catch (err: Throwable) {
                    accountsError = err.message ?: "Failed to load chart of accounts."
                }

                try {
                    val items = restClient.listPostingMaps(targetEntityId)
                    postingMaps = parsePostingMaps(items)
                } catch (ce: CancellationException) {
                    throw ce
                } catch (apiErr: MizanBackendClientException) {
                    if (apiErr.httpStatus == 401) throw apiErr
                    postingMapsError = "${apiErr.code}: ${apiErr.message}"
                } catch (err: Throwable) {
                    postingMapsError = err.message ?: "Failed to load posting maps."
                }
            }

            var debitNotes = emptyList<LedgerCloudDebitNoteSummary>()
            var debitNotesError: String? = null
            if (ctx.actorPermissions.contains("purchase_return.read")) {
                try {
                    debitNotes = parseDebitNotes(restClient.listSupplierDebitNotes(targetEntityId))
                } catch (ce: CancellationException) {
                    throw ce
                } catch (apiErr: MizanBackendClientException) {
                    if (apiErr.httpStatus == 401) throw apiErr
                    debitNotesError = "${apiErr.code}: ${apiErr.message}"
                } catch (err: Throwable) {
                    debitNotesError = err.message ?: "Failed to load supplier debit notes."
                }
            }

            var suppliers = emptyList<LedgerCloudSupplierSummary>()
            var suppliersError: String? = null
            if (ctx.actorPermissions.contains("party_link.read")) {
                try {
                    suppliers = parseSuppliers(restClient.listSuppliers(targetEntityId))
                } catch (ce: CancellationException) {
                    throw ce
                } catch (apiErr: MizanBackendClientException) {
                    if (apiErr.httpStatus == 401) throw apiErr
                    suppliersError = "${apiErr.code}: ${apiErr.message}"
                } catch (err: Throwable) {
                    suppliersError = err.message ?: "Failed to load suppliers."
                }
            }

            var reconciliation: RestSubledgerReconciliationReport? = null
            var reconError: String? = null
            if (ctx.actorPermissions.contains("report.financial.read")) {
                try {
                    reconciliation = restClient.getSubledgerReconciliation(targetEntityId, strict = false)
                } catch (ce: CancellationException) {
                    throw ce
                } catch (apiErr: MizanBackendClientException) {
                    if (apiErr.httpStatus == 401) throw apiErr
                    reconError = "${apiErr.code}: ${apiErr.message}"
                } catch (err: Throwable) {
                    reconError = err.message ?: "Failed to load reconciliation report."
                }
            }

            if (isStale(generation, uid, targetEntityId)) {
                throw CancellationException("Stale ledger workspace response ignored.")
            }

            val openPeriods = ctx.fiscalPeriods.filter { it.status == "open" }
            _uiState.update { cur ->
                val retainedLines = cur.entryLinesById.filterKeys { id -> journalEntries.any { it.id == id } }
                cur.copy(
                    isLoading = false,
                    activeEntityId = targetEntityId,
                    entityContext = ctx,
                    openFiscalPeriods = openPeriods,
                    journalEntries = journalEntries,
                    journalTotalCount = journalTotalCount,
                    entryLinesById = retainedLines,
                    accounts = accounts,
                    accountsTotalCount = accountsTotalCount,
                    postingMaps = postingMaps,
                    supplierDebitNotes = debitNotes,
                    suppliers = suppliers,
                    reconciliation = reconciliation,
                    journalEntriesError = journalError,
                    accountsError = accountsError,
                    postingMapsError = postingMapsError,
                    debitNotesError = debitNotesError,
                    suppliersError = suppliersError,
                    reconciliationError = reconError,
                    refreshWarning = null,
                    errorCode = null,
                    errorMessage = null
                )
            }
            ctx
        }.onFailure { err ->
            if (err is CancellationException) throw err
            if (isStale(generation, uid, targetEntityId)) return@onFailure
            val apiErr = err as? MizanBackendClientException
            _uiState.update {
                it.copy(
                    isLoading = false,
                    errorCode = apiErr?.code ?: "LEDGER_CONTEXT_LOAD_FAILED",
                    errorMessage = apiErr?.message ?: (err.message ?: "Failed to load cloud ledger workspace.")
                )
            }
        }
    }

    fun launchLoadJournalEntryDetail(
        company: CompanyEntity?,
        accountingEntityId: String,
        entryId: String,
        uid: String,
        launchMode: AppLaunchMode,
        activeCloudEntity: ActiveCloudEntityState?
    ) {
        detailJob?.cancel()
        detailJob = viewModelScope.launch {
            loadJournalEntryDetailOnline(
                company = company,
                accountingEntityId = accountingEntityId,
                entryId = entryId,
                uid = uid,
                launchMode = launchMode,
                activeCloudEntity = activeCloudEntity
            )
        }
    }

    suspend fun loadJournalEntryDetailOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        entryId: String,
        uid: String,
        launchMode: AppLaunchMode,
        activeCloudEntity: ActiveCloudEntityState?
    ): Result<List<LedgerCloudJournalLineSummary>> {
        val (targetEntityId, _) = runCatching {
            validateCloudGuard(company, accountingEntityId, uid, launchMode, activeCloudEntity)
        }.getOrElse { err ->
            val apiErr = err as? MizanBackendClientException
            val msg = "${apiErr?.code ?: "CLOUD_CONTEXT_ERROR"}: ${apiErr?.message ?: err.message}"
            val cleanId = entryId.trim()
            _uiState.update { cur ->
                cur.copy(
                    isLoadingEntryDetail = false,
                    loadingEntryDetailId = null,
                    entryDetailError = msg,
                    entryDetailErrorsById = if (cleanId.isNotBlank()) cur.entryDetailErrorsById + (cleanId to msg) else cur.entryDetailErrorsById
                )
            }
            return Result.failure(err)
        }
        val cleanEntryId = entryId.trim()
        if (cleanEntryId.isBlank()) {
            return Result.failure(MizanBackendClientException("INVALID_ENTRY_ID", 422, "Valid journal entry ID is required."))
        }
        if ((currentUid != null && currentUid != uid) ||
            (currentAccountingEntityId != null && currentAccountingEntityId != targetEntityId)
        ) {
            clearOnEntitySwitchOrSignOut()
        }
        if (currentUid == null || currentAccountingEntityId == null) {
            currentUid = uid
            currentAccountingEntityId = targetEntityId
        }
        val generation = currentGeneration
        _uiState.update { cur ->
            cur.copy(
                isLoadingEntryDetail = true,
                loadingEntryDetailId = cleanEntryId,
                entryDetailError = null,
                entryDetailErrorsById = cur.entryDetailErrorsById - cleanEntryId
            )
        }
        return runCatching {
            val detail = restClient.getJournalEntryDetail(targetEntityId, cleanEntryId)
            val rawLines = detail["lines"] as? JsonArray
                ?: throw MizanBackendClientException(
                    code = "INVALID_RESPONSE",
                    httpStatus = 500,
                    message = "Journal entry detail response is missing a valid lines array."
                )
            val lines = parseJournalLines(rawLines)
            if (isStale(generation, uid, targetEntityId)) {
                throw CancellationException("Stale journal entry detail ignored.")
            }
            _uiState.update { cur ->
                cur.copy(
                    isLoadingEntryDetail = false,
                    loadingEntryDetailId = null,
                    entryLinesById = cur.entryLinesById + (cleanEntryId to lines),
                    entryDetailError = null,
                    entryDetailErrorsById = cur.entryDetailErrorsById - cleanEntryId
                )
            }
            lines
        }.onFailure { err ->
            if (err is CancellationException) throw err
            if (isStale(generation, uid, targetEntityId)) return@onFailure
            val apiErr = err as? MizanBackendClientException
            val msg = "${apiErr?.code ?: "JOURNAL_DETAIL_FAILED"}: ${apiErr?.message ?: err.message}"
            _uiState.update { cur ->
                cur.copy(
                    isLoadingEntryDetail = false,
                    loadingEntryDetailId = null,
                    entryDetailError = msg,
                    entryDetailErrorsById = cur.entryDetailErrorsById + (cleanEntryId to msg)
                )
            }
        }
    }

    suspend fun reverseJournalEntryOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        entryId: String,
        payload: RestReverseJournalPayload,
        uid: String,
        launchMode: AppLaunchMode,
        activeCloudEntity: ActiveCloudEntityState?,
        idempotencyKey: String = "and-jrev-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> {
        val (targetEntityId, mode) = runCatching {
            validateCloudGuard(company, accountingEntityId, uid, launchMode, activeCloudEntity)
        }.getOrElse { err ->
            val apiErr = err as? MizanBackendClientException
            _uiState.update { it.copy(isSubmitting = false, errorCode = apiErr?.code ?: "CLOUD_CONTEXT_ERROR", errorMessage = apiErr?.message ?: err.message) }
            return Result.failure(err)
        }
        if (_uiState.value.entityContext != null && !_uiState.value.hasPermission("journal_entry.reverse")) {
            val ex = MizanBackendClientException(
                code = "FORBIDDEN",
                httpStatus = 403,
                message = "Missing required permission 'journal_entry.reverse'."
            )
            _uiState.update { it.copy(isSubmitting = false, errorCode = ex.code, errorMessage = ex.message) }
            return Result.failure(ex)
        }
        if (entryId.isBlank() || payload.fiscal_period_id.isBlank()) {
            return failValidation("INVALID_REVERSAL", "Entry ID and open fiscal period are required.")
        }
        if (!ISO_DATE_PATTERN.matches(payload.reversal_date.trim())) {
            return failValidation("INVALID_DATE", "Reversal date must be valid ISO YYYY-MM-DD.")
        }
        if (payload.reason.trim().length < 3) {
            return failValidation("INVALID_REASON", "Reversal reason must be at least 3 characters.")
        }
        val cleanPayload = payload.copy(
            fiscal_period_id = payload.fiscal_period_id.trim(),
            reversal_date = payload.reversal_date.trim(),
            reason = payload.reason.trim()
        )
        return executeMutation(
            targetEntityId = targetEntityId,
            uid = uid,
            successMessage = "Journal entry reversed on server.",
            refreshAction = { refreshAfterMutation(targetEntityId, uid, currentGeneration, refreshJournals = true, refreshRecon = true) }
        ) {
            restClient.reverseJournalEntry(
                accountingEntityId = targetEntityId,
                entryId = entryId.trim(),
                executionMode = mode,
                idempotencyKey = idempotencyKey,
                payload = cleanPayload
            )
        }
    }

    suspend fun createAccountOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        payload: RestCreateAccountPayload,
        uid: String,
        launchMode: AppLaunchMode,
        activeCloudEntity: ActiveCloudEntityState?,
        idempotencyKey: String = "and-acc-add-${UUID.randomUUID()}"
    ): Result<Pair<Int, JsonObject>> {
        val (targetEntityId, mode) = runCatching {
            validateCloudGuard(company, accountingEntityId, uid, launchMode, activeCloudEntity)
        }.getOrElse { err ->
            val apiErr = err as? MizanBackendClientException
            _uiState.update { it.copy(isSubmitting = false, errorCode = apiErr?.code ?: "CLOUD_CONTEXT_ERROR", errorMessage = apiErr?.message ?: err.message) }
            return Result.failure(err)
        }
        val code = payload.code.trim()
        val name = payload.name.trim()
        val currency = payload.currency_code.trim().uppercase()
        if (code.isBlank() || name.isBlank()) {
            return failValidation("INVALID_ACCOUNT", "Account code and name are required.")
        }
        if (payload.account_class !in LEDGER_ACCOUNT_CLASSES) {
            return failValidation("INVALID_ACCOUNT_CLASS", "Valid account class is required.")
        }
        if (payload.normal_side !in LEDGER_NORMAL_SIDES) {
            return failValidation("INVALID_NORMAL_SIDE", "Valid normal side (debit/credit) is required.")
        }
        if (!CURRENCY_CODE_PATTERN.matches(currency)) {
            return failValidation("INVALID_CURRENCY", "Explicit 3-letter ISO currency code is required (CON-13).")
        }
        val cleanPayload = payload.copy(code = code, name = name, currency_code = currency)
        return executeRawMutation(
            targetEntityId = targetEntityId,
            uid = uid,
            successMessage = "Account created on server.",
            refreshAction = { refreshAfterMutation(targetEntityId, uid, currentGeneration, refreshAccounts = true) }
        ) {
            restClient.createAccount(targetEntityId, mode, idempotencyKey, cleanPayload)
        }
    }

    suspend fun updateAccountOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        accountId: String,
        payload: RestUpdateAccountPayload,
        clearParent: Boolean = false,
        uid: String,
        launchMode: AppLaunchMode,
        activeCloudEntity: ActiveCloudEntityState?,
        idempotencyKey: String = "and-acc-upd-${UUID.randomUUID()}"
    ): Result<Pair<Int, JsonObject>> {
        val (targetEntityId, mode) = runCatching {
            validateCloudGuard(company, accountingEntityId, uid, launchMode, activeCloudEntity)
        }.getOrElse { err ->
            val apiErr = err as? MizanBackendClientException
            _uiState.update { it.copy(isSubmitting = false, errorCode = apiErr?.code ?: "CLOUD_CONTEXT_ERROR", errorMessage = apiErr?.message ?: err.message) }
            return Result.failure(err)
        }
        if (accountId.isBlank() || payload.expected_version <= 0) {
            return failValidation("INVALID_ACCOUNT_UPDATE", "Account ID and positive expected_version are required.")
        }
        val hasChange = !payload.name.isNullOrBlank() ||
            clearParent ||
            !payload.parent_id.isNullOrBlank() ||
            payload.is_postable != null ||
            payload.is_fx_position != null
        if (!hasChange) {
            return failValidation("INVALID_ACCOUNT_UPDATE", "Provide at least one updatable account field.")
        }
        return executeRawMutation(
            targetEntityId = targetEntityId,
            uid = uid,
            successMessage = "Account updated on server.",
            refreshAction = { refreshAfterMutation(targetEntityId, uid, currentGeneration, refreshAccounts = true, refreshPostingMaps = true) }
        ) {
            restClient.updateAccount(targetEntityId, accountId.trim(), mode, idempotencyKey, payload, clearParent)
        }
    }

    suspend fun deactivateAccountOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        accountId: String,
        payload: RestDeactivateAccountPayload,
        uid: String,
        launchMode: AppLaunchMode,
        activeCloudEntity: ActiveCloudEntityState?,
        idempotencyKey: String = "and-acc-deact-${UUID.randomUUID()}"
    ): Result<Pair<Int, JsonObject>> {
        val (targetEntityId, mode) = runCatching {
            validateCloudGuard(company, accountingEntityId, uid, launchMode, activeCloudEntity)
        }.getOrElse { err ->
            val apiErr = err as? MizanBackendClientException
            _uiState.update { it.copy(isSubmitting = false, errorCode = apiErr?.code ?: "CLOUD_CONTEXT_ERROR", errorMessage = apiErr?.message ?: err.message) }
            return Result.failure(err)
        }
        if (accountId.isBlank() || payload.expected_version <= 0) {
            return failValidation("INVALID_ACCOUNT_DEACTIVATE", "Account ID and positive expected_version are required.")
        }
        val cleanReason = payload.reason?.trim()?.takeIf { it.isNotEmpty() }
        if (cleanReason != null && cleanReason.length < 3) {
            return failValidation("INVALID_REASON", "Deactivation reason must be at least 3 characters.")
        }
        return executeRawMutation(
            targetEntityId = targetEntityId,
            uid = uid,
            successMessage = "Account deactivated on server.",
            refreshAction = { refreshAfterMutation(targetEntityId, uid, currentGeneration, refreshAccounts = true, refreshPostingMaps = true) }
        ) {
            restClient.deactivateAccount(
                targetEntityId,
                accountId.trim(),
                mode,
                idempotencyKey,
                payload.copy(reason = cleanReason)
            )
        }
    }

    suspend fun upsertPostingMapOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        mappingKey: String,
        payload: RestUpsertPostingMapPayload,
        uid: String,
        launchMode: AppLaunchMode,
        activeCloudEntity: ActiveCloudEntityState?,
        idempotencyKey: String = "and-pmap-${UUID.randomUUID()}"
    ): Result<Pair<Int, JsonObject>> {
        val (targetEntityId, mode) = runCatching {
            validateCloudGuard(company, accountingEntityId, uid, launchMode, activeCloudEntity)
        }.getOrElse { err ->
            val apiErr = err as? MizanBackendClientException
            _uiState.update { it.copy(isSubmitting = false, errorCode = apiErr?.code ?: "CLOUD_CONTEXT_ERROR", errorMessage = apiErr?.message ?: err.message) }
            return Result.failure(err)
        }
        val cleanKey = mappingKey.trim()
        if (cleanKey !in CANONICAL_POSTING_MAP_KEYS_30) {
            return failValidation("INVALID_POSTING_MAP_KEY", "Unsupported posting map key '$cleanKey'.")
        }
        if (payload.account_id.isBlank()) {
            return failValidation("INVALID_POSTING_MAP", "Select an explicit account for '$cleanKey'.")
        }
        return executeRawMutation(
            targetEntityId = targetEntityId,
            uid = uid,
            successMessage = "Posting map '$cleanKey' saved on server.",
            refreshAction = { refreshAfterMutation(targetEntityId, uid, currentGeneration, refreshPostingMaps = true, refreshRecon = true) }
        ) {
            restClient.upsertPostingMap(
                targetEntityId,
                cleanKey,
                mode,
                idempotencyKey,
                payload.copy(account_id = payload.account_id.trim())
            )
        }
    }

    suspend fun postDebitNoteOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        payload: RestPostDebitNotePayload,
        uid: String,
        launchMode: AppLaunchMode,
        activeCloudEntity: ActiveCloudEntityState?,
        idempotencyKey: String = "and-dn-${UUID.randomUUID()}"
    ): Result<RestCommandOutcome> {
        val (targetEntityId, mode) = runCatching {
            validateCloudGuard(company, accountingEntityId, uid, launchMode, activeCloudEntity)
        }.getOrElse { err ->
            val apiErr = err as? MizanBackendClientException
            _uiState.update { it.copy(isSubmitting = false, errorCode = apiErr?.code ?: "CLOUD_CONTEXT_ERROR", errorMessage = apiErr?.message ?: err.message) }
            return Result.failure(err)
        }
        if (payload.party_link_id.isBlank() ||
            payload.fiscal_period_id.isBlank() ||
            payload.ap_account_id.isBlank() ||
            payload.offset_account_id.isBlank()
        ) {
            return failValidation("INVALID_DEBIT_NOTE", "Supplier, open fiscal period, AP account, and offset account are required.")
        }
        if (!ISO_DATE_PATTERN.matches(payload.issue_date.trim())) {
            return failValidation("INVALID_DATE", "Issue date must be valid ISO YYYY-MM-DD.")
        }
        if (!CURRENCY_CODE_PATTERN.matches(payload.currency_code.trim().uppercase())) {
            return failValidation("INVALID_CURRENCY", "Explicit 3-letter ISO currency code is required (CON-13).")
        }
        if (!POSITIVE_MINOR_PATTERN.matches(payload.amount_minor.trim())) {
            return failValidation("INVALID_AMOUNT", "Amount must be a positive integer in minor units (zero floats).")
        }
        if (!POSITIVE_FX_RATE_PATTERN.matches(payload.exchange_rate.trim()) ||
            runCatching { payload.exchange_rate.trim().toBigDecimal().signum() > 0 }.getOrDefault(false).not()
        ) {
            return failValidation("INVALID_FX_RATE", "Exchange rate must be a positive decimal (up to 6 decimal places).")
        }
        if (payload.reason.trim().length < 3) {
            return failValidation("INVALID_REASON", "Debit note reason must be at least 3 characters.")
        }
        val cleanPayload = payload.copy(
            party_link_id = payload.party_link_id.trim(),
            fiscal_period_id = payload.fiscal_period_id.trim(),
            issue_date = payload.issue_date.trim(),
            currency_code = payload.currency_code.trim().uppercase(),
            exchange_rate = payload.exchange_rate.trim(),
            amount_minor = payload.amount_minor.trim(),
            ap_account_id = payload.ap_account_id.trim(),
            offset_account_id = payload.offset_account_id.trim(),
            reason = payload.reason.trim()
        )
        return executeMutation(
            targetEntityId = targetEntityId,
            uid = uid,
            successMessage = "Financial debit note posted on server.",
            refreshAction = { refreshAfterMutation(targetEntityId, uid, currentGeneration, refreshJournals = true, refreshRecon = true) }
        ) {
            restClient.postDebitNote(
                accountingEntityId = targetEntityId,
                executionMode = mode,
                idempotencyKey = idempotencyKey,
                payload = cleanPayload
            )
        }
    }

    suspend fun refreshReconciliationOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        uid: String,
        launchMode: AppLaunchMode,
        activeCloudEntity: ActiveCloudEntityState?,
        strict: Boolean = false
    ): Result<RestSubledgerReconciliationReport> {
        val (targetEntityId, _) = runCatching {
            validateCloudGuard(company, accountingEntityId, uid, launchMode, activeCloudEntity)
        }.getOrElse { err ->
            val apiErr = err as? MizanBackendClientException
            _uiState.update { it.copy(reconciliationError = "${apiErr?.code ?: "CLOUD_CONTEXT_ERROR"}: ${apiErr?.message ?: err.message}") }
            return Result.failure(err)
        }
        val generation = currentGeneration
        _uiState.update { it.copy(isLoading = true, reconciliationError = null) }
        return runCatching {
            val report = restClient.getSubledgerReconciliation(targetEntityId, strict = strict)
            if (isStale(generation, uid, targetEntityId)) {
                throw CancellationException("Stale reconciliation response ignored.")
            }
            _uiState.update { it.copy(isLoading = false, reconciliation = report, reconciliationError = null) }
            report
        }.onFailure { err ->
            if (err is CancellationException) throw err
            if (isStale(generation, uid, targetEntityId)) return@onFailure
            val apiErr = err as? MizanBackendClientException
            _uiState.update {
                it.copy(
                    isLoading = false,
                    reconciliationError = "${apiErr?.code ?: "RECON_FAILED"}: ${apiErr?.message ?: err.message}"
                )
            }
        }
    }

    private fun <T> failValidation(code: String, message: String): Result<T> {
        val ex = MizanBackendClientException(code, 422, message)
        _uiState.update { it.copy(isSubmitting = false, errorCode = code, errorMessage = message) }
        return Result.failure(ex)
    }

    private fun bindSessionGeneration(uid: String, targetEntityId: String): Long {
        if ((currentUid != null && currentUid != uid) ||
            (currentAccountingEntityId != null && currentAccountingEntityId != targetEntityId)
        ) {
            clearOnEntitySwitchOrSignOut()
        }
        if (currentUid == null || currentAccountingEntityId == null) {
            currentUid = uid
            currentAccountingEntityId = targetEntityId
        }
        return currentGeneration
    }

    private suspend fun executeMutation(
        targetEntityId: String,
        uid: String,
        successMessage: String,
        refreshAction: suspend () -> Unit,
        block: suspend () -> RestCommandOutcome
    ): Result<RestCommandOutcome> {
        val guardGeneration = bindSessionGeneration(uid, targetEntityId)
        _uiState.update { it.copy(isSubmitting = true, errorCode = null, errorMessage = null, lastSuccessMessage = null, refreshWarning = null) }
        return runCatching {
            val outcome = block()
            if (isStale(guardGeneration, uid, targetEntityId)) {
                throw CancellationException("Stale ledger mutation response ignored.")
            }
            _uiState.update {
                it.copy(
                    isSubmitting = false,
                    lastOutcome = outcome,
                    lastSuccessMessage = "$successMessage (${outcome.documentNumber.ifBlank { outcome.resourceId.take(8) }})",
                    errorCode = null,
                    errorMessage = null
                )
            }
            refreshAction()
            outcome
        }.onFailure { err ->
            if (err is CancellationException) throw err
            if (isStale(guardGeneration, uid, targetEntityId)) return@onFailure
            val apiErr = err as? MizanBackendClientException
            _uiState.update {
                it.copy(
                    isSubmitting = false,
                    errorCode = apiErr?.code ?: "LEDGER_COMMAND_FAILED",
                    errorMessage = apiErr?.message ?: (err.message ?: "Ledger cloud command failed.")
                )
            }
        }
    }

    private suspend fun executeRawMutation(
        targetEntityId: String,
        uid: String,
        successMessage: String,
        refreshAction: suspend () -> Unit,
        block: suspend () -> Pair<Int, JsonObject>
    ): Result<Pair<Int, JsonObject>> {
        val guardGeneration = bindSessionGeneration(uid, targetEntityId)
        _uiState.update { it.copy(isSubmitting = true, errorCode = null, errorMessage = null, lastSuccessMessage = null, refreshWarning = null) }
        return runCatching {
            val res = block()
            if (isStale(guardGeneration, uid, targetEntityId)) {
                throw CancellationException("Stale ledger mutation response ignored.")
            }
            _uiState.update {
                it.copy(
                    isSubmitting = false,
                    lastSuccessMessage = successMessage,
                    errorCode = null,
                    errorMessage = null
                )
            }
            refreshAction()
            res
        }.onFailure { err ->
            if (err is CancellationException) throw err
            if (isStale(guardGeneration, uid, targetEntityId)) return@onFailure
            val apiErr = err as? MizanBackendClientException
            _uiState.update {
                it.copy(
                    isSubmitting = false,
                    errorCode = apiErr?.code ?: "LEDGER_COMMAND_FAILED",
                    errorMessage = apiErr?.message ?: (err.message ?: "Ledger cloud command failed.")
                )
            }
        }
    }

    private suspend fun refreshAfterMutation(
        targetEntityId: String,
        uid: String,
        guardGeneration: Long,
        refreshJournals: Boolean = false,
        refreshAccounts: Boolean = false,
        refreshPostingMaps: Boolean = false,
        refreshRecon: Boolean = false
    ) {
        if (!refreshJournals && !refreshAccounts && !refreshPostingMaps && !refreshRecon) return
        try {
            val hasCtx = _uiState.value.entityContext != null
            val updatedJournalsData = if (refreshJournals && (!hasCtx || _uiState.value.hasPermission("journal_entry.read"))) {
                restClient.listJournalEntries(accountingEntityId = targetEntityId, limit = 100, offset = 0)
            } else null
            val updatedAccountsData = if (refreshAccounts && (!hasCtx || _uiState.value.hasPermission("account.read"))) {
                restClient.listAccounts(accountingEntityId = targetEntityId, includeInactive = true, limit = 200, offset = 0)
            } else null
            val updatedMaps = if (refreshPostingMaps && (!hasCtx || _uiState.value.hasPermission("account.read"))) {
                parsePostingMaps(restClient.listPostingMaps(targetEntityId))
            } else null
            val updatedRecon = if (refreshRecon && _uiState.value.hasPermission("report.financial.read")) {
                restClient.getSubledgerReconciliation(targetEntityId, strict = false)
            } else null

            if (isStale(guardGeneration, uid, targetEntityId)) return
            val updatedJournals = updatedJournalsData?.let {
                parseJournalEntries(it["items"] as? JsonArray ?: JsonArray(emptyList()))
            }
            val updatedJournalsCount = updatedJournalsData?.let {
                (it["total_count"] as? JsonPrimitive)?.intOrNull ?: updatedJournals?.size ?: 0
            }
            val updatedAccounts = updatedAccountsData?.let {
                parseAccounts(it["items"] as? JsonArray ?: JsonArray(emptyList()))
            }
            val updatedAccountsCount = updatedAccountsData?.let {
                (it["total_count"] as? JsonPrimitive)?.intOrNull ?: updatedAccounts?.size ?: 0
            }

            _uiState.update { cur ->
                cur.copy(
                    journalEntries = updatedJournals ?: cur.journalEntries,
                    journalTotalCount = updatedJournalsCount ?: cur.journalTotalCount,
                    accounts = updatedAccounts ?: cur.accounts,
                    accountsTotalCount = updatedAccountsCount ?: cur.accountsTotalCount,
                    postingMaps = updatedMaps ?: cur.postingMaps,
                    reconciliation = updatedRecon ?: cur.reconciliation,
                    refreshWarning = null
                )
            }
        } catch (ce: CancellationException) {
            throw ce
        } catch (err: Throwable) {
            if (isStale(guardGeneration, uid, targetEntityId)) return
            val apiErr = err as? MizanBackendClientException
            _uiState.update {
                it.copy(
                    refreshWarning = "Command succeeded on server, but refresh failed (${apiErr?.code ?: "REFRESH_FAILED"}: ${apiErr?.message ?: err.message})."
                )
            }
        }
    }

    private fun parseJournalEntries(array: JsonArray): List<LedgerCloudJournalEntrySummary> =
        array.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val id = obj.optString("id")
            if (id.isBlank()) return@mapNotNull null
            LedgerCloudJournalEntrySummary(
                id = id,
                documentNumber = obj.optString("document_number").ifBlank { id.take(8) },
                entryNumber = obj.optString("entry_number"),
                fiscalPeriodId = obj.optString("fiscal_period_id"),
                fiscalPeriodCode = obj.optStringOrNull("fiscal_period_code"),
                entryDate = obj.optString("entry_date"),
                description = obj.optString("description"),
                status = obj.optString("status").ifBlank { "posted" },
                reversalOfId = obj.optStringOrNull("reversal_of_id"),
                reversedById = obj.optStringOrNull("reversed_by_id"),
                reversedByDocumentNumber = obj.optStringOrNull("reversed_by_document_number"),
                totalDebitBaseMinor = obj.optString("total_debit_base_minor").ifBlank { "0" },
                totalCreditBaseMinor = obj.optString("total_credit_base_minor").ifBlank { "0" },
                lineCount = obj.optIntOrNull("line_count") ?: 0,
                createdByName = obj.optString("created_by_name"),
                createdAtUtc = obj.optString("created_at_utc")
            )
        }

    private fun parseJournalLines(array: JsonArray): List<LedgerCloudJournalLineSummary> =
        array.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val id = obj.optString("id")
            if (id.isBlank()) return@mapNotNull null
            LedgerCloudJournalLineSummary(
                id = id,
                lineNo = obj.optIntOrNull("line_no") ?: 0,
                accountId = obj.optString("account_id"),
                accountCode = obj.optString("account_code"),
                accountName = obj.optString("account_name"),
                currencyCode = obj.optString("currency_code"),
                amountMinor = obj.optString("amount_minor").ifBlank { "0" },
                exchangeRate = obj.optString("exchange_rate"),
                baseAmountMinor = obj.optString("base_amount_minor").ifBlank { "0" },
                memo = obj.optString("memo")
            )
        }

    private fun parseAccounts(array: JsonArray): List<LedgerCloudAccountSummary> =
        array.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val id = obj.optString("id")
            if (id.isBlank()) return@mapNotNull null
            LedgerCloudAccountSummary(
                id = id,
                code = obj.optString("code"),
                name = obj.optString("name").ifBlank { id.take(8) },
                accountClass = obj.optString("account_class"),
                normalSide = obj.optString("normal_side"),
                currencyCode = obj.optString("currency_code"),
                parentId = obj.optStringOrNull("parent_id"),
                isPostable = obj.optBool("is_postable") ?: false,
                isFxPosition = obj.optBool("is_fx_position") ?: false,
                isActive = obj.optBool("is_active") ?: true,
                hasPostings = obj.optBool("has_postings") ?: false,
                version = obj.optIntOrNull("version") ?: 1
            )
        }

    private fun parsePostingMaps(array: JsonArray): List<LedgerCloudPostingMapSummary> =
        array.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val id = obj.optString("id")
            val key = obj.optString("mapping_key")
            if (id.isBlank() || key.isBlank()) return@mapNotNull null
            LedgerCloudPostingMapSummary(
                id = id,
                mappingKey = key,
                accountId = obj.optString("account_id"),
                accountCode = obj.optString("account_code"),
                accountName = obj.optString("account_name"),
                accountClass = obj.optString("account_class"),
                isActive = obj.optBool("is_active") ?: true,
                updatedAtUtc = obj.optString("updated_at_utc")
            )
        }

    private fun parseDebitNotes(array: JsonArray): List<LedgerCloudDebitNoteSummary> =
        array.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val id = obj.optString("id")
            if (id.isBlank()) return@mapNotNull null
            LedgerCloudDebitNoteSummary(
                id = id,
                documentNumber = obj.optString("document_number").ifBlank { id.take(8) },
                partyLinkId = obj.optString("party_link_id"),
                supplierCode = obj.optString("supplier_code"),
                supplierName = obj.optString("supplier_name"),
                debitNoteKind = obj.optString("debit_note_kind"),
                issueDate = obj.optString("issue_date"),
                currencyCode = obj.optString("currency_code"),
                amountMinor = obj.optString("amount_minor").ifBlank { "0" },
                taxMinor = obj.optString("tax_minor").ifBlank { "0" },
                status = obj.optString("status"),
                reason = obj.optString("reason"),
                journalEntryId = obj.optString("journal_entry_id")
            )
        }

    private fun parseSuppliers(array: JsonArray): List<LedgerCloudSupplierSummary> =
        array.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val id = obj.optString("id")
            if (id.isBlank()) return@mapNotNull null
            LedgerCloudSupplierSummary(
                id = id,
                code = obj.optString("code"),
                displayName = obj.optString("display_name").ifBlank { id.take(8) },
                isActive = obj.optBool("is_active") ?: true
            )
        }

    private fun JsonObject.optStringOrNull(key: String): String? =
        (this[key]?.takeIf { it !is JsonNull } as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotBlank() }

    private fun JsonObject.optString(key: String): String =
        (this[key]?.takeIf { it !is JsonNull } as? JsonPrimitive)?.contentOrNull.orEmpty()

    private fun JsonObject.optIntOrNull(key: String): Int? =
        (this[key]?.takeIf { it !is JsonNull } as? JsonPrimitive)?.intOrNull

    private fun JsonObject.optBool(key: String): Boolean? =
        (this[key]?.takeIf { it !is JsonNull } as? JsonPrimitive)?.booleanOrNull

    class Factory(
        private val restClient: MizanBackendRestClient
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            require(modelClass.isAssignableFrom(LedgerCloudViewModel::class.java))
            return LedgerCloudViewModel(restClient) as T
        }
    }
}
