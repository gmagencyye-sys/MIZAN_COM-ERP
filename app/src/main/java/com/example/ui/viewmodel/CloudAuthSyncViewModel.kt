package com.example.ui.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.example.data.cloud.CloudSyncRepository
import com.example.data.cloud.CloudWorkspace
import com.example.data.cloud.authStateFlow
import com.example.data.local.MizanDatabase
import com.example.data.prefs.AppLaunchMode
import com.example.data.prefs.MizanPreferences
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseUser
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
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class CloudSyncUiState(
    val isSignedIn: Boolean = false,
    val userUid: String? = null,
    val userEmail: String? = null,
    val userDisplayName: String? = null,
    val workspaces: List<CloudWorkspace> = emptyList(),
    val isSyncing: Boolean = false,
    val lastSyncSummary: String? = null,
    val errorMessage: String? = null
)

/**
 * Modular ViewModel managing Google Auth state observation, Zero-Loss Local-to-Cloud upgrade,
 * and real-time Firestore workspace synchronization.
 */
class CloudAuthSyncViewModel(
    private val cloudSyncRepo: CloudSyncRepository? = null,
    private val localDb: MizanDatabase,
    private val preferences: MizanPreferences,
    private val auth: FirebaseAuth? = null,
    private val enableLegacyFirestoreListener: Boolean = false
) : ViewModel() {

    private val _status = MutableStateFlow(CloudSyncUiState())
    val status: StateFlow<CloudSyncUiState> = _status.asStateFlow()

    private val resolvedAuth: FirebaseAuth? =
        if (enableLegacyFirestoreListener) (auth ?: runCatching { FirebaseAuth.getInstance() }.getOrNull()) else null

    val currentUser: StateFlow<FirebaseUser?> =
        if (enableLegacyFirestoreListener && resolvedAuth != null) {
            resolvedAuth.authStateFlow()
                .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000L), resolvedAuth.currentUser)
        } else {
            MutableStateFlow<FirebaseUser?>(null).asStateFlow()
        }

    @OptIn(ExperimentalCoroutinesApi::class)
    val cloudWorkspaces: StateFlow<List<CloudWorkspace>> =
        if (enableLegacyFirestoreListener && cloudSyncRepo != null) {
            currentUser
                .flatMapLatest { user ->
                    if (user == null || user.uid.isBlank()) {
                        flowOf(emptyList())
                    } else {
                        cloudSyncRepo.observeUserWorkspaces(user.uid)
                            .catch { error ->
                                val firestoreError = generateSequence(error) { it.cause }
                                    .filterIsInstance<FirebaseFirestoreException>()
                                    .firstOrNull()
                                if (firestoreError == null && error is CancellationException) throw error
                                _status.update {
                                    it.copy(errorMessage = (firestoreError ?: error).localizedMessage ?: "تعذّر مزامنة مساحات العمل السحابية")
                                }
                                emit(emptyList())
                            }
                    }
                }
                .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000L), emptyList())
        } else {
            MutableStateFlow<List<CloudWorkspace>>(emptyList()).asStateFlow()
        }

    init {
        if (enableLegacyFirestoreListener) {
            viewModelScope.launch {
                currentUser.collect { user ->
                    _status.update {
                        it.copy(
                            isSignedIn = user != null,
                            userUid = user?.uid,
                            userEmail = user?.email,
                            userDisplayName = user?.displayName
                        )
                    }
                }
            }
            viewModelScope.launch {
                cloudWorkspaces.collect { list ->
                    _status.update { it.copy(workspaces = list) }
                }
            }
        }
    }

    /**
     * Zero-Loss Upgrade: Syncs the active local company and all its ledger entries, invoices, and branches
     * to Firebase Firestore without deleting or resetting any local data.
     */
    fun syncActiveCompanyToCloud(companyId: String, onDone: (String) -> Unit = {}) {
        viewModelScope.launch {
            _status.update { it.copy(isSyncing = true, errorMessage = null) }
            val company = localDb.ledgerDao().getCompanyById(companyId)
            if (company == null) {
                _status.update { it.copy(isSyncing = false, errorMessage = "لم يتم العثور على المنشأة النشطة") }
                return@launch
            }
            if (company.isDemo) {
                _status.update { it.copy(isSyncing = false, errorMessage = "الوضع التجريبي معزول ولا يُرفع إلى السحابة؛ أنشئ منشأة حقيقية أولاً") }
                return@launch
            }
            val repo = cloudSyncRepo
            if (repo == null) {
                _status.update {
                    it.copy(
                        isSyncing = false,
                        errorMessage = "تم تعطيل مزامنة Firestore القديمة؛ استخدم الإعداد السحابي الموحّد (REST /api/v1)"
                    )
                }
                return@launch
            }
            repo.syncLocalCompanyToCloud(company)
                .onSuccess { summary ->
                    preferences.setLaunchMode(AppLaunchMode.CLOUD)
                    val msg = "تمت المزامنة السحابية بنجاح: ${summary.uploadedEntriesCount} قيد، ${summary.uploadedInvoicesCount} فاتورة، ${summary.uploadedBranchesCount} فرع"
                    _status.update {
                        it.copy(
                            isSyncing = false,
                            lastSyncSummary = msg,
                            errorMessage = null
                        )
                    }
                    onDone(msg)
                }
                .onFailure { ex ->
                    _status.update {
                        it.copy(
                            isSyncing = false,
                            errorMessage = ex.localizedMessage ?: "تعذّرت المزامنة السحابية، بياناتك محفوظة محلياً بأمان"
                        )
                    }
                }
        }
    }

    /**
     * Checks if the Google-signed-in user already owns/belongs to a Cloud Workspace (e.g. after reinstall).
     * If found, auto-restores it locally and opens Dashboard directly; otherwise triggers first-time setup wizard.
     */
    fun tryAutoRestoreCloudWorkspaceOnSignIn(
        onRestored: () -> Unit,
        onNoWorkspaceFound: () -> Unit
    ) {
        viewModelScope.launch {
            _status.update { it.copy(isSyncing = true, errorMessage = null) }
            val repo = cloudSyncRepo
            if (repo == null) {
                _status.update { it.copy(isSyncing = false) }
                onNoWorkspaceFound()
                return@launch
            }
            repo.restoreCloudWorkspacesAfterReinstall()
                .onSuccess { restored ->
                    if (restored != null) {
                        val (_, localCompanyId) = restored
                        preferences.setActiveCompany(localCompanyId)
                        preferences.setLaunchMode(AppLaunchMode.CLOUD)
                        _status.update {
                            it.copy(
                                isSyncing = false,
                                lastSyncSummary = "مرحباً بعودتك! تم استعادة منشأتك السحابية تلقائياً."
                            )
                        }
                        onRestored()
                    } else {
                        _status.update { it.copy(isSyncing = false) }
                        onNoWorkspaceFound()
                    }
                }
                .onFailure {
                    _status.update { it.copy(isSyncing = false) }
                    onNoWorkspaceFound()
                }
        }
    }

    fun clearError() {
        _status.update { it.copy(errorMessage = null) }
    }

    class Factory(
        private val cloudSyncRepo: CloudSyncRepository? = null,
        private val localDb: MizanDatabase,
        private val preferences: MizanPreferences,
        private val enableLegacyFirestoreListener: Boolean = false
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            return CloudAuthSyncViewModel(
                cloudSyncRepo = cloudSyncRepo,
                localDb = localDb,
                preferences = preferences,
                enableLegacyFirestoreListener = enableLegacyFirestoreListener
            ) as T
        }
    }
}
