package com.example

import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import com.example.data.cloud.MizanBackendRestClient
import com.example.data.cloud.RestHttpRequest
import com.example.data.cloud.RestHttpResponse
import com.example.data.cloud.RestHttpTransport
import com.example.data.local.entity.CompanyEntity
import com.example.data.prefs.ActiveCloudEntityState
import com.example.data.prefs.AppLaunchMode
import com.example.ui.screens.O2cCloudScreen
import com.example.ui.theme.MizanTheme
import com.example.ui.viewmodel.O2cCloudViewModel
import org.junit.After
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper
import java.util.concurrent.CopyOnWriteArrayList

/**
 * Robolectric UI test suite for Batch C2 Part 2:
 * - O2C Tab 6: Receivables list, Customer statement, AR aging, and Idempotency recovery
 * - Customer lifecycle actions (activate / archive) in Tab 0
 *
 * Robolectric Rules Enforced:
 * 1. Exactly 1 setContent per @Test.
 * 2. MizanTheme(darkTheme = false) (NEVER isDarkTheme).
 * 3. ShadowLooper.idleMainLooper() + waitUntil (NEVER waitForIdle).
 * 4. Zero Float/Double.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class O2cReceivablesCloudScreenC2Part2RobolectricTest {

    @get:Rule
    val composeRule = createComposeRule()

    private val trackedVms = mutableListOf<O2cCloudViewModel>()

    @After
    fun tearDown() {
        trackedVms.forEach { runCatching { it.clearOnEntitySwitchOrSignOut() } }
        trackedVms.clear()
    }

    private companion object {
        const val ENTITY_ID = "11111111-1111-4111-8111-111111111111"
        const val WORKSPACE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
        const val TEST_UID = "uid-o2c-robo-c2"
        const val CUST_ID = "cust-1"
        const val ALL_PERMISSIONS = """[
            "sales_invoice.read","sales_invoice.create","sales_invoice.post",
            "party_link.read","party_link.create","party_link.update","party_link.statement.read",
            "warehouse.read","warehouse.create","warehouse.activate","warehouse.suspend","warehouse.close",
            "item.read","item.create","sales_return.read","sales_return.create","sales_return.post",
            "cash_receipt.read","cash_receipt.create","cash_receipt.post","allocation.apply",
            "report.aging.read","entity.read"
        ]"""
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

    private val activeCloudEntity = ActiveCloudEntityState(
        workspaceId = WORKSPACE_ID,
        accountingEntityId = ENTITY_ID,
        entityName = "Cloud SAR",
        baseCurrencyCode = "SAR",
        entityProfileMode = "SMALL_BUSINESS",
        roleCode = "owner",
        ownerUid = TEST_UID
    )

    private class FakeC2Server {
        val requests = CopyOnWriteArrayList<RestHttpRequest>()

        var customersJson = """[
            {"id":"cust-1","code":"CUST-01","display_name":"Alpha Store","party_role":"customer","credit_limit_minor":"500000","payment_terms_days":30,"is_active":true,"version":2}
        ]"""

        var receivablesJson = """{
            "accounting_entity_id":"$ENTITY_ID",
            "as_of_date":"2026-06-30",
            "total_count":1,
            "limit":50,
            "offset":0,
            "items":[{
                "sales_invoice_id":"inv-101",
                "document_number":"INV-2026-001",
                "party_link_id":"cust-1",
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
        }"""

        var statementJson = """{
            "accounting_entity_id":"$ENTITY_ID",
            "customer_id":"cust-1",
            "customer_code":"CUST-01",
            "customer_name":"Alpha Store",
            "from_date":"2026-01-01",
            "to_date":"2026-06-30",
            "currencies":[{
                "currency_code":"SAR",
                "opening_balance_minor":"0",
                "closing_balance_minor":"60000",
                "total_debit_minor":"100000",
                "total_credit_minor":"40000",
                "lines":[{
                    "date":"2026-06-01",
                    "document_type":"sales_invoice",
                    "document_id":"inv-101",
                    "document_number":"INV-2026-001",
                    "reference":null,
                    "currency_code":"SAR",
                    "debit_minor":"100000",
                    "credit_minor":"0",
                    "running_balance_minor":"100000"
                }]
            }]
        }"""

        var arAgingJson = """{
            "accounting_entity_id":"$ENTITY_ID",
            "ledger_type":"ar",
            "as_of_date":"2026-06-30",
            "total_count":1,
            "limit":50,
            "offset":0,
            "reconciliation_status":"RECONCILED",
            "by_currency":[{
                "currency_code":"SAR",
                "control_account_id":"acc-1",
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
                "document_number":"INV-2026-001",
                "party_link_id":"cust-1",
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
        }"""

        val transport = RestHttpTransport { req ->
            requests += req
            when {
                req.method == "GET" && req.url.endsWith("/context") -> RestHttpResponse(
                    200,
                    """{
                        "ok":true,
                        "data":{
                            "accounting_entity_id":"$ENTITY_ID",
                            "accounting_entity_name":"Cloud SAR",
                            "workspace_id":"$WORKSPACE_ID",
                            "country_code":"SA",
                            "base_currency":{"code":"SAR","name":"Saudi Riyal","minor_unit_scale":2},
                            "currencies":[{"code":"SAR","name":"Saudi Riyal","minor_unit_scale":2,"is_base":true}],
                            "fiscal_periods":[{"id":"per-1","period_code":"2026-06","start_date":"2026-06-01","end_date":"2026-06-30","status":"open"}],
                            "actor":{"role_code":"owner","permissions":$ALL_PERMISSIONS}
                        }
                    }"""
                )
                req.method == "GET" && req.url.contains("/reconciliation/subledger-to-gl") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"accounting_entity_id":"$ENTITY_ID","overall_status":"RECONCILED","rows":[]}}"""
                )
                req.method == "GET" && req.url.endsWith("/customers") -> RestHttpResponse(200, """{"ok":true,"data":$customersJson}""")
                req.method == "GET" && req.url.endsWith("/items") -> RestHttpResponse(200, """{"ok":true,"data":[]}""")
                req.method == "GET" && req.url.endsWith("/warehouses") -> RestHttpResponse(200, """{"ok":true,"data":[]}""")
                req.method == "GET" && req.url.endsWith("/sales-invoices") -> RestHttpResponse(200, """{"ok":true,"data":[]}""")
                req.method == "GET" && req.url.endsWith("/sales-returns") -> RestHttpResponse(200, """{"ok":true,"data":[]}""")
                req.method == "GET" && req.url.endsWith("/cash-receipts") -> RestHttpResponse(200, """{"ok":true,"data":[]}""")
                req.method == "GET" && req.url.endsWith("/allocations") -> RestHttpResponse(200, """{"ok":true,"data":[]}""")
                req.method == "GET" && req.url.endsWith("/cash-accounts") -> RestHttpResponse(200, """{"ok":true,"data":[]}""")
                req.method == "GET" && req.url.endsWith("/bank-accounts") -> RestHttpResponse(200, """{"ok":true,"data":[]}""")
                req.method == "GET" && req.url.contains("/receivables") -> RestHttpResponse(200, """{"ok":true,"data":$receivablesJson}""")
                req.method == "GET" && req.url.contains("/statement") -> RestHttpResponse(200, """{"ok":true,"data":$statementJson}""")
                req.method == "GET" && req.url.contains("/reports/aging") -> RestHttpResponse(200, """{"ok":true,"data":$arAgingJson}""")
                req.method == "GET" && req.url.contains("/idempotency/key-999") -> RestHttpResponse(
                    200,
                    """{"ok":true,"idempotency_key":"key-999","record":{"data":{"id":"rec-999","document_number":"DOC-999"}}}"""
                )
                req.method == "POST" && req.url.endsWith("/archive") -> RestHttpResponse(
                    200,
                    """{"ok":true,"operation_state":"CLOUD_POSTED","data":{"id":"cust-1","version":3,"is_active":false,"replayed":false}}"""
                )
                else -> RestHttpResponse(404, """{"ok":false,"error":{"code":"NOT_FOUND","message":"Unmocked"}}""")
            }
        }
    }

    private fun newVm(server: FakeC2Server): O2cCloudViewModel =
        O2cCloudViewModel(
            MizanBackendRestClient(
                baseUrlProvider = { "https://api.mizan.test" },
                bearerTokenProvider = { "test-token-123456" },
                transport = server.transport,
                requireHttpsOnly = false
            )
        ).also { trackedVms += it }

    private fun pumpUntilTag(tag: String) {
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            composeRule.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
        }
    }

    private fun awaitCondition(
        description: String,
        vm: O2cCloudViewModel,
        server: FakeC2Server,
        limitMillis: Long = 5_000L,
        condition: () -> Boolean
    ) {
        val result = runCatching {
            composeRule.waitUntil(timeoutMillis = limitMillis) {
                ShadowLooper.idleMainLooper()
                condition()
            }
        }
        if (result.isFailure) {
            val s = vm.uiState.value
            val reqs = server.requests.joinToString("; ") { "${it.method} ${it.url}" }
            throw AssertionError(
                "Timed out after ${limitMillis}ms waiting for [$description]. " +
                    "errorCode=${s.errorCode}, errorMessage=${s.errorMessage}, " +
                    "isReceivablesLoading=${s.isReceivablesLoading}, receivablesError=${s.receivablesError}, receivablesCount=${s.receivablesReport?.items?.size}, " +
                    "isStatementLoading=${s.isStatementLoading}, statementError=${s.statementError}, stmtCurrencies=${s.customerStatementReport?.currencies?.size}, " +
                    "isArAgingLoading=${s.isArAgingLoading}, arAgingError=${s.arAgingError}, hasArAging=${s.arAgingReport != null}, " +
                    "isIdempotencyLoading=${s.isIdempotencyLoading}, idempotencyError=${s.idempotencyLookupError}, hasIdempotency=${s.idempotencyLookup != null}. " +
                    "Requests=[$reqs]",
                result.exceptionOrNull()
            )
        }
    }

    private fun waitForInitialLoad() {
        pumpUntilTag("o2c_cloud_customer_card_CUST-01")
    }

    private fun selectTab(tag: String) {
        pumpUntilTag(tag)
        composeRule.onNodeWithTag(tag).performScrollTo().performClick()
        ShadowLooper.idleMainLooper()
    }

    private fun scrollAndAssertDisplayed(listTag: String, itemTag: String) {
        composeRule.onNodeWithTag(listTag).performScrollToNode(hasTestTag(itemTag))
        ShadowLooper.idleMainLooper()
        composeRule.onNodeWithTag(itemTag).assertIsDisplayed()
    }

    private fun scrollAssertEnabledAndClick(listTag: String, buttonTag: String) {
        composeRule.onNodeWithTag(listTag).performScrollToNode(hasTestTag(buttonTag))
        ShadowLooper.idleMainLooper()
        composeRule.onNodeWithTag(buttonTag).performScrollTo()
        ShadowLooper.idleMainLooper()
        composeRule.onNodeWithTag(buttonTag).assertIsDisplayed().assertIsEnabled().performClick()
        ShadowLooper.idleMainLooper()
    }

    @Test
    fun testTabReceivablesDisplaysReceivablesCards() {
        val server = FakeC2Server()
        val vm = newVm(server)

        composeRule.setContent {
            MizanTheme(darkTheme = false) {
                O2cCloudScreen(
                    o2cCloudViewModel = vm,
                    userUid = TEST_UID,
                    launchMode = AppLaunchMode.CLOUD,
                    activeCloudEntity = activeCloudEntity,
                    isArabic = true,
                    activeCompany = cloudCompany
                )
            }
        }

        waitForInitialLoad()
        selectTab("o2c_cloud_tab_receivables")

        pumpUntilTag("o2c_cloud_receivables_section")
        scrollAssertEnabledAndClick("o2c_cloud_receivables_section", "o2c_cloud_load_receivables_btn")

        awaitCondition("receivables GET and report loaded", vm, server) {
            server.requests.any { it.method == "GET" && it.url.contains("/receivables") } &&
                !vm.uiState.value.isReceivablesLoading &&
                vm.uiState.value.receivablesReport?.items?.isNotEmpty() == true
        }
        assertTrue(server.requests.any { it.method == "GET" && it.url.contains("/receivables") })

        scrollAndAssertDisplayed("o2c_cloud_receivables_section", "o2c_cloud_receivable_card_INV-2026-001")
        composeRule.onNode(
            hasText("INV-2026-001", substring = true) and hasAnyAncestor(hasTestTag("o2c_cloud_receivable_card_INV-2026-001")),
            useUnmergedTree = true
        ).assertIsDisplayed()
    }

    @Test
    fun testCustomerStatementDisplaysMultiCurrencyCards() {
        val server = FakeC2Server()
        val vm = newVm(server)

        composeRule.setContent {
            MizanTheme(darkTheme = false) {
                O2cCloudScreen(
                    o2cCloudViewModel = vm,
                    userUid = TEST_UID,
                    launchMode = AppLaunchMode.CLOUD,
                    activeCloudEntity = activeCloudEntity,
                    isArabic = true,
                    activeCompany = cloudCompany
                )
            }
        }

        waitForInitialLoad()
        selectTab("o2c_cloud_tab_receivables")

        pumpUntilTag("o2c_cloud_subtab_statement")
        composeRule.onNodeWithTag("o2c_cloud_subtab_statement").performClick()
        ShadowLooper.idleMainLooper()

        pumpUntilTag("o2c_cloud_customer_statement_section")
        composeRule.onNodeWithTag("o2c_cloud_customer_statement_section")
            .performScrollToNode(hasTestTag("o2c_cloud_statement_customer_picker"))
        ShadowLooper.idleMainLooper()
        composeRule.onNodeWithTag("o2c_cloud_statement_customer_picker").performScrollTo().assertIsDisplayed().performClick()
        ShadowLooper.idleMainLooper()

        awaitCondition("Alpha Store dropdown option visible", vm, server) {
            composeRule.onAllNodesWithText("Alpha Store", substring = true)
                .fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithText("Alpha Store", substring = true).performClick()
        ShadowLooper.idleMainLooper()

        awaitCondition("Alpha Store selected in picker", vm, server) {
            composeRule.onAllNodes(
                hasText("Alpha Store", substring = true) and hasAnyAncestor(hasTestTag("o2c_cloud_statement_customer_picker")),
                useUnmergedTree = true
            ).fetchSemanticsNodes().isNotEmpty()
        }

        scrollAssertEnabledAndClick("o2c_cloud_customer_statement_section", "o2c_cloud_load_statement_btn")

        awaitCondition("customer statement GET and report loaded", vm, server) {
            server.requests.any { it.method == "GET" && it.url.contains("/customers/$CUST_ID/statement") } &&
                !vm.uiState.value.isStatementLoading &&
                vm.uiState.value.customerStatementReport?.currencies?.isNotEmpty() == true
        }
        assertTrue(server.requests.any { it.method == "GET" && it.url.contains("/customers/$CUST_ID/statement") })

        scrollAndAssertDisplayed("o2c_cloud_customer_statement_section", "o2c_cloud_statement_currency_SAR")
        assertTrue(
            composeRule.onAllNodes(
                hasText("SAR", substring = true) and hasAnyAncestor(hasTestTag("o2c_cloud_statement_currency_SAR")),
                useUnmergedTree = true
            ).fetchSemanticsNodes().isNotEmpty()
        )
    }

    @Test
    fun testArAgingDisplaysReconciliationStatusAndBuckets() {
        val server = FakeC2Server()
        val vm = newVm(server)

        composeRule.setContent {
            MizanTheme(darkTheme = false) {
                O2cCloudScreen(
                    o2cCloudViewModel = vm,
                    userUid = TEST_UID,
                    launchMode = AppLaunchMode.CLOUD,
                    activeCloudEntity = activeCloudEntity,
                    isArabic = true,
                    activeCompany = cloudCompany
                )
            }
        }

        waitForInitialLoad()
        selectTab("o2c_cloud_tab_receivables")

        pumpUntilTag("o2c_cloud_subtab_aging")
        composeRule.onNodeWithTag("o2c_cloud_subtab_aging").performClick()
        ShadowLooper.idleMainLooper()

        pumpUntilTag("o2c_cloud_ar_aging_section")
        scrollAssertEnabledAndClick("o2c_cloud_ar_aging_section", "o2c_cloud_load_ar_aging_btn")

        awaitCondition("arAging GET and report loaded", vm, server) {
            server.requests.any { it.method == "GET" && it.url.contains("/reports/aging") && it.url.contains("ledger_type=ar") } &&
                !vm.uiState.value.isArAgingLoading &&
                vm.uiState.value.arAgingReport != null
        }
        assertTrue(server.requests.any { it.method == "GET" && it.url.contains("/reports/aging") && it.url.contains("ledger_type=ar") })

        scrollAndAssertDisplayed("o2c_cloud_ar_aging_section", "o2c_cloud_ar_aging_recon_status")
        composeRule.onNode(
            hasText("RECONCILED", substring = true) and hasAnyAncestor(hasTestTag("o2c_cloud_ar_aging_recon_status")),
            useUnmergedTree = true
        ).assertIsDisplayed()

        scrollAndAssertDisplayed("o2c_cloud_ar_aging_section", "o2c_cloud_ar_aging_buckets_SAR")
        listOf("جاري", "1–30d", "31–60d", "61–90d", "91d+").forEach { bucketLabel ->
            composeRule.onNode(
                hasText(bucketLabel, substring = true) and hasAnyAncestor(hasTestTag("o2c_cloud_ar_aging_buckets_SAR")),
                useUnmergedTree = true
            ).assertExists()
        }
    }

    @Test
    fun testIdempotencyLookupDisplaysMatchedResult() {
        val server = FakeC2Server()
        val vm = newVm(server)

        composeRule.setContent {
            MizanTheme(darkTheme = false) {
                O2cCloudScreen(
                    o2cCloudViewModel = vm,
                    userUid = TEST_UID,
                    launchMode = AppLaunchMode.CLOUD,
                    activeCloudEntity = activeCloudEntity,
                    isArabic = true,
                    activeCompany = cloudCompany
                )
            }
        }

        waitForInitialLoad()
        selectTab("o2c_cloud_tab_receivables")

        pumpUntilTag("o2c_cloud_subtab_idempotency")
        composeRule.onNodeWithTag("o2c_cloud_subtab_idempotency").performClick()
        ShadowLooper.idleMainLooper()

        pumpUntilTag("o2c_cloud_idempotency_section")
        composeRule.onNodeWithTag("o2c_cloud_idempotency_section")
            .performScrollToNode(hasTestTag("o2c_cloud_idempotency_key_input"))
        composeRule.onNodeWithTag("o2c_cloud_idempotency_key_input").performTextInput("key-999")
        ShadowLooper.idleMainLooper()

        composeRule.onNodeWithTag("o2c_cloud_idempotency_section")
            .performScrollToNode(hasTestTag("o2c_cloud_lookup_idempotency_btn"))
        composeRule.onNodeWithTag("o2c_cloud_lookup_idempotency_btn").assertIsEnabled().performClick()
        ShadowLooper.idleMainLooper()

        awaitCondition("idempotencyLookup loaded", vm, server) {
            !vm.uiState.value.isIdempotencyLoading &&
                vm.uiState.value.idempotencyLookup != null
        }
        assertTrue(server.requests.any { it.method == "GET" && it.url.contains("/idempotency/key-999") })

        scrollAndAssertDisplayed("o2c_cloud_idempotency_section", "o2c_cloud_idempotency_result")
        composeRule.onNodeWithTag("o2c_cloud_idempotency_status", useUnmergedTree = true)
            .assertIsDisplayed()
            .assertTextContains("HTTP 200", substring = true)
    }

    @Test
    fun testCustomerCardDisplaysArchiveButtonWhenAuthorized() {
        val server = FakeC2Server()
        val vm = newVm(server)

        composeRule.setContent {
            MizanTheme(darkTheme = false) {
                O2cCloudScreen(
                    o2cCloudViewModel = vm,
                    userUid = TEST_UID,
                    launchMode = AppLaunchMode.CLOUD,
                    activeCloudEntity = activeCloudEntity,
                    isArabic = true,
                    activeCompany = cloudCompany
                )
            }
        }

        waitForInitialLoad()
        composeRule.onNodeWithTag("o2c_cloud_customer_card_CUST-01").assertIsDisplayed()
        composeRule.onNodeWithTag("o2c_cloud_customer_archive_btn_CUST-01").assertIsDisplayed()
    }
}
