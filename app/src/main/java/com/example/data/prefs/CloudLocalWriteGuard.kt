package com.example.data.prefs

import com.example.domain.money.LedgerConstraintException
import kotlinx.coroutines.flow.first

/**
 * Thrown when any local Room financial write is attempted while the app is running
 * in fail-closed PostgreSQL Cloud mode (`AppLaunchMode.CLOUD`).
 */
class CloudLocalWriteBlockedException(
    val operation: String,
    message: String =
        "الوضع السحابي النشط يعتمد على PostgreSQL عبر الخادم فقط — ممنوع التعديل المحلي ($operation) / " +
            "Active Cloud mode uses PostgreSQL via server REST only — local Room write blocked ($operation)."
) : LedgerConstraintException(CODE, message) {
    companion object {
        const val CODE = "CLOUD_LOCAL_WRITE_BLOCKED"
    }
}

/**
 * Central fail-closed guard blocking all local Room financial & operational writes
 * whenever [AppLaunchMode.CLOUD] is active (CON-02 / CON-11 / ADR-023).
 *
 * Defaults to [ALLOW_LOCAL] in repository/ViewModel constructors for standalone unit tests,
 * while [MizanAppContainer] injects [fromPreferences] backed by live [MizanPreferences].
 */
class CloudLocalWriteGuard(
    private val isCloudModeSync: () -> Boolean,
    private val isCloudModeAsync: suspend () -> Boolean = { isCloudModeSync() }
) {
    fun isCloudModeActive(): Boolean = isCloudModeSync()

    fun requireLocalWriteAllowedSync(operation: String) {
        if (isCloudModeSync()) {
            throw CloudLocalWriteBlockedException(operation)
        }
    }

    suspend fun requireLocalWriteAllowed(operation: String) {
        if (isCloudModeSync() || isCloudModeAsync()) {
            throw CloudLocalWriteBlockedException(operation)
        }
    }

    companion object {
        val ALLOW_LOCAL: CloudLocalWriteGuard = CloudLocalWriteGuard(
            isCloudModeSync = { false },
            isCloudModeAsync = { false }
        )

        val DENY_CLOUD: CloudLocalWriteGuard = CloudLocalWriteGuard(
            isCloudModeSync = { true },
            isCloudModeAsync = { true }
        )

        fun fromPreferences(preferences: MizanPreferences): CloudLocalWriteGuard =
            CloudLocalWriteGuard(
                isCloudModeSync = { preferences.currentLaunchMode() == AppLaunchMode.CLOUD },
                isCloudModeAsync = { preferences.preferencesFlow.first().launchMode == AppLaunchMode.CLOUD }
            )
    }
}
