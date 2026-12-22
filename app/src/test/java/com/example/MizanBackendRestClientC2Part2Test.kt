package com.example

import com.example.data.cloud.*
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.*
import org.junit.Test
import java.util.concurrent.CopyOnWriteArrayList

/**
 * Unit tests verifying MizanBackendRestClient REST endpoints for Batch C2 Part 2:
 * - Customer activate/archive
 * - Warehouse lifecycle
 * - Open receivables list
 * - Customer statement
 * - Unified AR aging report
 * - Idempotency status lookup
 */
class MizanBackendRestClientC2Part2Test {

    private companion object {
        const val TEST_BASE_URL = "https://api.mizan.test"
        const val TEST_TOKEN = "valid-bearer-token-123456"
        const val AE_ID = "11111111-1111-4111-8111-111111111111"
        const val CUST_ID = "22222222-2222-4222-8222-222222222222"
        const val WH_ID = "33333333-3333-4333-8333-333333333333"
    }

    private class RecordingTransport(
        val responseProvider: (RestHttpRequest) -> RestHttpResponse
    ) : RestHttpTransport {
        val recordedRequests = CopyOnWriteArrayList<RestHttpRequest>()
        override suspend fun execute(request: RestHttpRequest): RestHttpResponse {
            recordedRequests += request
            return responseProvider(request)
        }
    }

    private fun createClient(transport: RestHttpTransport): MizanBackendRestClient =
        MizanBackendRestClient(
            baseUrlProvider = { TEST_BASE_URL },
            bearerTokenProvider = { TEST_TOKEN },
            transport = transport,
            requireHttpsOnly = false
        )

    @Test
    fun testActivateCustomerGeneratesCorrectPostRequestAndHeaders() = runTest {
        val transport = RecordingTransport { _ ->
            RestHttpResponse(
                200,
                """{"ok":true,"operation_state":"CLOUD_POSTED","data":{"id":"$CUST_ID","version":3,"replayed":false}}"""
            )
        }
        val client = createClient(transport)

        val outcome = client.activateCustomer(
            accountingEntityId = AE_ID,
            customerId = CUST_ID,
            executionMode = AndroidExecutionMode.CLOUD_LINKED_ONLINE_CENTRAL,
            idempotencyKey = "and-cust-act-12345678",
            expectedVersion = 2,
            payload = RestCustomerLifecyclePayload(reason = "Reactivated customer")
        )

        assertEquals("CLOUD_POSTED", outcome.operationState)
        assertEquals(1, transport.recordedRequests.size)
        val req = transport.recordedRequests.first()
        assertEquals("POST", req.method)
        assertEquals("$TEST_BASE_URL/api/v1/entities/$AE_ID/customers/$CUST_ID/activate", req.url)
        assertEquals("Bearer $TEST_TOKEN", req.headers["Authorization"])
        assertEquals("and-cust-act-12345678", req.headers["Idempotency-Key"])
        assertNotNull(req.headers["X-Request-Hash"])
        assertTrue(req.bodyJson?.contains("\"expected_version\":2") == true)
        assertTrue(req.bodyJson?.contains("Reactivated customer") == true)
    }

    @Test
    fun testArchiveCustomerGeneratesCorrectPostRequestAndHeaders() = runTest {
        val transport = RecordingTransport { _ ->
            RestHttpResponse(
                200,
                """{"ok":true,"operation_state":"CLOUD_POSTED","data":{"id":"$CUST_ID","version":4,"replayed":false}}"""
            )
        }
        val client = createClient(transport)

        val outcome = client.archiveCustomer(
            accountingEntityId = AE_ID,
            customerId = CUST_ID,
            executionMode = AndroidExecutionMode.CLOUD_LINKED_ONLINE_CENTRAL,
            idempotencyKey = "and-cust-arc-12345678",
            expectedVersion = 3,
            payload = RestCustomerLifecyclePayload(reason = "Archived customer")
        )

        assertEquals("CLOUD_POSTED", outcome.operationState)
        assertEquals(1, transport.recordedRequests.size)
        val req = transport.recordedRequests.first()
        assertEquals("POST", req.method)
        assertEquals("$TEST_BASE_URL/api/v1/entities/$AE_ID/customers/$CUST_ID/archive", req.url)
        assertEquals("and-cust-arc-12345678", req.headers["Idempotency-Key"])
        assertTrue(req.bodyJson?.contains("\"expected_version\":3") == true)
    }

    @Test
    fun testTransitionWarehouseLifecycleGeneratesCorrectPostRequest() = runTest {
        val transport = RecordingTransport { _ ->
            RestHttpResponse(
                200,
                """{"ok":true,"operation_state":"CLOUD_POSTED","data":{"id":"$WH_ID","version":2,"replayed":false}}"""
            )
        }
        val client = createClient(transport)

        val outcome = client.transitionWarehouseLifecycle(
            accountingEntityId = AE_ID,
            warehouseId = WH_ID,
            executionMode = AndroidExecutionMode.CLOUD_LINKED_ONLINE_CENTRAL,
            idempotencyKey = "and-wh-lc-12345678",
            expectedVersion = 1,
            payload = RestWarehouseLifecyclePayload(
                target_status = "suspended",
                reason = "Annual inventory audit"
            )
        )

        assertEquals("CLOUD_POSTED", outcome.operationState)
        assertEquals(1, transport.recordedRequests.size)
        val req = transport.recordedRequests.first()
        assertEquals("POST", req.method)
        assertEquals("$TEST_BASE_URL/api/v1/entities/$AE_ID/warehouses/$WH_ID/lifecycle", req.url)
        assertEquals("and-wh-lc-12345678", req.headers["Idempotency-Key"])
        assertTrue(req.bodyJson?.contains("\"target_status\":\"suspended\"") == true)
        assertTrue(req.bodyJson?.contains("Annual inventory audit") == true)
    }

    @Test
    fun testListReceivablesSendsCorrectQueryParams() = runTest {
        val transport = RecordingTransport { _ ->
            RestHttpResponse(
                200,
                """{"ok":true,"data":{"accounting_entity_id":"$AE_ID","as_of_date":"2026-06-30","total_count":1,"limit":50,"offset":0,"items":[]}}"""
            )
        }
        val client = createClient(transport)

        val res = client.listReceivables(
            accountingEntityId = AE_ID,
            asOfDate = "2026-06-30",
            partyLinkId = CUST_ID,
            limit = 25,
            offset = 10
        )

        assertEquals(1, transport.recordedRequests.size)
        val req = transport.recordedRequests.first()
        assertEquals("GET", req.method)
        assertTrue(req.url.startsWith("$TEST_BASE_URL/api/v1/entities/$AE_ID/receivables?"))
        assertTrue(req.url.contains("limit=25"))
        assertTrue(req.url.contains("offset=10"))
        assertTrue(req.url.contains("as_of_date=2026-06-30"))
        assertTrue(req.url.contains("party_link_id=$CUST_ID"))
        assertEquals("2026-06-30", res["as_of_date"]?.jsonPrimitive?.content)
    }

    @Test
    fun testGetCustomerStatementSendsCorrectQueryParams() = runTest {
        val transport = RecordingTransport { _ ->
            RestHttpResponse(
                200,
                """{"ok":true,"data":{"accounting_entity_id":"$AE_ID","customer_id":"$CUST_ID","customer_name":"Customer Alpha","from_date":"2026-01-01","to_date":"2026-06-30","currencies":[]}}"""
            )
        }
        val client = createClient(transport)

        val res = client.getCustomerStatement(
            accountingEntityId = AE_ID,
            customerId = CUST_ID,
            fromDate = "2026-01-01",
            toDate = "2026-06-30"
        )

        assertEquals(1, transport.recordedRequests.size)
        val req = transport.recordedRequests.first()
        assertEquals("GET", req.method)
        assertTrue(req.url.startsWith("$TEST_BASE_URL/api/v1/entities/$AE_ID/customers/$CUST_ID/statement?"))
        assertTrue(req.url.contains("from_date=2026-01-01"))
        assertTrue(req.url.contains("to_date=2026-06-30"))
        assertEquals("Customer Alpha", res["customer_name"]?.jsonPrimitive?.content)
    }

    @Test
    fun testGetArAgingReportEnforcesLedgerTypeAr() = runTest {
        val transport = RecordingTransport { _ ->
            RestHttpResponse(
                200,
                """{"ok":true,"data":{"accounting_entity_id":"$AE_ID","ledger_type":"ar","as_of_date":"2026-06-30","total_count":0,"limit":50,"offset":0,"reconciliation_status":"RECONCILED","by_currency":[],"items":[]}}"""
            )
        }
        val client = createClient(transport)

        val res = client.getArAgingReport(
            accountingEntityId = AE_ID,
            asOfDate = "2026-06-30",
            partyLinkId = CUST_ID
        )

        assertEquals(1, transport.recordedRequests.size)
        val req = transport.recordedRequests.first()
        assertEquals("GET", req.method)
        assertTrue(req.url.startsWith("$TEST_BASE_URL/api/v1/entities/$AE_ID/reports/aging?"))
        assertTrue(req.url.contains("ledger_type=ar"))
        assertTrue(req.url.contains("as_of_date=2026-06-30"))
        assertTrue(req.url.contains("party_link_id=$CUST_ID"))
        assertEquals("RECONCILED", res["reconciliation_status"]?.jsonPrimitive?.content)
    }

    @Test
    fun testLookupIdempotencyStatusExecutesGetRequest() = runTest {
        val transport = RecordingTransport { _ ->
            RestHttpResponse(
                200,
                """{"ok":true,"idempotency_key":"test-key-123","record":{"data":{"id":"rec-1"}}}"""
            )
        }
        val client = createClient(transport)

        val response = client.lookupIdempotencyStatus(
            accountingEntityId = AE_ID,
            idempotencyKey = "test-key-123"
        )

        assertEquals(200, response.statusCode)
        assertEquals(1, transport.recordedRequests.size)
        val req = transport.recordedRequests.first()
        assertEquals("GET", req.method)
        assertEquals("$TEST_BASE_URL/api/v1/entities/$AE_ID/idempotency/test-key-123", req.url)
        assertEquals("Bearer $TEST_TOKEN", req.headers["Authorization"])
    }
}
