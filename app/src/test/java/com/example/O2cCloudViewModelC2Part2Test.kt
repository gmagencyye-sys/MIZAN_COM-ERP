package com.example

import com.example.data.cloud.*
import com.example.data.local.entity.CompanyEntity
import com.example.data.prefs.ActiveCloudEntityState
import com.example.data.prefs.AppLaunchMode
import com.example.ui.viewmodel.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import java.util.concurrent.CopyOnWriteArrayList

/**
 * Pure ViewModel unit test suite for Batch C2 Part 2 (O2C Lifecycle, Receivables, Statement, AR Aging & Idempotency).
 *
 * Invariants:
 * 1. runTest only — zero runBlocking.
 * 2. Strict isolation — uses MizanBackendRestClient.ERR_STANDALONE_ISOLATED (never literal).
 * 3. Fail-closed expectedVersion enforcement (STALE_VERSION).
 * 4. Zero Float/Double.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class O2cCloudViewModelC2Part2Test {

    private companion object {
        const val TEST_BASE_URL = "https://api.mizan.test"
        const val TEST_TOKEN = "valid-test-token-123456"
        const val WORKSPACE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
        const val ENTITY_ID = "11111111-1111-4111-8111-111111111111"
        const val TEST_UID = "uid-o2c-c2-test"
        const val CUST_ID = "22222222-2222-4222-8222-222222222222"
        const val WH_ID = "33333333-3333-4333-8333-333333333333"
    }

    private val testDispatcher = UnconfinedTestDispatcher()

    @Before
    fun setUp() {
        Dispatchers.setMain(testDispatcher)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private val cloudCompany = CompanyEntity(
        id = "comp-cloud",
        legalNameAr = "شركة سحابية",
        legalNameEn = "Cloud Co",
        taxNumber = "300000000000001",
        baseCurrencyCode = "SAR",
        cloudWorkspaceId = WORKSPACE_ID,
        isDemo = false
    )

    private val localCompany = CompanyEntity(
        id = "comp-local",
        legalNameAr = "شركة محلية",
        legalNameEn = "Local Co",
        taxNumber = "",
        baseCurrencyCode = "SAR",
        cloudWorkspaceId = null,
        isDemo = false
    )

    private val activeCloudEntity = ActiveCloudEntityState(
        workspaceId = WORKSPACE_ID,
        accountingEntityId = ENTITY_ID,
        entityName = "Cloud SAR",
        baseCurrencyCode = "SAR",
        entityProfileMode = "SMALL_BUSINESS",
        roleCode = "owner",
        ownerUid = TEST_UID
    )

    private class FakeO2cTransport : RestHttpTransport {
        val requests = CopyOnWriteArrayList<RestHttpRequest>()
        var responseMap = mutableMapOf<String, RestHttpResponse>()
        var defaultResponse = RestHttpResponse(404, """{"ok":false,"error":{"code":"NOT_FOUND","message":"Not found"}}""")

        override suspend fun execute(request: RestHttpRequest): RestHttpResponse {
            requests += request
            val matched = responseMap.entries.firstOrNull { request.url.contains(it.key) }?.value
            return matched ?: defaultResponse
        }
    }

    private fun createViewModel(transport: FakeO2cTransport): O2cCloudViewModel {
        val client = MizanBackendRestClient(
            baseUrlProvider = { TEST_BASE_URL },
            bearerTokenProvider = { TEST_TOKEN },
            transport = transport,
            requireHttpsOnly = false
        )
        return O2cCloudViewModel(client)
    }

    @Test
    fun testLookupIdempotencySuccess() = runTest {
        val transport = FakeO2cTransport()
        transport.responseMap["/idempotency/key-12345"] = RestHttpResponse(
            200,
            """{"ok":true,"idempotency_key":"key-12345","record":{"data":{"id":"rec-777","document_number":"INV-2026-0001"}}}"""
        )
        val vm = createViewModel(transport)

        val result = vm.lookupIdempotencyOnline(
            company = cloudCompany,
            accountingEntityId = ENTITY_ID,
            idempotencyKey = "key-12345",
            launchMode = AppLaunchMode.CLOUD,
            activeCloudEntity = activeCloudEntity
        )

        assertTrue(result.isSuccess)
        val summary = result.getOrNull()
        assertNotNull(summary)
        assertEquals("key-12345", summary?.idempotencyKey)
        assertEquals(200, summary?.statusCode)
        assertTrue(summary?.isSuccess == true)
        assertEquals("rec-777", summary?.resourceId)
        assertEquals("INV-2026-0001", summary?.documentNumber)

        val state = vm.uiState.value
        assertEquals(summary, state.idempotencyLookup)
        assertFalse(state.isIdempotencyLoading)
        assertNull(state.idempotencyLookupError)
    }

    @Test
    fun testLookupIdempotencyBlankKeyFailsClosed() = runTest {
        val transport = FakeO2cTransport()
        val vm = createViewModel(transport)

        val result = vm.lookupIdempotencyOnline(
            company = cloudCompany,
            accountingEntityId = ENTITY_ID,
            idempotencyKey = "   ",
            launchMode = AppLaunchMode.CLOUD,
            activeCloudEntity = activeCloudEntity
        )

        assertTrue(result.isFailure)
        assertEquals("INVALID_IDEMPOTENCY_KEY", vm.uiState.value.errorCode)
        assertEquals(0, transport.requests.size)
    }

    @Test
    fun testLookupIdempotencyIsolatedModeEnforcesConstant() = runTest {
        val transport = FakeO2cTransport()
        val vm = createViewModel(transport)

        val result = vm.lookupIdempotencyOnline(
            company = localCompany,
            accountingEntityId = ENTITY_ID,
            idempotencyKey = "and-key-999",
            launchMode = AppLaunchMode.LOCAL,
            activeCloudEntity = null
        )

        assertTrue(result.isFailure)
        assertEquals(MizanBackendRestClient.ERR_STANDALONE_ISOLATED, vm.uiState.value.errorCode)
        assertEquals(0, transport.requests.size)
    }

    @Test
    fun testLoadReceivablesSuccess() = runTest {
        val transport = FakeO2cTransport()
        transport.responseMap["/receivables?"] = RestHttpResponse(
            200,
            """{"ok":true,"data":{
                "accounting_entity_id":"$ENTITY_ID",
                "as_of_date":"2026-06-30",
                "total_count":1,
                "limit":50,
                "offset":0,
                "items":[{
                    "sales_invoice_id":"inv-101",
                    "document_number":"INV-101",
                    "party_link_id":"$CUST_ID",
                    "customer_code":"CUST-01",
                    "customer_name":"Alpha Store",
                    "issue_date":"2026-06-01",
                    "due_date":"2026-06-30",
                    "currency_code":"SAR",
                    "invoiced_minor":"100000",
                    "returned_minor":"0",
                    "allocated_minor":"40000",
                    "outstanding_minor":"60000",
                    "status":"open"
                }]
            }}"""
        )
        val vm = createViewModel(transport)

        val result = vm.loadReceivablesOnline(
            company = cloudCompany,
            accountingEntityId = ENTITY_ID,
            asOfDate = "2026-06-30",
            launchMode = AppLaunchMode.CLOUD,
            activeCloudEntity = activeCloudEntity
        )

        assertTrue(result.isSuccess)
        val report = result.getOrNull()
        assertNotNull(report)
        assertEquals("2026-06-30", report?.asOfDate)
        assertEquals(1, report?.totalCount)
        assertEquals(1, report?.items?.size)
        val item = report?.items?.first()
        assertEquals("INV-101", item?.documentNumber)
        assertEquals("60000", item?.outstandingMinor)
        assertEquals("open", item?.status)

        val state = vm.uiState.value
        assertEquals(report, state.receivablesReport)
        assertFalse(state.isReceivablesLoading)
        assertNull(state.receivablesError)
    }

    @Test
    fun testLoadReceivablesStandaloneIsolatedFailsClosed() = runTest {
        val transport = FakeO2cTransport()
        val vm = createViewModel(transport)

        val result = vm.loadReceivablesOnline(
            company = localCompany,
            accountingEntityId = ENTITY_ID,
            launchMode = AppLaunchMode.LOCAL,
            activeCloudEntity = null
        )

        assertTrue(result.isFailure)
        assertEquals(MizanBackendRestClient.ERR_STANDALONE_ISOLATED, vm.uiState.value.errorCode)
        assertEquals(0, transport.requests.size)
    }

    @Test
    fun testLoadCustomerStatementSuccessMultiCurrencySeparation() = runTest {
        val transport = FakeO2cTransport()
        transport.responseMap["/statement?"] = RestHttpResponse(
            200,
            """{"ok":true,"data":{
                "accounting_entity_id":"$ENTITY_ID",
                "customer_id":"$CUST_ID",
                "customer_code":"CUST-01",
                "customer_name":"Alpha Store",
                "from_date":"2026-01-01",
                "to_date":"2026-06-30",
                "currencies":[
                    {
                        "currency_code":"SAR",
                        "opening_balance_minor":"0",
                        "closing_balance_minor":"60000",
                        "total_debit_minor":"100000",
                        "total_credit_minor":"40000",
                        "lines":[{
                            "date":"2026-06-01",
                            "document_type":"sales_invoice",
                            "document_id":"inv-101",
                            "document_number":"INV-101",
                            "reference":null,
                            "currency_code":"SAR",
                            "debit_minor":"100000",
                            "credit_minor":"0",
                            "running_balance_minor":"100000"
                        }]
                    },
                    {
                        "currency_code":"USD",
                        "opening_balance_minor":"0",
                        "closing_balance_minor":"5000",
                        "total_debit_minor":"5000",
                        "total_credit_minor":"0",
                        "lines":[{
                            "date":"2026-06-15",
                            "document_type":"sales_invoice",
                            "document_id":"inv-102",
                            "document_number":"INV-102",
                            "reference":"PO-99",
                            "currency_code":"USD",
                            "debit_minor":"5000",
                            "credit_minor":"0",
                            "running_balance_minor":"5000"
                        }]
                    }
                ]
            }}"""
        )
        val vm = createViewModel(transport)

        val result = vm.loadCustomerStatementOnline(
            company = cloudCompany,
            accountingEntityId = ENTITY_ID,
            customerId = CUST_ID,
            fromDate = "2026-01-01",
            toDate = "2026-06-30",
            launchMode = AppLaunchMode.CLOUD,
            activeCloudEntity = activeCloudEntity
        )

        assertTrue(result.isSuccess)
        val stmt = result.getOrNull()
        assertNotNull(stmt)
        assertEquals(2, stmt?.currencies?.size)
        // Verify multi-currency sections do NOT mix SAR and USD
        val sarSec = stmt?.currencies?.first { it.currencyCode == "SAR" }
        val usdSec = stmt?.currencies?.first { it.currencyCode == "USD" }
        assertEquals("60000", sarSec?.closingBalanceMinor)
        assertEquals("5000", usdSec?.closingBalanceMinor)
        assertEquals("SAR", sarSec?.lines?.first()?.currencyCode)
        assertEquals("USD", usdSec?.lines?.first()?.currencyCode)
    }

    @Test
    fun testLoadCustomerStatementInvalidDateRangeFailsClosed() = runTest {
        val transport = FakeO2cTransport()
        val vm = createViewModel(transport)

        val result = vm.loadCustomerStatementOnline(
            company = cloudCompany,
            accountingEntityId = ENTITY_ID,
            customerId = CUST_ID,
            fromDate = "2026-12-31",
            toDate = "2026-01-01",
            launchMode = AppLaunchMode.CLOUD,
            activeCloudEntity = activeCloudEntity
        )

        assertTrue(result.isFailure)
        assertEquals("INVALID_DATE_RANGE", vm.uiState.value.errorCode)
        assertEquals(0, transport.requests.size)
    }

    @Test
    fun testLoadArAgingSuccess() = runTest {
        val transport = FakeO2cTransport()
        transport.responseMap["/reports/aging?"] = RestHttpResponse(
            200,
            """{"ok":true,"data":{
                "accounting_entity_id":"$ENTITY_ID",
                "ledger_type":"ar",
                "as_of_date":"2026-06-30",
                "total_count":1,
                "limit":50,
                "offset":0,
                "reconciliation_status":"RECONCILED",
                "by_currency":[{
                    "currency_code":"SAR",
                    "control_account_id":"acc-ar-1",
                    "control_account_code":"1200",
                    "subledger_balance_minor":"60000",
                    "gl_control_balance_minor":"60000",
                    "variance_minor":"0",
                    "status":"RECONCILED",
                    "buckets":{
                        "current":"60000",
                        "days_1_30":"0",
                        "days_31_60":"0",
                        "days_61_90":"0",
                        "days_91_plus":"0"
                    }
                }],
                "items":[{
                    "document_id":"inv-101",
                    "document_number":"INV-101",
                    "party_link_id":"$CUST_ID",
                    "party_code":"CUST-01",
                    "party_name":"Alpha Store",
                    "issue_date":"2026-06-01",
                    "due_date":"2026-06-30",
                    "currency_code":"SAR",
                    "invoiced_minor":"100000",
                    "adjusted_minor":"0",
                    "allocated_minor":"40000",
                    "outstanding_minor":"60000",
                    "days_past_due":0,
                    "aging_bucket":"current"
                }]
            }}"""
        )
        val vm = createViewModel(transport)

        val result = vm.loadArAgingOnline(
            company = cloudCompany,
            accountingEntityId = ENTITY_ID,
            asOfDate = "2026-06-30",
            launchMode = AppLaunchMode.CLOUD,
            activeCloudEntity = activeCloudEntity
        )

        assertTrue(result.isSuccess)
        val aging = result.getOrNull()
        assertNotNull(aging)
        assertEquals("RECONCILED", aging?.reconciliationStatus)
        assertEquals(1, aging?.byCurrency?.size)
        val cur = aging?.byCurrency?.first()
        assertEquals("SAR", cur?.currencyCode)
        assertEquals("60000", cur?.buckets?.current)
        assertEquals("0", cur?.buckets?.days91Plus)
        assertEquals(1, aging?.items?.size)
        assertEquals("current", aging?.items?.first()?.agingBucket)
    }

    @Test
    fun testCustomerLifecycleActivateAndArchiveSuccess() = runTest {
        val transport = FakeO2cTransport()
        transport.responseMap["/activate"] = RestHttpResponse(
            200,
            """{"ok":true,"operation_state":"CLOUD_POSTED","data":{"id":"$CUST_ID","version":3,"is_active":true,"replayed":false}}"""
        )
        transport.responseMap["/archive"] = RestHttpResponse(
            200,
            """{"ok":true,"operation_state":"CLOUD_POSTED","data":{"id":"$CUST_ID","version":4,"is_active":false,"replayed":false}}"""
        )
        transport.responseMap["/customers"] = RestHttpResponse(
            200,
            """{"ok":true,"data":{"customers":[]}}"""
        )
        val vm = createViewModel(transport)

        val actRes = vm.activateCustomerOnline(
            company = cloudCompany,
            accountingEntityId = ENTITY_ID,
            customerId = CUST_ID,
            expectedVersion = 2,
            reason = "Reactivating customer",
            launchMode = AppLaunchMode.CLOUD,
            activeCloudEntity = activeCloudEntity
        )
        assertTrue(actRes.isSuccess)
        assertEquals("CLOUD_POSTED", actRes.getOrNull()?.operationState)

        val arcRes = vm.archiveCustomerOnline(
            company = cloudCompany,
            accountingEntityId = ENTITY_ID,
            customerId = CUST_ID,
            expectedVersion = 3,
            reason = "Archiving customer",
            launchMode = AppLaunchMode.CLOUD,
            activeCloudEntity = activeCloudEntity
        )
        assertTrue(arcRes.isSuccess)
        assertEquals("CLOUD_POSTED", arcRes.getOrNull()?.operationState)
    }

    @Test
    fun testCustomerLifecycleVersionNullFailsClosed() = runTest {
        val transport = FakeO2cTransport()
        val vm = createViewModel(transport)

        val res = vm.activateCustomerOnline(
            company = cloudCompany,
            accountingEntityId = ENTITY_ID,
            customerId = CUST_ID,
            expectedVersion = null,
            launchMode = AppLaunchMode.CLOUD,
            activeCloudEntity = activeCloudEntity
        )

        assertTrue(res.isFailure)
        assertEquals("STALE_VERSION", vm.uiState.value.errorCode)
        assertEquals(0, transport.requests.size)
    }

    @Test
    fun testWarehouseLifecycleSuccess() = runTest {
        val transport = FakeO2cTransport()
        transport.responseMap["/lifecycle"] = RestHttpResponse(
            200,
            """{"ok":true,"operation_state":"CLOUD_POSTED","data":{"id":"$WH_ID","version":2,"status":"suspended","replayed":false}}"""
        )
        transport.responseMap["/warehouses"] = RestHttpResponse(
            200,
            """{"ok":true,"data":{"warehouses":[]}}"""
        )
        val vm = createViewModel(transport)

        val res = vm.transitionWarehouseLifecycleOnline(
            company = cloudCompany,
            accountingEntityId = ENTITY_ID,
            warehouseId = WH_ID,
            targetStatus = "suspended",
            expectedVersion = 1,
            reason = "Audit",
            launchMode = AppLaunchMode.CLOUD,
            activeCloudEntity = activeCloudEntity
        )

        assertTrue(res.isSuccess)
        assertEquals("CLOUD_POSTED", res.getOrNull()?.operationState)
    }

    @Test
    fun testWarehouseLifecycleInvalidTargetStatusArchivedFailsClosed() = runTest {
        val transport = FakeO2cTransport()
        val vm = createViewModel(transport)

        val res = vm.transitionWarehouseLifecycleOnline(
            company = cloudCompany,
            accountingEntityId = ENTITY_ID,
            warehouseId = WH_ID,
            targetStatus = "archived", // Strictly prohibited!
            expectedVersion = 1,
            launchMode = AppLaunchMode.CLOUD,
            activeCloudEntity = activeCloudEntity
        )

        assertTrue(res.isFailure)
        assertEquals("INVALID_WAREHOUSE_TARGET_STATUS", vm.uiState.value.errorCode)
        assertEquals(0, transport.requests.size)
    }

    @Test
    fun testWarehouseLifecycleVersionNullFailsClosed() = runTest {
        val transport = FakeO2cTransport()
        val vm = createViewModel(transport)

        val res = vm.transitionWarehouseLifecycleOnline(
            company = cloudCompany,
            accountingEntityId = ENTITY_ID,
            warehouseId = WH_ID,
            targetStatus = "closed",
            expectedVersion = null,
            launchMode = AppLaunchMode.CLOUD,
            activeCloudEntity = activeCloudEntity
        )

        assertTrue(res.isFailure)
        assertEquals("STALE_VERSION", vm.uiState.value.errorCode)
        assertEquals(0, transport.requests.size)
    }

    @Test
    fun testClearOnEntitySwitchOrSignOutWipesAllC2State() = runTest {
        val transport = FakeO2cTransport()
        transport.responseMap["/idempotency/test-wipe"] = RestHttpResponse(
            200,
            """{"ok":true,"idempotency_key":"test-wipe","record":{"data":{"id":"rec-wipe"}}}"""
        )
        val vm = createViewModel(transport)

        vm.lookupIdempotencyOnline(
            company = cloudCompany,
            accountingEntityId = ENTITY_ID,
            idempotencyKey = "test-wipe",
            launchMode = AppLaunchMode.CLOUD,
            activeCloudEntity = activeCloudEntity
        )
        assertNotNull(vm.uiState.value.idempotencyLookup)

        // Wipe session
        vm.clearOnEntitySwitchOrSignOut()

        val wiped = vm.uiState.value
        assertNull(wiped.idempotencyLookup)
        assertNull(wiped.receivablesReport)
        assertNull(wiped.customerStatementReport)
        assertNull(wiped.arAgingReport)
        assertNull(wiped.activeEntityId)
    }
}
