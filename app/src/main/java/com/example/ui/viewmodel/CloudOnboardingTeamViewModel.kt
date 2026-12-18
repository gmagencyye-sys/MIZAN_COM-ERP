package com.example.ui.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.example.data.cloud.CloudAcceptInvitationResult
import com.example.data.cloud.CloudAccountingEntitySummary
import com.example.data.cloud.CloudEntityProfileMode
import com.example.data.cloud.CloudInvitationRecord
import com.example.data.cloud.CloudMemberRecord
import com.example.data.cloud.CloudOnboardingBootstrapRequest
import com.example.data.cloud.CloudOnboardingBootstrapResult
import com.example.data.cloud.CloudPendingInvitation
import com.example.data.cloud.CloudPrincipalProfile
import com.example.data.cloud.CloudWorkspaceSummary
import com.example.data.cloud.MizanBackendClientException
import com.example.data.cloud.MizanBackendRestClient
import com.example.data.cloud.acceptInvitation
import com.example.data.cloud.bootstrapOnboarding
import com.example.data.cloud.createInvitation
import com.example.data.cloud.getMyWorkspaces
import com.example.data.cloud.listInvitations
import com.example.data.cloud.listMembers
import com.example.data.cloud.revokeInvitation
import com.example.data.cloud.updateEntityProfileMode
import com.example.data.cloud.updateMember
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * Isolated Wave 2B-2 Cloud Onboarding, Workspaces & Team Invitations ViewModel.
 *
 * Security & Concurrency Guards (Wave 1A-2 / ADR-023):
 * - Mandatory non-blank `uid` (fails closed with UNAUTHENTICATED_UID, 0 network calls).
 * - `inFlightJob?.cancel()` called ONLY at launch/clear sites (never self-cancels).
 * - Every success and failure state write guarded by `(generation, uid, accountingEntityId)`.
 * - Always rethrows `CancellationException`.
 * - One-time `createdInviteToken` lives strictly in memory and is wiped on dismiss/switch/sign-out.
 * - Never touches Room local entities (`LOCAL_COMMITTED` untouched).
 */
data class CloudOnboardingTeamUiState(
    val isLoading: Boolean = false,
    val isSubmitting: Boolean = false,
    val requiresOnboarding: Boolean = false,
    val principal: CloudPrincipalProfile? = null,
    val workspaces: List<CloudWorkspaceSummary> = emptyList(),
    val pendingInvitations: List<CloudPendingInvitation> = emptyList(),
    val selectedWorkspaceId: String? = null,
    val selectedEntityId: String? = null,
    val members: List<CloudMemberRecord> = emptyList(),
    val invitations: List<CloudInvitationRecord> = emptyList(),
    /** Ephemeral one-time invite token returned ONLY on initial 201 creation. */
    val createdInviteToken: String? = null,
    val createdInviteEmail: String? = null,
    val lastBootstrapResult: CloudOnboardingBootstrapResult? = null,
    val lastAcceptResult: CloudAcceptInvitationResult? = null,
    val infoMessage: String? = null,
    val errorCode: String? = null,
    val errorDetailCode: String? = null,
    val errorMessage: String? = null
) {
    val allEntities: List<CloudAccountingEntitySummary>
        get() = workspaces.flatMap { it.accountingEntities }

    val selectedEntity: CloudAccountingEntitySummary?
        get() = allEntities.firstOrNull { it.id == selectedEntityId }
}

class CloudOnboardingTeamViewModel(
    private val restClient: MizanBackendRestClient
) : ViewModel() {

    private val _uiState = MutableStateFlow(CloudOnboardingTeamUiState())
    val uiState: StateFlow<CloudOnboardingTeamUiState> = _uiState.asStateFlow()

    private var inFlightJob: Job? = null
    private var currentGeneration: Long = 0L
    private var currentUid: String? = null
    private var currentAccountingEntityId: String? = null

    fun clearOnEntitySwitchOrSignOut() {
        inFlightJob?.cancel()
        inFlightJob = null
        currentGeneration++
        currentUid = null
        currentAccountingEntityId = null
        _uiState.value = CloudOnboardingTeamUiState()
    }

    fun dismissCreatedInviteToken() {
        _uiState.update { it.copy(createdInviteToken = null, createdInviteEmail = null) }
    }

    fun clearFeedback() {
        _uiState.update {
            it.copy(infoMessage = null, errorCode = null, errorDetailCode = null, errorMessage = null)
        }
    }

    fun selectActiveCloudEntity(workspaceId: String?, accountingEntityId: String?) {
        val nextAe = accountingEntityId?.trim()?.takeIf { it.isNotEmpty() }
        if (nextAe != currentAccountingEntityId) {
            currentAccountingEntityId = nextAe
            _uiState.update {
                it.copy(
                    selectedWorkspaceId = workspaceId?.takeIf { ws -> ws.isNotBlank() },
                    selectedEntityId = nextAe,
                    members = emptyList(),
                    invitations = emptyList(),
                    createdInviteToken = null,
                    createdInviteEmail = null,
                    errorCode = null,
                    errorDetailCode = null,
                    errorMessage = null
                )
            }
        }
    }

    private fun failUnauthenticated(): MizanBackendClientException {
        clearOnEntitySwitchOrSignOut()
        val ex = MizanBackendClientException(
            code = "UNAUTHENTICATED_UID",
            httpStatus = 401,
            message = "Authenticated Firebase UID is required (fail-closed)."
        )
        _uiState.update {
            it.copy(
                isLoading = false,
                isSubmitting = false,
                errorCode = ex.code,
                errorDetailCode = null,
                errorMessage = ex.message
            )
        }
        return ex
    }

    private fun isActiveSession(generation: Long, uid: String, aeId: String?): Boolean =
        currentGeneration == generation && currentUid == uid && currentAccountingEntityId == aeId

    private fun recordErrorIfActive(generation: Long, uid: String, aeId: String?, err: Throwable) {
        if (err is CancellationException) throw err
        if (!isActiveSession(generation, uid, aeId)) return
        val apiEx = err as? MizanBackendClientException
        _uiState.update {
            it.copy(
                isLoading = false,
                isSubmitting = false,
                errorCode = apiEx?.code ?: "CLOUD_ERROR",
                errorDetailCode = apiEx?.detailCode,
                errorMessage = apiEx?.message ?: (err.message ?: "Unexpected cloud error.")
            )
        }
    }

    fun launchRefreshWorkspaces(uid: String) {
        if (uid.isBlank()) {
            failUnauthenticated()
            return
        }
        inFlightJob?.cancel()
        val generation = ++currentGeneration
        currentUid = uid
        val aeId = currentAccountingEntityId
        inFlightJob = viewModelScope.launch {
            runLoadWorkspaces(uid, generation, aeId)
        }
    }

    suspend fun loadWorkspaces(uid: String): Result<Unit> {
        if (uid.isBlank()) {
            return Result.failure(failUnauthenticated())
        }
        if (currentUid != null && currentUid != uid) {
            clearOnEntitySwitchOrSignOut()
        }
        val generation = ++currentGeneration
        currentUid = uid
        val aeId = currentAccountingEntityId
        return runLoadWorkspaces(uid, generation, aeId)
    }

    private suspend fun runLoadWorkspaces(uid: String, generation: Long, aeId: String?): Result<Unit> {
        _uiState.update { it.copy(isLoading = true, errorCode = null, errorDetailCode = null, errorMessage = null) }
        return try {
            val res = restClient.getMyWorkspaces()
            if (!isActiveSession(generation, uid, aeId)) {
                throw CancellationException("Stale workspace response ignored after session switch.")
            }
            val firstEntity = res.workspaces.flatMap { it.accountingEntities }.firstOrNull()
            val chosenAeId = res.workspaces
                .flatMap { it.accountingEntities }
                .firstOrNull { it.id == aeId }?.id
                ?: firstEntity?.id
            val chosenWsId = res.workspaces
                .firstOrNull { ws -> ws.accountingEntities.any { it.id == chosenAeId } }?.id
                ?: res.workspaces.firstOrNull()?.id
            currentAccountingEntityId = chosenAeId
            _uiState.update {
                it.copy(
                    isLoading = false,
                    requiresOnboarding = res.requiresOnboarding,
                    principal = res.principal,
                    workspaces = res.workspaces,
                    pendingInvitations = res.pendingInvitations,
                    selectedWorkspaceId = chosenWsId,
                    selectedEntityId = chosenAeId,
                    errorCode = null,
                    errorDetailCode = null,
                    errorMessage = null
                )
            }
            Result.success(Unit)
        } catch (err: Throwable) {
            recordErrorIfActive(generation, uid, aeId, err)
            Result.failure(err)
        }
    }

    suspend fun bootstrapEntity(
        uid: String,
        request: CloudOnboardingBootstrapRequest,
        idempotencyKey: String
    ): Result<CloudOnboardingBootstrapResult> {
        if (uid.isBlank()) return Result.failure(failUnauthenticated())
        if (request.baseCurrencyCode.trim().length != 3) {
            val ex = MizanBackendClientException(
                code = "VALIDATION_FAILED",
                httpStatus = 422,
                message = "Please select an explicit ISO-4217 base currency."
            )
            _uiState.update { it.copy(errorCode = ex.code, errorMessage = ex.message) }
            return Result.failure(ex)
        }
        val generation = ++currentGeneration
        currentUid = uid
        val aeBefore = currentAccountingEntityId
        _uiState.update { it.copy(isSubmitting = true, infoMessage = null, errorCode = null, errorDetailCode = null, errorMessage = null) }
        return try {
            val created = restClient.bootstrapOnboarding(request, idempotencyKey)
            if (!isActiveSession(generation, uid, aeBefore)) {
                throw CancellationException("Stale onboarding response ignored.")
            }
            currentAccountingEntityId = created.accountingEntityId
            _uiState.update {
                it.copy(
                    isSubmitting = false,
                    requiresOnboarding = false,
                    selectedWorkspaceId = created.workspaceId,
                    selectedEntityId = created.accountingEntityId,
                    lastBootstrapResult = created,
                    infoMessage = if (created.replayed) "Idempotent replay returned existing entity." else "Entity created: ${created.entityName} (${created.baseCurrencyCode})"
                )
            }
            Result.success(created)
        } catch (err: Throwable) {
            recordErrorIfActive(generation, uid, aeBefore, err)
            Result.failure(err)
        }
    }

    suspend fun acceptTeamInvitation(
        uid: String,
        inviteToken: String,
        displayName: String? = null
    ): Result<CloudAcceptInvitationResult> {
        if (uid.isBlank()) return Result.failure(failUnauthenticated())
        val generation = ++currentGeneration
        currentUid = uid
        val aeBefore = currentAccountingEntityId
        _uiState.update { it.copy(isSubmitting = true, infoMessage = null, errorCode = null, errorDetailCode = null, errorMessage = null) }
        return try {
            val accepted = restClient.acceptInvitation(inviteToken = inviteToken, displayName = displayName)
            if (!isActiveSession(generation, uid, aeBefore)) {
                throw CancellationException("Stale invite acceptance ignored.")
            }
            currentAccountingEntityId = accepted.accountingEntityId
            _uiState.update {
                it.copy(
                    isSubmitting = false,
                    requiresOnboarding = false,
                    selectedWorkspaceId = accepted.workspaceId,
                    selectedEntityId = accepted.accountingEntityId,
                    lastAcceptResult = accepted,
                    infoMessage = "Joined ${accepted.accountingEntityName} as ${accepted.roleCode}."
                )
            }
            Result.success(accepted)
        } catch (err: Throwable) {
            recordErrorIfActive(generation, uid, aeBefore, err)
            Result.failure(err)
        }
    }

    fun launchRefreshTeam(uid: String, accountingEntityId: String) {
        if (uid.isBlank()) {
            failUnauthenticated()
            return
        }
        inFlightJob?.cancel()
        val generation = ++currentGeneration
        currentUid = uid
        currentAccountingEntityId = accountingEntityId
        inFlightJob = viewModelScope.launch {
            runLoadTeam(uid, accountingEntityId, generation)
        }
    }

    suspend fun loadTeam(uid: String, accountingEntityId: String): Result<Unit> {
        if (uid.isBlank()) return Result.failure(failUnauthenticated())
        if ((currentUid != null && currentUid != uid) || (currentAccountingEntityId != null && currentAccountingEntityId != accountingEntityId)) {
            _uiState.update {
                it.copy(members = emptyList(), invitations = emptyList(), createdInviteToken = null, createdInviteEmail = null)
            }
        }
        val generation = ++currentGeneration
        currentUid = uid
        currentAccountingEntityId = accountingEntityId
        return runLoadTeam(uid, accountingEntityId, generation)
    }

    private suspend fun runLoadTeam(uid: String, accountingEntityId: String, generation: Long): Result<Unit> {
        _uiState.update { it.copy(isLoading = true, selectedEntityId = accountingEntityId, errorCode = null, errorDetailCode = null, errorMessage = null) }
        return try {
            val members = restClient.listMembers(accountingEntityId)
            if (!isActiveSession(generation, uid, accountingEntityId)) {
                throw CancellationException("Stale team members response ignored.")
            }
            val invites = restClient.listInvitations(accountingEntityId)
            if (!isActiveSession(generation, uid, accountingEntityId)) {
                throw CancellationException("Stale invitations response ignored.")
            }
            _uiState.update {
                it.copy(isLoading = false, members = members, invitations = invites)
            }
            Result.success(Unit)
        } catch (err: Throwable) {
            recordErrorIfActive(generation, uid, accountingEntityId, err)
            Result.failure(err)
        }
    }

    suspend fun inviteMember(
        uid: String,
        accountingEntityId: String,
        invitedEmail: String,
        roleCode: String,
        expiresInHours: Int = 72,
        idempotencyKey: String
    ): Result<CloudInvitationRecord> {
        if (uid.isBlank()) return Result.failure(failUnauthenticated())
        val generation = ++currentGeneration
        currentUid = uid
        currentAccountingEntityId = accountingEntityId
        _uiState.update { it.copy(isSubmitting = true, createdInviteToken = null, createdInviteEmail = null, errorCode = null, errorDetailCode = null, errorMessage = null) }
        return try {
            val created = restClient.createInvitation(
                accountingEntityId = accountingEntityId,
                invitedEmail = invitedEmail,
                roleCode = roleCode,
                expiresInHours = expiresInHours,
                idempotencyKey = idempotencyKey
            )
            if (!isActiveSession(generation, uid, accountingEntityId)) {
                throw CancellationException("Stale invite creation ignored.")
            }
            _uiState.update { cur ->
                val nextInvites = listOf(created.copy(oneTimeInviteToken = null)) +
                    cur.invitations.filterNot { it.id == created.id }
                cur.copy(
                    isSubmitting = false,
                    invitations = nextInvites,
                    createdInviteToken = if (!created.tokenRedactedOnReplay) created.oneTimeInviteToken else null,
                    createdInviteEmail = if (!created.tokenRedactedOnReplay && created.oneTimeInviteToken != null) created.invitedEmail else null,
                    infoMessage = if (created.tokenRedactedOnReplay) "Replayed invitation (token redacted for security)." else "Invitation created."
                )
            }
            Result.success(created)
        } catch (err: Throwable) {
            recordErrorIfActive(generation, uid, accountingEntityId, err)
            Result.failure(err)
        }
    }

    suspend fun revokeTeamInvitation(
        uid: String,
        accountingEntityId: String,
        invitationId: String
    ): Result<String> {
        if (uid.isBlank()) return Result.failure(failUnauthenticated())
        val generation = ++currentGeneration
        currentUid = uid
        currentAccountingEntityId = accountingEntityId
        _uiState.update { it.copy(isSubmitting = true, errorCode = null, errorDetailCode = null, errorMessage = null) }
        return try {
            val status = restClient.revokeInvitation(accountingEntityId, invitationId)
            if (!isActiveSession(generation, uid, accountingEntityId)) {
                throw CancellationException("Stale revoke invitation response ignored.")
            }
            _uiState.update { cur ->
                cur.copy(
                    isSubmitting = false,
                    invitations = cur.invitations.map { if (it.id == invitationId) it.copy(status = status) else it },
                    infoMessage = "Invitation revoked."
                )
            }
            Result.success(status)
        } catch (err: Throwable) {
            recordErrorIfActive(generation, uid, accountingEntityId, err)
            Result.failure(err)
        }
    }

    suspend fun updateTeamMember(
        uid: String,
        accountingEntityId: String,
        membershipId: String,
        roleCode: String? = null,
        status: String? = null
    ): Result<CloudMemberRecord> {
        if (uid.isBlank()) return Result.failure(failUnauthenticated())
        val generation = ++currentGeneration
        currentUid = uid
        currentAccountingEntityId = accountingEntityId
        _uiState.update { it.copy(isSubmitting = true, errorCode = null, errorDetailCode = null, errorMessage = null) }
        return try {
            val updated = restClient.updateMember(accountingEntityId, membershipId, roleCode = roleCode, status = status)
            if (!isActiveSession(generation, uid, accountingEntityId)) {
                throw CancellationException("Stale member update response ignored.")
            }
            _uiState.update { cur ->
                cur.copy(
                    isSubmitting = false,
                    members = cur.members.map {
                        if (it.membershipId == membershipId) {
                            it.copy(roleCode = updated.roleCode, status = updated.status, updatedAtUtc = updated.updatedAtUtc)
                        } else it
                    },
                    infoMessage = "Member updated."
                )
            }
            Result.success(updated)
        } catch (err: Throwable) {
            recordErrorIfActive(generation, uid, accountingEntityId, err)
            Result.failure(err)
        }
    }

    suspend fun changeProfileMode(
        uid: String,
        accountingEntityId: String,
        nextMode: CloudEntityProfileMode
    ): Result<CloudEntityProfileMode> {
        if (uid.isBlank()) return Result.failure(failUnauthenticated())
        val generation = ++currentGeneration
        currentUid = uid
        currentAccountingEntityId = accountingEntityId
        _uiState.update { it.copy(isSubmitting = true, errorCode = null, errorDetailCode = null, errorMessage = null) }
        return try {
            val applied = restClient.updateEntityProfileMode(accountingEntityId, nextMode)
            if (!isActiveSession(generation, uid, accountingEntityId)) {
                throw CancellationException("Stale profile mode update ignored.")
            }
            _uiState.update { cur ->
                val nextWorkspaces = cur.workspaces.map { ws ->
                    ws.copy(
                        accountingEntities = ws.accountingEntities.map { ae ->
                            if (ae.id == accountingEntityId) ae.copy(entityProfileMode = applied) else ae
                        }
                    )
                }
                cur.copy(
                    isSubmitting = false,
                    workspaces = nextWorkspaces,
                    infoMessage = "Profile mode updated to ${applied.wireValue}."
                )
            }
            Result.success(applied)
        } catch (err: Throwable) {
            recordErrorIfActive(generation, uid, accountingEntityId, err)
            Result.failure(err)
        }
    }

    class Factory(
        private val restClient: MizanBackendRestClient
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            return CloudOnboardingTeamViewModel(restClient) as T
        }
    }
}
