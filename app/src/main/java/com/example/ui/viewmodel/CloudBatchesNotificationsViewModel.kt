package com.example.ui.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import com.example.data.cloud.CloudBarcodeLookupResult
import com.example.data.cloud.CloudCreateBarcodeRequest
import com.example.data.cloud.CloudCreateBatchRequest
import com.example.data.cloud.CloudEvaluateAlertsResult
import com.example.data.cloud.CloudFefoAllocatePreviewResult
import com.example.data.cloud.CloudItemBarcode
import com.example.data.cloud.CloudItemBatch
import com.example.data.cloud.CloudNotificationItem
import com.example.data.cloud.CloudNotificationPreferences
import com.example.data.cloud.CloudUpdateBatchRequest
import com.example.data.cloud.CloudUpdateNotificationPreferencesRequest
import com.example.data.cloud.MizanBackendClientException
import com.example.data.cloud.MizanBackendRestClient
import com.example.data.cloud.Wave2bNotificationCatalog
import com.example.data.cloud.addItemBarcode
import com.example.data.cloud.createBatch
import com.example.data.cloud.dismissNotification
import com.example.data.cloud.evaluateEntityAlerts
import com.example.data.cloud.getNotificationPreferences
import com.example.data.cloud.listBatches
import com.example.data.cloud.listNotifications
import com.example.data.cloud.lookupItemByBarcode
import com.example.data.cloud.markAllNotificationsRead
import com.example.data.cloud.markNotificationRead
import com.example.data.cloud.previewFefoAllocation
import com.example.data.cloud.updateBatch
import com.example.data.cloud.updateNotificationPreferences
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * Isolated Wave 2B-2 Cloud Barcodes, Batches/Expiry (FEFO) & Notifications ViewModel.
 *
 * Security & Concurrency Guards (Wave 1A-2 / ADR-023):
 * - Mandatory non-blank `uid` (fails closed with UNAUTHENTICATED_UID, 0 network calls).
 * - `inFlightJob?.cancel()` called ONLY at launch/clear sites (never self-cancels).
 * - Every success and failure state write guarded by `(generation, uid, accountingEntityId)`.
 * - Always rethrows `CancellationException`.
 * - Enforces SECURITY_ALERT and in_app lock true even when global_enabled = false.
 * - Zero Room writes (cloud state stays purely in memory).
 */
data class CloudBatchesNotificationsUiState(
    val isLoading: Boolean = false,
    val isSubmitting: Boolean = false,
    val activeEntityId: String? = null,
    val lookupResult: CloudBarcodeLookupResult? = null,
    val lastBarcodeCreated: CloudItemBarcode? = null,
    val batches: List<CloudItemBatch> = emptyList(),
    val fefoPreview: CloudFefoAllocatePreviewResult? = null,
    val notifications: List<CloudNotificationItem> = emptyList(),
    val preferences: CloudNotificationPreferences? = null,
    val lastAlertEvaluation: CloudEvaluateAlertsResult? = null,
    val infoMessage: String? = null,
    val errorCode: String? = null,
    val errorDetailCode: String? = null,
    val errorMessage: String? = null
) {
    val unreadCount: Int
        get() = notifications.count { it.status == "unread" }
}

class CloudBatchesNotificationsViewModel(
    private val restClient: MizanBackendRestClient
) : ViewModel() {

    private val _uiState = MutableStateFlow(CloudBatchesNotificationsUiState())
    val uiState: StateFlow<CloudBatchesNotificationsUiState> = _uiState.asStateFlow()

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
        _uiState.value = CloudBatchesNotificationsUiState()
    }

    fun clearFeedback() {
        _uiState.update {
            it.copy(infoMessage = null, errorCode = null, errorDetailCode = null, errorMessage = null)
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

    // --- Barcodes & Batches ---

    fun launchRefreshBatches(uid: String, accountingEntityId: String, statusFilter: String? = null) {
        if (uid.isBlank()) {
            failUnauthenticated()
            return
        }
        inFlightJob?.cancel()
        val generation = ++currentGeneration
        currentUid = uid
        currentAccountingEntityId = accountingEntityId
        inFlightJob = viewModelScope.launch {
            runLoadBatches(uid, accountingEntityId, statusFilter, generation)
        }
    }

    suspend fun loadBatches(
        uid: String,
        accountingEntityId: String,
        itemId: String? = null,
        warehouseId: String? = null,
        status: String? = null
    ): Result<List<CloudItemBatch>> {
        if (uid.isBlank()) return Result.failure(failUnauthenticated())
        val generation = ++currentGeneration
        currentUid = uid
        currentAccountingEntityId = accountingEntityId
        return runLoadBatches(uid, accountingEntityId, status, generation, itemId, warehouseId)
    }

    private suspend fun runLoadBatches(
        uid: String,
        accountingEntityId: String,
        status: String?,
        generation: Long,
        itemId: String? = null,
        warehouseId: String? = null
    ): Result<List<CloudItemBatch>> {
        _uiState.update {
            it.copy(isLoading = true, activeEntityId = accountingEntityId, errorCode = null, errorDetailCode = null, errorMessage = null)
        }
        return try {
            val rows = restClient.listBatches(
                accountingEntityId = accountingEntityId,
                itemId = itemId,
                warehouseId = warehouseId,
                status = status
            )
            if (!isActiveSession(generation, uid, accountingEntityId)) {
                throw CancellationException("Stale batch list ignored after switch.")
            }
            _uiState.update { it.copy(isLoading = false, batches = rows) }
            Result.success(rows)
        } catch (err: Throwable) {
            recordErrorIfActive(generation, uid, accountingEntityId, err)
            Result.failure(err)
        }
    }

    suspend fun lookupBarcode(
        uid: String,
        accountingEntityId: String,
        barcode: String
    ): Result<CloudBarcodeLookupResult> {
        if (uid.isBlank()) return Result.failure(failUnauthenticated())
        val generation = ++currentGeneration
        currentUid = uid
        currentAccountingEntityId = accountingEntityId
        _uiState.update { it.copy(isLoading = true, lookupResult = null, fefoPreview = null, errorCode = null, errorDetailCode = null, errorMessage = null) }
        return try {
            val result = restClient.lookupItemByBarcode(accountingEntityId, barcode)
            if (!isActiveSession(generation, uid, accountingEntityId)) {
                throw CancellationException("Stale barcode lookup ignored.")
            }
            _uiState.update { it.copy(isLoading = false, lookupResult = result) }
            Result.success(result)
        } catch (err: Throwable) {
            recordErrorIfActive(generation, uid, accountingEntityId, err)
            Result.failure(err)
        }
    }

    suspend fun registerItemBarcode(
        uid: String,
        accountingEntityId: String,
        itemId: String,
        request: CloudCreateBarcodeRequest,
        idempotencyKey: String
    ): Result<CloudItemBarcode> {
        if (uid.isBlank()) return Result.failure(failUnauthenticated())
        val generation = ++currentGeneration
        currentUid = uid
        currentAccountingEntityId = accountingEntityId
        _uiState.update { it.copy(isSubmitting = true, infoMessage = null, errorCode = null, errorDetailCode = null, errorMessage = null) }
        return try {
            val created = restClient.addItemBarcode(accountingEntityId, itemId, request, idempotencyKey)
            if (!isActiveSession(generation, uid, accountingEntityId)) {
                throw CancellationException("Stale barcode create ignored.")
            }
            _uiState.update {
                it.copy(
                    isSubmitting = false,
                    lastBarcodeCreated = created,
                    infoMessage = "Barcode ${created.barcode} attached (${created.conversionNumerator}/${created.conversionDenominator})."
                )
            }
            Result.success(created)
        } catch (err: Throwable) {
            recordErrorIfActive(generation, uid, accountingEntityId, err)
            Result.failure(err)
        }
    }

    suspend fun createCloudBatch(
        uid: String,
        accountingEntityId: String,
        request: CloudCreateBatchRequest,
        idempotencyKey: String
    ): Result<CloudItemBatch> {
        if (uid.isBlank()) return Result.failure(failUnauthenticated())
        val prod = request.productionDate?.trim()?.takeIf { it.isNotEmpty() }
        val exp = request.expiryDate?.trim()?.takeIf { it.isNotEmpty() }
        if (prod != null && exp != null && exp < prod) {
            val ex = MizanBackendClientException(
                code = "VALIDATION_FAILED",
                httpStatus = 422,
                message = "expiry_date must be greater than or equal to production_date."
            )
            _uiState.update { it.copy(errorCode = ex.code, errorMessage = ex.message) }
            return Result.failure(ex)
        }
        val generation = ++currentGeneration
        currentUid = uid
        currentAccountingEntityId = accountingEntityId
        _uiState.update { it.copy(isSubmitting = true, infoMessage = null, errorCode = null, errorDetailCode = null, errorMessage = null) }
        return try {
            val created = restClient.createBatch(accountingEntityId, request, idempotencyKey)
            if (!isActiveSession(generation, uid, accountingEntityId)) {
                throw CancellationException("Stale batch create ignored.")
            }
            _uiState.update { cur ->
                cur.copy(
                    isSubmitting = false,
                    batches = listOf(created) + cur.batches.filterNot { it.id == created.id },
                    infoMessage = "Batch ${created.lotNumber} saved."
                )
            }
            Result.success(created)
        } catch (err: Throwable) {
            recordErrorIfActive(generation, uid, accountingEntityId, err)
            Result.failure(err)
        }
    }

    suspend fun updateCloudBatch(
        uid: String,
        accountingEntityId: String,
        batchId: String,
        request: CloudUpdateBatchRequest
    ): Result<CloudItemBatch> {
        if (uid.isBlank()) return Result.failure(failUnauthenticated())
        val generation = ++currentGeneration
        currentUid = uid
        currentAccountingEntityId = accountingEntityId
        _uiState.update { it.copy(isSubmitting = true, infoMessage = null, errorCode = null, errorDetailCode = null, errorMessage = null) }
        return try {
            val updated = restClient.updateBatch(accountingEntityId, batchId, request)
            if (!isActiveSession(generation, uid, accountingEntityId)) {
                throw CancellationException("Stale batch update ignored.")
            }
            _uiState.update { cur ->
                cur.copy(
                    isSubmitting = false,
                    batches = cur.batches.map { if (it.id == batchId) updated else it },
                    infoMessage = "Batch ${updated.lotNumber} updated."
                )
            }
            Result.success(updated)
        } catch (err: Throwable) {
            recordErrorIfActive(generation, uid, accountingEntityId, err)
            Result.failure(err)
        }
    }

    suspend fun runFefoPreview(
        uid: String,
        accountingEntityId: String,
        itemId: String,
        requestedQuantityScaled: String,
        warehouseId: String? = null,
        asOfDate: String? = null
    ): Result<CloudFefoAllocatePreviewResult> {
        if (uid.isBlank()) return Result.failure(failUnauthenticated())
        val generation = ++currentGeneration
        currentUid = uid
        currentAccountingEntityId = accountingEntityId
        _uiState.update { it.copy(isLoading = true, fefoPreview = null, errorCode = null, errorDetailCode = null, errorMessage = null) }
        return try {
            val preview = restClient.previewFefoAllocation(
                accountingEntityId = accountingEntityId,
                itemId = itemId,
                requestedQuantityScaled = requestedQuantityScaled,
                warehouseId = warehouseId,
                asOfDate = asOfDate
            )
            if (!isActiveSession(generation, uid, accountingEntityId)) {
                throw CancellationException("Stale FEFO preview ignored.")
            }
            _uiState.update { it.copy(isLoading = false, fefoPreview = preview) }
            Result.success(preview)
        } catch (err: Throwable) {
            recordErrorIfActive(generation, uid, accountingEntityId, err)
            Result.failure(err)
        }
    }

    // --- Notifications Inbox & Preferences ---

    fun launchRefreshNotifications(uid: String, accountingEntityId: String? = null) {
        if (uid.isBlank()) {
            failUnauthenticated()
            return
        }
        inFlightJob?.cancel()
        val generation = ++currentGeneration
        currentUid = uid
        currentAccountingEntityId = accountingEntityId
        inFlightJob = viewModelScope.launch {
            runLoadNotifications(uid, accountingEntityId, generation)
        }
    }

    suspend fun loadNotificationsAndPrefs(
        uid: String,
        accountingEntityId: String? = null,
        category: String? = null,
        status: String? = null
    ): Result<Unit> {
        if (uid.isBlank()) return Result.failure(failUnauthenticated())
        val generation = ++currentGeneration
        currentUid = uid
        currentAccountingEntityId = accountingEntityId
        return runLoadNotifications(uid, accountingEntityId, generation, category, status)
    }

    private suspend fun runLoadNotifications(
        uid: String,
        accountingEntityId: String?,
        generation: Long,
        category: String? = null,
        status: String? = null
    ): Result<Unit> {
        _uiState.update {
            it.copy(isLoading = true, activeEntityId = accountingEntityId, errorCode = null, errorDetailCode = null, errorMessage = null)
        }
        return try {
            val feed = restClient.listNotifications(
                accountingEntityId = accountingEntityId,
                category = category,
                status = status,
                limit = 100
            )
            if (!isActiveSession(generation, uid, accountingEntityId)) {
                throw CancellationException("Stale notification feed ignored.")
            }
            val prefs = restClient.getNotificationPreferences(accountingEntityId = accountingEntityId)
            if (!isActiveSession(generation, uid, accountingEntityId)) {
                throw CancellationException("Stale notification prefs ignored.")
            }
            _uiState.update {
                it.copy(isLoading = false, notifications = feed, preferences = prefs)
            }
            Result.success(Unit)
        } catch (err: Throwable) {
            recordErrorIfActive(generation, uid, accountingEntityId, err)
            Result.failure(err)
        }
    }

    suspend fun evaluateAlerts(
        uid: String,
        accountingEntityId: String,
        asOfDate: String? = null,
        channelDispatch: String = "in_app_only"
    ): Result<CloudEvaluateAlertsResult> {
        if (uid.isBlank()) return Result.failure(failUnauthenticated())
        val generation = ++currentGeneration
        currentUid = uid
        currentAccountingEntityId = accountingEntityId
        _uiState.update { it.copy(isSubmitting = true, infoMessage = null, errorCode = null, errorDetailCode = null, errorMessage = null) }
        return try {
            val eval = restClient.evaluateEntityAlerts(accountingEntityId, asOfDate, channelDispatch)
            if (!isActiveSession(generation, uid, accountingEntityId)) {
                throw CancellationException("Stale alert evaluation ignored.")
            }
            val refreshed = restClient.listNotifications(accountingEntityId = accountingEntityId, limit = 100)
            if (!isActiveSession(generation, uid, accountingEntityId)) {
                throw CancellationException("Stale alert feed refresh ignored.")
            }
            _uiState.update {
                it.copy(
                    isSubmitting = false,
                    lastAlertEvaluation = eval,
                    notifications = refreshed,
                    infoMessage = "Generated ${eval.alertsGeneratedCount} alert(s)."
                )
            }
            Result.success(eval)
        } catch (err: Throwable) {
            recordErrorIfActive(generation, uid, accountingEntityId, err)
            Result.failure(err)
        }
    }

    suspend fun markRead(uid: String, notificationId: String): Result<CloudNotificationItem> {
        if (uid.isBlank()) return Result.failure(failUnauthenticated())
        val generation = ++currentGeneration
        currentUid = uid
        val aeId = currentAccountingEntityId
        return try {
            val updated = restClient.markNotificationRead(notificationId)
            if (!isActiveSession(generation, uid, aeId)) {
                throw CancellationException("Stale markRead ignored.")
            }
            _uiState.update { cur ->
                cur.copy(notifications = cur.notifications.map { if (it.id == notificationId) updated else it })
            }
            Result.success(updated)
        } catch (err: Throwable) {
            recordErrorIfActive(generation, uid, aeId, err)
            Result.failure(err)
        }
    }

    suspend fun dismiss(uid: String, notificationId: String): Result<CloudNotificationItem> {
        if (uid.isBlank()) return Result.failure(failUnauthenticated())
        val generation = ++currentGeneration
        currentUid = uid
        val aeId = currentAccountingEntityId
        return try {
            val updated = restClient.dismissNotification(notificationId)
            if (!isActiveSession(generation, uid, aeId)) {
                throw CancellationException("Stale dismiss ignored.")
            }
            _uiState.update { cur ->
                cur.copy(notifications = cur.notifications.map { if (it.id == notificationId) updated else it })
            }
            Result.success(updated)
        } catch (err: Throwable) {
            recordErrorIfActive(generation, uid, aeId, err)
            Result.failure(err)
        }
    }

    suspend fun markAllRead(uid: String): Result<Int> {
        if (uid.isBlank()) return Result.failure(failUnauthenticated())
        val generation = ++currentGeneration
        currentUid = uid
        val aeId = currentAccountingEntityId
        return try {
            val count = restClient.markAllNotificationsRead()
            if (!isActiveSession(generation, uid, aeId)) {
                throw CancellationException("Stale markAllRead ignored.")
            }
            _uiState.update { cur ->
                cur.copy(
                    notifications = cur.notifications.map {
                        if (it.status == "unread") it.copy(status = "read") else it
                    },
                    infoMessage = "Marked $count notification(s) as read."
                )
            }
            Result.success(count)
        } catch (err: Throwable) {
            recordErrorIfActive(generation, uid, aeId, err)
            Result.failure(err)
        }
    }

    suspend fun savePreferences(
        uid: String,
        accountingEntityId: String?,
        request: CloudUpdateNotificationPreferencesRequest
    ): Result<CloudNotificationPreferences> {
        if (uid.isBlank()) return Result.failure(failUnauthenticated())
        val generation = ++currentGeneration
        currentUid = uid
        currentAccountingEntityId = accountingEntityId
        val enforcedCats = request.categories?.let { map ->
            map + (Wave2bNotificationCatalog.LOCKED_CATEGORY to true)
        }
        val enforcedChannels = request.channels?.let { map ->
            map + (Wave2bNotificationCatalog.LOCKED_CHANNEL to true)
        }
        val safeRequest = request.copy(
            accountingEntityId = accountingEntityId,
            categories = enforcedCats,
            channels = enforcedChannels
        )
        _uiState.update { it.copy(isSubmitting = true, infoMessage = null, errorCode = null, errorDetailCode = null, errorMessage = null) }
        return try {
            val updated = restClient.updateNotificationPreferences(safeRequest, accountingEntityId)
            if (!isActiveSession(generation, uid, accountingEntityId)) {
                throw CancellationException("Stale preferences save ignored.")
            }
            _uiState.update {
                it.copy(
                    isSubmitting = false,
                    preferences = updated,
                    infoMessage = "Notification preferences saved."
                )
            }
            Result.success(updated)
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
            return CloudBatchesNotificationsViewModel(restClient) as T
        }
    }
}
