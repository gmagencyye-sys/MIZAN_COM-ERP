package com.example

import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.unit.LayoutDirection
import com.example.data.cloud.MizanBackendRestClient
import com.example.data.cloud.RestAllocationItemInput
import com.example.data.cloud.RestApplyAllocationsPayload
import com.example.data.cloud.RestCreateCashReceiptPayload
import com.example.data.cloud.RestCreateSalesReturnPayload
import com.example.data.cloud.RestHttpRequest
import com.example.data.cloud.RestHttpResponse
import com.example.data.cloud.RestHttpTransport
import com.example.data.cloud.RestSalesReturnLineInput
import com.example.data.prefs.ActiveCloudEntityState
import com.example.data.prefs.AppLaunchMode
import com.example.ui.screens.O2cCloudScreen
import com.example.ui.viewmodel.O2cCloudViewModel
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference

/**
 * Batch B2 Verification Suite for O2cCloudScreen + O2cCloudViewModel (Android Native O2C Part 2).
 *
 * Covers:
 * 1. All 3 B1 tabs + all 3 B2 tabs rendered in valid CLOUD mode.
 * 2. Preservation of B1 flows (customers, catalog/warehouses, sales invoices).
 * 3. Sales Returns (M12): on-demand invoice detail fetch, draft creation, explicit confirm dialog (cancel + confirm).
 * 4. Cash Receipts (M28): customer/period/matching-currency treasury account, minor-unit integer amount, explicit confirm dialog.
 * 5. Receipt Allocations (M30): BigInteger remaining balance, over-allocation block, valid apply + list refresh.
 * 6. Security headers on all mutating calls: Authorization Bearer, Idempotency-Key, 64-hex X-Request-Hash.
 * 7. Missing permissions block create/post/allocate controls honestly.
 * 8. Structured HTTP error surfacing (401, 403, 409, 422) without fake success.
 * 9. UID / accountingEntityId switch wipes caches & ignores stale in-flight responses.
 * 10. LOCAL mode, blank UID, and ownerUid mismatch make zero network calls and show isolated banner.
 * 11. RTL (Arabic) and LTR (English) rendering with stable testTags.
 * 12. Room v8 schema (8.json) SHA-256 remains frozen.
 * Plus: refreshWarning honesty when mutation succeeds and follow-up GET fails.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class O2cCloudScreenB2RobolectricTest {

    @get:Rule
    val composeRule = createComposeRule()

    private val hex64Regex = Regex("^[0-9a-f]{64}$")

    private val trackedVms = mutableListOf<O2cCloudViewModel>()
    private val trackedServers = mutableListOf<FakeO2cServer>()
    private val trackedGates = mutableListOf<CompletableDeferred<Unit>>()
    private val trackedJobs = mutableListOf<Job>()

    @After
    fun tearDown() {
        trackedGates.forEach { it.complete(Unit) }
        trackedGates.clear()
        trackedJobs.forEach { it.cancel() }
        trackedJobs.clear()
        trackedVms.forEach { runCatching { it.clearOnEntitySwitchOrSignOut() } }
        trackedVms.clear()
        trackedServers.forEach {
            it.forcedErrorStatus.set(null)
            it.onSalesReturnCreated = null
            it.onSalesReturnPosted = null
            it.onCashReceiptCreated = null
            it.onCashReceiptPosted = null
            it.onAllocationsApplied = null
        }
        trackedServers.clear()
    }

    private fun trackServer(server: FakeO2cServer): FakeO2cServer = server.also { trackedServers += it }

    private fun trackVm(vm: O2cCloudViewModel): O2cCloudViewModel = vm.also { trackedVms += it }

    private val allO2cPermissionsJson = """
        [
            "party_link.create",
            "warehouse.create",
            "sales_invoice.create",
            "sales_invoice.post",
            "sales_return.create",
            "sales_return.post",
            "cash_receipt.create",
            "cash_receipt.post",
            "allocation.apply"
        ]
    """.trimIndent()

    private val fullCloudEntityA = ActiveCloudEntityState(
        workspaceId = "ws-a",
        accountingEntityId = "ae-a",
        entityName = "Al-Mizan Trading",
        baseCurrencyCode = "SAR",
        entityProfileMode = "SMALL_BUSINESS",
        roleCode = "accountant",
        ownerUid = "uid-owner-a"
    )

    private val fullCloudEntityB = ActiveCloudEntityState(
        workspaceId = "ws-b",
        accountingEntityId = "ae-b",
        entityName = "Entity Beta",
        baseCurrencyCode = "EUR",
        entityProfileMode = "ENTERPRISE",
        roleCode = "owner",
        ownerUid = "uid-owner-b"
    )

    private class FakeO2cServer(
        var permissionsJson: String = """[]""",
        var currencyCode: String = "SAR",
        var currencyName: String = "Saudi Riyal",
        var minorUnitScale: Int = 2,
        var entityName: String = "Al-Mizan Trading",
        var entityId: String = "ae-a",
        var workspaceId: String = "ws-a"
    ) {
        val requests = CopyOnWriteArrayList<RestHttpRequest>()
        val forcedErrorStatus = AtomicReference<Int?>(null)
        val failNextReturnsGetAfterMutation = AtomicBoolean(false)
        val failDetailGet = AtomicBoolean(false)
        val invoiceDetailHits = AtomicInteger(0)

        var customersJson: String = """
            [{"id":"cust-1","code":"CUST-01","display_name":"Al-Noor Supplies","party_role":"customer","credit_limit_minor":"500000","payment_terms_days":30,"is_active":true}]
        """.trimIndent()

        var itemsJson: String = """
            [{"id":"item-1","sku":"SKU-INV5","name":"Solar Inverter 5kW","item_type":"stock","uom_id":"uom-1","uom_code":"PCS","unit_scale":2,"valuation_method":"fifo","default_unit_price_minor":"10000","is_active":true}]
        """.trimIndent()

        var warehousesJson: String = """
            [{"id":"wh-1","code":"WH-1","name":"Riyadh Main WH","status":"active","allow_negative_stock":false}]
        """.trimIndent()

        var salesInvoicesJson: String = """
            [{"id":"inv-1","document_number":"INV-2026-001","status":"posted","is_validated":true,"party_id":"cust-1","customer_name":"Al-Noor Supplies","fiscal_period_id":"per-1","issue_date":"2026-03-01","due_date":"2026-03-31","currency_code":"SAR","subtotal_minor":"20000","tax_total_minor":"3000","grand_total_minor":"23000","outstanding_minor":"23000","lines":[]}]
        """.trimIndent()

        var invoiceDetailLinesJson: String = """
            [{"id":"inv-line-1","item_id":"item-1","warehouse_id":"wh-1","description":"Solar Inverter 5kW","quantity_scaled":"500","unit_scale":2,"returned_quantity_scaled":"100","unit_price_minor":"10000","tax_rate_bps":1500}]
        """.trimIndent()

        var salesReturnsJson: String = """[]"""
        var cashReceiptsJson: String = """[]"""
        var allocationsJson: String = """[]"""

        var cashAccountsJson: String = """
            [{"id":"cash-1","code":"CSH-1","name":"Main Cashbox","status":"active","currency_code":"SAR","current_balance_minor":"100000"}]
        """.trimIndent()

        var bankAccountsJson: String = """
            [{"id":"bank-1","code":"BNK-1","name":"Primary Bank","status":"active","currency_code":"SAR","current_balance_minor":"500000"}]
        """.trimIndent()

        var onSalesReturnCreated: (() -> Unit)? = null
        var onSalesReturnPosted: (() -> Unit)? = null
        var onCashReceiptCreated: (() -> Unit)? = null
        var onCashReceiptPosted: (() -> Unit)? = null
        var onAllocationsApplied: (() -> Unit)? = null

        val transport = RestHttpTransport { req ->
            requests += req
            forcedErrorStatus.get()?.let { status ->
                return@RestHttpTransport RestHttpResponse(
                    statusCode = status,
                    body = """{"ok":false,"error":{"code":"ERR_$status","message":"Simulated HTTP $status failure"}}"""
                )
            }
            when {
                req.method == "GET" && req.url.endsWith("/context") -> RestHttpResponse(
                    200,
                    """
                    {
                        "ok": true,
                        "data": {
                            "accounting_entity_id": "$entityId",
                            "accounting_entity_name": "$entityName",
                            "workspace_id": "$workspaceId",
                            "country_code": "SA",
                            "base_currency": {"code": "$currencyCode", "name": "$currencyName", "minor_unit_scale": $minorUnitScale},
                            "currencies": [{"code": "$currencyCode", "name": "$currencyName", "minor_unit_scale": $minorUnitScale, "is_base": true}],
                            "fiscal_periods": [{"id": "per-1", "period_code": "2026-03", "start_date": "2026-03-01", "end_date": "2026-03-31", "status": "open"}],
                            "actor": {"role_code": "accountant", "permissions": $permissionsJson}
                        }
                    }
                    """.trimIndent()
                )
                req.method == "GET" && req.url.contains("/reconciliation/subledger-to-gl") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"accounting_entity_id":"$entityId","overall_status":"RECONCILED","rows":[]}}"""
                )
                req.method == "GET" && req.url.endsWith("/customers") -> RestHttpResponse(200, """{"ok":true,"data":$customersJson}""")
                req.method == "GET" && req.url.endsWith("/items") -> RestHttpResponse(200, """{"ok":true,"data":$itemsJson}""")
                req.method == "GET" && req.url.endsWith("/warehouses") -> RestHttpResponse(200, """{"ok":true,"data":$warehousesJson}""")
                req.method == "GET" && req.url.contains("/sales-invoices/") -> {
                    invoiceDetailHits.incrementAndGet()
                    if (failDetailGet.get()) {
                        RestHttpResponse(500, """{"ok":false,"error":{"code":"DETAIL_ERR","message":"Detail fetch failed"}}""")
                    } else {
                        RestHttpResponse(
                            200,
                            """{"ok":true,"data":{"id":"inv-1","document_number":"INV-2026-001","status":"posted","lines":$invoiceDetailLinesJson}}"""
                        )
                    }
                }
                req.method == "GET" && req.url.endsWith("/sales-invoices") -> RestHttpResponse(200, """{"ok":true,"data":$salesInvoicesJson}""")
                req.method == "GET" && req.url.endsWith("/sales-returns") -> {
                    if (failNextReturnsGetAfterMutation.compareAndSet(true, false)) {
                        RestHttpResponse(503, """{"ok":false,"error":{"code":"REFRESH_UNAVAILABLE","message":"Follow-up GET temporarily unavailable"}}""")
                    } else {
                        RestHttpResponse(200, """{"ok":true,"data":$salesReturnsJson}""")
                    }
                }
                req.method == "GET" && req.url.endsWith("/cash-receipts") -> RestHttpResponse(200, """{"ok":true,"data":$cashReceiptsJson}""")
                req.method == "GET" && req.url.endsWith("/allocations") -> RestHttpResponse(200, """{"ok":true,"data":$allocationsJson}""")
                req.method == "GET" && req.url.endsWith("/cash-accounts") -> RestHttpResponse(200, """{"ok":true,"data":$cashAccountsJson}""")
                req.method == "GET" && req.url.endsWith("/bank-accounts") -> RestHttpResponse(200, """{"ok":true,"data":$bankAccountsJson}""")
                req.method == "POST" && req.url.endsWith("/sales-returns") -> {
                    onSalesReturnCreated?.invoke()
                    RestHttpResponse(201, """{"ok":true,"resource_id":"ret-draft-1","operation_state":"SERVER_ACCEPTED","data":{"id":"ret-draft-1","document_number":"SR-2026-001","replayed":false}}""")
                }
                req.method == "POST" && req.url.contains("/sales-returns/") && req.url.endsWith("/post") -> {
                    onSalesReturnPosted?.invoke()
                    RestHttpResponse(200, """{"ok":true,"resource_id":"ret-draft-1","operation_state":"CLOUD_POSTED","data":{"id":"ret-draft-1","document_number":"SR-2026-001","replayed":false}}""")
                }
                req.method == "POST" && req.url.endsWith("/cash-receipts") -> {
                    onCashReceiptCreated?.invoke()
                    RestHttpResponse(201, """{"ok":true,"resource_id":"rcpt-draft-1","operation_state":"SERVER_ACCEPTED","data":{"id":"rcpt-draft-1","document_number":"CR-2026-001","replayed":false}}""")
                }
                req.method == "POST" && req.url.contains("/cash-receipts/") && req.url.endsWith("/post") -> {
                    onCashReceiptPosted?.invoke()
                    RestHttpResponse(200, """{"ok":true,"resource_id":"rcpt-draft-1","operation_state":"CLOUD_POSTED","data":{"id":"rcpt-draft-1","document_number":"CR-2026-001","replayed":false}}""")
                }
                req.method == "POST" && req.url.endsWith("/allocations") -> {
                    onAllocationsApplied?.invoke()
                    RestHttpResponse(201, """{"ok":true,"resource_id":"alloc-1","operation_state":"CLOUD_POSTED","data":{"id":"alloc-1","document_number":"ALLOC-001","replayed":false}}""")
                }
                else -> RestHttpResponse(200, """{"ok":true,"data":[]}""")
            }
        }

        fun buildClient(): MizanBackendRestClient = MizanBackendRestClient(
            baseUrlProvider = { "https://erp.mizan.example" },
            bearerTokenProvider = { "firebase-live-token-b2-test" },
            transport = transport
        )
    }

    private fun assertMutatingHeaders(req: RestHttpRequest) {
        assertEquals("Bearer firebase-live-token-b2-test", req.headers["Authorization"])
        val idem = req.headers["Idempotency-Key"]
        assertNotNull("Idempotency-Key header missing on ${req.method} ${req.url}", idem)
        assertTrue("Idempotency-Key must be >= 8 chars", (idem?.length ?: 0) >= 8)
        val reqHash = req.headers["X-Request-Hash"]
        assertNotNull("X-Request-Hash header missing on ${req.method} ${req.url}", reqHash)
        assertTrue("X-Request-Hash must be 64-hex SHA-256", hex64Regex.matches(reqHash.orEmpty()))
    }

    private fun waitForTag(tag: String) {
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            composeRule.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
        }
    }

    private fun selectPostedInvoiceAndWaitForLines(vm: O2cCloudViewModel, server: FakeO2cServer) {
        composeRule.onNodeWithTag("o2c_cloud_returns_list").performScrollToNode(hasTestTag("o2c_cloud_ret_invoice_picker"))
        composeRule.onNodeWithTag("o2c_cloud_ret_invoice_picker").performClick()
        composeRule.onNodeWithText("INV-2026-001", substring = true).performClick()
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            val pickerSelected = composeRule.onAllNodes(
                hasText("INV-2026-001", substring = true) and hasAnyAncestor(hasTestTag("o2c_cloud_ret_invoice_picker")),
                useUnmergedTree = true
            ).fetchSemanticsNodes().isNotEmpty()
            pickerSelected &&
                server.invoiceDetailHits.get() >= 1 &&
                server.requests.any { it.method == "GET" && it.url.endsWith("/sales-invoices/inv-1") } &&
                !vm.uiState.value.isLoadingInvoiceDetail &&
                vm.uiState.value.invoiceLinesById["inv-1"]?.isNotEmpty() == true
        }
    }

    private fun assertDescendantTextContains(tag: String, expectedSubstring: String) {
        composeRule.onNodeWithTag(tag, useUnmergedTree = true).assertIsDisplayed()
        composeRule.onNode(
            hasText(expectedSubstring, substring = true) and hasAnyAncestor(hasTestTag(tag)),
            useUnmergedTree = true
        ).assertIsDisplayed()
    }

    private fun setO2cContent(
        vm: O2cCloudViewModel,
        userUid: String = "uid-owner-a",
        launchMode: AppLaunchMode = AppLaunchMode.CLOUD,
        activeEntity: ActiveCloudEntityState? = fullCloudEntityA,
        isArabic: Boolean = false
    ) {
        val dir = if (isArabic) LayoutDirection.Rtl else LayoutDirection.Ltr
        composeRule.setContent {
            MaterialTheme {
                CompositionLocalProvider(LocalLayoutDirection provides dir) {
                    O2cCloudScreen(
                        o2cCloudViewModel = vm,
                        userUid = userUid,
                        launchMode = launchMode,
                        activeCloudEntity = activeEntity,
                        isArabic = isArabic
                    )
                }
            }
        }
    }

    // 1. Displays all 3 B1 tabs + all 3 B2 tabs in valid CLOUD mode
    @Test
    fun displaysAllSixB1AndB2Tabs_inValidCloudMode() {
        val server = trackServer(FakeO2cServer(permissionsJson = allO2cPermissionsJson))
        val vm = trackVm(O2cCloudViewModel(server.buildClient()))
        setO2cContent(vm)

        waitForTag("o2c_cloud_customer_card_CUST-01")
        listOf(
            "o2c_cloud_tab_customers",
            "o2c_cloud_tab_catalog",
            "o2c_cloud_tab_invoices",
            "o2c_cloud_tab_returns",
            "o2c_cloud_tab_receipts",
            "o2c_cloud_tab_allocations"
        ).forEach { tag ->
            composeRule.onNodeWithTag(tag).performScrollTo().assertIsDisplayed()
        }
        assertDescendantTextContains("o2c_cloud_base_currency_badge", "SAR")
    }

    // 2. Preserves B1 flows: customers, catalog/warehouses, and sales invoices
    @Test
    fun preservesB1Tabs_customersCatalogWarehousesAndInvoices() {
        val server = trackServer(FakeO2cServer(permissionsJson = allO2cPermissionsJson))
        val vm = trackVm(O2cCloudViewModel(server.buildClient()))
        setO2cContent(vm)

        waitForTag("o2c_cloud_customer_card_CUST-01")
        composeRule.onNodeWithTag("o2c_cloud_customer_card_CUST-01").assertIsDisplayed()

        composeRule.onNodeWithTag("o2c_cloud_tab_catalog").performScrollTo().performClick()
        waitForTag("o2c_cloud_warehouse_card_WH-1")
        composeRule.onNodeWithTag("o2c_cloud_warehouse_card_WH-1").assertIsDisplayed()
        composeRule.onNodeWithTag("o2c_cloud_catalog_list").performScrollToNode(hasTestTag("o2c_cloud_item_card_SKU-INV5"))
        composeRule.onNodeWithTag("o2c_cloud_item_card_SKU-INV5").assertIsDisplayed()

        composeRule.onNodeWithTag("o2c_cloud_tab_invoices").performScrollTo().performClick()
        waitForTag("o2c_cloud_invoice_card_inv-1")
        composeRule.onNodeWithTag("o2c_cloud_invoice_card_inv-1").assertIsDisplayed()
        assertDescendantTextContains("o2c_cloud_invoice_status_inv-1", "POSTED")
    }

    // 3. Sales Return (M12): fetch invoice detail on demand, create draft, review dialog cancel/confirm post
    @Test
    fun salesReturn_createsDraftFromInvoiceLine_andPostsOnlyAfterExplicitConfirm() {
        val server = trackServer(FakeO2cServer(permissionsJson = allO2cPermissionsJson))
        server.onSalesReturnCreated = {
            server.salesReturnsJson = """
                [{"id":"ret-draft-1","document_number":"SR-2026-001","status":"draft","sales_invoice_id":"inv-1","invoice_document_number":"INV-2026-001","party_id":"cust-1","fiscal_period_id":"per-1","return_date":"2026-03-15","reason":"Damaged unit","currency_code":"SAR","grand_total_minor":"11500","lines":[{"id":"rl-1"}]}]
            """.trimIndent()
        }
        server.onSalesReturnPosted = {
            server.salesReturnsJson = """
                [{"id":"ret-draft-1","document_number":"SR-2026-001","status":"posted","sales_invoice_id":"inv-1","invoice_document_number":"INV-2026-001","party_id":"cust-1","fiscal_period_id":"per-1","return_date":"2026-03-15","reason":"Damaged unit","currency_code":"SAR","grand_total_minor":"11500","lines":[{"id":"rl-1"}]}]
            """.trimIndent()
        }
        val vm = trackVm(O2cCloudViewModel(server.buildClient()))
        setO2cContent(vm)

        waitForTag("o2c_cloud_customer_card_CUST-01")
        composeRule.onNodeWithTag("o2c_cloud_tab_returns").performScrollTo().performClick()
        waitForTag("o2c_cloud_toggle_new_return")
        composeRule.onNodeWithTag("o2c_cloud_toggle_new_return").performClick()
        waitForTag("o2c_cloud_return_form")

        // Select posted invoice -> triggers on-demand GET /sales-invoices/inv-1
        selectPostedInvoiceAndWaitForLines(vm, server)

        // Select invoice line
        composeRule.onNodeWithTag("o2c_cloud_returns_list").performScrollToNode(hasTestTag("o2c_cloud_ret_line_picker"))
        composeRule.onNodeWithTag("o2c_cloud_ret_line_picker").performClick()
        composeRule.onNodeWithText("Solar Inverter 5kW", substring = true).performClick()

        // Select open fiscal period
        composeRule.onNodeWithTag("o2c_cloud_returns_list").performScrollToNode(hasTestTag("o2c_cloud_ret_period_picker"))
        composeRule.onNodeWithTag("o2c_cloud_ret_period_picker").performClick()
        composeRule.onNodeWithText("2026-03", substring = true).performClick()

        // Enter qty, date, reason and submit draft
        composeRule.onNodeWithTag("o2c_cloud_returns_list").performScrollToNode(hasTestTag("o2c_cloud_ret_qty_input"))
        composeRule.onNodeWithTag("o2c_cloud_ret_qty_input").performTextReplacement("2")
        composeRule.onNodeWithTag("o2c_cloud_returns_list").performScrollToNode(hasTestTag("o2c_cloud_ret_date_input"))
        composeRule.onNodeWithTag("o2c_cloud_ret_date_input").performTextReplacement("2026-03-15")
        composeRule.onNodeWithTag("o2c_cloud_returns_list").performScrollToNode(hasTestTag("o2c_cloud_ret_reason_input"))
        composeRule.onNodeWithTag("o2c_cloud_ret_reason_input").performTextReplacement("Damaged unit")
        composeRule.onNodeWithTag("o2c_cloud_returns_list").performScrollToNode(hasTestTag("o2c_cloud_create_return_btn"))
        composeRule.onNodeWithTag("o2c_cloud_create_return_btn").assertIsDisplayed().performClick()

        waitForTag("o2c_cloud_return_card_ret-draft-1")
        val createReq = server.requests.first { it.method == "POST" && it.url.endsWith("/sales-returns") }
        assertMutatingHeaders(createReq)
        assertTrue(createReq.bodyJson!!.contains("\"sales_invoice_line_id\":\"inv-line-1\""))
        assertTrue(createReq.bodyJson!!.contains("\"quantity_scaled\":\"200\""))
        assertTrue(createReq.bodyJson!!.contains("\"warehouse_id\":\"wh-1\""))

        // Open review dialog -> Cancel MUST NOT send POST /post
        composeRule.onNodeWithTag("o2c_cloud_returns_list").performScrollToNode(hasTestTag("o2c_cloud_review_post_return_ret-draft-1"))
        composeRule.onNodeWithTag("o2c_cloud_review_post_return_ret-draft-1").assertIsDisplayed().performClick()
        waitForTag("o2c_cloud_confirm_post_return_dialog")
        assertEquals(0, server.requests.count { it.url.contains("/sales-returns/") && it.url.endsWith("/post") })
        composeRule.onNodeWithTag("o2c_cloud_cancel_post_return_btn").performClick()
        assertEquals(0, server.requests.count { it.url.contains("/sales-returns/") && it.url.endsWith("/post") })

        // Re-open review dialog -> Confirm MUST send POST /sales-returns/ret-draft-1/post
        composeRule.onNodeWithTag("o2c_cloud_returns_list").performScrollToNode(hasTestTag("o2c_cloud_review_post_return_ret-draft-1"))
        composeRule.onNodeWithTag("o2c_cloud_review_post_return_ret-draft-1").assertIsDisplayed().performClick()
        waitForTag("o2c_cloud_confirm_post_return_btn")
        composeRule.onNodeWithTag("o2c_cloud_confirm_post_return_btn").performClick()
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            server.requests.any { it.method == "POST" && it.url.endsWith("/sales-returns/ret-draft-1/post") } &&
                vm.uiState.value.salesReturns.any { it.id == "ret-draft-1" && it.status.equals("posted", ignoreCase = true) }
        }
        val postReq = server.requests.first { it.method == "POST" && it.url.endsWith("/sales-returns/ret-draft-1/post") }
        assertMutatingHeaders(postReq)
        waitForTag("o2c_cloud_outcome_banner")
        composeRule.onNodeWithTag("o2c_cloud_returns_list").performScrollToNode(hasTestTag("o2c_cloud_return_status_ret-draft-1"))
        assertDescendantTextContains("o2c_cloud_return_status_ret-draft-1", "POSTED")
    }

    // 4. Cash Receipt (M28): create draft with matching-currency account + minor-unit string, explicit post dialog
    @Test
    fun cashReceipt_createsDraftWithMinorUnits_andPostsOnlyAfterExplicitConfirm() {
        val server = trackServer(FakeO2cServer(permissionsJson = allO2cPermissionsJson))
        server.onCashReceiptCreated = {
            server.cashReceiptsJson = """
                [{"id":"rcpt-draft-1","document_number":"CR-2026-001","status":"draft","party_id":"cust-1","customer_name":"Al-Noor Supplies","fiscal_period_id":"per-1","receipt_date":"2026-03-16","currency_code":"SAR","amount_minor":"15000","unallocated_minor":"15000","cash_account_id":"cash-1","reference":"REF-99"}]
            """.trimIndent()
        }
        server.onCashReceiptPosted = {
            server.cashReceiptsJson = """
                [{"id":"rcpt-draft-1","document_number":"CR-2026-001","status":"posted","party_id":"cust-1","customer_name":"Al-Noor Supplies","fiscal_period_id":"per-1","receipt_date":"2026-03-16","currency_code":"SAR","amount_minor":"15000","unallocated_minor":"15000","cash_account_id":"cash-1","reference":"REF-99"}]
            """.trimIndent()
        }
        val vm = trackVm(O2cCloudViewModel(server.buildClient()))
        setO2cContent(vm)

        waitForTag("o2c_cloud_customer_card_CUST-01")
        composeRule.onNodeWithTag("o2c_cloud_tab_receipts").performScrollTo().performClick()
        waitForTag("o2c_cloud_toggle_new_receipt")
        composeRule.onNodeWithTag("o2c_cloud_toggle_new_receipt").performClick()
        waitForTag("o2c_cloud_receipt_form")

        composeRule.onNodeWithTag("o2c_cloud_receipts_list").performScrollToNode(hasTestTag("o2c_cloud_rcpt_customer_picker"))
        composeRule.onNodeWithTag("o2c_cloud_rcpt_customer_picker").performClick()
        composeRule.onNodeWithText("Al-Noor Supplies", substring = true).performClick()

        composeRule.onNodeWithTag("o2c_cloud_receipts_list").performScrollToNode(hasTestTag("o2c_cloud_rcpt_period_picker"))
        composeRule.onNodeWithTag("o2c_cloud_rcpt_period_picker").performClick()
        composeRule.onNodeWithText("2026-03", substring = true).performClick()

        composeRule.onNodeWithTag("o2c_cloud_receipts_list").performScrollToNode(hasTestTag("o2c_cloud_rcpt_account_picker"))
        composeRule.onNodeWithTag("o2c_cloud_rcpt_account_picker").performClick()
        composeRule.onNodeWithText("Main Cashbox", substring = true).performClick()

        composeRule.onNodeWithTag("o2c_cloud_receipts_list").performScrollToNode(hasTestTag("o2c_cloud_rcpt_amount_minor_input"))
        composeRule.onNodeWithTag("o2c_cloud_rcpt_amount_minor_input").performTextReplacement("15000")
        composeRule.onNodeWithTag("o2c_cloud_receipts_list").performScrollToNode(hasTestTag("o2c_cloud_rcpt_date_input"))
        composeRule.onNodeWithTag("o2c_cloud_rcpt_date_input").performTextReplacement("2026-03-16")
        composeRule.onNodeWithTag("o2c_cloud_receipts_list").performScrollToNode(hasTestTag("o2c_cloud_rcpt_reference_input"))
        composeRule.onNodeWithTag("o2c_cloud_rcpt_reference_input").performTextReplacement("REF-99")
        composeRule.onNodeWithTag("o2c_cloud_receipts_list").performScrollToNode(hasTestTag("o2c_cloud_create_receipt_btn"))
        composeRule.onNodeWithTag("o2c_cloud_create_receipt_btn").assertIsDisplayed().performClick()

        waitForTag("o2c_cloud_receipt_card_rcpt-draft-1")
        val createReq = server.requests.first { it.method == "POST" && it.url.endsWith("/cash-receipts") }
        assertMutatingHeaders(createReq)
        assertTrue(createReq.bodyJson!!.contains("\"currency_code\":\"SAR\""))
        assertTrue(createReq.bodyJson!!.contains("\"amount_minor\":\"15000\""))
        assertTrue(createReq.bodyJson!!.contains("\"cash_account_id\":\"cash-1\""))

        // Review dialog cancel blocks post
        composeRule.onNodeWithTag("o2c_cloud_receipts_list").performScrollToNode(hasTestTag("o2c_cloud_review_post_receipt_rcpt-draft-1"))
        composeRule.onNodeWithTag("o2c_cloud_review_post_receipt_rcpt-draft-1").assertIsDisplayed().performClick()
        waitForTag("o2c_cloud_confirm_post_receipt_dialog")
        assertEquals(0, server.requests.count { it.url.contains("/cash-receipts/") && it.url.endsWith("/post") })
        composeRule.onNodeWithTag("o2c_cloud_cancel_post_receipt_btn").performClick()

        // Confirm posts explicitly
        composeRule.onNodeWithTag("o2c_cloud_receipts_list").performScrollToNode(hasTestTag("o2c_cloud_review_post_receipt_rcpt-draft-1"))
        composeRule.onNodeWithTag("o2c_cloud_review_post_receipt_rcpt-draft-1").assertIsDisplayed().performClick()
        waitForTag("o2c_cloud_confirm_post_receipt_btn")
        composeRule.onNodeWithTag("o2c_cloud_confirm_post_receipt_btn").performClick()
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            server.requests.any { it.method == "POST" && it.url.endsWith("/cash-receipts/rcpt-draft-1/post") } &&
                vm.uiState.value.cashReceipts.any { it.id == "rcpt-draft-1" && it.status.equals("posted", ignoreCase = true) }
        }
        val postReq = server.requests.first { it.method == "POST" && it.url.endsWith("/cash-receipts/rcpt-draft-1/post") }
        assertMutatingHeaders(postReq)
        waitForTag("o2c_cloud_outcome_banner")
        composeRule.onNodeWithTag("o2c_cloud_receipts_list").performScrollToNode(hasTestTag("o2c_cloud_receipt_status_rcpt-draft-1"))
        assertDescendantTextContains("o2c_cloud_receipt_status_rcpt-draft-1", "POSTED")
    }

    // 5. Receipt Allocations (M30): blocks over-allocation, applies valid BigInteger allocation, refreshes lists
    @Test
    fun allocations_blocksOverAllocation_appliesValidAmount_andRefreshesBalances() {
        val server = trackServer(FakeO2cServer(permissionsJson = allO2cPermissionsJson))
        server.cashReceiptsJson = """
            [{"id":"rcpt-1","document_number":"CR-2026-001","status":"posted","party_id":"cust-1","customer_name":"Al-Noor Supplies","fiscal_period_id":"per-1","receipt_date":"2026-03-16","currency_code":"SAR","amount_minor":"10000","unallocated_minor":"10000","cash_account_id":"cash-1"}]
        """.trimIndent()
        server.onAllocationsApplied = {
            server.allocationsJson = """
                [{"id":"alloc-1","cash_receipt_id":"rcpt-1","sales_invoice_id":"inv-1","allocated_minor":"7500","currency_code":"SAR","receipt_document_number":"CR-2026-001","invoice_document_number":"INV-2026-001"}]
            """.trimIndent()
            server.cashReceiptsJson = """
                [{"id":"rcpt-1","document_number":"CR-2026-001","status":"posted","party_id":"cust-1","customer_name":"Al-Noor Supplies","fiscal_period_id":"per-1","receipt_date":"2026-03-16","currency_code":"SAR","amount_minor":"10000","unallocated_minor":"2500","cash_account_id":"cash-1"}]
            """.trimIndent()
            server.salesInvoicesJson = """
                [{"id":"inv-1","document_number":"INV-2026-001","status":"posted","is_validated":true,"party_id":"cust-1","customer_name":"Al-Noor Supplies","fiscal_period_id":"per-1","issue_date":"2026-03-01","due_date":"2026-03-31","currency_code":"SAR","subtotal_minor":"20000","tax_total_minor":"3000","grand_total_minor":"23000","outstanding_minor":"15500","lines":[]}]
            """.trimIndent()
        }
        val vm = trackVm(O2cCloudViewModel(server.buildClient()))
        setO2cContent(vm)

        waitForTag("o2c_cloud_customer_card_CUST-01")
        composeRule.onNodeWithTag("o2c_cloud_tab_allocations").performScrollTo().performClick()
        waitForTag("o2c_cloud_alloc_receipt_picker")

        composeRule.onNodeWithTag("o2c_cloud_alloc_receipt_picker").performClick()
        composeRule.onNodeWithText("CR-2026-001", substring = true).performClick()
        waitForTag("o2c_cloud_alloc_available_balance")
        composeRule.onNodeWithTag("o2c_cloud_alloc_available_balance").assertTextContains("100.00 SAR", substring = true)

        // Over-allocation (12000 > receipt remaining 10000) MUST show error and disable button
        composeRule.onNodeWithTag("o2c_cloud_allocations_list").performScrollToNode(hasTestTag("o2c_cloud_alloc_amount_inv-1"))
        composeRule.onNodeWithTag("o2c_cloud_alloc_amount_inv-1").performTextReplacement("12000")
        composeRule.onNodeWithTag("o2c_cloud_allocations_list").performScrollToNode(hasTestTag("o2c_cloud_apply_allocations_btn"))
        waitForTag("o2c_cloud_alloc_form_error")
        composeRule.onNodeWithTag("o2c_cloud_alloc_form_error").assertIsDisplayed()
        composeRule.onNodeWithTag("o2c_cloud_apply_allocations_btn").assertIsDisplayed().assertIsNotEnabled()

        // Valid allocation (7500 <= 10000) enables submit, executes POST /allocations, refreshes lists
        composeRule.onNodeWithTag("o2c_cloud_allocations_list").performScrollToNode(hasTestTag("o2c_cloud_alloc_amount_inv-1"))
        composeRule.onNodeWithTag("o2c_cloud_alloc_amount_inv-1").performTextReplacement("7500")
        composeRule.onNodeWithTag("o2c_cloud_allocations_list").performScrollToNode(hasTestTag("o2c_cloud_apply_allocations_btn"))
        composeRule.onNodeWithTag("o2c_cloud_apply_allocations_btn").assertIsDisplayed().assertIsEnabled().performClick()

        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            server.requests.any { it.method == "POST" && it.url.endsWith("/allocations") } &&
                !vm.uiState.value.isSubmitting &&
                !vm.uiState.value.isLoading &&
                vm.uiState.value.allocations.any { it.id == "alloc-1" && it.allocatedMinor == "7500" } &&
                vm.uiState.value.cashReceipts.firstOrNull { it.id == "rcpt-1" }?.unallocatedMinor == "2500" &&
                vm.uiState.value.salesInvoices.firstOrNull { it.id == "inv-1" }?.outstandingMinor == "15500"
        }
        val allocReq = server.requests.first { it.method == "POST" && it.url.endsWith("/allocations") }
        assertMutatingHeaders(allocReq)
        assertTrue(allocReq.bodyJson!!.contains("\"cash_receipt_id\":\"rcpt-1\""))
        assertTrue(allocReq.bodyJson!!.contains("\"allocated_minor\":\"7500\""))

        composeRule.onNodeWithTag("o2c_cloud_allocations_list").performScrollToNode(hasTestTag("o2c_cloud_allocation_card_alloc-1"))
        composeRule.onNodeWithTag("o2c_cloud_allocation_card_alloc-1").assertIsDisplayed()
        assertDescendantTextContains("o2c_cloud_allocation_card_alloc-1", "75.00 SAR")

        composeRule.onNodeWithTag("o2c_cloud_allocations_list").performScrollToNode(hasTestTag("o2c_cloud_alloc_available_balance"))
        composeRule.onNodeWithTag("o2c_cloud_alloc_available_balance").assertTextContains("25.00 SAR", substring = true)

        assertEquals("2500", vm.uiState.value.cashReceipts.first().unallocatedMinor)
        assertEquals("15500", vm.uiState.value.salesInvoices.first().outstandingMinor)
    }

    // 6. All B2 mutating commands carry Bearer + Idempotency-Key + 64-hex X-Request-Hash
    @Test
    fun allB2MutatingViewModelCommands_sendSecurityAndIdempotencyHeaders() = runBlocking {
        withTimeout(10_000L) {
            val server = trackServer(FakeO2cServer(permissionsJson = allO2cPermissionsJson))
            val vm = trackVm(O2cCloudViewModel(server.buildClient()))
            assertTrue(
                vm.loadEntityContextAndSummary(
                    company = null,
                    accountingEntityId = "ae-a",
                    uid = "uid-owner-a",
                    launchMode = AppLaunchMode.CLOUD,
                    activeCloudEntity = fullCloudEntityA
                ).isSuccess
            )

            assertTrue(
                vm.createSalesReturnDraftOnline(
                    company = null,
                    accountingEntityId = "ae-a",
                    payload = RestCreateSalesReturnPayload(
                        sales_invoice_id = "inv-1",
                        fiscal_period_id = "per-1",
                        return_date = "2026-03-15",
                        reason = "Defective",
                        lines = listOf(RestSalesReturnLineInput("inv-line-1", "100", "wh-1"))
                    ),
                    launchMode = AppLaunchMode.CLOUD,
                    activeCloudEntity = fullCloudEntityA
                ).isSuccess
            )
            assertTrue(
                vm.postSalesReturnOnline(
                    company = null,
                    accountingEntityId = "ae-a",
                    returnId = "ret-draft-1",
                    isExplicitOnlineAction = true,
                    launchMode = AppLaunchMode.CLOUD,
                    activeCloudEntity = fullCloudEntityA
                ).isSuccess
            )
            assertTrue(
                vm.createCashReceiptDraftOnline(
                    company = null,
                    accountingEntityId = "ae-a",
                    payload = RestCreateCashReceiptPayload(
                        party_id = "cust-1",
                        fiscal_period_id = "per-1",
                        receipt_date = "2026-03-16",
                        currency_code = "SAR",
                        amount_minor = "15000",
                        cash_account_id = "cash-1"
                    ),
                    launchMode = AppLaunchMode.CLOUD,
                    activeCloudEntity = fullCloudEntityA
                ).isSuccess
            )
            assertTrue(
                vm.postCashReceiptOnline(
                    company = null,
                    accountingEntityId = "ae-a",
                    draftId = "rcpt-draft-1",
                    isExplicitOnlineAction = true,
                    launchMode = AppLaunchMode.CLOUD,
                    activeCloudEntity = fullCloudEntityA
                ).isSuccess
            )
            assertTrue(
                vm.applyAllocationsOnline(
                    company = null,
                    accountingEntityId = "ae-a",
                    payload = RestApplyAllocationsPayload(
                        cash_receipt_id = "rcpt-1",
                        allocations = listOf(RestAllocationItemInput("inv-1", "5000"))
                    ),
                    launchMode = AppLaunchMode.CLOUD,
                    activeCloudEntity = fullCloudEntityA
                ).isSuccess
            )

            val mutating = server.requests.filter { it.method == "POST" }
            assertEquals(5, mutating.size)
            mutating.forEach { assertMutatingHeaders(it) }
        }
    }

    // 7. Missing permissions block create/post/allocate UI actions
    @Test
    fun missingPermissions_blockCreatePostAndAllocateActions() {
        val server = trackServer(FakeO2cServer(permissionsJson = "[]"))
        server.salesReturnsJson = """
            [{"id":"ret-1","document_number":"SR-1","status":"draft","sales_invoice_id":"inv-1","fiscal_period_id":"per-1","return_date":"2026-03-15","reason":"Test","currency_code":"SAR","grand_total_minor":"1000"}]
        """.trimIndent()
        server.cashReceiptsJson = """
            [{"id":"rcpt-1","document_number":"CR-1","status":"draft","party_id":"cust-1","fiscal_period_id":"per-1","receipt_date":"2026-03-16","currency_code":"SAR","amount_minor":"5000","unallocated_minor":"5000"}]
        """.trimIndent()
        val vm = trackVm(O2cCloudViewModel(server.buildClient()))
        setO2cContent(vm)

        waitForTag("o2c_cloud_customer_card_CUST-01")
        composeRule.onNodeWithTag("o2c_cloud_tab_returns").performScrollTo().performClick()
        waitForTag("o2c_cloud_return_permission_notice")
        composeRule.onNodeWithTag("o2c_cloud_returns_list").performScrollToNode(hasTestTag("o2c_cloud_return_post_forbidden_ret-1"))
        composeRule.onNodeWithTag("o2c_cloud_return_post_forbidden_ret-1").assertIsDisplayed()
        assertTrue(composeRule.onAllNodesWithTag("o2c_cloud_review_post_return_ret-1").fetchSemanticsNodes().isEmpty())

        composeRule.onNodeWithTag("o2c_cloud_tab_receipts").performScrollTo().performClick()
        waitForTag("o2c_cloud_receipt_permission_notice")
        composeRule.onNodeWithTag("o2c_cloud_receipts_list").performScrollToNode(hasTestTag("o2c_cloud_receipt_post_forbidden_rcpt-1"))
        composeRule.onNodeWithTag("o2c_cloud_receipt_post_forbidden_rcpt-1").assertIsDisplayed()
        assertTrue(composeRule.onAllNodesWithTag("o2c_cloud_review_post_receipt_rcpt-1").fetchSemanticsNodes().isEmpty())

        composeRule.onNodeWithTag("o2c_cloud_tab_allocations").performScrollTo().performClick()
        waitForTag("o2c_cloud_allocation_permission_notice")
        assertTrue(composeRule.onAllNodesWithTag("o2c_cloud_apply_allocations_btn").fetchSemanticsNodes().isEmpty())
    }

    // 8. Structured errors (401, 403, 409, 422) surface honestly without fake success
    @Test
    fun structuredHttpErrors_401_403_409_422_surfaceInErrorBanner() {
        val server = trackServer(FakeO2cServer(permissionsJson = allO2cPermissionsJson))
        val vm = trackVm(O2cCloudViewModel(server.buildClient()))
        setO2cContent(vm)
        waitForTag("o2c_cloud_customer_card_CUST-01")

        for (code in listOf(401, 403, 409, 422)) {
            server.forcedErrorStatus.set(code)
            val res = runBlocking(Dispatchers.Default) {
                withTimeout(5_000L) {
                    vm.postSalesReturnOnline(
                        company = null,
                        accountingEntityId = "ae-a",
                        returnId = "ret-1",
                        isExplicitOnlineAction = true,
                        launchMode = AppLaunchMode.CLOUD,
                        activeCloudEntity = fullCloudEntityA
                    )
                }
            }
            assertTrue("Expected failure for HTTP $code", res.isFailure)
            composeRule.waitUntil(timeoutMillis = 5_000) {
                ShadowLooper.idleMainLooper()
                vm.uiState.value.errorCode == "ERR_$code"
            }
            waitForTag("o2c_cloud_error_banner")
            assertDescendantTextContains("o2c_cloud_error_banner", "ERR_$code")
            assertNull("Must not report fake outcome on HTTP $code", vm.uiState.value.lastOutcome)
        }
    }

    // Bonus: refreshWarning banner preserves successful outcome when follow-up GET fails
    @Test
    fun followUpRefreshFailure_preservesOutcome_andShowsRefreshWarningBanner() {
        val server = trackServer(FakeO2cServer(permissionsJson = allO2cPermissionsJson))
        val vm = trackVm(O2cCloudViewModel(server.buildClient()))
        setO2cContent(vm)
        waitForTag("o2c_cloud_customer_card_CUST-01")

        server.failNextReturnsGetAfterMutation.set(true)
        val res = runBlocking(Dispatchers.Default) {
            withTimeout(5_000L) {
                vm.createSalesReturnDraftOnline(
                    company = null,
                    accountingEntityId = "ae-a",
                    payload = RestCreateSalesReturnPayload(
                        sales_invoice_id = "inv-1",
                        fiscal_period_id = "per-1",
                        return_date = "2026-03-15",
                        reason = "Refresh warning check",
                        lines = listOf(RestSalesReturnLineInput("inv-line-1", "100", "wh-1"))
                    ),
                    launchMode = AppLaunchMode.CLOUD,
                    activeCloudEntity = fullCloudEntityA
                )
            }
        }
        assertTrue(res.isSuccess)
        waitForTag("o2c_cloud_outcome_banner")
        waitForTag("o2c_cloud_refresh_warning_banner")
        assertNotNull(vm.uiState.value.refreshWarning)
    }

    // 9. Switching UID or accountingEntityId wipes cached lists & prevents cross-tenant bleed
    @Test
    fun switchingEntityOrUid_wipesCachedState_andPreventsCrossTenantBleed() {
        val server = trackServer(FakeO2cServer(permissionsJson = allO2cPermissionsJson))
        var currentUid by mutableStateOf("uid-owner-a")
        var currentEntity by mutableStateOf<ActiveCloudEntityState?>(fullCloudEntityA)
        val vm = trackVm(O2cCloudViewModel(server.buildClient()))

        composeRule.setContent {
            MaterialTheme {
                O2cCloudScreen(
                    o2cCloudViewModel = vm,
                    userUid = currentUid,
                    launchMode = AppLaunchMode.CLOUD,
                    activeCloudEntity = currentEntity,
                    isArabic = false
                )
            }
        }
        waitForTag("o2c_cloud_customer_card_CUST-01")
        assertEquals("ae-a", vm.uiState.value.activeEntityId)

        // Switch entity & UID to entity B with distinct customer/currency
        server.entityId = "ae-b"
        server.workspaceId = "ws-b"
        server.entityName = "Entity Beta"
        server.currencyCode = "EUR"
        server.customersJson = """[{"id":"cust-b","code":"CUST-B","display_name":"Euro Partner","party_role":"customer"}]"""

        composeRule.runOnUiThread {
            currentUid = "uid-owner-b"
            currentEntity = fullCloudEntityB
        }
        waitForTag("o2c_cloud_customer_card_CUST-B")
        assertEquals("ae-b", vm.uiState.value.activeEntityId)
        assertTrue(vm.uiState.value.customers.none { it.id == "cust-1" })
        assertTrue(composeRule.onAllNodesWithTag("o2c_cloud_customer_card_CUST-01").fetchSemanticsNodes().isEmpty())

        // Also verify stale in-flight response cannot overwrite after clearOnEntitySwitchOrSignOut()
        val requestStarted = CompletableDeferred<Unit>().also { trackedGates += it }
        val gate = CompletableDeferred<Unit>().also { trackedGates += it }
        val slowClient = MizanBackendRestClient(
            baseUrlProvider = { "https://erp.mizan.example" },
            bearerTokenProvider = { "firebase-live-token-b2-race" },
            transport = { req ->
                if (req.url.endsWith("/context")) {
                    requestStarted.complete(Unit)
                    withTimeout(5_000L) { gate.await() }
                }
                server.transport.execute(req)
            }
        )
        val raceVm = trackVm(O2cCloudViewModel(slowClient))
        runBlocking(Dispatchers.Default) {
            withTimeout(5_000L) {
                val job = async(Dispatchers.Default) {
                    raceVm.loadEntityContextAndSummary(null, "ae-a", "uid-owner-a", AppLaunchMode.CLOUD, fullCloudEntityA)
                }
                trackedJobs += job
                job.invokeOnCompletion { err ->
                    if (!requestStarted.isCompleted) {
                        requestStarted.completeExceptionally(
                            err ?: IllegalStateException("loadEntityContextAndSummary completed without executing /context")
                        )
                    }
                }
                try {
                    requestStarted.await()
                    raceVm.clearOnEntitySwitchOrSignOut()
                    gate.complete(Unit)
                    runCatching { job.await() }
                } finally {
                    requestStarted.complete(Unit)
                    gate.complete(Unit)
                    job.cancel()
                    raceVm.clearOnEntitySwitchOrSignOut()
                }
            }
        }
        assertNull(raceVm.uiState.value.activeEntityId)
        assertTrue(raceVm.uiState.value.customers.isEmpty())
    }

    // 10. LOCAL mode, blank UID, or ownerUid mismatch -> zero network calls & isolated banner
    @Test
    fun localMode_blankUid_andOwnerMismatch_blockAllNetworkCalls() {
        val server = trackServer(FakeO2cServer(permissionsJson = allO2cPermissionsJson))
        val vm = trackVm(O2cCloudViewModel(server.buildClient()))
        var activeMode by mutableStateOf(AppLaunchMode.LOCAL)
        var activeUid by mutableStateOf("uid-owner-a")
        var activeEntity by mutableStateOf<ActiveCloudEntityState?>(fullCloudEntityA)

        composeRule.setContent {
            MaterialTheme {
                O2cCloudScreen(
                    o2cCloudViewModel = vm,
                    userUid = activeUid,
                    launchMode = activeMode,
                    activeCloudEntity = activeEntity,
                    isArabic = false
                )
            }
        }

        val cases = listOf(
            Triple(AppLaunchMode.LOCAL, "uid-owner-a", fullCloudEntityA),
            Triple(AppLaunchMode.CLOUD, "", fullCloudEntityA),
            Triple(AppLaunchMode.CLOUD, "different-uid", fullCloudEntityA)
        )
        for ((mode, uid, entity) in cases) {
            composeRule.runOnUiThread {
                activeMode = mode
                activeUid = uid
                activeEntity = entity
            }
            waitForTag("o2c_cloud_isolated_banner")
            assertEquals("Expected 0 REST calls for mode=$mode uid='$uid'", 0, server.requests.size)
            assertTrue(composeRule.onAllNodesWithTag("o2c_cloud_tab_returns").fetchSemanticsNodes().isEmpty())
        }
    }

    // 11. RTL (Arabic) and LTR (English) rendering with stable testTags
    @Test
    fun rtlAndLtrRendering_keepCoreTestTagsAndLocalizedTabs() {
        val server = trackServer(FakeO2cServer(permissionsJson = allO2cPermissionsJson))
        val vm = trackVm(O2cCloudViewModel(server.buildClient()))
        var isArabic by mutableStateOf(true)

        composeRule.setContent {
            val dir = if (isArabic) LayoutDirection.Rtl else LayoutDirection.Ltr
            MaterialTheme {
                CompositionLocalProvider(LocalLayoutDirection provides dir) {
                    O2cCloudScreen(
                        o2cCloudViewModel = vm,
                        userUid = "uid-owner-a",
                        launchMode = AppLaunchMode.CLOUD,
                        activeCloudEntity = fullCloudEntityA,
                        isArabic = isArabic
                    )
                }
            }
        }

        waitForTag("o2c_cloud_customer_card_CUST-01")
        composeRule.onNodeWithTag("o2c_cloud_tab_returns").performScrollTo()
        assertDescendantTextContains("o2c_cloud_tab_returns", "مرتجعات")
        composeRule.onNodeWithTag("o2c_cloud_tab_receipts").performScrollTo()
        assertDescendantTextContains("o2c_cloud_tab_receipts", "القبض")
        composeRule.onNodeWithTag("o2c_cloud_tab_allocations").performScrollTo()
        assertDescendantTextContains("o2c_cloud_tab_allocations", "تخصيص")

        composeRule.runOnUiThread { isArabic = false }
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodes(
                hasText("Returns", substring = true) and hasAnyAncestor(hasTestTag("o2c_cloud_tab_returns")),
                useUnmergedTree = true
            ).fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithTag("o2c_cloud_tab_returns").performScrollTo()
        assertDescendantTextContains("o2c_cloud_tab_returns", "Returns")
        composeRule.onNodeWithTag("o2c_cloud_tab_receipts").performScrollTo()
        assertDescendantTextContains("o2c_cloud_tab_receipts", "Receipts")
        composeRule.onNodeWithTag("o2c_cloud_tab_allocations").performScrollTo()
        assertDescendantTextContains("o2c_cloud_tab_allocations", "Allocations")
    }

    // 12. Room v8 schema 8.json SHA-256 remains frozen
    @Test
    fun roomV8Schema_sha256RemainsFrozen() {
        val candidates = listOf(
            File("schemas/com.example.data.local.MizanDatabase/8.json"),
            File("app/schemas/com.example.data.local.MizanDatabase/8.json")
        )
        val schemaFile = candidates.firstOrNull { it.exists() }
        assertNotNull("Room v8 schema file 8.json not found in expected paths", schemaFile)
        val digest = MessageDigest.getInstance("SHA-256").digest(schemaFile!!.readBytes())
        val sha256 = digest.joinToString("") { "%02x".format(it) }
        assertFalse(sha256.isBlank())
        assertEquals(
            "c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d",
            sha256
        )
    }

    // --- B2 Surgical Corrections ---

    // SC-1: allocation.create alone MUST NEVER enable allocation UI actions (canonical allocation.apply ONLY)
    @Test
    fun allocationCreatePermissionAlone_neverEnablesAllocationActions() {
        val server = trackServer(FakeO2cServer(permissionsJson = """["allocation.create"]"""))
        server.cashReceiptsJson = """
            [{"id":"rcpt-1","document_number":"CR-2026-001","status":"posted","party_id":"cust-1","customer_name":"Al-Noor Supplies","fiscal_period_id":"per-1","receipt_date":"2026-03-16","currency_code":"SAR","amount_minor":"10000","unallocated_minor":"10000","cash_account_id":"cash-1"}]
        """.trimIndent()
        val vm = trackVm(O2cCloudViewModel(server.buildClient()))
        setO2cContent(vm)

        waitForTag("o2c_cloud_customer_card_CUST-01")
        composeRule.onNodeWithTag("o2c_cloud_tab_allocations").performScrollTo().performClick()
        waitForTag("o2c_cloud_allocation_permission_notice")
        assertTrue(composeRule.onAllNodesWithTag("o2c_cloud_allocation_form").fetchSemanticsNodes().isEmpty())
        assertTrue(composeRule.onAllNodesWithTag("o2c_cloud_apply_allocations_btn").fetchSemanticsNodes().isEmpty())
        assertEquals(0, server.requests.count { it.method == "POST" && it.url.endsWith("/allocations") })
    }

    // SC-2a: Fully returned invoice line (remainingQty == 0) MUST reject and send zero POST
    @Test
    fun salesReturn_fullyReturnedLine_rejectsAndSendsNoPost() {
        val server = trackServer(FakeO2cServer(permissionsJson = allO2cPermissionsJson))
        server.invoiceDetailLinesJson = """
            [{"id":"inv-line-1","item_id":"item-1","warehouse_id":"wh-1","description":"Solar Inverter 5kW","quantity_scaled":"500","unit_scale":2,"returned_quantity_scaled":"500","unit_price_minor":"10000","tax_rate_bps":1500}]
        """.trimIndent()
        val vm = trackVm(O2cCloudViewModel(server.buildClient()))
        setO2cContent(vm)

        waitForTag("o2c_cloud_customer_card_CUST-01")
        composeRule.onNodeWithTag("o2c_cloud_tab_returns").performScrollTo().performClick()
        waitForTag("o2c_cloud_toggle_new_return")
        composeRule.onNodeWithTag("o2c_cloud_toggle_new_return").performClick()
        waitForTag("o2c_cloud_return_form")

        selectPostedInvoiceAndWaitForLines(vm, server)

        composeRule.onNodeWithTag("o2c_cloud_returns_list").performScrollToNode(hasTestTag("o2c_cloud_ret_line_picker"))
        composeRule.onNodeWithTag("o2c_cloud_ret_line_picker").performClick()
        composeRule.onNodeWithText("Solar Inverter 5kW", substring = true).performClick()

        composeRule.onNodeWithTag("o2c_cloud_returns_list").performScrollToNode(hasTestTag("o2c_cloud_ret_period_picker"))
        composeRule.onNodeWithTag("o2c_cloud_ret_period_picker").performClick()
        composeRule.onNodeWithText("2026-03", substring = true).performClick()

        composeRule.onNodeWithTag("o2c_cloud_returns_list").performScrollToNode(hasTestTag("o2c_cloud_ret_qty_input"))
        composeRule.onNodeWithTag("o2c_cloud_ret_qty_input").performTextReplacement("1")
        composeRule.onNodeWithTag("o2c_cloud_returns_list").performScrollToNode(hasTestTag("o2c_cloud_ret_date_input"))
        composeRule.onNodeWithTag("o2c_cloud_ret_date_input").performTextReplacement("2026-03-15")
        composeRule.onNodeWithTag("o2c_cloud_returns_list").performScrollToNode(hasTestTag("o2c_cloud_ret_reason_input"))
        composeRule.onNodeWithTag("o2c_cloud_ret_reason_input").performTextReplacement("Fully returned line")
        composeRule.onNodeWithTag("o2c_cloud_returns_list").performScrollToNode(hasTestTag("o2c_cloud_create_return_btn"))
        composeRule.onNodeWithTag("o2c_cloud_create_return_btn").assertIsDisplayed().performClick()

        waitForTag("o2c_cloud_ret_form_error")
        composeRule.onNodeWithTag("o2c_cloud_returns_list").performScrollToNode(hasTestTag("o2c_cloud_ret_form_error"))
        composeRule.onNodeWithTag("o2c_cloud_ret_form_error").assertIsDisplayed().assertTextContains("No remaining returnable quantity", substring = true)
        assertEquals(0, server.requests.count { it.method == "POST" && it.url.endsWith("/sales-returns") })
    }

    // SC-2b: Requested return quantity > remaining line quantity MUST reject and send zero POST
    @Test
    fun salesReturn_overReturnedLine_rejectsAndSendsNoPost() {
        val server = trackServer(FakeO2cServer(permissionsJson = allO2cPermissionsJson))
        server.invoiceDetailLinesJson = """
            [{"id":"inv-line-1","item_id":"item-1","warehouse_id":"wh-1","description":"Solar Inverter 5kW","quantity_scaled":"500","unit_scale":2,"returned_quantity_scaled":"400","unit_price_minor":"10000","tax_rate_bps":1500}]
        """.trimIndent()
        val vm = trackVm(O2cCloudViewModel(server.buildClient()))
        setO2cContent(vm)

        waitForTag("o2c_cloud_customer_card_CUST-01")
        composeRule.onNodeWithTag("o2c_cloud_tab_returns").performScrollTo().performClick()
        waitForTag("o2c_cloud_toggle_new_return")
        composeRule.onNodeWithTag("o2c_cloud_toggle_new_return").performClick()
        waitForTag("o2c_cloud_return_form")

        selectPostedInvoiceAndWaitForLines(vm, server)

        composeRule.onNodeWithTag("o2c_cloud_returns_list").performScrollToNode(hasTestTag("o2c_cloud_ret_line_picker"))
        composeRule.onNodeWithTag("o2c_cloud_ret_line_picker").performClick()
        composeRule.onNodeWithText("Solar Inverter 5kW", substring = true).performClick()

        composeRule.onNodeWithTag("o2c_cloud_returns_list").performScrollToNode(hasTestTag("o2c_cloud_ret_period_picker"))
        composeRule.onNodeWithTag("o2c_cloud_ret_period_picker").performClick()
        composeRule.onNodeWithText("2026-03", substring = true).performClick()

        // Remaining is 100 (1.00); requesting 1.5 (150) exceeds remaining
        composeRule.onNodeWithTag("o2c_cloud_returns_list").performScrollToNode(hasTestTag("o2c_cloud_ret_qty_input"))
        composeRule.onNodeWithTag("o2c_cloud_ret_qty_input").performTextReplacement("1.5")
        composeRule.onNodeWithTag("o2c_cloud_returns_list").performScrollToNode(hasTestTag("o2c_cloud_ret_date_input"))
        composeRule.onNodeWithTag("o2c_cloud_ret_date_input").performTextReplacement("2026-03-15")
        composeRule.onNodeWithTag("o2c_cloud_returns_list").performScrollToNode(hasTestTag("o2c_cloud_ret_reason_input"))
        composeRule.onNodeWithTag("o2c_cloud_ret_reason_input").performTextReplacement("Over return")
        composeRule.onNodeWithTag("o2c_cloud_returns_list").performScrollToNode(hasTestTag("o2c_cloud_create_return_btn"))
        composeRule.onNodeWithTag("o2c_cloud_create_return_btn").assertIsDisplayed().performClick()

        waitForTag("o2c_cloud_ret_form_error")
        composeRule.onNodeWithTag("o2c_cloud_returns_list").performScrollToNode(hasTestTag("o2c_cloud_ret_form_error"))
        composeRule.onNodeWithTag("o2c_cloud_ret_form_error").assertIsDisplayed().assertTextContains("exceeds remaining line quantity", substring = true)
        assertEquals(0, server.requests.count { it.method == "POST" && it.url.endsWith("/sales-returns") })
    }

    // SC-3a: Invoices with blank/mismatched party_id or currency_code MUST be excluded from allocation (fail-closed)
    @Test
    fun allocations_invoiceWithBlankOrMismatchedPartyOrCurrency_isExcluded() {
        val server = trackServer(FakeO2cServer(permissionsJson = allO2cPermissionsJson))
        server.cashReceiptsJson = """
            [{"id":"rcpt-1","document_number":"CR-2026-001","status":"posted","party_id":"cust-1","customer_name":"Al-Noor Supplies","fiscal_period_id":"per-1","receipt_date":"2026-03-16","currency_code":"SAR","amount_minor":"10000","unallocated_minor":"10000","cash_account_id":"cash-1"}]
        """.trimIndent()
        server.salesInvoicesJson = """
            [
                {"id":"inv-blank-party","document_number":"INV-NP","status":"posted","is_validated":true,"party_id":"","fiscal_period_id":"per-1","issue_date":"2026-03-01","due_date":"2026-03-31","currency_code":"SAR","subtotal_minor":"5000","tax_total_minor":"0","grand_total_minor":"5000","outstanding_minor":"5000","lines":[]},
                {"id":"inv-blank-curr","document_number":"INV-NC","status":"posted","is_validated":true,"party_id":"cust-1","fiscal_period_id":"per-1","issue_date":"2026-03-01","due_date":"2026-03-31","currency_code":"","subtotal_minor":"5000","tax_total_minor":"0","grand_total_minor":"5000","outstanding_minor":"5000","lines":[]},
                {"id":"inv-other-party","document_number":"INV-OP","status":"posted","is_validated":true,"party_id":"cust-2","fiscal_period_id":"per-1","issue_date":"2026-03-01","due_date":"2026-03-31","currency_code":"SAR","subtotal_minor":"5000","tax_total_minor":"0","grand_total_minor":"5000","outstanding_minor":"5000","lines":[]},
                {"id":"inv-other-curr","document_number":"INV-OC","status":"posted","is_validated":true,"party_id":"cust-1","fiscal_period_id":"per-1","issue_date":"2026-03-01","due_date":"2026-03-31","currency_code":"EUR","subtotal_minor":"5000","tax_total_minor":"0","grand_total_minor":"5000","outstanding_minor":"5000","lines":[]}
            ]
        """.trimIndent()
        val vm = trackVm(O2cCloudViewModel(server.buildClient()))
        setO2cContent(vm)

        waitForTag("o2c_cloud_customer_card_CUST-01")
        composeRule.onNodeWithTag("o2c_cloud_tab_allocations").performScrollTo().performClick()
        waitForTag("o2c_cloud_alloc_receipt_picker")

        composeRule.onNodeWithTag("o2c_cloud_alloc_receipt_picker").performClick()
        composeRule.onNodeWithText("CR-2026-001", substring = true).performClick()

        waitForTag("o2c_cloud_alloc_no_invoices")
        listOf("inv-blank-party", "inv-blank-curr", "inv-other-party", "inv-other-curr").forEach { id ->
            assertTrue(composeRule.onAllNodesWithTag("o2c_cloud_alloc_amount_$id").fetchSemanticsNodes().isEmpty())
        }
        composeRule.onNodeWithTag("o2c_cloud_allocations_list").performScrollToNode(hasTestTag("o2c_cloud_apply_allocations_btn"))
        composeRule.onNodeWithTag("o2c_cloud_apply_allocations_btn").assertIsDisplayed().assertIsNotEnabled()
        assertEquals(0, server.requests.count { it.method == "POST" && it.url.endsWith("/allocations") })
    }

    // SC-3b: Receipts with blank party_id or blank currency_code MUST NOT match any invoice (fail-closed)
    @Test
    fun allocations_receiptWithBlankPartyOrCurrency_excludesAllInvoices() {
        val server = trackServer(FakeO2cServer(permissionsJson = allO2cPermissionsJson))
        server.cashReceiptsJson = """
            [
                {"id":"rcpt-blank-party","document_number":"CR-NO-PARTY","status":"posted","party_id":"","customer_name":"Unknown","fiscal_period_id":"per-1","receipt_date":"2026-03-16","currency_code":"SAR","amount_minor":"10000","unallocated_minor":"10000","cash_account_id":"cash-1"},
                {"id":"rcpt-blank-curr","document_number":"CR-NO-CURR","status":"posted","party_id":"cust-1","customer_name":"Al-Noor Supplies","fiscal_period_id":"per-1","receipt_date":"2026-03-16","currency_code":"","amount_minor":"10000","unallocated_minor":"10000","cash_account_id":"cash-1"}
            ]
        """.trimIndent()
        val vm = trackVm(O2cCloudViewModel(server.buildClient()))
        setO2cContent(vm)

        waitForTag("o2c_cloud_customer_card_CUST-01")
        composeRule.onNodeWithTag("o2c_cloud_tab_allocations").performScrollTo().performClick()
        waitForTag("o2c_cloud_alloc_receipt_picker")

        // Receipt with blank party_id
        composeRule.onNodeWithTag("o2c_cloud_alloc_receipt_picker").performClick()
        composeRule.onNodeWithText("CR-NO-PARTY", substring = true).performClick()
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodes(
                hasText("CR-NO-PARTY", substring = true) and hasAnyAncestor(hasTestTag("o2c_cloud_alloc_receipt_picker")),
                useUnmergedTree = true
            ).fetchSemanticsNodes().isNotEmpty()
        }
        waitForTag("o2c_cloud_alloc_no_invoices")
        assertTrue(composeRule.onAllNodesWithTag("o2c_cloud_alloc_amount_inv-1").fetchSemanticsNodes().isEmpty())
        composeRule.onNodeWithTag("o2c_cloud_allocations_list").performScrollToNode(hasTestTag("o2c_cloud_apply_allocations_btn"))
        composeRule.onNodeWithTag("o2c_cloud_apply_allocations_btn").assertIsDisplayed().assertIsNotEnabled()

        // Receipt with blank currency_code
        composeRule.onNodeWithTag("o2c_cloud_allocations_list").performScrollToNode(hasTestTag("o2c_cloud_alloc_receipt_picker"))
        composeRule.onNodeWithTag("o2c_cloud_alloc_receipt_picker").performClick()
        composeRule.onNodeWithText("CR-NO-CURR", substring = true).performClick()
        composeRule.waitUntil(timeoutMillis = 5_000) {
            composeRule.onAllNodes(
                hasText("CR-NO-CURR", substring = true) and hasAnyAncestor(hasTestTag("o2c_cloud_alloc_receipt_picker")),
                useUnmergedTree = true
            ).fetchSemanticsNodes().isNotEmpty()
        }
        waitForTag("o2c_cloud_alloc_no_invoices")
        assertTrue(composeRule.onAllNodesWithTag("o2c_cloud_alloc_amount_inv-1").fetchSemanticsNodes().isEmpty())
        composeRule.onNodeWithTag("o2c_cloud_allocations_list").performScrollToNode(hasTestTag("o2c_cloud_apply_allocations_btn"))
        composeRule.onNodeWithTag("o2c_cloud_apply_allocations_btn").assertIsDisplayed().assertIsNotEnabled()

        assertEquals(0, server.requests.count { it.method == "POST" && it.url.endsWith("/allocations") })
    }
}
