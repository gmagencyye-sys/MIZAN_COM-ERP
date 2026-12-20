package com.example.data.cloud

/**
 * Resolves the effective MIZAN Backend REST base URL cleanly across build variants.
 *
 * Security & CON-06 invariants:
 * - Standard Debug & Release builds preserve fail-closed blank behavior (`buildDefaultUrl = ""`)
 *   unless explicitly configured in user preferences.
 * - Staging builds (`isStagingBuild = true`) inject `-PMIZAN_STAGING_API_BASE_URL` at compile time
 *   and strictly enforce HTTPS-only URLs (ignoring any leftover non-HTTPS local/dev preference).
 * - Zero secrets, zero hardcoded currencies (CON-13), zero automatic local-to-cloud sync.
 */
object MizanBackendEndpointResolver {

    fun isUrlAllowed(url: String?, requireHttpsOnly: Boolean): Boolean {
        val raw = url?.trim()?.trimEnd('/').orEmpty()
        if (raw.isBlank()) return false
        if (requireHttpsOnly) {
            return raw.startsWith("https://")
        }
        return raw.startsWith("https://") ||
            raw.startsWith("http://localhost") ||
            raw.startsWith("http://10.0.2.2") ||
            raw.startsWith("http://127.0.0.1")
    }

    fun resolveEffectiveBaseUrl(
        persistedUrl: String?,
        buildDefaultUrl: String,
        isStagingBuild: Boolean
    ): String {
        val persisted = persistedUrl?.trim()?.trimEnd('/').orEmpty()
        if (persisted.isNotBlank() && isUrlAllowed(persisted, requireHttpsOnly = isStagingBuild)) {
            return persisted
        }
        val fallback = buildDefaultUrl.trim().trimEnd('/')
        if (fallback.isNotBlank() && isUrlAllowed(fallback, requireHttpsOnly = isStagingBuild)) {
            return fallback
        }
        return ""
    }
}
