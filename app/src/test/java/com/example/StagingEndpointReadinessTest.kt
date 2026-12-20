package com.example

import com.example.data.cloud.MizanBackendClientException
import com.example.data.cloud.MizanBackendEndpointResolver
import com.example.data.cloud.MizanBackendRestClient
import com.example.data.cloud.RestHttpRequest
import com.example.data.cloud.RestHttpResponse
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class StagingEndpointReadinessTest {

    @Test
    fun resolver_preservesFailClosedDefaultForStandardBuilds_andUsesHttpsDefaultForStaging() {
        // Non-staging with blank preference stays fail-closed ("")
        assertEquals(
            "",
            MizanBackendEndpointResolver.resolveEffectiveBaseUrl(
                persistedUrl = "",
                buildDefaultUrl = "",
                isStagingBuild = false
            )
        )

        // Staging with blank preference resolves BuildConfig default HTTPS endpoint
        assertEquals(
            "https://mizan-backend-staging-production.up.railway.app",
            MizanBackendEndpointResolver.resolveEffectiveBaseUrl(
                persistedUrl = "",
                buildDefaultUrl = "https://mizan-backend-staging-production.up.railway.app/",
                isStagingBuild = true
            )
        )

        // Staging ignores leftover non-HTTPS dev/emulator preference and falls back to HTTPS default
        assertEquals(
            "https://mizan-backend-staging-production.up.railway.app",
            MizanBackendEndpointResolver.resolveEffectiveBaseUrl(
                persistedUrl = "http://10.0.2.2:8787",
                buildDefaultUrl = "https://mizan-backend-staging-production.up.railway.app",
                isStagingBuild = true
            )
        )

        // Debug allows localhost/10.0.2.2 when persisted
        assertEquals(
            "http://10.0.2.2:8787",
            MizanBackendEndpointResolver.resolveEffectiveBaseUrl(
                persistedUrl = "http://10.0.2.2:8787/",
                buildDefaultUrl = "",
                isStagingBuild = false
            )
        )
    }

    @Test
    fun restClient_stagingHttpsOnly_blocksHttpEndpointsAndAttachesFirebaseBearerToken() = runBlocking {
        val captured = mutableListOf<RestHttpRequest>()
        val httpStagingClient = MizanBackendRestClient(
            baseUrlProvider = { "http://10.0.2.2:8787" },
            bearerTokenProvider = { "valid-firebase-staging-id-token-0001" },
            transport = { req ->
                captured += req
                RestHttpResponse(statusCode = 200, body = "{}")
            },
            requireHttpsOnly = true
        )

        var blockedNonHttps = false
        try {
            httpStagingClient.getSubledgerReconciliation("ae-1")
        } catch (ex: MizanBackendClientException) {
            blockedNonHttps = ex.code == MizanBackendRestClient.ERR_BACKEND_NOT_CONFIGURED && ex.httpStatus == 503
        }
        assertTrue("Staging client must fail closed on non-HTTPS URLs", blockedNonHttps)
        assertTrue("Zero transport calls may occur when HTTPS check fails", captured.isEmpty())

        val httpsStagingClient = MizanBackendRestClient(
            baseUrlProvider = { "https://mizan-backend-staging-production.up.railway.app" },
            bearerTokenProvider = { "valid-firebase-staging-id-token-0001" },
            transport = { req ->
                captured += req
                RestHttpResponse(
                    statusCode = 200,
                    body = """{"ok":true,"data":{"accounting_entity_id":"ae-1","overall_status":"RECONCILED","rows":[]}}"""
                )
            },
            requireHttpsOnly = true
        )

        val recon = httpsStagingClient.getSubledgerReconciliation("ae-1", strict = true)
        assertEquals("RECONCILED", recon.overallStatus)
        assertEquals(1, captured.size)
        assertEquals(
            "https://mizan-backend-staging-production.up.railway.app/api/v1/entities/ae-1/reconciliation/subledger-to-gl?strict=true",
            captured.first().url
        )
        assertEquals(
            "Bearer valid-firebase-staging-id-token-0001",
            captured.first().headers["Authorization"]
        )
        assertFalse(BuildConfig.MIZAN_STAGING_BUILD && !BuildConfig.MIZAN_DEFAULT_API_BASE_URL.startsWith("https://"))
    }
}
