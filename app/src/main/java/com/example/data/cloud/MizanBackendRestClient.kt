package com.example.data.cloud

import com.example.data.local.entity.CompanyEntity
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.UUID

/**
 * ADR-023 / CON-10 / CON-11 / TD-06 — Unified Android REST Client for MIZAN Node.js + PostgreSQL Backend
 *
 * Security & Architectural Invariants:
 * 1. ZERO Firestore financial writes (CON-10). All cloud-linked financial operations route ONLY through `/api/v1`.
 * 2. Strict Mode Separation (CON-11):
 *    - `STANDALONE_LOCAL` (`company.cloudWorkspaceId.isNullOrBlank()`, `LOCAL_COMMITTED`) NEVER calls cloud APIs.
 *    - `CLOUD_LINKED_LOCAL_DRAFT` NEVER auto-posts (`TD-06 = OPEN / UNDECIDED`).
 *    - Only explicit `CLOUD_LINKED_ONLINE_CENTRAL` commands post to PostgreSQL and receive `CLOUD_POSTED`.
 * 3. Every request carries a verified Firebase Auth ID Token (`Authorization: Bearer <idToken>`) and
 *    every mutating financial command carries `Idempotency-Key` + canonical SHA-256 `X-Request-Hash`.
 * 4. Fails closed when `baseUrl` is blank/unconfigured (CON-06 — zero fabricated production endpoints).
 * 5. Pure BigInt minor units serialized strictly as decimal integer strings (ZERO Float/Double).
 */

enum class AndroidExecutionMode(val wireValue: String) {
    STANDALONE_LOCAL("STANDALONE_LOCAL"),
    CLOUD_LINKED_LOCAL_DRAFT("CLOUD_LINKED_LOCAL_DRAFT"),
    CLOUD_LINKED_ONLINE_CENTRAL("CLOUD_LINKED_ONLINE_CENTRAL")
}

data class RestHttpRequest(
    val method: String,
    val url: String,
    val headers: Map<String, String>,
    val bodyJson: String? = null
)

data class RestHttpResponse(
    val statusCode: Int,
    val body: String
)

fun interface RestHttpTransport {
    suspend fun execute(request: RestHttpRequest): RestHttpResponse
}

class MizanBackendClientException(
    val code: String,
    val httpStatus: Int,
    override val message: String
) : RuntimeException("$code ($httpStatus): $message")

@Serializable
data class RestJournalPostingLine(
    val account_id: String,
    val currency_code: String,
    val amount_minor: String,
    val exchange_rate: String = "1.000000",
    val memo: String = ""
)

@Serializable
data class RestPostJournalPayload(
    val fiscal_period_id: String,
    val entry_date: String,
    val description: String,
    val site_id: String? = null,
    val lines: List<RestJournalPostingLine>
)

/**
 * Pure Financial Debit Note Payload (V1.0 M17) — STRICTLY NO item_id or stock fields.
 */
@Serializable
data class RestPostDebitNotePayload(
    val party_link_id: String,
    val supplier_invoice_id: String? = null,
    val fiscal_period_id: String,
    val site_id: String? = null,
    val issue_date: String,
    val currency_code: String,
    val exchange_rate: String = "1.000000",
    val amount_minor: String,
    val ap_account_id: String,
    val offset_account_id: String,
    val reason: String
)

@Serializable
data class RestCommandEnvelope<T>(
    val command_id: String,
    val execution_mode: String,
    val schema_version: Int = 1,
    val payload: T
)

data class RestCommandOutcome(
    val httpStatus: Int,
    val resourceId: String,
    val documentNumber: String,
    val operationState: String,
    val replayed: Boolean,
    val rawBody: String
)

data class RestReconciliationRow(
    val subledgerCode: String,
    val controlAccountMapped: Boolean,
    val subledgerMinor: String,
    val glMinor: String,
    val varianceMinor: String,
    val reconciled: Boolean,
    val failClosedReason: String?
)

data class RestSubledgerReconciliationReport(
    val accountingEntityId: String,
    val overallStatus: String,
    val rows: List<RestReconciliationRow>
)

object DefaultUrlConnectionTransport : RestHttpTransport {
    override suspend fun execute(request: RestHttpRequest): RestHttpResponse = withContext(Dispatchers.IO) {
        val conn = (URL(request.url).openConnection() as HttpURLConnection).apply {
            requestMethod = request.method
            connectTimeout = 15_000
            readTimeout = 20_000
            useCaches = false
            doInput = true
            request.headers.forEach { (k, v) -> setRequestProperty(k, v) }
            if (request.bodyJson != null) {
                doOutput = true
            }
        }
        try {
            if (request.bodyJson != null) {
                conn.outputStream.use { os ->
                    os.write(request.bodyJson.toByteArray(Charsets.UTF_8))
                    os.flush()
                }
            }
            val code = conn.responseCode
            val stream = if (code in 200..399) conn.inputStream else conn.errorStream
            val body = stream?.use { input ->
                BufferedReader(InputStreamReader(input, Charsets.UTF_8)).readText()
            }.orEmpty()
            RestHttpResponse(statusCode = code, body = body)
        } finally {
            conn.disconnect()
        }
    }
}

class MizanBackendRestClient(
    private val baseUrlProvider: () -> String,
    private val bearerTokenProvider: suspend () -> String?,
    private val transport: RestHttpTransport = DefaultUrlConnectionTransport
) {
    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
    }

    companion object {
        const val ERR_BACKEND_NOT_CONFIGURED = "BACKEND_BASE_URL_NOT_CONFIGURED"
        const val ERR_UNAUTHENTICATED = "FIREBASE_ID_TOKEN_REQUIRED"
        const val ERR_STANDALONE_ISOLATED = "STANDALONE_LOCAL_LEDGER_ISOLATED"
        const val ERR_TD06_DRAFT_BLOCKED = "TD06_OFFLINE_DRAFT_AUTO_POST_BLOCKED"

        fun sha256Hex(input: String): String {
            val digest = MessageDigest.getInstance("SHA-256").digest(input.toByteArray(Charsets.UTF_8))
            return digest.joinToString("") { "%02x".format(it) }
        }

        fun resolveExecutionModeForCompany(company: CompanyEntity, isExplicitOnlineAction: Boolean): AndroidExecutionMode {
            if (company.isDemo || company.cloudWorkspaceId.isNullOrBlank()) {
                return AndroidExecutionMode.STANDALONE_LOCAL
            }
            return if (isExplicitOnlineAction) {
                AndroidExecutionMode.CLOUD_LINKED_ONLINE_CENTRAL
            } else {
                AndroidExecutionMode.CLOUD_LINKED_LOCAL_DRAFT
            }
        }
    }

    private fun requireConfiguredBaseUrl(): String {
        val raw = baseUrlProvider().trim().trimEnd('/')
        if (raw.isBlank() || (!raw.startsWith("https://") && !raw.startsWith("http://localhost") && !raw.startsWith("http://10.0.2.2") && !raw.startsWith("http://127.0.0.1"))) {
            throw MizanBackendClientException(
                code = ERR_BACKEND_NOT_CONFIGURED,
                httpStatus = 503,
                message = "Unified MIZAN Backend REST URL is not configured or not HTTPS (CON-06 fail-closed)."
            )
        }
        return raw
    }

    private suspend fun requireBearerToken(): String {
        val tok = bearerTokenProvider()?.trim().orEmpty()
        if (tok.length < 16) {
            throw MizanBackendClientException(
                code = ERR_UNAUTHENTICATED,
                httpStatus = 401,
                message = "A valid non-anonymous Firebase Auth ID token is required."
            )
        }
        return tok
    }

    private fun assertOnlineCloudExecution(mode: AndroidExecutionMode) {
        when (mode) {
            AndroidExecutionMode.STANDALONE_LOCAL -> throw MizanBackendClientException(
                code = ERR_STANDALONE_ISOLATED,
                httpStatus = 409,
                message = "Standalone Local Mode (LOCAL_COMMITTED) is isolated from Cloud PostgreSQL (CON-11)."
            )
            AndroidExecutionMode.CLOUD_LINKED_LOCAL_DRAFT -> throw MizanBackendClientException(
                code = ERR_TD06_DRAFT_BLOCKED,
                httpStatus = 409,
                message = "Offline local drafts cannot auto-post to Cloud PostgreSQL while TD-06 remains OPEN / UNDECIDED."
            )
            AndroidExecutionMode.CLOUD_LINKED_ONLINE_CENTRAL -> Unit
        }
    }

    suspend fun postJournalEntry(
        accountingEntityId: String,
        executionMode: AndroidExecutionMode,
        idempotencyKey: String,
        payload: RestPostJournalPayload,
        commandId: String = UUID.randomUUID().toString()
    ): RestCommandOutcome {
        assertOnlineCloudExecution(executionMode)
        val cleanKey = idempotencyKey.trim()
        require(cleanKey.length >= 8) { "Idempotency-Key must be at least 8 characters." }

        val base = requireConfiguredBaseUrl()
        val token = requireBearerToken()
        val envelope = RestCommandEnvelope(
            command_id = commandId,
            execution_mode = executionMode.wireValue,
            schema_version = 1,
            payload = payload
        )
        val bodyJson = json.encodeToString(envelope)
        val requestHash = sha256Hex("POST|/api/v1/entities/$accountingEntityId/journal-entries|$bodyJson")

        val response = transport.execute(
            RestHttpRequest(
                method = "POST",
                url = "$base/api/v1/entities/$accountingEntityId/journal-entries",
                headers = mapOf(
                    "Authorization" to "Bearer $token",
                    "Content-Type" to "application/json",
                    "Idempotency-Key" to cleanKey,
                    "X-Request-Hash" to requestHash
                ),
                bodyJson = bodyJson
            )
        )
        return parseCommandOutcome(response)
    }

    suspend fun postDebitNote(
        accountingEntityId: String,
        executionMode: AndroidExecutionMode,
        idempotencyKey: String,
        payload: RestPostDebitNotePayload,
        commandId: String = UUID.randomUUID().toString()
    ): RestCommandOutcome {
        assertOnlineCloudExecution(executionMode)
        val cleanKey = idempotencyKey.trim()
        require(cleanKey.length >= 8) { "Idempotency-Key must be at least 8 characters." }

        val base = requireConfiguredBaseUrl()
        val token = requireBearerToken()
        val envelope = RestCommandEnvelope(
            command_id = commandId,
            execution_mode = executionMode.wireValue,
            schema_version = 1,
            payload = payload
        )
        val bodyJson = json.encodeToString(envelope)
        val requestHash = sha256Hex("POST|/api/v1/entities/$accountingEntityId/debit-notes|$bodyJson")

        val response = transport.execute(
            RestHttpRequest(
                method = "POST",
                url = "$base/api/v1/entities/$accountingEntityId/debit-notes",
                headers = mapOf(
                    "Authorization" to "Bearer $token",
                    "Content-Type" to "application/json",
                    "Idempotency-Key" to cleanKey,
                    "X-Request-Hash" to requestHash
                ),
                bodyJson = bodyJson
            )
        )
        return parseCommandOutcome(response)
    }

    suspend fun getSubledgerReconciliation(
        accountingEntityId: String,
        strict: Boolean = false
    ): RestSubledgerReconciliationReport {
        val base = requireConfiguredBaseUrl()
        val token = requireBearerToken()
        val query = if (strict) "?strict=true" else ""
        val response = transport.execute(
            RestHttpRequest(
                method = "GET",
                url = "$base/api/v1/entities/$accountingEntityId/reconciliation/subledger-to-gl$query",
                headers = mapOf("Authorization" to "Bearer $token")
            )
        )
        if (response.statusCode !in 200..299) {
            throw parseApiError(response)
        }
        val root = json.parseToJsonElement(response.body).jsonObject
        val data = root["data"]?.jsonObject ?: throw MizanBackendClientException("INVALID_RESPONSE", response.statusCode, "Missing data object.")
        val rows = data["rows"]?.jsonArray?.map { el ->
            val obj = el.jsonObject
            RestReconciliationRow(
                subledgerCode = obj["subledger_code"]?.jsonPrimitive?.content.orEmpty(),
                controlAccountMapped = obj["control_account_mapped"]?.jsonPrimitive?.booleanOrNull ?: false,
                subledgerMinor = obj["subledger_minor"]?.jsonPrimitive?.content ?: "0",
                glMinor = obj["gl_minor"]?.jsonPrimitive?.content ?: "0",
                varianceMinor = obj["variance_minor"]?.jsonPrimitive?.content ?: "0",
                reconciled = obj["reconciled"]?.jsonPrimitive?.booleanOrNull ?: false,
                failClosedReason = obj["fail_closed_reason"]?.jsonPrimitive?.content?.takeIf { it != "null" }
            )
        }.orEmpty()
        return RestSubledgerReconciliationReport(
            accountingEntityId = data["accounting_entity_id"]?.jsonPrimitive?.content ?: accountingEntityId,
            overallStatus = data["overall_status"]?.jsonPrimitive?.content ?: "UNRECONCILED_FAIL_CLOSED",
            rows = rows
        )
    }

    suspend fun lookupIdempotencyStatus(
        accountingEntityId: String,
        idempotencyKey: String
    ): RestHttpResponse {
        val base = requireConfiguredBaseUrl()
        val token = requireBearerToken()
        return transport.execute(
            RestHttpRequest(
                method = "GET",
                url = "$base/api/v1/entities/$accountingEntityId/idempotency/${idempotencyKey.trim()}",
                headers = mapOf("Authorization" to "Bearer $token")
            )
        )
    }

    private fun parseCommandOutcome(response: RestHttpResponse): RestCommandOutcome {
        if (response.statusCode !in 200..299) {
            throw parseApiError(response)
        }
        val root = json.parseToJsonElement(response.body).jsonObject
        val data = root["data"]?.jsonObject
        val attribution = root["attribution"]?.jsonObject ?: data?.get("attribution")?.jsonObject
        return RestCommandOutcome(
            httpStatus = response.statusCode,
            resourceId = root["resource_id"]?.jsonPrimitive?.content
                ?: data?.get("id")?.jsonPrimitive?.content.orEmpty(),
            documentNumber = data?.get("document_number")?.jsonPrimitive?.content
                ?: attribution?.get("document_number")?.jsonPrimitive?.content.orEmpty(),
            operationState = root["operation_state"]?.jsonPrimitive?.content ?: "CLOUD_POSTED",
            replayed = data?.get("replayed")?.jsonPrimitive?.booleanOrNull ?: (response.statusCode == 200),
            rawBody = response.body
        )
    }

    private fun parseApiError(response: RestHttpResponse): MizanBackendClientException {
        val parsed: JsonObject? = runCatching { json.parseToJsonElement(response.body).jsonObject }.getOrNull()
        val errObj = parsed?.get("error")?.jsonObject
        val code = errObj?.get("code")?.jsonPrimitive?.content ?: "HTTP_${response.statusCode}"
        val message = errObj?.get("message")?.jsonPrimitive?.content ?: response.body.take(240)
        return MizanBackendClientException(code = code, httpStatus = response.statusCode, message = message)
    }
}
