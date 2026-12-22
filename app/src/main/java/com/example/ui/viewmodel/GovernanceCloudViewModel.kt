package com.example.ui.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.example.data.cloud.AndroidExecutionMode
import com.example.data.cloud.MizanBackendClientException
import com.example.data.cloud.MizanBackendRestClient
import com.example.data.cloud.RestDecideApprovalPayload
import com.example.data.cloud.RestEntityContext
import com.example.data.cloud.RestSubmitApprovalPayload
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
import java.util.UUID

/**
 * Batch C2 Part 1 — Android Cloud Governance ViewModel (M45 Approvals + M55 Audit Events + M48 RBAC).
 *
 * Guarantees:
 * - Zero Room/local writes or reads in CLOUD mode; PostgreSQL REST is the sole source of truth.
 * - Zero Float/Double math; monetary amounts remain integer minor-unit strings (amountMinor).
 * - Zero default currency, scale, role, or permission assumptions (CON-13 fail-closed).
 * - Strict session fencing: generation + uid + accountingEntityId + ownerUid == uid + CLOUD launchMode.
 * - Separate loading flags for approvals, decision mutation, audit events, and RBAC catalog.
 * - Re-fetches approvals list strictly after mutation Result.isSuccess; never masks errors.
 */

val APPROVAL_STATUS_FILTERS: List<String> = listOf(
    "pending",
    "approved",
    "rejected",
    "expired",
    "all"
)

val APPROVAL_DOCUMENT_TYPE_FILTERS: List<String> = listOf(
    "all",
    "supplier_invoice",
    "supplier_payment",
    "stock_transfer",
    "expense_claim",
    "depreciation_run",
    "fx_revaluation",
    "remittance_change_request",
    "exchange_rate_proposal"
)

private val APPROVAL_VALID_DOC_TYPES: Set<String> =
    APPROVAL_DOCUMENT_TYPE_FILTERS.filter { it != "all" }.toSet()

private val APPROVAL_VALID_STATUSES: Set<String> =
    setOf("pending", "approved", "rejected", "expired")

private val UUID_REGEX = Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")

data class CloudApprovalItem(
    val id: String,
    val source: String,
    val documentType: String,
    val entityTable: String,
    val documentId: String,
    val documentNumber: String,
    val status: String,
    val workflowStatus: String,
    val summary: String,
    val expectedImpact: String,
    val currencyCode: String?,
    val amountMinor: String?,
    val version: Int?,
    val makerUserId: String,
    val makerName: String,
    val checkerUserId: String?,
    val checkerName: String?,
    val decisionNote: String?,
    val createdAtUtc: String,
    val decidedAtUtc: String?,
    val canCurrentActorDecide: Boolean,
    val supportsReject: Boolean,
    val rejectBlockReason: String?
)

data class CloudAuditEventItem(
    val id: String,
    val siteId: String?,
    val actorUserId: String,
    val actorName: String,
    val actorRole: String,
    val action: String,
    val entityTable: String,
    val entityId: String,
    val documentNumber: String?,
    val summary: String,
    val requestId: String?,
    val createdAtUtc: String
)

data class CloudRbacCatalogSummary(
    val canonicalCount: Int,
    val actorRole: String,
    val actorPermissions: Set<String>,
    val entriesCount: Int
)

data class GovernanceCloudUiState(
    val isLoadingApprovals: Boolean = false,
    val isLoadingApprovalDetail: Boolean = false,
    val loadingDetailId: String? = null,
    val isSubmittingDecision: Boolean = false,
    val isLoadingAudit: Boolean = false,
    val isLoadingRbac: Boolean = false,
    val activeEntityId: String? = null,
    val entityContext: RestEntityContext? = null,
    val rbacCatalog: CloudRbacCatalogSummary? = null,
    val approvals: List<CloudApprovalItem> = emptyList(),
    val approvalsTotalCount: Int = 0,
    val approvalsLimit: Int = 25,
    val approvalsOffset: Int = 0,
    val selectedStatusFilter: String = "pending",
    val selectedDocumentTypeFilter: String = "all",
    val mineOnlyFilter: Boolean = false,
    val approvalDetailsById: Map<String, CloudApprovalItem> = emptyMap(),
    val approvalDetailErrorsById: Map<String, String> = emptyMap(),
    val approvalsErrorCode: String? = null,
    val approvalsErrorMessage: String? = null,
    val decisionErrorCode: String? = null,
    val decisionErrorMessage: String? = null,
    val lastDecisionSuccessMessage: String? = null,
    val lastSubmitSuccessMessage: String? = null,
    val auditEvents: List<CloudAuditEventItem> = emptyList(),
    val auditTotalCount: Int = 0,
    val auditLimit: Int = 25,
    val auditOffset: Int = 0,
    val auditErrorCode: String? = null,
    val auditErrorMessage: String? = null,
    val rbacErrorCode: String? = null,
    val rbacErrorMessage: String? = null,
    val guardErrorCode: String? = null,
    val guardErrorMessage: String? = null,
    val refreshWarning: String? = null
) {
    /**
     * Effective RBAC check: prefers live /rbac/catalog actor_permissions when loaded,
     * otherwise falls back to /context actor.permissions. Never assumes permissions when unloaded.
     */
    fun hasPermission(permission: String): Boolean {
        rbacCatalog?.let { return it.actorPermissions.contains(permission) }
        return entityContext?.actorPermissions?.contains(permission) == true
    }

    val effectiveRoleCode: String?
        get() = rbacCatalog?.actorRole?.takeIf { it.isNotBlank() }
            ?: entityContext?.actorRoleCode?.takeIf { it.isNotBlank() }

    fun hasLoadedPermissions(): Boolean =
        rbacCatalog != null || entityContext != null

    fun currencyScaleFor(code: String?): Int? {
        if (code.isNullOrBlank()) return null
        val upper = code.trim().uppercase()
        val ctx = entityContext ?: return null
        ctx.currencies.firstOrNull { it.code.equals(upper, ignoreCase = true) }?.let { return it.minorUnitScale }
        if (ctx.baseCurrency?.code.equals(upper, ignoreCase = true)) {
            return ctx.baseCurrency?.minorUnitScale
        }
        return null
    }
}

class GovernanceCloudViewModel(
    private val restClient: MizanBackendRestClient
) : ViewModel() {

    private val _uiState = MutableStateFlow(GovernanceCloudUiState())
    val uiState: StateFlow<GovernanceCloudUiState> = _uiState.asStateFlow()

    private var approvalsJob: Job? = null
    private var detailJob: Job? = null
    private var auditJob: Job? = null
    private var rbacJob: Job? = null
    private var currentGeneration: Long = 0L
    private var currentUid: String? = null
    private var currentAccountingEntityId: String? = null

    fun clearOnEntitySwitchOrSignOut() {
        approvalsJob?.cancel()
        approvalsJob = null
        detailJob?.cancel()
        detailJob = null
        auditJob?.cancel()
        auditJob = null
        rbacJob?.cancel()
        rbacJob = null
        currentGeneration++
        currentUid = null
        currentAccountingEntityId = null
        _uiState.value = GovernanceCloudUiState()
    }

    fun clearTransientFeedback() {
        _uiState.update {
            it.copy(
                decisionErrorCode = null,
                decisionErrorMessage = null,
                lastDecisionSuccessMessage = null,
                lastSubmitSuccessMessage = null,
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
                message = "Standalone local/demo mode cannot access Cloud PostgreSQL governance routes."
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
                message = "Only CLOUD_LINKED_ONLINE_CENTRAL mode can execute cloud governance requests."
            )
        }
        return cleanActiveAe to mode
    }

    private fun isStale(generation: Long, uid: String, targetEntityId: String): Boolean =
        currentGeneration != generation || currentUid != uid || currentAccountingEntityId != targetEntityId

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

    private suspend fun ensureContextLoaded(
        targetEntityId: String,
        generation: Long,
        uid: String,
        forceReload: Boolean = false
    ): RestEntityContext {
        val cached = _uiState.value.entityContext
        if (!forceReload && cached != null && cached.accountingEntityId == targetEntityId) {
            return cached
        }
        val ctx = restClient.getEntityContext(targetEntityId)
        if (isStale(generation, uid, targetEntityId)) {
            throw CancellationException("Stale governance context response ignored.")
        }
        _uiState.update { it.copy(activeEntityId = targetEntityId, entityContext = ctx) }
        return ctx
    }

    private fun effectivePermissions(ctx: RestEntityContext): Set<String> {
        val catalog = _uiState.value.rbacCatalog
        return if (catalog != null && currentAccountingEntityId == ctx.accountingEntityId) {
            catalog.actorPermissions
        } else {
            ctx.actorPermissions
        }
    }

    // -------------------------------------------------------------------------
    // M45 — Cloud Approvals Inbox
    // -------------------------------------------------------------------------

    fun launchRefreshApprovals(
        company: CompanyEntity?,
        accountingEntityId: String,
        uid: String,
        launchMode: AppLaunchMode,
        activeCloudEntity: ActiveCloudEntityState?,
        status: String? = _uiState.value.selectedStatusFilter,
        documentType: String? = _uiState.value.selectedDocumentTypeFilter,
        mine: Boolean = _uiState.value.mineOnlyFilter,
        limit: Int = _uiState.value.approvalsLimit,
        offset: Int = _uiState.value.approvalsOffset,
        refreshContextAndRbac: Boolean = true
    ) {
        if (uid.isBlank()) {
            clearOnEntitySwitchOrSignOut()
            _uiState.update {
                it.copy(
                    isLoadingApprovals = false,
                    guardErrorCode = "UNAUTHENTICATED_UID",
                    guardErrorMessage = "Firebase UID is required (fail-closed)."
                )
            }
            return
        }
        approvalsJob?.cancel()
        approvalsJob = viewModelScope.launch {
            loadApprovalsOnline(
                company = company,
                accountingEntityId = accountingEntityId,
                uid = uid,
                launchMode = launchMode,
                activeCloudEntity = activeCloudEntity,
                status = status,
                documentType = documentType,
                mine = mine,
                limit = limit,
                offset = offset,
                refreshContextAndRbac = refreshContextAndRbac
            )
        }
    }

    suspend fun loadApprovalsOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        uid: String,
        launchMode: AppLaunchMode,
        activeCloudEntity: ActiveCloudEntityState?,
        status: String? = "pending",
        documentType: String? = "all",
        mine: Boolean = false,
        limit: Int = 25,
        offset: Int = 0,
        refreshContextAndRbac: Boolean = true
    ): Result<List<CloudApprovalItem>> {
        val (targetEntityId, _) = runCatching {
            validateCloudGuard(company, accountingEntityId, uid, launchMode, activeCloudEntity)
        }.getOrElse { err ->
            val apiErr = err as? MizanBackendClientException
            _uiState.update {
                it.copy(
                    isLoadingApprovals = false,
                    guardErrorCode = apiErr?.code ?: "CLOUD_ENTITY_CONTEXT_REQUIRED",
                    guardErrorMessage = apiErr?.message ?: err.message
                )
            }
            return Result.failure(err)
        }

        val generation = bindSessionGeneration(uid, targetEntityId)
        val safeStatus = status?.trim()?.takeIf { it.isNotEmpty() } ?: "pending"
        val safeDocType = documentType?.trim()?.takeIf { it.isNotEmpty() } ?: "all"
        val safeLimit = limit.coerceIn(1, 200)
        val safeOffset = offset.coerceAtLeast(0)

        _uiState.update {
            it.copy(
                isLoadingApprovals = true,
                activeEntityId = targetEntityId,
                selectedStatusFilter = safeStatus,
                selectedDocumentTypeFilter = safeDocType,
                mineOnlyFilter = mine,
                approvalsLimit = safeLimit,
                approvalsOffset = safeOffset,
                guardErrorCode = null,
                guardErrorMessage = null,
                approvalsErrorCode = null,
                approvalsErrorMessage = null
            )
        }

        return runCatching {
            val ctx = ensureContextLoaded(targetEntityId, generation, uid, forceReload = refreshContextAndRbac)
            var perms = effectivePermissions(ctx)

            if (refreshContextAndRbac && ctx.actorPermissions.contains("role.read")) {
                try {
                    val catalogData = restClient.getRbacCatalog(targetEntityId)
                    if (!isStale(generation, uid, targetEntityId)) {
                        val parsedCatalog = parseRbacCatalog(catalogData)
                        perms = parsedCatalog.actorPermissions
                        _uiState.update {
                            it.copy(
                                rbacCatalog = parsedCatalog,
                                rbacErrorCode = null,
                                rbacErrorMessage = null
                            )
                        }
                    }
                } catch (ce: CancellationException) {
                    throw ce
                } catch (apiErr: MizanBackendClientException) {
                    if (apiErr.httpStatus == 401) throw apiErr
                    if (!isStale(generation, uid, targetEntityId)) {
                        _uiState.update {
                            it.copy(rbacErrorCode = apiErr.code, rbacErrorMessage = apiErr.message)
                        }
                    }
                }
            }

            if (!perms.contains("approval.read")) {
                val forbidden = MizanBackendClientException(
                    code = "FORBIDDEN",
                    httpStatus = 403,
                    message = "Missing permission: approval.read"
                )
                if (!isStale(generation, uid, targetEntityId)) {
                    _uiState.update {
                        it.copy(
                            isLoadingApprovals = false,
                            approvals = emptyList(),
                            approvalsTotalCount = 0,
                            approvalsErrorCode = forbidden.code,
                            approvalsErrorMessage = forbidden.message
                        )
                    }
                }
                throw forbidden
            }

            val data = restClient.listApprovals(
                accountingEntityId = targetEntityId,
                status = safeStatus.takeIf { it != "all" },
                documentType = safeDocType.takeIf { it != "all" },
                mine = mine,
                limit = safeLimit,
                offset = safeOffset
            )
            if (isStale(generation, uid, targetEntityId)) {
                throw CancellationException("Stale approvals list response ignored.")
            }

            val items = parseApprovalItems(data["items"] as? JsonArray ?: JsonArray(emptyList()))
            val total = (data["total_count"] as? JsonPrimitive)?.intOrNull ?: items.size

            _uiState.update {
                it.copy(
                    isLoadingApprovals = false,
                    approvals = items,
                    approvalsTotalCount = total,
                    approvalsErrorCode = null,
                    approvalsErrorMessage = null
                )
            }
            items
        }.onFailure { err ->
            if (err is CancellationException) throw err
            if (isStale(generation, uid, targetEntityId)) return@onFailure
            val apiErr = err as? MizanBackendClientException
            _uiState.update {
                it.copy(
                    isLoadingApprovals = false,
                    approvals = if (apiErr?.httpStatus == 401 || apiErr?.httpStatus == 403) emptyList() else it.approvals,
                    approvalsTotalCount = if (apiErr?.httpStatus == 401 || apiErr?.httpStatus == 403) 0 else it.approvalsTotalCount,
                    approvalsErrorCode = apiErr?.code ?: "APPROVALS_LOAD_FAILED",
                    approvalsErrorMessage = apiErr?.message ?: (err.message ?: "Failed to load approvals.")
                )
            }
        }
    }

    fun launchLoadApprovalDetail(
        company: CompanyEntity?,
        accountingEntityId: String,
        uid: String,
        launchMode: AppLaunchMode,
        activeCloudEntity: ActiveCloudEntityState?,
        approvalId: String
    ) {
        if (uid.isBlank() || approvalId.isBlank()) return
        detailJob?.cancel()
        detailJob = viewModelScope.launch {
            loadApprovalDetailOnline(company, accountingEntityId, uid, launchMode, activeCloudEntity, approvalId)
        }
    }

    suspend fun loadApprovalDetailOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        uid: String,
        launchMode: AppLaunchMode,
        activeCloudEntity: ActiveCloudEntityState?,
        approvalId: String
    ): Result<CloudApprovalItem> {
        val (targetEntityId, _) = runCatching {
            validateCloudGuard(company, accountingEntityId, uid, launchMode, activeCloudEntity)
        }.getOrElse { err ->
            val apiErr = err as? MizanBackendClientException
            _uiState.update {
                it.copy(
                    isLoadingApprovalDetail = false,
                    loadingDetailId = null,
                    guardErrorCode = apiErr?.code ?: "CLOUD_ENTITY_CONTEXT_REQUIRED",
                    guardErrorMessage = apiErr?.message ?: err.message
                )
            }
            return Result.failure(err)
        }

        val cleanId = approvalId.trim()
        if (cleanId.isBlank()) {
            return Result.failure(MizanBackendClientException("VALIDATION_FAILED", 422, "Approval ID is required."))
        }
        val generation = bindSessionGeneration(uid, targetEntityId)
        if (_uiState.value.hasLoadedPermissions() && !_uiState.value.hasPermission("approval.read")) {
            val ex = MizanBackendClientException("FORBIDDEN", 403, "Missing permission: approval.read")
            _uiState.update {
                it.copy(
                    isLoadingApprovalDetail = false,
                    loadingDetailId = null,
                    approvalDetailErrorsById = it.approvalDetailErrorsById + (cleanId to "${ex.code}: ${ex.message}")
                )
            }
            return Result.failure(ex)
        }

        _uiState.update {
            it.copy(
                isLoadingApprovalDetail = true,
                loadingDetailId = cleanId,
                approvalDetailErrorsById = it.approvalDetailErrorsById - cleanId
            )
        }

        return runCatching {
            val data = restClient.getApprovalDetail(targetEntityId, cleanId)
            if (isStale(generation, uid, targetEntityId)) {
                throw CancellationException("Stale approval detail response ignored.")
            }
            val parsed = parseApprovalItem(data)
                ?: throw MizanBackendClientException("INVALID_RESPONSE", 500, "Malformed approval detail payload (fail-closed).")
            _uiState.update {
                it.copy(
                    isLoadingApprovalDetail = false,
                    loadingDetailId = null,
                    approvalDetailsById = it.approvalDetailsById + (cleanId to parsed),
                    approvalDetailErrorsById = it.approvalDetailErrorsById - cleanId
                )
            }
            parsed
        }.onFailure { err ->
            if (err is CancellationException) throw err
            if (isStale(generation, uid, targetEntityId)) return@onFailure
            val apiErr = err as? MizanBackendClientException
            val msg = "${apiErr?.code ?: "DETAIL_FAILED"}: ${apiErr?.message ?: (err.message ?: "Failed to load approval detail.")}"
            _uiState.update {
                it.copy(
                    isLoadingApprovalDetail = false,
                    loadingDetailId = null,
                    approvalDetailErrorsById = it.approvalDetailErrorsById + (cleanId to msg)
                )
            }
        }
    }

    suspend fun submitApprovalRequestOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        uid: String,
        launchMode: AppLaunchMode,
        activeCloudEntity: ActiveCloudEntityState?,
        documentType: String,
        documentId: String,
        note: String? = null,
        idempotencyKey: String = "apr-sub-${UUID.randomUUID()}"
    ): Result<Pair<Int, JsonObject>> {
        val (targetEntityId, mode) = runCatching {
            validateCloudGuard(company, accountingEntityId, uid, launchMode, activeCloudEntity)
        }.getOrElse { err ->
            val apiErr = err as? MizanBackendClientException
            _uiState.update {
                it.copy(
                    isSubmittingDecision = false,
                    decisionErrorCode = apiErr?.code ?: "CLOUD_ENTITY_CONTEXT_REQUIRED",
                    decisionErrorMessage = apiErr?.message ?: err.message
                )
            }
            return Result.failure(err)
        }

        if (_uiState.value.hasLoadedPermissions() && !_uiState.value.hasPermission("approval.submit")) {
            val ex = MizanBackendClientException("FORBIDDEN", 403, "Missing permission: approval.submit")
            _uiState.update { it.copy(isSubmittingDecision = false, decisionErrorCode = ex.code, decisionErrorMessage = ex.message) }
            return Result.failure(ex)
        }

        val cleanType = documentType.trim()
        val cleanDocId = documentId.trim()
        if (cleanType !in APPROVAL_VALID_DOC_TYPES) {
            val ex = MizanBackendClientException("VALIDATION_FAILED", 422, "Unsupported approval document_type: $cleanType")
            _uiState.update { it.copy(isSubmittingDecision = false, decisionErrorCode = ex.code, decisionErrorMessage = ex.message) }
            return Result.failure(ex)
        }
        if (!UUID_REGEX.matches(cleanDocId)) {
            val ex = MizanBackendClientException("VALIDATION_FAILED", 422, "document_id must be a valid UUID.")
            _uiState.update { it.copy(isSubmittingDecision = false, decisionErrorCode = ex.code, decisionErrorMessage = ex.message) }
            return Result.failure(ex)
        }
        val cleanNote = note?.trim()?.takeIf { it.isNotEmpty() }
        if (cleanNote != null && cleanNote.length > 500) {
            val ex = MizanBackendClientException("VALIDATION_FAILED", 422, "Approval note must be 500 characters or fewer.")
            _uiState.update { it.copy(isSubmittingDecision = false, decisionErrorCode = ex.code, decisionErrorMessage = ex.message) }
            return Result.failure(ex)
        }

        val generation = bindSessionGeneration(uid, targetEntityId)
        _uiState.update {
            it.copy(
                isSubmittingDecision = true,
                decisionErrorCode = null,
                decisionErrorMessage = null,
                lastSubmitSuccessMessage = null,
                lastDecisionSuccessMessage = null,
                refreshWarning = null
            )
        }

        return runCatching {
            val result = restClient.submitApprovalRequest(
                accountingEntityId = targetEntityId,
                executionMode = mode,
                idempotencyKey = idempotencyKey,
                payload = RestSubmitApprovalPayload(
                    document_type = cleanType,
                    document_id = cleanDocId,
                    note = cleanNote
                )
            )
            if (isStale(generation, uid, targetEntityId)) {
                throw CancellationException("Stale approval submission response ignored.")
            }
            _uiState.update {
                it.copy(
                    isSubmittingDecision = false,
                    lastSubmitSuccessMessage = "Approval request submitted.",
                    decisionErrorCode = null,
                    decisionErrorMessage = null
                )
            }
            refreshApprovalsAfterMutation(company, targetEntityId, uid, launchMode, activeCloudEntity, generation)
            result
        }.onFailure { err ->
            if (err is CancellationException) throw err
            if (isStale(generation, uid, targetEntityId)) return@onFailure
            val apiErr = err as? MizanBackendClientException
            _uiState.update {
                it.copy(
                    isSubmittingDecision = false,
                    decisionErrorCode = apiErr?.code ?: "APPROVAL_SUBMIT_FAILED",
                    decisionErrorMessage = apiErr?.message ?: (err.message ?: "Failed to submit approval request.")
                )
            }
        }
    }

    suspend fun decideApprovalOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        uid: String,
        launchMode: AppLaunchMode,
        activeCloudEntity: ActiveCloudEntityState?,
        approvalId: String,
        decision: String,
        note: String? = null,
        expectedVersion: Int? = null,
        idempotencyKey: String = "apr-dec-${UUID.randomUUID()}"
    ): Result<Pair<Int, JsonObject>> {
        val (targetEntityId, mode) = runCatching {
            validateCloudGuard(company, accountingEntityId, uid, launchMode, activeCloudEntity)
        }.getOrElse { err ->
            val apiErr = err as? MizanBackendClientException
            _uiState.update {
                it.copy(
                    isSubmittingDecision = false,
                    decisionErrorCode = apiErr?.code ?: "CLOUD_ENTITY_CONTEXT_REQUIRED",
                    decisionErrorMessage = apiErr?.message ?: err.message
                )
            }
            return Result.failure(err)
        }

        val cleanApprovalId = approvalId.trim()
        val cleanDecision = decision.trim().lowercase()
        if (cleanApprovalId.isBlank()) {
            val ex = MizanBackendClientException("VALIDATION_FAILED", 422, "Approval ID is required.")
            _uiState.update { it.copy(isSubmittingDecision = false, decisionErrorCode = ex.code, decisionErrorMessage = ex.message) }
            return Result.failure(ex)
        }
        if (cleanDecision != "approve" && cleanDecision != "reject") {
            val ex = MizanBackendClientException("VALIDATION_FAILED", 422, "Decision must be 'approve' or 'reject'.")
            _uiState.update { it.copy(isSubmittingDecision = false, decisionErrorCode = ex.code, decisionErrorMessage = ex.message) }
            return Result.failure(ex)
        }

        val requiredPerm = if (cleanDecision == "approve") "approval.approve" else "approval.reject"
        if (_uiState.value.hasLoadedPermissions() && !_uiState.value.hasPermission(requiredPerm)) {
            val ex = MizanBackendClientException("FORBIDDEN", 403, "Missing permission: $requiredPerm")
            _uiState.update { it.copy(isSubmittingDecision = false, decisionErrorCode = ex.code, decisionErrorMessage = ex.message) }
            return Result.failure(ex)
        }

        val knownItem = _uiState.value.approvalDetailsById[cleanApprovalId]
            ?: _uiState.value.approvals.firstOrNull { it.id == cleanApprovalId }
        if (knownItem != null) {
            if (!knownItem.canCurrentActorDecide) {
                val ex = MizanBackendClientException(
                    code = "FORBIDDEN",
                    httpStatus = 403,
                    message = "Maker-Checker policy prevents the current actor from deciding this approval."
                )
                _uiState.update { it.copy(isSubmittingDecision = false, decisionErrorCode = ex.code, decisionErrorMessage = ex.message) }
                return Result.failure(ex)
            }
            if (cleanDecision == "reject" && !knownItem.supportsReject) {
                val ex = MizanBackendClientException(
                    code = "CONFLICT",
                    httpStatus = 409,
                    message = knownItem.rejectBlockReason ?: "Rejection is not supported for this approval item."
                )
                _uiState.update { it.copy(isSubmittingDecision = false, decisionErrorCode = ex.code, decisionErrorMessage = ex.message) }
                return Result.failure(ex)
            }
        }

        val cleanNote = note?.trim()?.takeIf { it.isNotEmpty() }
        if (cleanDecision == "reject" && (cleanNote == null || cleanNote.length < 3)) {
            val ex = MizanBackendClientException(
                code = "VALIDATION_FAILED",
                httpStatus = 422,
                message = "Rejection requires a decision note of at least 3 characters."
            )
            _uiState.update { it.copy(isSubmittingDecision = false, decisionErrorCode = ex.code, decisionErrorMessage = ex.message) }
            return Result.failure(ex)
        }
        if (cleanNote != null && cleanNote.length > 500) {
            val ex = MizanBackendClientException("VALIDATION_FAILED", 422, "Decision note must be 500 characters or fewer.")
            _uiState.update { it.copy(isSubmittingDecision = false, decisionErrorCode = ex.code, decisionErrorMessage = ex.message) }
            return Result.failure(ex)
        }

        val effectiveVersion = expectedVersion ?: knownItem?.version
        val generation = bindSessionGeneration(uid, targetEntityId)
        _uiState.update {
            it.copy(
                isSubmittingDecision = true,
                decisionErrorCode = null,
                decisionErrorMessage = null,
                lastDecisionSuccessMessage = null,
                lastSubmitSuccessMessage = null,
                refreshWarning = null
            )
        }

        return runCatching {
            val result = restClient.decideApproval(
                accountingEntityId = targetEntityId,
                approvalId = cleanApprovalId,
                executionMode = mode,
                idempotencyKey = idempotencyKey,
                payload = RestDecideApprovalPayload(
                    decision = cleanDecision,
                    note = cleanNote,
                    expected_version = effectiveVersion
                )
            )
            if (isStale(generation, uid, targetEntityId)) {
                throw CancellationException("Stale approval decision response ignored.")
            }
            val label = if (cleanDecision == "approve") "approved" else "rejected"
            _uiState.update {
                it.copy(
                    isSubmittingDecision = false,
                    lastDecisionSuccessMessage = "Approval $label.",
                    decisionErrorCode = null,
                    decisionErrorMessage = null,
                    approvalDetailsById = it.approvalDetailsById - cleanApprovalId
                )
            }
            refreshApprovalsAfterMutation(company, targetEntityId, uid, launchMode, activeCloudEntity, generation)
            result
        }.onFailure { err ->
            if (err is CancellationException) throw err
            if (isStale(generation, uid, targetEntityId)) return@onFailure
            val apiErr = err as? MizanBackendClientException
            _uiState.update {
                it.copy(
                    isSubmittingDecision = false,
                    decisionErrorCode = apiErr?.code ?: "APPROVAL_DECISION_FAILED",
                    decisionErrorMessage = apiErr?.message ?: (err.message ?: "Failed to record approval decision.")
                )
            }
        }
    }

    private suspend fun refreshApprovalsAfterMutation(
        company: CompanyEntity?,
        targetEntityId: String,
        uid: String,
        launchMode: AppLaunchMode,
        activeCloudEntity: ActiveCloudEntityState?,
        guardGeneration: Long
    ) {
        if (isStale(guardGeneration, uid, targetEntityId)) return
        val snap = _uiState.value
        val refreshResult = loadApprovalsOnline(
            company = company,
            accountingEntityId = targetEntityId,
            uid = uid,
            launchMode = launchMode,
            activeCloudEntity = activeCloudEntity,
            status = snap.selectedStatusFilter,
            documentType = snap.selectedDocumentTypeFilter,
            mine = snap.mineOnlyFilter,
            limit = snap.approvalsLimit,
            offset = snap.approvalsOffset,
            refreshContextAndRbac = false
        )
        if (refreshResult.isFailure && !isStale(guardGeneration, uid, targetEntityId)) {
            val errMsg = refreshResult.exceptionOrNull()?.message ?: "Refresh failed after mutation."
            _uiState.update { it.copy(refreshWarning = errMsg) }
        }
    }

    // -------------------------------------------------------------------------
    // M55 — Cloud Audit Events (Read-Only)
    // -------------------------------------------------------------------------

    fun launchLoadAuditEvents(
        company: CompanyEntity?,
        accountingEntityId: String,
        uid: String,
        launchMode: AppLaunchMode,
        activeCloudEntity: ActiveCloudEntityState?,
        limit: Int = _uiState.value.auditLimit,
        offset: Int = _uiState.value.auditOffset,
        refreshContextAndRbac: Boolean = false
    ) {
        if (uid.isBlank()) {
            clearOnEntitySwitchOrSignOut()
            _uiState.update {
                it.copy(
                    isLoadingAudit = false,
                    guardErrorCode = "UNAUTHENTICATED_UID",
                    guardErrorMessage = "Firebase UID is required (fail-closed)."
                )
            }
            return
        }
        auditJob?.cancel()
        auditJob = viewModelScope.launch {
            loadAuditEventsOnline(
                company = company,
                accountingEntityId = accountingEntityId,
                uid = uid,
                launchMode = launchMode,
                activeCloudEntity = activeCloudEntity,
                limit = limit,
                offset = offset,
                refreshContextAndRbac = refreshContextAndRbac
            )
        }
    }

    suspend fun loadAuditEventsOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        uid: String,
        launchMode: AppLaunchMode,
        activeCloudEntity: ActiveCloudEntityState?,
        limit: Int = 25,
        offset: Int = 0,
        refreshContextAndRbac: Boolean = false
    ): Result<List<CloudAuditEventItem>> {
        val (targetEntityId, _) = runCatching {
            validateCloudGuard(company, accountingEntityId, uid, launchMode, activeCloudEntity)
        }.getOrElse { err ->
            val apiErr = err as? MizanBackendClientException
            _uiState.update {
                it.copy(
                    isLoadingAudit = false,
                    guardErrorCode = apiErr?.code ?: "CLOUD_ENTITY_CONTEXT_REQUIRED",
                    guardErrorMessage = apiErr?.message ?: err.message
                )
            }
            return Result.failure(err)
        }

        val generation = bindSessionGeneration(uid, targetEntityId)
        val safeLimit = limit.coerceIn(1, 200)
        val safeOffset = offset.coerceAtLeast(0)

        _uiState.update {
            it.copy(
                isLoadingAudit = true,
                activeEntityId = targetEntityId,
                auditLimit = safeLimit,
                auditOffset = safeOffset,
                guardErrorCode = null,
                guardErrorMessage = null,
                auditErrorCode = null,
                auditErrorMessage = null
            )
        }

        return runCatching {
            val ctx = ensureContextLoaded(targetEntityId, generation, uid, forceReload = refreshContextAndRbac)
            var perms = effectivePermissions(ctx)

            if (refreshContextAndRbac && ctx.actorPermissions.contains("role.read")) {
                try {
                    val catalogData = restClient.getRbacCatalog(targetEntityId)
                    if (!isStale(generation, uid, targetEntityId)) {
                        val parsedCatalog = parseRbacCatalog(catalogData)
                        perms = parsedCatalog.actorPermissions
                        _uiState.update {
                            it.copy(
                                rbacCatalog = parsedCatalog,
                                rbacErrorCode = null,
                                rbacErrorMessage = null
                            )
                        }
                    }
                } catch (ce: CancellationException) {
                    throw ce
                } catch (apiErr: MizanBackendClientException) {
                    if (apiErr.httpStatus == 401) throw apiErr
                    if (!isStale(generation, uid, targetEntityId)) {
                        _uiState.update {
                            it.copy(rbacErrorCode = apiErr.code, rbacErrorMessage = apiErr.message)
                        }
                    }
                }
            }

            if (!perms.contains("audit_event.read")) {
                val forbidden = MizanBackendClientException(
                    code = "FORBIDDEN",
                    httpStatus = 403,
                    message = "Missing permission: audit_event.read"
                )
                if (!isStale(generation, uid, targetEntityId)) {
                    _uiState.update {
                        it.copy(
                            isLoadingAudit = false,
                            auditEvents = emptyList(),
                            auditTotalCount = 0,
                            auditErrorCode = forbidden.code,
                            auditErrorMessage = forbidden.message
                        )
                    }
                }
                throw forbidden
            }

            val data = restClient.listAuditEvents(
                accountingEntityId = targetEntityId,
                limit = safeLimit,
                offset = safeOffset
            )
            if (isStale(generation, uid, targetEntityId)) {
                throw CancellationException("Stale audit events response ignored.")
            }

            val events = parseAuditEvents(data["events"] as? JsonArray ?: JsonArray(emptyList()))
            val total = (data["total_count"] as? JsonPrimitive)?.intOrNull ?: events.size
            _uiState.update {
                it.copy(
                    isLoadingAudit = false,
                    auditEvents = events,
                    auditTotalCount = total,
                    auditErrorCode = null,
                    auditErrorMessage = null
                )
            }
            events
        }.onFailure { err ->
            if (err is CancellationException) throw err
            if (isStale(generation, uid, targetEntityId)) return@onFailure
            val apiErr = err as? MizanBackendClientException
            _uiState.update {
                it.copy(
                    isLoadingAudit = false,
                    auditEvents = if (apiErr?.httpStatus == 401 || apiErr?.httpStatus == 403) emptyList() else it.auditEvents,
                    auditTotalCount = if (apiErr?.httpStatus == 401 || apiErr?.httpStatus == 403) 0 else it.auditTotalCount,
                    auditErrorCode = apiErr?.code ?: "AUDIT_LOAD_FAILED",
                    auditErrorMessage = apiErr?.message ?: (err.message ?: "Failed to load audit events.")
                )
            }
        }
    }

    // -------------------------------------------------------------------------
    // M48 — Cloud RBAC Catalog (Read-Only)
    // -------------------------------------------------------------------------

    fun launchLoadRbacCatalog(
        company: CompanyEntity?,
        accountingEntityId: String,
        uid: String,
        launchMode: AppLaunchMode,
        activeCloudEntity: ActiveCloudEntityState?
    ) {
        if (uid.isBlank()) return
        rbacJob?.cancel()
        rbacJob = viewModelScope.launch {
            loadRbacCatalogOnline(company, accountingEntityId, uid, launchMode, activeCloudEntity)
        }
    }

    suspend fun loadRbacCatalogOnline(
        company: CompanyEntity?,
        accountingEntityId: String,
        uid: String,
        launchMode: AppLaunchMode,
        activeCloudEntity: ActiveCloudEntityState?
    ): Result<CloudRbacCatalogSummary> {
        val (targetEntityId, _) = runCatching {
            validateCloudGuard(company, accountingEntityId, uid, launchMode, activeCloudEntity)
        }.getOrElse { err ->
            val apiErr = err as? MizanBackendClientException
            _uiState.update {
                it.copy(
                    isLoadingRbac = false,
                    guardErrorCode = apiErr?.code ?: "CLOUD_ENTITY_CONTEXT_REQUIRED",
                    guardErrorMessage = apiErr?.message ?: err.message
                )
            }
            return Result.failure(err)
        }

        val generation = bindSessionGeneration(uid, targetEntityId)
        _uiState.update {
            it.copy(
                isLoadingRbac = true,
                rbacErrorCode = null,
                rbacErrorMessage = null
            )
        }

        return runCatching {
            val ctx = ensureContextLoaded(targetEntityId, generation, uid, forceReload = false)
            if (!ctx.actorPermissions.contains("role.read")) {
                val forbidden = MizanBackendClientException("FORBIDDEN", 403, "Missing permission: role.read")
                if (!isStale(generation, uid, targetEntityId)) {
                    _uiState.update {
                        it.copy(
                            isLoadingRbac = false,
                            rbacCatalog = null,
                            rbacErrorCode = forbidden.code,
                            rbacErrorMessage = forbidden.message
                        )
                    }
                }
                throw forbidden
            }
            val data = restClient.getRbacCatalog(targetEntityId)
            if (isStale(generation, uid, targetEntityId)) {
                throw CancellationException("Stale RBAC catalog response ignored.")
            }
            val summary = parseRbacCatalog(data)
            _uiState.update {
                it.copy(
                    isLoadingRbac = false,
                    rbacCatalog = summary,
                    rbacErrorCode = null,
                    rbacErrorMessage = null
                )
            }
            summary
        }.onFailure { err ->
            if (err is CancellationException) throw err
            if (isStale(generation, uid, targetEntityId)) return@onFailure
            val apiErr = err as? MizanBackendClientException
            _uiState.update {
                it.copy(
                    isLoadingRbac = false,
                    rbacErrorCode = apiErr?.code ?: "RBAC_CATALOG_LOAD_FAILED",
                    rbacErrorMessage = apiErr?.message ?: (err.message ?: "Failed to load RBAC catalog.")
                )
            }
        }
    }

    // -------------------------------------------------------------------------
    // Strict JSON Parsing (Zero Float/Double)
    // -------------------------------------------------------------------------

    private fun parseApprovalItems(array: JsonArray): List<CloudApprovalItem> =
        array.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            parseApprovalItem(obj)
        }

    private fun parseApprovalItem(obj: JsonObject): CloudApprovalItem? {
        val id = obj.optString("id")
        if (id.isBlank()) return null
        val status = obj.optString("status")
        if (status.isNotBlank() && status !in APPROVAL_VALID_STATUSES) return null
        return CloudApprovalItem(
            id = id,
            source = obj.optString("source"),
            documentType = obj.optString("document_type"),
            entityTable = obj.optString("entity_table"),
            documentId = obj.optString("document_id"),
            documentNumber = obj.optString("document_number").ifBlank { id.take(8) },
            status = status,
            workflowStatus = obj.optString("workflow_status"),
            summary = obj.optString("summary"),
            expectedImpact = obj.optString("expected_impact"),
            currencyCode = obj.optStringOrNull("currency_code"),
            amountMinor = obj.optStringOrNull("amount_minor"),
            version = obj.optIntOrNull("version"),
            makerUserId = obj.optString("maker_user_id"),
            makerName = obj.optString("maker_name"),
            checkerUserId = obj.optStringOrNull("checker_user_id"),
            checkerName = obj.optStringOrNull("checker_name"),
            decisionNote = obj.optStringOrNull("decision_note"),
            createdAtUtc = obj.optString("created_at_utc"),
            decidedAtUtc = obj.optStringOrNull("decided_at_utc"),
            canCurrentActorDecide = obj.optBool("can_current_actor_decide") ?: false,
            supportsReject = obj.optBool("supports_reject") ?: false,
            rejectBlockReason = obj.optStringOrNull("reject_block_reason")
        )
    }

    private fun parseAuditEvents(array: JsonArray): List<CloudAuditEventItem> =
        array.mapNotNull { el ->
            val obj = el as? JsonObject ?: return@mapNotNull null
            val id = obj.optString("id")
            if (id.isBlank()) return@mapNotNull null
            CloudAuditEventItem(
                id = id,
                siteId = obj.optStringOrNull("site_id"),
                actorUserId = obj.optString("actor_user_id"),
                actorName = obj.optString("actor_name"),
                actorRole = obj.optString("actor_role"),
                action = obj.optString("action"),
                entityTable = obj.optString("entity_table"),
                entityId = obj.optString("entity_id"),
                documentNumber = obj.optStringOrNull("document_number"),
                summary = obj.optString("summary"),
                requestId = obj.optStringOrNull("request_id"),
                createdAtUtc = obj.optString("created_at_utc")
            )
        }

    private fun parseRbacCatalog(obj: JsonObject): CloudRbacCatalogSummary {
        val permsArray = obj["actor_permissions"] as? JsonArray ?: JsonArray(emptyList())
        val perms = permsArray.mapNotNull { (it as? JsonPrimitive)?.contentOrNull?.takeIf { s -> s.isNotBlank() } }.toSet()
        val catalogArr = obj["catalog"] as? JsonArray
        val canonicalCount = obj.optIntOrNull("canonical_count") ?: (catalogArr?.size ?: 0)
        return CloudRbacCatalogSummary(
            canonicalCount = canonicalCount,
            actorRole = obj.optString("actor_role"),
            actorPermissions = perms,
            entriesCount = catalogArr?.size ?: 0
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
            require(modelClass.isAssignableFrom(GovernanceCloudViewModel::class.java))
            return GovernanceCloudViewModel(restClient) as T
        }
    }
}
