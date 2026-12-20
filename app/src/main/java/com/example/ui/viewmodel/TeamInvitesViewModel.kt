package com.example.ui.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.example.data.cloud.ClaimedInviteResult
import com.example.data.cloud.CloudSyncRepository
import com.example.data.cloud.CloudWorkspaceMember
import com.example.data.local.MizanDatabase
import com.example.data.local.entity.WorkspaceInviteEntity
import com.example.data.prefs.AppLaunchMode
import com.example.data.prefs.MizanPreferences
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FirebaseFirestoreException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class TeamInvitesUiState(
    val isBusy: Boolean = false,
    val lastGeneratedCode: String? = null,
    val statusMessage: String? = null,
    val errorMessage: String? = null
)

/**
 * Modular ViewModel managing 6-digit single-use employee cloud invite codes,
 * joining a business via invite code, and instant owner role/suspension controls.
 */
class TeamInvitesViewModel(
    private val cloudSyncRepo: CloudSyncRepository? = null,
    private val localDb: MizanDatabase,
    private val preferences: MizanPreferences,
    private val enableLegacyFirestoreListener: Boolean = false
) : ViewModel() {

    private val _uiState = MutableStateFlow(TeamInvitesUiState())
    val uiState: StateFlow<TeamInvitesUiState> = _uiState.asStateFlow()

    private val activeCompanyId = MutableStateFlow("")
    private val activeWorkspaceId = MutableStateFlow<String?>(null)

    @OptIn(ExperimentalCoroutinesApi::class)
    val localInvites: StateFlow<List<WorkspaceInviteEntity>> = activeCompanyId
        .flatMapLatest { companyId ->
            if (companyId.isBlank()) flowOf(emptyList())
            else localDb.growthDao().observeWorkspaceInvites(companyId)
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000L), emptyList())

    @OptIn(ExperimentalCoroutinesApi::class)
    val cloudMembers: StateFlow<List<CloudWorkspaceMember>> =
        if (enableLegacyFirestoreListener && cloudSyncRepo != null) {
            activeWorkspaceId
                .flatMapLatest { wsId ->
                    val signedIn = runCatching { FirebaseAuth.getInstance().currentUser != null }.getOrDefault(false)
                    if (!signedIn || wsId.isNullOrBlank()) {
                        flowOf(emptyList())
                    } else {
                        cloudSyncRepo.observeWorkspaceMembers(wsId)
                            .catch { error ->
                                val firestoreError = generateSequence(error) { it.cause }
                                    .filterIsInstance<FirebaseFirestoreException>()
                                    .firstOrNull()
                                if (firestoreError == null && error is CancellationException) throw error
                                emit(emptyList())
                            }
                    }
                }
                .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000L), emptyList())
        } else {
            MutableStateFlow<List<CloudWorkspaceMember>>(emptyList()).asStateFlow()
        }

    fun bindCompany(companyId: String, workspaceId: String?) {
        activeCompanyId.value = companyId
        activeWorkspaceId.value = workspaceId
    }

    fun generateInvite(
        companyId: String,
        employeeNameAr: String,
        role: String,
        branchId: String?
    ) {
        if (employeeNameAr.trim().length < 2) {
            _uiState.update { it.copy(errorMessage = "يرجى إدخال اسم الموظف") }
            return
        }
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, errorMessage = null, statusMessage = null) }
            val company = localDb.ledgerDao().getCompanyById(companyId)
            if (company == null) {
                _uiState.update { it.copy(isBusy = false, errorMessage = "لم يتم العثور على المنشأة") }
                return@launch
            }
            val repo = cloudSyncRepo
            if (repo == null) {
                _uiState.update {
                    it.copy(
                        isBusy = false,
                        errorMessage = "تم تعطيل دعوات Firestore القديمة؛ استخدم إدارة الفريق السحابي (REST /api/v1)"
                    )
                }
                return@launch
            }
            repo.createEmployeeInvite(company, employeeNameAr, role, branchId)
                .onSuccess { invite ->
                    activeWorkspaceId.value = invite.workspaceId
                    _uiState.update {
                        it.copy(
                            isBusy = false,
                            lastGeneratedCode = invite.inviteCode,
                            statusMessage = "تم إنشاء رمز الدعوة (${invite.inviteCode}) للموظف ${invite.employeeNameAr}"
                        )
                    }
                }
                .onFailure { ex ->
                    _uiState.update {
                        it.copy(
                            isBusy = false,
                            errorMessage = ex.localizedMessage ?: "تعذّر إنشاء رمز الدعوة — تأكد من تسجيل الدخول بحساب جوجل واتصال الإنترنت"
                        )
                    }
                }
        }
    }

    fun joinWithInviteCode(code: String, onJoined: (ClaimedInviteResult) -> Unit) {
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, errorMessage = null, statusMessage = null) }
            val repo = cloudSyncRepo
            if (repo == null) {
                _uiState.update {
                    it.copy(
                        isBusy = false,
                        errorMessage = "تم تعطيل دعوات Firestore القديمة؛ استخدم إدارة الفريق السحابي (REST /api/v1)"
                    )
                }
                return@launch
            }
            repo.claimEmployeeInvite(code)
                .onSuccess { result ->
                    preferences.setLaunchMode(AppLaunchMode.CLOUD)
                    preferences.setActiveCompany(result.localCompanyId)
                    val users = localDb.enterpriseDao().getLocalUsers(result.localCompanyId)
                    users.firstOrNull()?.let { preferences.setActiveUser(it.id) }
                    _uiState.update {
                        it.copy(
                            isBusy = false,
                            statusMessage = "تم الانضمام بنجاح إلى ${result.companyNameAr}"
                        )
                    }
                    onJoined(result)
                }
                .onFailure { ex ->
                    _uiState.update {
                        it.copy(
                            isBusy = false,
                            errorMessage = ex.localizedMessage ?: "تعذّر تفعيل رمز الدعوة"
                        )
                    }
                }
        }
    }

    fun revokeInvite(invite: WorkspaceInviteEntity) {
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, errorMessage = null) }
            val repo = cloudSyncRepo
            if (repo == null) {
                _uiState.update {
                    it.copy(
                        isBusy = false,
                        errorMessage = "تم تعطيل دعوات Firestore القديمة؛ استخدم إدارة الفريق السحابي (REST /api/v1)"
                    )
                }
                return@launch
            }
            repo.revokeEmployeeInvite(invite.id, invite.inviteCode)
                .onSuccess {
                    _uiState.update { it.copy(isBusy = false, statusMessage = "تم إلغاء رمز الدعوة بنجاح") }
                }
                .onFailure { ex ->
                    _uiState.update { it.copy(isBusy = false, errorMessage = ex.localizedMessage ?: "تعذّر إلغاء الدعوة") }
                }
        }
    }

    fun updateMemberRoleAndActive(
        workspaceId: String,
        memberUid: String,
        role: String,
        active: Boolean,
        branchId: String = ""
    ) {
        viewModelScope.launch {
            _uiState.update { it.copy(isBusy = true, errorMessage = null) }
            val repo = cloudSyncRepo
            if (repo == null) {
                _uiState.update {
                    it.copy(
                        isBusy = false,
                        errorMessage = "تم تعطيل دعوات Firestore القديمة؛ استخدم إدارة الفريق السحابي (REST /api/v1)"
                    )
                }
                return@launch
            }
            repo.updateCloudMemberStatusAndRole(workspaceId, memberUid, role, active, branchId)
                .onSuccess {
                    _uiState.update {
                        it.copy(
                            isBusy = false,
                            statusMessage = if (active) "تم تحديث صلاحية الموظف" else "تم إيقاف حساب الموظف فوراً"
                        )
                    }
                }
                .onFailure { ex ->
                    _uiState.update { it.copy(isBusy = false, errorMessage = ex.localizedMessage ?: "تعذّر تحديث بيانات الموظف") }
                }
        }
    }

    fun clearFeedback() {
        _uiState.update { it.copy(errorMessage = null, statusMessage = null) }
    }

    class Factory(
        private val cloudSyncRepo: CloudSyncRepository? = null,
        private val localDb: MizanDatabase,
        private val preferences: MizanPreferences,
        private val enableLegacyFirestoreListener: Boolean = false
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            return TeamInvitesViewModel(
                cloudSyncRepo = cloudSyncRepo,
                localDb = localDb,
                preferences = preferences,
                enableLegacyFirestoreListener = enableLegacyFirestoreListener
            ) as T
        }
    }
}
