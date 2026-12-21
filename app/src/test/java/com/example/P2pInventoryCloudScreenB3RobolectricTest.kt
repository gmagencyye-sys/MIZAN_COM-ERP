package com.example

import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTextReplacement
import com.example.data.cloud.MizanBackendRestClient
import com.example.data.cloud.RestHttpRequest
import com.example.data.cloud.RestHttpResponse
import com.example.data.cloud.RestHttpTransport
import com.example.data.local.entity.CompanyEntity
import com.example.data.prefs.ActiveCloudEntityState
import com.example.data.prefs.AppLaunchMode
import com.example.ui.InventoryRouteHost
import com.example.ui.i18n.MizanStrings
import com.example.ui.screens.CloudBatchesExpiryScreen
import com.example.ui.screens.P2pInventoryCloudScreen
import com.example.ui.theme.MizanTheme
import com.example.ui.viewmodel.CloudBatchesNotificationsViewModel
import com.example.ui.viewmodel.MizanUiState
import com.example.ui.viewmodel.P2pInventoryCloudViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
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
import java.util.concurrent.atomic.AtomicReference

/**
 * Batch B3 Verification Suite for P2pInventoryCloudScreen, InventoryRouteHost, and CloudBatchesExpiryScreen.
 *
 * Covers:
 * 1. InventoryRouteHost direct cloud routing & strict isolation for LOCAL/DEMO/invalid CLOUD.
 * 2. Tab 0 Suppliers: create, PATCH update (expected_version), lifecycle, bank change request & review, statement.
 * 3. Tab 1 Goods Receipts: create, QC inspect, quarantine decision, confirm cancel + confirm post, reverse.
 * 4. Tab 2 Supplier Invoices & Tolerances: tolerances PUT, create linked invoice, match, approve override, confirm post, void.
 * 5. Tab 3 Purchase Returns & Debit Notes: remaining qty guards (0 & over-return), full lifecycle transitions, confirm post, /supplier-debit-notes.
 * 6. Tab 4 Payments & Payable Allocations: canonical allocation.apply permission gate, payment create/approve/post, FIFO preview, party/currency match, over-allocation block, valid apply + refresh.
 * 7. Tab 5 Transfers & Tab 6 Counts/Adjustments: same-warehouse guard, approve/dispatch/receive, effectiveEntityId resolution, count lines/review/recount/approve/post, stock adjustment confirm.
 * 8. Cost masking (cost_visible=false), HTTP 401/403/409/422 errors, entity switch wipe + stale-response rejection, RTL/LTR, Room v8 8.json SHA-256.
 * 9. CloudBatchesExpiryScreen + BarcodeScannerDialog + HID IME search, entity isolation, 403 banner, zero stock mutations.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class P2pInventoryCloudScreenB3RobolectricTest {

    @get:Rule
    val composeRule = createComposeRule()

    private val hex64Regex = Regex("^[0-9a-f]{64}$")

    private val trackedP2pVms = mutableListOf<P2pInventoryCloudViewModel>()
    private val trackedBatchVms = mutableListOf<CloudBatchesNotificationsViewModel>()
    private val trackedServers = mutableListOf<FakeP2pServer>()
    private val trackedGates = mutableListOf<CompletableDeferred<Unit>>()
    private val trackedJobs = mutableListOf<Job>()

    @After
    fun tearDown() {
        trackedGates.forEach { it.complete(Unit) }
        trackedGates.clear()
        trackedJobs.forEach { it.cancel() }
        trackedJobs.clear()
        trackedP2pVms.forEach { runCatching { it.clearOnEntitySwitchOrSignOut() } }
        trackedP2pVms.clear()
        trackedBatchVms.forEach { runCatching { it.clearOnEntitySwitchOrSignOut() } }
        trackedBatchVms.clear()
        trackedServers.forEach {
            it.forcedErrorStatus.set(null)
            it.contextGate = null
        }
        trackedServers.clear()
    }

    private fun trackServer(server: FakeP2pServer): FakeP2pServer = server.also { trackedServers += it }
    private fun trackVm(vm: P2pInventoryCloudViewModel): P2pInventoryCloudViewModel = vm.also { trackedP2pVms += it }
    private fun trackBatchVm(vm: CloudBatchesNotificationsViewModel): CloudBatchesNotificationsViewModel = vm.also { trackedBatchVms += it }

    private val allP2pPermissionsJson = """
        [
            "party_link.create",
            "party_link.update",
            "party_link.statement.read",
            "approval.approve",
            "entity.settings.manage",
            "stock_adjustment.create",
            "stock_adjustment.post",
            "supplier_invoice.create",
            "supplier_invoice.match",
            "supplier_invoice.post",
            "supplier_invoice.reverse",
            "purchase_return.create",
            "purchase_return.post",
            "payment.create",
            "payment.post",
            "allocation.read",
            "allocation.apply",
            "stock_transfer.create",
            "stock_transfer.dispatch",
            "stock_transfer.receive",
            "stock_transfer.cancel",
            "stock_count.create",
            "stock_count.record_line",
            "stock_count.finalize",
            "stock_count.post_variance"
        ]
    """.trimIndent()

    private val cloudEntityA = ActiveCloudEntityState(
        workspaceId = "ws-a",
        accountingEntityId = "ae-a",
        entityName = "Al-Mizan Trading",
        baseCurrencyCode = "SAR",
        entityProfileMode = "SMALL_BUSINESS",
        roleCode = "owner",
        ownerUid = "uid-owner-a"
    )

    private val cloudEntityB = ActiveCloudEntityState(
        workspaceId = "ws-b",
        accountingEntityId = "ae-b",
        entityName = "Entity Beta",
        baseCurrencyCode = "EUR",
        entityProfileMode = "ENTERPRISE",
        roleCode = "owner",
        ownerUid = "uid-owner-b"
    )

    private val cloudCompanyA = CompanyEntity(
        id = "comp-cloud-a",
        legalNameAr = "شركة الميزان",
        legalNameEn = "Al-Mizan Trading",
        taxNumber = "300000000000003",
        baseCurrencyCode = "SAR",
        country = "SA",
        cloudWorkspaceId = "ws-a",
        isDemo = false
    )

    private class FakeP2pServer(
        var permissionsJson: String = """[]""",
        var costVisible: Boolean = true
    ) {
        val requests = CopyOnWriteArrayList<RestHttpRequest>()
        val forcedErrorStatus = AtomicReference<Int?>(null)
        var contextGate: CompletableDeferred<Unit>? = null

        var suppliersJson: String = """
            [{"id":"sup-1","code":"SUP-01","display_name":"Al-Futtaim Steel","party_kind":"supplier","supplier_status":"active","tax_number":"300111222300003","phone":"0500000001","payment_terms_days":30,"version":1,"open_payable_minor":"50000","currency_code":"SAR"}]
        """.trimIndent()

        var warehousesJson: String = """
            [
                {"id":"wh-1","code":"WH-1","name":"Riyadh Main WH","status":"active"},
                {"id":"wh-2","code":"WH-2","name":"Jeddah Branch WH","status":"active"}
            ]
        """.trimIndent()

        var itemsJson: String = """
            [{"id":"item-1","sku":"SKU-STL1","name":"Galvanized Coil","uom_id":"uom-1","valuation_method":"fifo","is_active":true}]
        """.trimIndent()

        var tolerancesJson: String = """
            {"configured":true,"qty_tolerance_bps":100,"price_tolerance_bps":150,"tax_tolerance_minor":"50","require_maker_checker_above_minor":"10000","block_payment_on_hold":true,"allow_unallocated_supplier_advance":false}
        """.trimIndent()

        var goodsReceiptsJson: String = """[]"""
        var supplierInvoicesJson: String = """[]"""
        var purchaseReturnsJson: String = """[]"""
        var debitNotesJson: String = """[]"""
        var paymentsJson: String = """[]"""
        var payableAllocationsJson: String = """[]"""
        var transfersJson: String = """[]"""
        var countsJson: String = """[]"""
        var openPayableMinor: String = "50000"

        var cashAccountsJson: String = """
            [{"id":"cash-1","code":"CSH-1","name":"Main Cashbox","status":"active","currency_code":"SAR"}]
        """.trimIndent()

        var bankAccountsJson: String = """
            [{"id":"bank-1","code":"BNK-1","name":"Riyadh Bank SAR","status":"active","currency_code":"SAR"}]
        """.trimIndent()

        var batchesJson: String = """
            [{"id":"batch-1","accounting_entity_id":"ae-a","item_id":"item-1","warehouse_id":"wh-1","lot_number":"LOT-2026-01","quantity_on_hand_scaled":"200","reserved_quantity_scaled":"0","received_date":"2026-03-01","production_date":"2026-02-01","expiry_date":"2027-02-01","status":"ACTIVE"}]
        """.trimIndent()

        private var grCounter = 1
        private var sinvCounter = 1
        private var pretCounter = 1
        private var spayCounter = 1
        private var trCounter = 1
        private var cntCounter = 1

        val transport = RestHttpTransport { req ->
            requests += req
            val aeId = if (req.url.contains("/entities/ae-b")) "ae-b" else "ae-a"
            val wsId = if (aeId == "ae-b") "ws-b" else "ws-a"
            val entityName = if (aeId == "ae-b") "Entity Beta" else "Al-Mizan Trading"
            val currencyCode = if (aeId == "ae-b") "EUR" else "SAR"
            val currencyName = if (aeId == "ae-b") "Euro" else "Saudi Riyal"

            if (req.method == "GET" && req.url.endsWith("/context") && aeId == "ae-a") {
                contextGate?.await()
            }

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
                            "accounting_entity_id": "$aeId",
                            "accounting_entity_name": "$entityName",
                            "workspace_id": "$wsId",
                            "country_code": "SA",
                            "base_currency": {"code": "$currencyCode", "name": "$currencyName", "minor_unit_scale": 2},
                            "currencies": [
                                {"code": "$currencyCode", "name": "$currencyName", "minor_unit_scale": 2, "is_base": true},
                                {"code": "USD", "name": "US Dollar", "minor_unit_scale": 2, "is_base": false}
                            ],
                            "fiscal_periods": [{"id": "per-1", "period_code": "2026-03", "start_date": "2026-03-01", "end_date": "2026-03-31", "status": "open"}],
                            "actor": {"role_code": "owner", "permissions": $permissionsJson}
                        }
                    }
                    """.trimIndent()
                )
                req.method == "GET" && req.url.endsWith("/warehouses") -> RestHttpResponse(200, """{"ok":true,"data":$warehousesJson}""")
                req.method == "GET" && req.url.endsWith("/items") -> RestHttpResponse(200, """{"ok":true,"data":$itemsJson}""")
                req.method == "GET" && req.url.endsWith("/suppliers") -> RestHttpResponse(200, """{"ok":true,"data":{"accounting_entity_id":"$aeId","suppliers":$suppliersJson}}""")
                req.method == "GET" && req.url.contains("/suppliers/") && req.url.endsWith("/statement") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"supplier_id":"sup-1","supplier_code":"SUP-01","supplier_name":"Al-Futtaim Steel","supplier_status":"active","currency_code":"SAR","closing_payable_minor":"50000","entries":[{"entry_type":"invoice","document_number":"PINV-001","entry_date":"2026-03-02","debit_minor":"0","credit_minor":"50000","running_balance_minor":"50000"}]}}"""
                )
                req.method == "GET" && req.url.endsWith("/matching-tolerances") -> RestHttpResponse(200, """{"ok":true,"data":$tolerancesJson}""")
                req.method == "GET" && req.url.endsWith("/goods-receipts") -> RestHttpResponse(200, """{"ok":true,"data":{"accounting_entity_id":"$aeId","goods_receipts":$goodsReceiptsJson}}""")
                req.method == "GET" && req.url.endsWith("/supplier-invoices") -> RestHttpResponse(200, """{"ok":true,"data":{"accounting_entity_id":"$aeId","supplier_invoices":$supplierInvoicesJson}}""")
                req.method == "GET" && req.url.endsWith("/purchase-returns") -> RestHttpResponse(200, """{"ok":true,"data":{"accounting_entity_id":"$aeId","purchase_returns":$purchaseReturnsJson}}""")
                req.method == "GET" && req.url.endsWith("/supplier-debit-notes") -> RestHttpResponse(200, """{"ok":true,"data":{"accounting_entity_id":"$aeId","supplier_debit_notes":$debitNotesJson}}""")
                req.method == "GET" && req.url.endsWith("/payments") -> RestHttpResponse(200, """{"ok":true,"data":{"accounting_entity_id":"$aeId","payments":$paymentsJson}}""")
                req.method == "GET" && req.url.endsWith("/payables") -> RestHttpResponse(200, """{"ok":true,"data":{"accounting_entity_id":"$aeId","total_open_payable_minor":"$openPayableMinor"}}""")
                req.method == "GET" && req.url.endsWith("/payable-allocations") -> RestHttpResponse(200, """{"ok":true,"data":{"payable_allocations":$payableAllocationsJson}}""")
                req.method == "GET" && req.url.endsWith("/transfers") -> RestHttpResponse(200, """{"ok":true,"data":{"accounting_entity_id":"$aeId","transfers":$transfersJson}}""")
                req.method == "GET" && req.url.endsWith("/counts") -> RestHttpResponse(200, """{"ok":true,"data":{"accounting_entity_id":"$aeId","counts":$countsJson}}""")
                req.method == "GET" && req.url.endsWith("/valuation") -> {
                    val total = if (costVisible) "\"125000\"" else "null"
                    val sub = if (costVisible) "\"125000\"" else "null"
                    val gl = if (costVisible) "\"125000\"" else "null"
                    RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"accounting_entity_id":"$aeId","cost_visible":$costVisible,"total_valuation_minor":$total,"reconciliation":{"subledger_minor":$sub,"gl_minor":$gl,"variance_minor":"0","reconciled":true},"layers":[{"id":"l-1"}]}}"""
                    )
                }
                req.method == "GET" && req.url.contains("/reconciliation/subledger-to-gl") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"accounting_entity_id":"$aeId","overall_status":"RECONCILED","rows":[]}}"""
                )
                req.method == "GET" && req.url.endsWith("/cash-accounts") -> RestHttpResponse(200, """{"ok":true,"data":$cashAccountsJson}""")
                req.method == "GET" && req.url.endsWith("/bank-accounts") -> RestHttpResponse(200, """{"ok":true,"data":$bankAccountsJson}""")
                req.method == "GET" && req.url.contains("/batches") -> RestHttpResponse(200, """{"ok":true,"data":$batchesJson}""")
                req.method == "GET" && req.url.contains("/items/by-barcode/FORBIDDEN403") -> RestHttpResponse(
                    403,
                    """{"ok":false,"error":{"code":"FORBIDDEN","message":"Missing inventory.read permission."}}"""
                )
                req.method == "GET" && req.url.contains("/items/by-barcode/") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"barcode":{"id":"bc-1","accounting_entity_id":"$aeId","item_id":"item-1","barcode":"628/ABC 99","barcode_format":"CODE128","is_primary":true,"package_name":"Carton 6","uom_id":"uom-1","conversion_numerator":"6","conversion_denominator":"1","unit_price_minor":"2500","unit_cost_minor":"1500","is_active":true,"created_at_utc":"2026-03-01T00:00:00Z"},"item":{"id":"item-1","accounting_entity_id":"$aeId","sku":"SKU-STL1","name":"Galvanized Coil","uom_id":"uom-1","valuation_method":"FIFO","track_batches":true,"track_expiry":true,"expiry_policy":"WARN","min_stock_scaled":"500","is_active":true}}}"""
                )

                // --- Tab 0 Mutations ---
                req.method == "POST" && req.url.endsWith("/suppliers") -> {
                    suppliersJson = """
                        [
                            {"id":"sup-1","code":"SUP-01","display_name":"Al-Futtaim Steel","party_kind":"supplier","supplier_status":"active","tax_number":"300111222300003","version":1,"open_payable_minor":"50000","currency_code":"SAR"},
                            {"id":"sup-2","code":"SUP-02","display_name":"Gulf Cables Ltd","party_kind":"supplier","supplier_status":"active","version":1,"open_payable_minor":"0","currency_code":"SAR"}
                        ]
                    """.trimIndent()
                    RestHttpResponse(201, """{"ok":true,"resource_id":"sup-2","operation_state":"SERVER_ACCEPTED","data":{"id":"sup-2","document_number":"SUP-02","replayed":false}}""")
                }
                req.method == "PATCH" && req.url.contains("/suppliers/") -> {
                    suppliersJson = """
                        [{"id":"sup-1","code":"SUP-01","display_name":"Al-Futtaim Updated","party_kind":"supplier","supplier_status":"active","tax_number":"300111222300003","version":2,"open_payable_minor":"50000","currency_code":"SAR"}]
                    """.trimIndent()
                    RestHttpResponse(200, """{"ok":true,"resource_id":"sup-1","operation_state":"SERVER_ACCEPTED","data":{"id":"sup-1","document_number":"SUP-01","replayed":false}}""")
                }
                req.method == "POST" && req.url.contains("/suppliers/") && req.url.endsWith("/lifecycle") -> {
                    suppliersJson = """
                        [{"id":"sup-1","code":"SUP-01","display_name":"Al-Futtaim Updated","party_kind":"supplier","supplier_status":"suspended","tax_number":"300111222300003","version":3,"open_payable_minor":"50000","currency_code":"SAR"}]
                    """.trimIndent()
                    RestHttpResponse(200, """{"ok":true,"resource_id":"sup-1","operation_state":"SERVER_ACCEPTED","data":{"id":"sup-1","document_number":"SUP-01","replayed":false}}""")
                }
                req.method == "POST" && req.url.contains("/suppliers/") && req.url.endsWith("/remittance-change-requests") -> {
                    RestHttpResponse(201, """{"ok":true,"resource_id":"bank-req-1","operation_state":"SERVER_ACCEPTED","data":{"id":"bank-req-1","document_number":"BNKREQ-1","replayed":false}}""")
                }
                req.method == "POST" && req.url.contains("/suppliers/remittance-change-requests/") && req.url.endsWith("/review") -> {
                    RestHttpResponse(200, """{"ok":true,"resource_id":"bank-req-1","operation_state":"SERVER_ACCEPTED","data":{"id":"bank-req-1","document_number":"BNKREQ-1","replayed":false}}""")
                }

                // --- Tab 1 Mutations ---
                req.method == "POST" && req.url.endsWith("/goods-receipts") -> {
                    val id = "gr-${grCounter++}"
                    goodsReceiptsJson = """
                        [{"id":"$id","document_number":"GR-2026-001","status":"draft","workflow_status":"draft","receipt_date":"2026-03-05","party_link_id":"sup-1","supplier_name":"Al-Futtaim Steel","warehouse_id":"wh-1","currency_code":"SAR","total_accepted_base_minor":"150000","version":1,"lines":[{"id":"grl-1","item_id":"item-1","sku":"SKU-STL1","item_name":"Galvanized Coil","uom_id":"uom-1","received_qty_scaled":"100","accepted_qty_scaled":"100","rejected_qty_scaled":"0","remaining_invoiceable_qty_scaled":"100","remaining_returnable_qty_scaled":"100","unit_scale":2,"unit_cost_minor":"1500"}]}]
                    """.trimIndent()
                    RestHttpResponse(201, """{"ok":true,"resource_id":"$id","operation_state":"SERVER_ACCEPTED","data":{"id":"$id","document_number":"GR-2026-001","replayed":false}}""")
                }
                req.method == "POST" && req.url.contains("/goods-receipts/") && req.url.endsWith("/inspect") -> {
                    RestHttpResponse(200, """{"ok":true,"resource_id":"gr-1","operation_state":"SERVER_ACCEPTED","data":{"id":"gr-1","document_number":"GR-2026-001","replayed":false}}""")
                }
                req.method == "POST" && req.url.contains("/goods-receipts/") && req.url.endsWith("/decide") -> {
                    RestHttpResponse(200, """{"ok":true,"resource_id":"gr-1","operation_state":"SERVER_ACCEPTED","data":{"id":"gr-1","document_number":"GR-2026-001","replayed":false}}""")
                }
                req.method == "POST" && req.url.contains("/goods-receipts/") && req.url.endsWith("/post") -> {
                    goodsReceiptsJson = """
                        [{"id":"gr-1","document_number":"GR-2026-001","status":"posted","workflow_status":"posted","receipt_date":"2026-03-05","party_link_id":"sup-1","supplier_name":"Al-Futtaim Steel","warehouse_id":"wh-1","currency_code":"SAR","total_accepted_base_minor":"150000","version":2,"lines":[{"id":"grl-1","item_id":"item-1","sku":"SKU-STL1","item_name":"Galvanized Coil","uom_id":"uom-1","received_qty_scaled":"100","accepted_qty_scaled":"100","rejected_qty_scaled":"0","remaining_invoiceable_qty_scaled":"100","remaining_returnable_qty_scaled":"100","unit_scale":2,"unit_cost_minor":"1500"}]}]
                    """.trimIndent()
                    RestHttpResponse(200, """{"ok":true,"resource_id":"gr-1","operation_state":"CLOUD_POSTED","data":{"id":"gr-1","document_number":"GR-2026-001","replayed":false}}""")
                }
                req.method == "POST" && req.url.contains("/goods-receipts/") && req.url.endsWith("/reverse") -> {
                    RestHttpResponse(200, """{"ok":true,"resource_id":"gr-1","operation_state":"CLOUD_POSTED","data":{"id":"gr-1","document_number":"GR-2026-001","replayed":false}}""")
                }

                // --- Tab 2 Mutations ---
                req.method == "PUT" && req.url.endsWith("/matching-tolerances") -> {
                    tolerancesJson = """
                        {"configured":true,"qty_tolerance_bps":250,"price_tolerance_bps":150,"tax_tolerance_minor":"50","require_maker_checker_above_minor":"10000","block_payment_on_hold":true,"allow_unallocated_supplier_advance":false}
                    """.trimIndent()
                    RestHttpResponse(200, """{"ok":true,"resource_id":"tol-1","operation_state":"SERVER_ACCEPTED","data":{"id":"tol-1","replayed":false}}""")
                }
                req.method == "POST" && req.url.endsWith("/supplier-invoices") -> {
                    val id = "sinv-${sinvCounter++}"
                    supplierInvoicesJson = """
                        [{"id":"$id","document_number":"PINV-2026-001","status":"draft","workflow_status":"draft","match_status":"unmatched","issue_date":"2026-03-06","party_link_id":"sup-1","supplier_name":"Al-Futtaim Steel","currency_code":"SAR","grand_total_minor":"150000","outstanding_minor":"150000","version":1}]
                    """.trimIndent()
                    RestHttpResponse(201, """{"ok":true,"resource_id":"$id","operation_state":"SERVER_ACCEPTED","data":{"id":"$id","document_number":"PINV-2026-001","replayed":false}}""")
                }
                req.method == "POST" && req.url.contains("/supplier-invoices/") && req.url.endsWith("/match") -> {
                    supplierInvoicesJson = """
                        [{"id":"sinv-1","document_number":"PINV-2026-001","status":"draft","workflow_status":"draft","match_status":"exception_blocked","issue_date":"2026-03-06","party_link_id":"sup-1","supplier_name":"Al-Futtaim Steel","currency_code":"SAR","grand_total_minor":"150000","outstanding_minor":"150000","version":2}]
                    """.trimIndent()
                    RestHttpResponse(200, """{"ok":true,"resource_id":"sinv-1","operation_state":"SERVER_ACCEPTED","data":{"id":"sinv-1","document_number":"PINV-2026-001","replayed":false}}""")
                }
                req.method == "POST" && req.url.contains("/supplier-invoices/") && req.url.endsWith("/approve") -> {
                    supplierInvoicesJson = """
                        [{"id":"sinv-1","document_number":"PINV-2026-001","status":"draft","workflow_status":"draft","match_status":"override_approved","issue_date":"2026-03-06","party_link_id":"sup-1","supplier_name":"Al-Futtaim Steel","currency_code":"SAR","grand_total_minor":"150000","outstanding_minor":"150000","version":3}]
                    """.trimIndent()
                    RestHttpResponse(200, """{"ok":true,"resource_id":"sinv-1","operation_state":"SERVER_ACCEPTED","data":{"id":"sinv-1","document_number":"PINV-2026-001","replayed":false}}""")
                }
                req.method == "POST" && req.url.contains("/supplier-invoices/") && req.url.endsWith("/post") -> {
                    supplierInvoicesJson = """
                        [{"id":"sinv-1","document_number":"PINV-2026-001","status":"posted","workflow_status":"posted","match_status":"override_approved","issue_date":"2026-03-06","party_link_id":"sup-1","supplier_name":"Al-Futtaim Steel","currency_code":"SAR","grand_total_minor":"150000","outstanding_minor":"150000","version":4}]
                    """.trimIndent()
                    RestHttpResponse(200, """{"ok":true,"resource_id":"sinv-1","operation_state":"CLOUD_POSTED","data":{"id":"sinv-1","document_number":"PINV-2026-001","replayed":false}}""")
                }
                req.method == "POST" && req.url.contains("/supplier-invoices/") && req.url.endsWith("/status-action") -> {
                    supplierInvoicesJson = """
                        [{"id":"sinv-1","document_number":"PINV-2026-001","status":"posted","workflow_status":"voided","match_status":"override_approved","issue_date":"2026-03-06","party_link_id":"sup-1","supplier_name":"Al-Futtaim Steel","currency_code":"SAR","grand_total_minor":"0","outstanding_minor":"0","version":5}]
                    """.trimIndent()
                    RestHttpResponse(200, """{"ok":true,"resource_id":"sinv-1","operation_state":"CLOUD_POSTED","data":{"id":"sinv-1","document_number":"PINV-2026-001","replayed":false}}""")
                }

                // --- Tab 3 Mutations ---
                req.method == "POST" && req.url.endsWith("/purchase-returns") -> {
                    val id = "pret-${pretCounter++}"
                    purchaseReturnsJson = """
                        [{"id":"$id","document_number":"PRET-2026-001","status":"draft","workflow_status":"draft","return_date":"2026-03-07","supplier_name":"Al-Futtaim Steel","total_minor":"15000","currency_code":"SAR","goods_condition":"defective"}]
                    """.trimIndent()
                    RestHttpResponse(201, """{"ok":true,"resource_id":"$id","operation_state":"SERVER_ACCEPTED","data":{"id":"$id","document_number":"PRET-2026-001","replayed":false}}""")
                }
                req.method == "POST" && req.url.contains("/purchase-returns/") && req.url.endsWith("/transition") -> {
                    val body = req.bodyJson.orEmpty()
                    val nextWf = when {
                        body.contains("\"requested\"") -> "requested"
                        body.contains("\"approved\"") -> "approved"
                        body.contains("\"dispatched\"") -> "dispatched"
                        body.contains("\"received\"") -> "received"
                        else -> "requested"
                    }
                    purchaseReturnsJson = """
                        [{"id":"pret-1","document_number":"PRET-2026-001","status":"draft","workflow_status":"$nextWf","return_date":"2026-03-07","supplier_name":"Al-Futtaim Steel","total_minor":"15000","currency_code":"SAR","goods_condition":"defective"}]
                    """.trimIndent()
                    RestHttpResponse(200, """{"ok":true,"resource_id":"pret-1","operation_state":"SERVER_ACCEPTED","data":{"id":"pret-1","document_number":"PRET-2026-001","replayed":false}}""")
                }
                req.method == "POST" && req.url.contains("/purchase-returns/") && req.url.endsWith("/post") -> {
                    purchaseReturnsJson = """
                        [{"id":"pret-1","document_number":"PRET-2026-001","status":"posted","workflow_status":"posted","return_date":"2026-03-07","supplier_name":"Al-Futtaim Steel","total_minor":"15000","currency_code":"SAR","goods_condition":"defective"}]
                    """.trimIndent()
                    RestHttpResponse(200, """{"ok":true,"resource_id":"pret-1","operation_state":"CLOUD_POSTED","data":{"id":"pret-1","document_number":"PRET-2026-001","replayed":false}}""")
                }
                req.method == "POST" && req.url.endsWith("/supplier-debit-notes") -> {
                    debitNotesJson = """
                        [{"id":"sdn-1","document_number":"SDN-2026-001","status":"posted","workflow_status":"posted","issue_date":"2026-03-08","supplier_name":"Al-Futtaim Steel","amount_minor":"2500","currency_code":"SAR","debit_note_kind":"price_variance"}]
                    """.trimIndent()
                    RestHttpResponse(201, """{"ok":true,"resource_id":"sdn-1","operation_state":"CLOUD_POSTED","data":{"id":"sdn-1","document_number":"SDN-2026-001","replayed":false}}""")
                }

                // --- Tab 4 Mutations ---
                req.method == "POST" && req.url.endsWith("/payments") -> {
                    val id = "spay-${spayCounter++}"
                    paymentsJson = """
                        [{"id":"$id","document_number":"SPAY-2026-001","status":"draft","workflow_status":"draft","payment_date":"2026-03-09","party_link_id":"sup-1","supplier_name":"Al-Futtaim Steel","amount_minor":"10000","allocated_minor":"0","unallocated_minor":"10000","currency_code":"SAR","payment_method":"bank_transfer","version":1}]
                    """.trimIndent()
                    RestHttpResponse(201, """{"ok":true,"resource_id":"$id","operation_state":"SERVER_ACCEPTED","data":{"id":"$id","document_number":"SPAY-2026-001","replayed":false}}""")
                }
                req.method == "POST" && req.url.contains("/payments/") && req.url.endsWith("/approve") -> {
                    paymentsJson = """
                        [{"id":"spay-1","document_number":"SPAY-2026-001","status":"draft","workflow_status":"approved","payment_date":"2026-03-09","party_link_id":"sup-1","supplier_name":"Al-Futtaim Steel","amount_minor":"10000","allocated_minor":"0","unallocated_minor":"10000","currency_code":"SAR","payment_method":"bank_transfer","version":2}]
                    """.trimIndent()
                    RestHttpResponse(200, """{"ok":true,"resource_id":"spay-1","operation_state":"SERVER_ACCEPTED","data":{"id":"spay-1","document_number":"SPAY-2026-001","replayed":false}}""")
                }
                req.method == "POST" && req.url.contains("/payments/") && req.url.endsWith("/post") -> {
                    paymentsJson = """
                        [{"id":"spay-1","document_number":"SPAY-2026-001","status":"posted","workflow_status":"posted","payment_date":"2026-03-09","party_link_id":"sup-1","supplier_name":"Al-Futtaim Steel","amount_minor":"10000","allocated_minor":"0","unallocated_minor":"10000","currency_code":"SAR","payment_method":"bank_transfer","version":3}]
                    """.trimIndent()
                    RestHttpResponse(200, """{"ok":true,"resource_id":"spay-1","operation_state":"CLOUD_POSTED","data":{"id":"spay-1","document_number":"SPAY-2026-001","replayed":false}}""")
                }
                req.method == "POST" && req.url.endsWith("/payable-allocations/preview") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"suggested_allocations":[{"supplier_invoice_id":"sinv-open","document_number":"PINV-OPEN","allocated_minor":"5000"}],"remaining_unallocated_minor":"5000"}}"""
                )
                req.method == "POST" && req.url.endsWith("/payable-allocations") -> {
                    payableAllocationsJson = """
                        [{"id":"palloc-1","payment_id":"spay-1","payment_document_number":"SPAY-2026-001","supplier_invoice_id":"sinv-open","invoice_document_number":"PINV-OPEN","allocated_minor":"5000","currency_code":"SAR"}]
                    """.trimIndent()
                    paymentsJson = """
                        [{"id":"spay-1","document_number":"SPAY-2026-001","status":"posted","workflow_status":"posted","payment_date":"2026-03-09","party_link_id":"sup-1","supplier_name":"Al-Futtaim Steel","amount_minor":"10000","allocated_minor":"5000","unallocated_minor":"5000","currency_code":"SAR","payment_method":"bank_transfer","version":4}]
                    """.trimIndent()
                    RestHttpResponse(201, """{"ok":true,"resource_id":"palloc-1","operation_state":"CLOUD_POSTED","data":{"id":"palloc-1","document_number":"PALLOC-1","replayed":false}}""")
                }

                // --- Tab 5 Transfers ---
                req.method == "POST" && req.url.endsWith("/transfers") -> {
                    val id = "tr-${trCounter++}"
                    transfersJson = """
                        [{"id":"$id","document_number":"TRF-2026-001","status":"draft","workflow_status":"draft","transfer_date":"2026-03-10","from_warehouse_id":"wh-1","to_warehouse_id":"wh-2","from_warehouse_code":"WH-1","to_warehouse_code":"WH-2","total_value_minor":"150000","version":1,"lines":[{"id":"trl-1","item_id":"item-1","sku":"SKU-STL1","item_name":"Galvanized Coil","requested_qty_scaled":"100","dispatched_qty_scaled":"0","received_qty_scaled":"0"}]}]
                    """.trimIndent()
                    RestHttpResponse(201, """{"ok":true,"resource_id":"$id","operation_state":"SERVER_ACCEPTED","data":{"id":"$id","document_number":"TRF-2026-001","replayed":false}}""")
                }
                req.method == "POST" && req.url.contains("/transfers/") && req.url.endsWith("/approve") -> {
                    transfersJson = """
                        [{"id":"tr-1","document_number":"TRF-2026-001","status":"draft","workflow_status":"approved","transfer_date":"2026-03-10","from_warehouse_id":"wh-1","to_warehouse_id":"wh-2","from_warehouse_code":"WH-1","to_warehouse_code":"WH-2","total_value_minor":"150000","version":2,"lines":[{"id":"trl-1","item_id":"item-1","sku":"SKU-STL1","item_name":"Galvanized Coil","requested_qty_scaled":"100","dispatched_qty_scaled":"0","received_qty_scaled":"0"}]}]
                    """.trimIndent()
                    RestHttpResponse(200, """{"ok":true,"resource_id":"tr-1","operation_state":"SERVER_ACCEPTED","data":{"id":"tr-1","document_number":"TRF-2026-001","replayed":false}}""")
                }
                req.method == "POST" && req.url.contains("/transfers/") && req.url.endsWith("/dispatch") -> {
                    transfersJson = """
                        [{"id":"tr-1","document_number":"TRF-2026-001","status":"draft","workflow_status":"in_transit","transfer_date":"2026-03-10","from_warehouse_id":"wh-1","to_warehouse_id":"wh-2","from_warehouse_code":"WH-1","to_warehouse_code":"WH-2","total_value_minor":"150000","version":3,"lines":[{"id":"trl-1","item_id":"item-1","sku":"SKU-STL1","item_name":"Galvanized Coil","requested_qty_scaled":"100","dispatched_qty_scaled":"100","received_qty_scaled":"0"}]}]
                    """.trimIndent()
                    RestHttpResponse(200, """{"ok":true,"resource_id":"tr-1","operation_state":"SERVER_ACCEPTED","data":{"id":"tr-1","document_number":"TRF-2026-001","replayed":false}}""")
                }
                req.method == "POST" && req.url.contains("/transfers/") && req.url.endsWith("/receive") -> {
                    transfersJson = """
                        [{"id":"tr-1","document_number":"TRF-2026-001","status":"posted","workflow_status":"received","transfer_date":"2026-03-10","from_warehouse_id":"wh-1","to_warehouse_id":"wh-2","from_warehouse_code":"WH-1","to_warehouse_code":"WH-2","total_value_minor":"150000","version":4,"lines":[{"id":"trl-1","item_id":"item-1","sku":"SKU-STL1","item_name":"Galvanized Coil","requested_qty_scaled":"100","dispatched_qty_scaled":"100","received_qty_scaled":"100"}]}]
                    """.trimIndent()
                    RestHttpResponse(200, """{"ok":true,"resource_id":"tr-1","operation_state":"CLOUD_POSTED","data":{"id":"tr-1","document_number":"TRF-2026-001","replayed":false}}""")
                }

                // --- Tab 6 Counts & Adjustments ---
                req.method == "POST" && req.url.endsWith("/counts") -> {
                    val id = "cnt-${cntCounter++}"
                    countsJson = """
                        [{"id":"$id","document_number":"CNT-2026-001","status":"draft","workflow_status":"planned","count_date":"2026-03-11","warehouse_id":"wh-1","warehouse_name":"Riyadh Main WH","total_variance_minor":"0","snapshot_stale":false,"version":1,"lines":[{"id":"cntl-1","item_id":"item-1","sku":"SKU-STL1","item_name":"Galvanized Coil","expected_qty_scaled":"100","counted_qty_scaled":"0","variance_qty_scaled":"0"}]}]
                    """.trimIndent()
                    RestHttpResponse(201, """{"ok":true,"resource_id":"$id","operation_state":"SERVER_ACCEPTED","data":{"id":"$id","document_number":"CNT-2026-001","replayed":false}}""")
                }
                req.method == "POST" && req.url.contains("/counts/") && req.url.endsWith("/lines") -> {
                    countsJson = """
                        [{"id":"cnt-1","document_number":"CNT-2026-001","status":"draft","workflow_status":"counting","count_date":"2026-03-11","warehouse_id":"wh-1","warehouse_name":"Riyadh Main WH","total_variance_minor":"-7500","snapshot_stale":false,"version":2,"lines":[{"id":"cntl-1","item_id":"item-1","sku":"SKU-STL1","item_name":"Galvanized Coil","expected_qty_scaled":"100","counted_qty_scaled":"95","variance_qty_scaled":"-5"}]}]
                    """.trimIndent()
                    RestHttpResponse(200, """{"ok":true,"resource_id":"cnt-1","operation_state":"SERVER_ACCEPTED","data":{"id":"cnt-1","document_number":"CNT-2026-001","replayed":false}}""")
                }
                req.method == "POST" && req.url.contains("/counts/") && req.url.endsWith("/review") -> {
                    val body = req.bodyJson.orEmpty()
                    val nextWf = when {
                        body.contains("\"require_recount\"") -> "recount_required"
                        body.contains("\"approve\"") -> "approved"
                        else -> "reviewed"
                    }
                    countsJson = """
                        [{"id":"cnt-1","document_number":"CNT-2026-001","status":"draft","workflow_status":"$nextWf","count_date":"2026-03-11","warehouse_id":"wh-1","warehouse_name":"Riyadh Main WH","total_variance_minor":"-7500","snapshot_stale":false,"version":3,"lines":[{"id":"cntl-1","item_id":"item-1","sku":"SKU-STL1","item_name":"Galvanized Coil","expected_qty_scaled":"100","counted_qty_scaled":"95","variance_qty_scaled":"-5"}]}]
                    """.trimIndent()
                    RestHttpResponse(200, """{"ok":true,"resource_id":"cnt-1","operation_state":"SERVER_ACCEPTED","data":{"id":"cnt-1","document_number":"CNT-2026-001","replayed":false}}""")
                }
                req.method == "POST" && req.url.contains("/counts/") && req.url.endsWith("/post") -> {
                    countsJson = """
                        [{"id":"cnt-1","document_number":"CNT-2026-001","status":"posted","workflow_status":"posted","count_date":"2026-03-11","warehouse_id":"wh-1","warehouse_name":"Riyadh Main WH","total_variance_minor":"-7500","snapshot_stale":false,"version":4,"lines":[{"id":"cntl-1","item_id":"item-1","sku":"SKU-STL1","item_name":"Galvanized Coil","expected_qty_scaled":"100","counted_qty_scaled":"95","variance_qty_scaled":"-5"}]}]
                    """.trimIndent()
                    RestHttpResponse(200, """{"ok":true,"resource_id":"cnt-1","operation_state":"CLOUD_POSTED","data":{"id":"cnt-1","document_number":"CNT-2026-001","replayed":false}}""")
                }
                req.method == "POST" && req.url.endsWith("/adjustments") -> {
                    RestHttpResponse(201, """{"ok":true,"resource_id":"adj-1","operation_state":"CLOUD_POSTED","data":{"id":"adj-1","document_number":"ADJ-2026-001","replayed":false}}""")
                }

                else -> RestHttpResponse(200, """{"ok":true,"data":[]}""")
            }
        }

        fun buildClient(): MizanBackendRestClient = MizanBackendRestClient(
            baseUrlProvider = { "https://erp.mizan.example" },
            bearerTokenProvider = { "firebase-live-token-b3-test" },
            transport = transport
        )
    }

    private fun assertMutatingHeaders(req: RestHttpRequest) {
        assertEquals("Bearer firebase-live-token-b3-test", req.headers["Authorization"])
        val idem = req.headers["Idempotency-Key"]
        assertNotNull("Idempotency-Key missing on ${req.method} ${req.url}", idem)
        assertTrue("Idempotency-Key must be >= 8 chars", (idem?.length ?: 0) >= 8)
        val reqHash = req.headers["X-Request-Hash"]
        assertNotNull("X-Request-Hash missing on ${req.method} ${req.url}", reqHash)
        assertTrue("X-Request-Hash must be 64-hex SHA-256", hex64Regex.matches(reqHash.orEmpty()))
    }

    private fun waitForTag(tag: String) {
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            composeRule.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
        }
    }

    private fun waitUntilTagGone(tag: String) {
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            composeRule.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().isEmpty()
        }
    }

    private fun awaitIdle(
        vm: P2pInventoryCloudViewModel,
        server: FakeP2pServer? = null,
        predicate: (com.example.ui.viewmodel.P2pInventoryCloudUiState) -> Boolean = { true }
    ) {
        try {
            composeRule.waitUntil(timeoutMillis = 5_000) {
                ShadowLooper.idleMainLooper()
                val st = vm.uiState.value
                !st.isLoading && !st.isSubmitting && predicate(st)
            }
        } catch (t: Throwable) {
            val st = vm.uiState.value
            val transfersSummary = st.transfers.joinToString { "${it.id}:${it.workflowStatus}:${it.status}" }
            val countsSummary = st.counts.joinToString { "${it.id}:${it.workflowStatus}:${it.status}" }
            val recentReqs = server?.requests?.takeLast(8)?.joinToString { "${it.method}:${it.url}" } ?: "n/a"
            throw AssertionError(
                "awaitIdle failed: isLoading=${st.isLoading}, isSubmitting=${st.isSubmitting}, errorCode=${st.errorCode}, errorMessage=${st.errorMessage}, transfers=[$transfersSummary], counts=[$countsSummary], recentRequests=[$recentReqs]",
                t
            )
        }
    }

    private fun awaitWorkspaceReady(
        vm: P2pInventoryCloudViewModel,
        server: FakeP2pServer,
        expectedSupplierTag: String = "p2p_supplier_card_SUP-01"
    ) {
        waitForTag("p2p_suppliers_list")
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            val st = vm.uiState.value
            !st.isLoading && (st.suppliers.isNotEmpty() || st.errorMessage != null)
        }
        val st = vm.uiState.value
        assertTrue(
            "Workspace load failed before $expectedSupplierTag: code=${st.errorCode}, msg=${st.errorMessage}, requests=${server.requests.joinToString { "${it.method}:${it.url}" }}",
            st.errorMessage == null && st.suppliers.isNotEmpty()
        )
        scrollAndAssertVisible("p2p_suppliers_list", expectedSupplierTag)
    }

    private fun scrollAndAssertVisible(listTag: String, targetTag: String) {
        composeRule.onNodeWithTag(listTag, useUnmergedTree = true).performScrollToNode(hasTestTag(targetTag))
        composeRule.onNodeWithTag(targetTag, useUnmergedTree = true).performScrollTo()
        ShadowLooper.idleMainLooper()
        composeRule.onNodeWithTag(targetTag, useUnmergedTree = true).assertIsDisplayed()
    }

    private fun scrollAndClickInList(listTag: String, targetTag: String) {
        composeRule.onNodeWithTag(listTag, useUnmergedTree = true).performScrollToNode(hasTestTag(targetTag))
        composeRule.onNodeWithTag(targetTag, useUnmergedTree = true).performScrollTo().performClick()
        ShadowLooper.idleMainLooper()
    }

    private fun selectTab(tabTag: String, expectedListTag: String) {
        composeRule.onNodeWithTag(tabTag, useUnmergedTree = true).performScrollTo().performClick()
        waitForTag(expectedListTag)
    }

    private fun selectDropdownOption(listTag: String?, pickerTag: String, optionSubstring: String) {
        if (listTag != null) {
            composeRule.onNodeWithTag(listTag, useUnmergedTree = true).performScrollToNode(hasTestTag(pickerTag))
        } else {
            composeRule.onNodeWithTag(pickerTag, useUnmergedTree = true).performScrollTo()
        }
        val initialCount = composeRule.onAllNodesWithText(optionSubstring, substring = true, useUnmergedTree = true)
            .fetchSemanticsNodes().size
        composeRule.onNodeWithTag(pickerTag, useUnmergedTree = true).performClick()
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            composeRule.onAllNodesWithText(optionSubstring, substring = true, useUnmergedTree = true)
                .fetchSemanticsNodes().size > initialCount
        }
        val nodes = composeRule.onAllNodesWithText(optionSubstring, substring = true, useUnmergedTree = true)
        val count = nodes.fetchSemanticsNodes().size
        nodes[count - 1].performClick()
        ShadowLooper.idleMainLooper()
    }

    private fun confirmPendingDialog() {
        waitForTag("p2p_confirm_dialog")
        composeRule.onNodeWithTag("p2p_confirm_ok_btn", useUnmergedTree = true).performClick()
        waitUntilTagGone("p2p_confirm_dialog")
    }

    private fun setP2pContent(
        vm: P2pInventoryCloudViewModel,
        accountingEntityId: String = "ae-a",
        userUid: String = "uid-owner-a",
        launchMode: AppLaunchMode = AppLaunchMode.CLOUD,
        activeEntity: ActiveCloudEntityState? = cloudEntityA,
        company: CompanyEntity? = cloudCompanyA,
        isArabic: Boolean = false
    ) {
        composeRule.setContent {
            MizanTheme(isArabic = isArabic) {
                P2pInventoryCloudScreen(
                    company = company,
                    accountingEntityId = accountingEntityId,
                    userUid = userUid,
                    isArabic = isArabic,
                    viewModel = vm,
                    launchMode = launchMode,
                    activeCloudEntity = activeEntity
                )
            }
        }
    }

    // 1. InventoryRouteHost routes valid CLOUD to P2pInventoryCloudScreen and isolates LOCAL / DEMO / invalid CLOUD
    @Test
    fun inventoryRouteHost_routesValidCloudToP2pScreen_andIsolatesLocalDemoAndInvalidCloud() {
        val server = trackServer(FakeP2pServer(permissionsJson = allP2pPermissionsJson))
        val vmCloud = trackVm(P2pInventoryCloudViewModel(server.buildClient()))
        var hostSlot by mutableStateOf(0)
        var hostState by mutableStateOf(
            MizanUiState(
                isArabic = false,
                launchMode = AppLaunchMode.CLOUD,
                activeCloudEntity = cloudEntityA,
                activeCompany = cloudCompanyA
            )
        )
        var hostUid by mutableStateOf("uid-owner-a")
        var hostVm by mutableStateOf(vmCloud)

        composeRule.setContent {
            MizanTheme(isArabic = false) {
                key(hostSlot) {
                    InventoryRouteHost(
                        state = hostState,
                        strings = MizanStrings(isArabic = false),
                        currentFirebaseUid = hostUid,
                        p2pInventoryCloudViewModel = hostVm,
                        onCreateItem = { _, _, _, _, _, _, _, _, _, _, _, _, _, _ -> },
                        onAdjustStock = { _, _, _, _, _, _, _, _, _ -> },
                        onTransferStock = { _, _, _, _, _, _ -> },
                        onSaveUom = { _, _, _, _, _, _, _ -> }
                    )
                }
            }
        }
        waitForTag("p2p_cloud_workspace")
        awaitWorkspaceReady(vmCloud, server)
        assertTrue(composeRule.onAllNodesWithTag("inventory_screen", useUnmergedTree = true).fetchSemanticsNodes().isEmpty())
        assertTrue(server.requests.any { it.method == "GET" && it.url.endsWith("/entities/ae-a/context") })

        val scenarios = listOf(
            Triple(AppLaunchMode.LOCAL, cloudEntityA, "uid-owner-a"),
            Triple(AppLaunchMode.DEMO, cloudEntityA, "uid-owner-a"),
            Triple(AppLaunchMode.CLOUD, ActiveCloudEntityState(), "uid-owner-a"),
            Triple(AppLaunchMode.CLOUD, cloudEntityA, ""),
            Triple(AppLaunchMode.CLOUD, cloudEntityA, "uid-other-user")
        )
        scenarios.forEach { (mode, entity, uid) ->
            val isoServer = trackServer(FakeP2pServer(permissionsJson = allP2pPermissionsJson))
            val isoVm = trackVm(P2pInventoryCloudViewModel(isoServer.buildClient()))
            composeRule.runOnUiThread {
                hostState = MizanUiState(
                    isArabic = false,
                    launchMode = mode,
                    activeCloudEntity = entity,
                    activeCompany = cloudCompanyA.copy(isDemo = mode == AppLaunchMode.DEMO)
                )
                hostUid = uid
                hostVm = isoVm
                hostSlot += 1
            }
            waitForTag("inventory_screen")
            assertTrue(composeRule.onAllNodesWithTag("p2p_cloud_workspace", useUnmergedTree = true).fetchSemanticsNodes().isEmpty())
            assertTrue(composeRule.onAllNodesWithTag("btn_open_p2p_cloud_workspace", useUnmergedTree = true).fetchSemanticsNodes().isEmpty())
            assertEquals("Zero network calls allowed in $mode / uid='$uid'", 0, isoServer.requests.size)
        }
    }

    // 2. Tab 0 Suppliers: create, PATCH update (expected_version), lifecycle, bank change request & review, statement
    @Test
    fun tab0Suppliers_createUpdateLifecycleBankChangeRequestAndReview_sendsExactPayloadsAndHeaders() {
        val server = trackServer(FakeP2pServer(permissionsJson = allP2pPermissionsJson))
        val vm = trackVm(P2pInventoryCloudViewModel(server.buildClient()))
        setP2pContent(vm)
        awaitWorkspaceReady(vm, server)

        // Create supplier
        scrollAndClickInList("p2p_suppliers_list", "p2p_toggle_new_supplier")
        composeRule.onNodeWithTag("p2p_suppliers_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_sup_code_input"))
        composeRule.onNodeWithTag("p2p_sup_code_input", useUnmergedTree = true).performTextReplacement("SUP-02")
        composeRule.onNodeWithTag("p2p_suppliers_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_sup_name_input"))
        composeRule.onNodeWithTag("p2p_sup_name_input", useUnmergedTree = true).performTextReplacement("Gulf Cables Ltd")
        scrollAndClickInList("p2p_suppliers_list", "p2p_sup_save_btn")
        awaitIdle(vm) { it.suppliers.any { sup -> sup.code == "SUP-02" } }
        scrollAndAssertVisible("p2p_suppliers_list", "p2p_supplier_card_SUP-02")

        // Update supplier (PATCH with expected_version)
        scrollAndClickInList("p2p_suppliers_list", "p2p_sup_edit_btn_SUP-01")
        waitForTag("p2p_edit_supplier_dialog")
        composeRule.onNodeWithTag("p2p_edit_sup_name_input", useUnmergedTree = true).performScrollTo().performTextReplacement("Al-Futtaim Updated")
        composeRule.onNodeWithTag("p2p_edit_sup_save_btn", useUnmergedTree = true).performClick()
        waitUntilTagGone("p2p_edit_supplier_dialog")
        awaitIdle(vm) { it.suppliers.any { sup -> sup.displayName == "Al-Futtaim Updated" } }

        // Lifecycle transition
        scrollAndClickInList("p2p_suppliers_list", "p2p_sup_lifecycle_btn_SUP-01")
        waitForTag("p2p_sup_lifecycle_dialog")
        selectDropdownOption(null, "p2p_sup_lifecycle_picker", "suspended")
        composeRule.onNodeWithTag("p2p_sup_lifecycle_reason_input", useUnmergedTree = true).performScrollTo().performTextReplacement("Audit hold")
        composeRule.onNodeWithTag("p2p_sup_lifecycle_confirm_btn", useUnmergedTree = true).performClick()
        waitUntilTagGone("p2p_sup_lifecycle_dialog")
        awaitIdle(vm) { it.suppliers.any { sup -> sup.supplierStatus == "suspended" } }

        // Bank change request
        scrollAndClickInList("p2p_suppliers_list", "p2p_sup_bank_btn_SUP-01")
        waitForTag("p2p_bank_change_dialog")
        composeRule.onNodeWithTag("p2p_bank_name_input", useUnmergedTree = true).performScrollTo().performTextReplacement("SNB Bank")
        composeRule.onNodeWithTag("p2p_bank_acc_input", useUnmergedTree = true).performScrollTo().performTextReplacement("1234567890")
        composeRule.onNodeWithTag("p2p_bank_iban_input", useUnmergedTree = true).performScrollTo().performTextReplacement("SA4420000001234567890001")
        composeRule.onNodeWithTag("p2p_bank_holder_input", useUnmergedTree = true).performScrollTo().performTextReplacement("Al-Futtaim Steel")
        composeRule.onNodeWithTag("p2p_bank_reason_input", useUnmergedTree = true).performScrollTo().performTextReplacement("Account migration")
        composeRule.onNodeWithTag("p2p_bank_change_submit_btn", useUnmergedTree = true).performClick()
        waitUntilTagGone("p2p_bank_change_dialog")
        awaitIdle(vm)

        // Bank change approval review
        composeRule.onNodeWithTag("p2p_suppliers_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_bank_review_req_id_input"))
        composeRule.onNodeWithTag("p2p_bank_review_req_id_input", useUnmergedTree = true).performTextReplacement("bank-req-1")
        scrollAndClickInList("p2p_suppliers_list", "p2p_bank_approve_btn")
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            server.requests.any { it.method == "POST" && it.url.endsWith("/suppliers/remittance-change-requests/bank-req-1/review") }
        }
        awaitIdle(vm)

        // Supplier statement dialog
        scrollAndClickInList("p2p_suppliers_list", "p2p_sup_stmt_btn_SUP-01")
        waitForTag("p2p_statement_dialog")

        val patchReq = server.requests.firstOrNull { it.method == "PATCH" && it.url.endsWith("/suppliers/sup-1") }
        assertNotNull(patchReq)
        assertTrue(patchReq?.bodyJson.orEmpty().contains("\"expected_version\":1"))
        val lifecycleReq = server.requests.firstOrNull { it.method == "POST" && it.url.endsWith("/suppliers/sup-1/lifecycle") }
        assertNotNull(lifecycleReq)
        assertTrue(lifecycleReq?.bodyJson.orEmpty().contains("\"target_status\":\"suspended\""))
        assertTrue(server.requests.any { it.method == "POST" && it.url.endsWith("/suppliers/sup-1/remittance-change-requests") })
        val bankReviewReq = server.requests.firstOrNull { it.method == "POST" && it.url.endsWith("/suppliers/remittance-change-requests/bank-req-1/review") }
        assertNotNull(bankReviewReq)
        assertTrue(bankReviewReq?.bodyJson.orEmpty().contains("\"decision\":\"approve\""))
        assertTrue(server.requests.any { it.method == "GET" && it.url.endsWith("/suppliers/sup-1/statement") })

        server.requests.filter { it.method in listOf("POST", "PATCH", "PUT") }.forEach(::assertMutatingHeaders)
    }

    // 3. Tab 1 Goods Receipts: create, QC inspect, quarantine decision, confirm cancel + post, reverse
    @Test
    fun tab1GoodsReceipts_createInspectQuarantineConfirmCancelPostAndReverse_worksEndToEnd() {
        val server = trackServer(FakeP2pServer(permissionsJson = allP2pPermissionsJson))
        val vm = trackVm(P2pInventoryCloudViewModel(server.buildClient()))
        setP2pContent(vm)
        awaitWorkspaceReady(vm, server)

        selectTab("p2p_tab_receipts", "p2p_receipts_list")
        scrollAndClickInList("p2p_receipts_list", "p2p_toggle_new_gr")
        composeRule.onNodeWithTag("p2p_receipts_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_gr_date_input"))
        composeRule.onNodeWithTag("p2p_gr_date_input", useUnmergedTree = true).performTextReplacement("2026-03-05")
        composeRule.onNodeWithTag("p2p_receipts_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_gr_qty_input"))
        composeRule.onNodeWithTag("p2p_gr_qty_input", useUnmergedTree = true).performTextReplacement("100")
        composeRule.onNodeWithTag("p2p_receipts_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_gr_cost_input"))
        composeRule.onNodeWithTag("p2p_gr_cost_input", useUnmergedTree = true).performTextReplacement("1500")
        composeRule.onNodeWithTag("p2p_receipts_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_gr_po_input"))
        composeRule.onNodeWithTag("p2p_gr_po_input", useUnmergedTree = true).performTextReplacement("PO-889")
        scrollAndClickInList("p2p_receipts_list", "p2p_gr_create_btn")
        awaitIdle(vm) { it.goodsReceipts.any { gr -> gr.id == "gr-1" } }
        scrollAndAssertVisible("p2p_receipts_list", "p2p_doc_card_gr-1")

        // Inspect QC
        scrollAndClickInList("p2p_receipts_list", "p2p_gr_inspect_btn_gr-1")
        waitForTag("p2p_gr_inspect_dialog")
        composeRule.onNodeWithTag("p2p_gr_inspect_accept_input", useUnmergedTree = true).performScrollTo().performTextReplacement("95")
        composeRule.onNodeWithTag("p2p_gr_inspect_reject_input", useUnmergedTree = true).performScrollTo().performTextReplacement("5")
        composeRule.onNodeWithTag("p2p_gr_inspect_reason_input", useUnmergedTree = true).performScrollTo().performTextReplacement("Scratch defect")
        composeRule.onNodeWithTag("p2p_gr_inspect_submit_btn", useUnmergedTree = true).performClick()
        waitUntilTagGone("p2p_gr_inspect_dialog")
        awaitIdle(vm)

        // Quarantine Decision
        scrollAndClickInList("p2p_receipts_list", "p2p_gr_decide_btn_gr-1")
        waitForTag("p2p_gr_decide_dialog")
        composeRule.onNodeWithTag("p2p_gr_decide_notes_input", useUnmergedTree = true).performScrollTo().performTextReplacement("QA accepted")
        composeRule.onNodeWithTag("p2p_gr_decide_submit_btn", useUnmergedTree = true).performClick()
        waitUntilTagGone("p2p_gr_decide_dialog")
        awaitIdle(vm)

        // Cancel post confirm dialog -> zero POST /post
        scrollAndClickInList("p2p_receipts_list", "p2p_gr_post_btn_gr-1")
        waitForTag("p2p_confirm_dialog")
        composeRule.onNodeWithTag("p2p_confirm_cancel_btn", useUnmergedTree = true).performClick()
        waitUntilTagGone("p2p_confirm_dialog")
        assertEquals(0, server.requests.count { it.method == "POST" && it.url.endsWith("/goods-receipts/gr-1/post") })

        // Confirm post -> POST /post + reverse button appears
        scrollAndClickInList("p2p_receipts_list", "p2p_gr_post_btn_gr-1")
        confirmPendingDialog()
        awaitIdle(vm) { it.goodsReceipts.any { gr -> gr.id == "gr-1" && gr.status == "posted" } }
        scrollAndAssertVisible("p2p_receipts_list", "p2p_gr_reverse_btn_gr-1")

        // Reverse GR
        scrollAndClickInList("p2p_receipts_list", "p2p_gr_reverse_btn_gr-1")
        waitForTag("p2p_gr_reverse_dialog")
        composeRule.onNodeWithTag("p2p_gr_reverse_date_input", useUnmergedTree = true).performScrollTo().performTextReplacement("2026-03-06")
        composeRule.onNodeWithTag("p2p_gr_reverse_reason_input", useUnmergedTree = true).performScrollTo().performTextReplacement("Damaged batch")
        composeRule.onNodeWithTag("p2p_gr_reverse_submit_btn", useUnmergedTree = true).performClick()
        waitUntilTagGone("p2p_gr_reverse_dialog")
        awaitIdle(vm)

        assertTrue(server.requests.any { it.method == "POST" && it.url.endsWith("/goods-receipts/gr-1/inspect") })
        assertTrue(server.requests.any { it.method == "POST" && it.url.endsWith("/goods-receipts/gr-1/decide") })
        assertEquals(1, server.requests.count { it.method == "POST" && it.url.endsWith("/goods-receipts/gr-1/post") })
        assertTrue(server.requests.any { it.method == "POST" && it.url.endsWith("/goods-receipts/gr-1/reverse") })
        server.requests.filter { it.method == "POST" }.forEach(::assertMutatingHeaders)
    }

    // 4. Tab 2 Supplier Invoices & Matching Tolerances: PUT tolerances, create, match, approve override, post, void
    @Test
    fun tab2SupplierInvoicesAndTolerances_upsertTolerancesCreateMatchOverridePostAndVoid() {
        val server = trackServer(FakeP2pServer(permissionsJson = allP2pPermissionsJson)).apply {
            goodsReceiptsJson = """
                [{"id":"gr-1","document_number":"GR-2026-001","status":"posted","workflow_status":"posted","receipt_date":"2026-03-05","party_link_id":"sup-1","supplier_name":"Al-Futtaim Steel","warehouse_id":"wh-1","currency_code":"SAR","total_accepted_base_minor":"150000","version":1,"lines":[{"id":"grl-1","item_id":"item-1","sku":"SKU-STL1","item_name":"Galvanized Coil","uom_id":"uom-1","received_qty_scaled":"100","accepted_qty_scaled":"100","rejected_qty_scaled":"0","remaining_invoiceable_qty_scaled":"100","remaining_returnable_qty_scaled":"100","unit_scale":2,"unit_cost_minor":"1500"}]}]
            """.trimIndent()
        }
        val vm = trackVm(P2pInventoryCloudViewModel(server.buildClient()))
        setP2pContent(vm)
        awaitWorkspaceReady(vm, server)

        selectTab("p2p_tab_invoices", "p2p_invoices_list")

        // Matching tolerances PUT
        scrollAndClickInList("p2p_invoices_list", "p2p_toggle_tolerances")
        composeRule.onNodeWithTag("p2p_invoices_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_tol_qty_bps_input"))
        composeRule.onNodeWithTag("p2p_tol_qty_bps_input", useUnmergedTree = true).performTextReplacement("250")
        scrollAndClickInList("p2p_invoices_list", "p2p_tol_save_btn")
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            server.requests.any { it.method == "PUT" && it.url.endsWith("/matching-tolerances") }
        }
        awaitIdle(vm)

        // Create supplier invoice linked to GR line
        scrollAndClickInList("p2p_invoices_list", "p2p_toggle_new_sinv")
        selectDropdownOption("p2p_invoices_list", "p2p_sinv_gr_line_picker", "GR-2026-001")
        composeRule.onNodeWithTag("p2p_invoices_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_sinv_ref_input"))
        composeRule.onNodeWithTag("p2p_sinv_ref_input", useUnmergedTree = true).performTextReplacement("VEND-INV-77")
        composeRule.onNodeWithTag("p2p_invoices_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_sinv_issue_date_input"))
        composeRule.onNodeWithTag("p2p_sinv_issue_date_input", useUnmergedTree = true).performTextReplacement("2026-03-06")
        composeRule.onNodeWithTag("p2p_invoices_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_sinv_due_date_input"))
        composeRule.onNodeWithTag("p2p_sinv_due_date_input", useUnmergedTree = true).performTextReplacement("2026-03-31")
        composeRule.onNodeWithTag("p2p_invoices_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_sinv_desc_input"))
        composeRule.onNodeWithTag("p2p_sinv_desc_input", useUnmergedTree = true).performTextReplacement("Galvanized Coil")
        composeRule.onNodeWithTag("p2p_invoices_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_sinv_qty_input"))
        composeRule.onNodeWithTag("p2p_sinv_qty_input", useUnmergedTree = true).performTextReplacement("100")
        composeRule.onNodeWithTag("p2p_invoices_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_sinv_cost_input"))
        composeRule.onNodeWithTag("p2p_sinv_cost_input", useUnmergedTree = true).performTextReplacement("1500")
        scrollAndClickInList("p2p_invoices_list", "p2p_sinv_create_btn")
        awaitIdle(vm) { it.supplierInvoices.any { inv -> inv.id == "sinv-1" } }
        scrollAndAssertVisible("p2p_invoices_list", "p2p_doc_card_sinv-1")

        // Match 3-way -> exception_blocked -> Approve Override -> Post -> Void
        scrollAndClickInList("p2p_invoices_list", "p2p_sinv_match_btn_sinv-1")
        awaitIdle(vm) { it.supplierInvoices.any { inv -> inv.id == "sinv-1" && inv.extraBadge == "exception_blocked" } }
        scrollAndAssertVisible("p2p_invoices_list", "p2p_sinv_approve_btn_sinv-1")

        scrollAndClickInList("p2p_invoices_list", "p2p_sinv_approve_btn_sinv-1")
        waitForTag("p2p_sinv_override_dialog")
        composeRule.onNodeWithTag("p2p_sinv_override_note_input", useUnmergedTree = true).performScrollTo().performTextReplacement("Price variance approved")
        composeRule.onNodeWithTag("p2p_sinv_override_submit_btn", useUnmergedTree = true).performClick()
        waitUntilTagGone("p2p_sinv_override_dialog")
        awaitIdle(vm) { it.supplierInvoices.any { inv -> inv.id == "sinv-1" && inv.extraBadge == "override_approved" } }
        scrollAndAssertVisible("p2p_invoices_list", "p2p_sinv_post_btn_sinv-1")

        scrollAndClickInList("p2p_invoices_list", "p2p_sinv_post_btn_sinv-1")
        confirmPendingDialog()
        awaitIdle(vm) { it.supplierInvoices.any { inv -> inv.id == "sinv-1" && inv.status == "posted" } }
        scrollAndAssertVisible("p2p_invoices_list", "p2p_sinv_void_btn_sinv-1")

        scrollAndClickInList("p2p_invoices_list", "p2p_sinv_void_btn_sinv-1")
        waitForTag("p2p_sinv_void_dialog")
        composeRule.onNodeWithTag("p2p_sinv_void_date_input", useUnmergedTree = true).performScrollTo().performTextReplacement("2026-03-07")
        composeRule.onNodeWithTag("p2p_sinv_status_reason_input", useUnmergedTree = true).performScrollTo().performTextReplacement("Duplicate billing")
        composeRule.onNodeWithTag("p2p_sinv_status_submit_btn", useUnmergedTree = true).performClick()
        waitUntilTagGone("p2p_sinv_void_dialog")
        awaitIdle(vm)

        val voidReq = server.requests.firstOrNull { it.method == "POST" && it.url.endsWith("/supplier-invoices/sinv-1/status-action") }
        assertNotNull(voidReq)
        assertTrue(voidReq?.bodyJson.orEmpty().contains("\"action\":\"void\""))
        assertTrue(server.requests.any { it.method == "POST" && it.url.endsWith("/supplier-invoices/sinv-1/approve") })
        assertTrue(server.requests.any { it.method == "POST" && it.url.endsWith("/supplier-invoices/sinv-1/post") })
        server.requests.filter { it.method in listOf("POST", "PUT") }.forEach(::assertMutatingHeaders)
    }

    // 5. Tab 3 Purchase Returns & Supplier Debit Notes: quantity guards, full lifecycle, /supplier-debit-notes
    @Test
    fun tab3PurchaseReturnsAndDebitNotes_validatesRemainingQtyTransitionsAllStatesAndUsesSupplierDebitNotesEndpoint() {
        val server = trackServer(FakeP2pServer(permissionsJson = allP2pPermissionsJson)).apply {
            goodsReceiptsJson = """
                [
                    {"id":"gr-zero","document_number":"GR-ZERO","status":"posted","workflow_status":"posted","receipt_date":"2026-03-04","party_link_id":"sup-1","supplier_name":"Al-Futtaim Steel","warehouse_id":"wh-1","currency_code":"SAR","total_accepted_base_minor":"10000","version":1,"lines":[{"id":"grl-zero","item_id":"item-1","sku":"SKU-STL1","item_name":"Galvanized Coil","uom_id":"uom-1","received_qty_scaled":"100","accepted_qty_scaled":"100","rejected_qty_scaled":"0","remaining_invoiceable_qty_scaled":"100","remaining_returnable_qty_scaled":"0","unit_scale":2,"unit_cost_minor":"1500"}]},
                    {"id":"gr-1","document_number":"GR-2026-001","status":"posted","workflow_status":"posted","receipt_date":"2026-03-05","party_link_id":"sup-1","supplier_name":"Al-Futtaim Steel","warehouse_id":"wh-1","currency_code":"SAR","total_accepted_base_minor":"150000","version":1,"lines":[{"id":"grl-1","item_id":"item-1","sku":"SKU-STL1","item_name":"Galvanized Coil","uom_id":"uom-1","received_qty_scaled":"200","accepted_qty_scaled":"200","rejected_qty_scaled":"0","remaining_invoiceable_qty_scaled":"200","remaining_returnable_qty_scaled":"200","unit_scale":2,"unit_cost_minor":"1500"}]}
                ]
            """.trimIndent()
        }
        val vm = trackVm(P2pInventoryCloudViewModel(server.buildClient()))
        setP2pContent(vm)
        awaitWorkspaceReady(vm, server)

        selectTab("p2p_tab_returns", "p2p_returns_list")
        scrollAndClickInList("p2p_returns_list", "p2p_toggle_new_pret")

        // Guard 1: remainingReturnableQtyScaled == 0 blocks POST
        selectDropdownOption("p2p_returns_list", "p2p_pret_gr_picker", "GR-ZERO")
        composeRule.onNodeWithTag("p2p_returns_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_pret_date_input"))
        composeRule.onNodeWithTag("p2p_pret_date_input", useUnmergedTree = true).performTextReplacement("2026-03-07")
        composeRule.onNodeWithTag("p2p_returns_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_pret_qty_input"))
        composeRule.onNodeWithTag("p2p_pret_qty_input", useUnmergedTree = true).performTextReplacement("10")
        composeRule.onNodeWithTag("p2p_returns_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_pret_reason_input"))
        composeRule.onNodeWithTag("p2p_pret_reason_input", useUnmergedTree = true).performTextReplacement("Defective edges")
        scrollAndClickInList("p2p_returns_list", "p2p_pret_create_btn")
        scrollAndAssertVisible("p2p_returns_list", "p2p_pret_form_error")
        assertEquals(0, server.requests.count { it.method == "POST" && it.url.endsWith("/purchase-returns") })

        // Guard 2: requestedQty > remaining (250 > 200) blocks POST
        selectDropdownOption("p2p_returns_list", "p2p_pret_gr_picker", "GR-2026-001")
        composeRule.onNodeWithTag("p2p_returns_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_pret_qty_input"))
        composeRule.onNodeWithTag("p2p_pret_qty_input", useUnmergedTree = true).performTextReplacement("250")
        scrollAndClickInList("p2p_returns_list", "p2p_pret_create_btn")
        scrollAndAssertVisible("p2p_returns_list", "p2p_pret_form_error")
        assertEquals(0, server.requests.count { it.method == "POST" && it.url.endsWith("/purchase-returns") })

        // Valid return creation + full lifecycle transitions + post
        composeRule.onNodeWithTag("p2p_returns_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_pret_qty_input"))
        composeRule.onNodeWithTag("p2p_pret_qty_input", useUnmergedTree = true).performTextReplacement("100")
        scrollAndClickInList("p2p_returns_list", "p2p_pret_create_btn")
        awaitIdle(vm) { it.purchaseReturns.any { pr -> pr.id == "pret-1" && pr.workflowStatus == "draft" } }
        scrollAndAssertVisible("p2p_returns_list", "p2p_pret_request_btn_pret-1")

        scrollAndClickInList("p2p_returns_list", "p2p_pret_request_btn_pret-1")
        awaitIdle(vm) { it.purchaseReturns.any { pr -> pr.id == "pret-1" && pr.workflowStatus == "requested" } }
        scrollAndAssertVisible("p2p_returns_list", "p2p_pret_approve_btn_pret-1")

        scrollAndClickInList("p2p_returns_list", "p2p_pret_approve_btn_pret-1")
        awaitIdle(vm) { it.purchaseReturns.any { pr -> pr.id == "pret-1" && pr.workflowStatus == "approved" } }
        scrollAndAssertVisible("p2p_returns_list", "p2p_pret_dispatch_btn_pret-1")

        scrollAndClickInList("p2p_returns_list", "p2p_pret_dispatch_btn_pret-1")
        awaitIdle(vm) { it.purchaseReturns.any { pr -> pr.id == "pret-1" && pr.workflowStatus == "dispatched" } }
        scrollAndAssertVisible("p2p_returns_list", "p2p_pret_receive_btn_pret-1")

        scrollAndClickInList("p2p_returns_list", "p2p_pret_receive_btn_pret-1")
        awaitIdle(vm) { it.purchaseReturns.any { pr -> pr.id == "pret-1" && pr.workflowStatus == "received" } }
        scrollAndAssertVisible("p2p_returns_list", "p2p_pret_post_btn_pret-1")

        scrollAndClickInList("p2p_returns_list", "p2p_pret_post_btn_pret-1")
        confirmPendingDialog()
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            server.requests.any { it.method == "POST" && it.url.endsWith("/purchase-returns/pret-1/post") }
        }
        awaitIdle(vm) { it.purchaseReturns.any { pr -> pr.id == "pret-1" && pr.status == "posted" } }

        // Supplier Debit Note (/supplier-debit-notes only)
        scrollAndClickInList("p2p_returns_list", "p2p_toggle_new_sdn")
        composeRule.onNodeWithTag("p2p_returns_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_sdn_date_input"))
        composeRule.onNodeWithTag("p2p_sdn_date_input", useUnmergedTree = true).performTextReplacement("2026-03-08")
        composeRule.onNodeWithTag("p2p_returns_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_sdn_amount_input"))
        composeRule.onNodeWithTag("p2p_sdn_amount_input", useUnmergedTree = true).performTextReplacement("2500")
        composeRule.onNodeWithTag("p2p_returns_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_sdn_reason_input"))
        composeRule.onNodeWithTag("p2p_sdn_reason_input", useUnmergedTree = true).performTextReplacement("Price variance claim")
        scrollAndClickInList("p2p_returns_list", "p2p_sdn_create_btn")
        awaitIdle(vm) { it.debitNotes.any { sdn -> sdn.id == "sdn-1" } }
        scrollAndAssertVisible("p2p_returns_list", "p2p_doc_card_sdn-1")

        assertEquals(4, server.requests.count { it.method == "POST" && it.url.endsWith("/purchase-returns/pret-1/transition") })
        assertTrue(server.requests.any { it.method == "POST" && it.url.endsWith("/api/v1/entities/ae-a/supplier-debit-notes") })
        assertFalse(server.requests.any { it.url.contains("/debit-notes") && !it.url.contains("/supplier-debit-notes") })
        server.requests.filter { it.method == "POST" }.forEach(::assertMutatingHeaders)
    }

    // 6. Tab 4 Payments & Payable Allocations: canonical allocation.apply gate, payment flow, FIFO preview, fail-closed match
    @Test
    fun tab4PaymentsAndPayableAllocations_enforcesCanonicalPermissionPartyCurrencyOverAllocationAndFifoPreview() {
        val blockedServer = trackServer(FakeP2pServer(permissionsJson = """["allocation.create","allocation.read","payment.create","payment.post","approval.approve"]""")).apply {
            paymentsJson = """
                [{"id":"spay-1","document_number":"SPAY-2026-001","status":"posted","workflow_status":"posted","payment_date":"2026-03-09","party_link_id":"sup-1","supplier_name":"Al-Futtaim Steel","amount_minor":"10000","allocated_minor":"0","unallocated_minor":"10000","currency_code":"SAR","payment_method":"bank_transfer","version":1}]
            """.trimIndent()
        }
        val blockedVm = trackVm(P2pInventoryCloudViewModel(blockedServer.buildClient()))

        val server = trackServer(FakeP2pServer(permissionsJson = allP2pPermissionsJson)).apply {
            supplierInvoicesJson = """
                [
                    {"id":"sinv-open","document_number":"PINV-OPEN","status":"posted","workflow_status":"posted","match_status":"matched","issue_date":"2026-03-06","party_link_id":"sup-1","supplier_name":"Al-Futtaim Steel","currency_code":"SAR","grand_total_minor":"10000","outstanding_minor":"8000","version":1},
                    {"id":"sinv-other-party","document_number":"PINV-OTHER-SUP","status":"posted","workflow_status":"posted","match_status":"matched","issue_date":"2026-03-06","party_link_id":"sup-2","supplier_name":"Other","currency_code":"SAR","grand_total_minor":"10000","outstanding_minor":"10000","version":1},
                    {"id":"sinv-usd","document_number":"PINV-USD","status":"posted","workflow_status":"posted","match_status":"matched","issue_date":"2026-03-06","party_link_id":"sup-1","supplier_name":"Al-Futtaim Steel","currency_code":"USD","grand_total_minor":"10000","outstanding_minor":"10000","version":1}
                ]
            """.trimIndent()
        }
        val vm = trackVm(P2pInventoryCloudViewModel(server.buildClient()))

        var activeSlot by mutableStateOf(0)
        var activeVm by mutableStateOf(blockedVm)
        composeRule.setContent {
            MizanTheme(isArabic = false) {
                key(activeSlot) {
                    P2pInventoryCloudScreen(
                        company = cloudCompanyA,
                        accountingEntityId = "ae-a",
                        userUid = "uid-owner-a",
                        isArabic = false,
                        viewModel = activeVm,
                        launchMode = AppLaunchMode.CLOUD,
                        activeCloudEntity = cloudEntityA
                    )
                }
            }
        }

        // Part A: allocation.create alone NEVER enables payable allocation actions
        awaitWorkspaceReady(blockedVm, blockedServer)
        selectTab("p2p_tab_payments", "p2p_payments_list")
        scrollAndAssertVisible("p2p_payments_list", "p2p_palloc_permission_notice")
        assertTrue(composeRule.onAllNodesWithTag("p2p_palloc_apply_btn", useUnmergedTree = true).fetchSemanticsNodes().isEmpty())

        // Part B: Full payment lifecycle, FIFO preview, party/currency exclusion, over-allocation block, valid apply
        composeRule.runOnUiThread {
            activeVm = vm
            activeSlot = 1
        }
        awaitWorkspaceReady(vm, server)
        selectTab("p2p_tab_payments", "p2p_payments_list")

        // Create payment
        scrollAndClickInList("p2p_payments_list", "p2p_toggle_new_payment")
        composeRule.onNodeWithTag("p2p_payments_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_spay_date_input"))
        composeRule.onNodeWithTag("p2p_spay_date_input", useUnmergedTree = true).performTextReplacement("2026-03-09")
        composeRule.onNodeWithTag("p2p_payments_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_spay_amount_input"))
        composeRule.onNodeWithTag("p2p_spay_amount_input", useUnmergedTree = true).performTextReplacement("10000")
        composeRule.onNodeWithTag("p2p_payments_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_spay_ref_input"))
        composeRule.onNodeWithTag("p2p_spay_ref_input", useUnmergedTree = true).performTextReplacement("WIRE-991")
        scrollAndClickInList("p2p_payments_list", "p2p_spay_create_btn")
        awaitIdle(vm) { it.payments.any { p -> p.id == "spay-1" && p.workflowStatus == "draft" } }
        scrollAndAssertVisible("p2p_payments_list", "p2p_spay_approve_btn_spay-1")

        // Approve & Post payment
        scrollAndClickInList("p2p_payments_list", "p2p_spay_approve_btn_spay-1")
        awaitIdle(vm) { it.payments.any { p -> p.id == "spay-1" && p.workflowStatus == "approved" } }
        scrollAndAssertVisible("p2p_payments_list", "p2p_spay_post_btn_spay-1")

        scrollAndClickInList("p2p_payments_list", "p2p_spay_post_btn_spay-1")
        confirmPendingDialog()
        awaitIdle(vm) { it.payments.any { p -> p.id == "spay-1" && p.status == "posted" } }
        scrollAndAssertVisible("p2p_payments_list", "p2p_spay_preview_btn_spay-1")

        // FIFO Preview uses real party_link_id
        scrollAndClickInList("p2p_payments_list", "p2p_spay_preview_btn_spay-1")
        awaitIdle(vm, server) { it.payableAllocationPreviewText != null }
        scrollAndAssertVisible("p2p_payments_list", "p2p_palloc_preview_text")
        val previewReq = server.requests.firstOrNull { it.method == "POST" && it.url.endsWith("/payable-allocations/preview") }
        assertNotNull(previewReq)
        assertTrue(previewReq?.bodyJson.orEmpty().contains("\"party_link_id\":\"sup-1\""))
        assertEquals("Bearer firebase-live-token-b3-test", previewReq?.headers?.get("Authorization"))
        assertTrue(previewReq?.headers?.get("Idempotency-Key") == null)
        assertTrue(previewReq?.headers?.get("X-Request-Hash") == null)
        // Preview is non-mutating: server allocations and payment balances remain untouched
        assertEquals("[]", server.payableAllocationsJson)
        assertTrue(vm.uiState.value.payableAllocations.isEmpty())
        assertEquals("0", vm.uiState.value.paymentMetaById["spay-1"]?.allocatedMinor)
        assertEquals("10000", vm.uiState.value.paymentMetaById["spay-1"]?.unallocatedMinor)

        // Mismatch invoices excluded from allocation inputs
        composeRule.onNodeWithTag("p2p_payments_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_palloc_amount_sinv-open"))
        assertTrue(composeRule.onAllNodesWithTag("p2p_palloc_amount_sinv-other-party", useUnmergedTree = true).fetchSemanticsNodes().isEmpty())
        assertTrue(composeRule.onAllNodesWithTag("p2p_palloc_amount_sinv-usd", useUnmergedTree = true).fetchSemanticsNodes().isEmpty())

        // Over-allocation blocked locally (99999 > 8000 open) -> zero POST /payable-allocations
        composeRule.onNodeWithTag("p2p_palloc_amount_sinv-open", useUnmergedTree = true).performScrollTo().performTextReplacement("99999")
        scrollAndClickInList("p2p_payments_list", "p2p_palloc_apply_btn")
        scrollAndAssertVisible("p2p_payments_list", "p2p_palloc_form_error")
        assertEquals(0, server.requests.count { it.method == "POST" && it.url.endsWith("/payable-allocations") })

        // Valid allocation -> POST /payable-allocations & renders card
        composeRule.onNodeWithTag("p2p_payments_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_palloc_amount_sinv-open"))
        composeRule.onNodeWithTag("p2p_palloc_amount_sinv-open", useUnmergedTree = true).performScrollTo().performTextReplacement("5000")
        scrollAndClickInList("p2p_payments_list", "p2p_palloc_apply_btn")
        awaitIdle(vm, server) { it.payableAllocations.any { a -> a.id == "palloc-1" } }
        scrollAndAssertVisible("p2p_payments_list", "p2p_palloc_card_palloc-1")

        val createPayReq = server.requests.firstOrNull { it.method == "POST" && it.url.endsWith("/payments") }
        assertTrue(createPayReq?.bodyJson.orEmpty().contains("\"bank_account_id\":\"bank-1\""))
        val mutatingPosts = server.requests.filter { it.method == "POST" && !it.url.endsWith("/payable-allocations/preview") }
        assertTrue(mutatingPosts.any { it.url.endsWith("/payments") })
        assertTrue(mutatingPosts.any { it.url.endsWith("/payable-allocations") })
        mutatingPosts.forEach(::assertMutatingHeaders)
    }

    // 7. Tab 5 Transfers & Tab 6 Counts/Adjustments: full lifecycle & effectiveEntityId resolution
    @Test
    fun tab5TransfersAndTab6CountsAdjustments_fullLifecycleEntityResolutionAndValidation() {
        val server = trackServer(FakeP2pServer(permissionsJson = allP2pPermissionsJson))
        val vm = trackVm(P2pInventoryCloudViewModel(server.buildClient()))
        // Pass blank accountingEntityId so screen must resolve effectiveEntityId from cloudEntityA
        setP2pContent(vm, accountingEntityId = "")
        awaitWorkspaceReady(vm, server)

        // Tab 5: Transfers
        selectTab("p2p_tab_transfers", "p2p_transfers_list")
        scrollAndClickInList("p2p_transfers_list", "p2p_toggle_new_transfer")
        // Same warehouse validation (wh-1 -> wh-1) blocks POST
        selectDropdownOption("p2p_transfers_list", "p2p_tr_to_wh_picker", "WH-1")
        composeRule.onNodeWithTag("p2p_transfers_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_tr_date_input"))
        composeRule.onNodeWithTag("p2p_tr_date_input", useUnmergedTree = true).performTextReplacement("2026-03-10")
        composeRule.onNodeWithTag("p2p_transfers_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_tr_qty_input"))
        composeRule.onNodeWithTag("p2p_tr_qty_input", useUnmergedTree = true).performTextReplacement("100")
        scrollAndClickInList("p2p_transfers_list", "p2p_tr_create_btn")
        scrollAndAssertVisible("p2p_transfers_list", "p2p_tr_form_error")
        assertEquals(0, server.requests.count { it.method == "POST" && it.url.endsWith("/transfers") })

        // Distinct warehouse WH-2 -> create, approve, dispatch, receive
        selectDropdownOption("p2p_transfers_list", "p2p_tr_to_wh_picker", "WH-2")
        scrollAndClickInList("p2p_transfers_list", "p2p_tr_create_btn")
        awaitIdle(vm, server) { it.transfers.any { tr -> tr.id == "tr-1" && tr.workflowStatus == "draft" } }
        scrollAndAssertVisible("p2p_transfers_list", "p2p_tr_approve_btn_tr-1")

        scrollAndClickInList("p2p_transfers_list", "p2p_tr_approve_btn_tr-1")
        awaitIdle(vm, server) { it.transfers.any { tr -> tr.id == "tr-1" && tr.workflowStatus == "approved" } }
        scrollAndAssertVisible("p2p_transfers_list", "p2p_tr_dispatch_btn_tr-1")

        scrollAndClickInList("p2p_transfers_list", "p2p_tr_dispatch_btn_tr-1")
        awaitIdle(vm, server) { it.transfers.any { tr -> tr.id == "tr-1" && tr.workflowStatus == "in_transit" } }
        scrollAndAssertVisible("p2p_transfers_list", "p2p_tr_receive_btn_tr-1")

        scrollAndClickInList("p2p_transfers_list", "p2p_tr_receive_btn_tr-1")
        waitForTag("p2p_tr_receive_dialog")
        composeRule.onNodeWithTag("p2p_tr_receive_qty_input", useUnmergedTree = true).performScrollTo().performTextReplacement("100")
        composeRule.onNodeWithTag("p2p_tr_receive_submit_btn", useUnmergedTree = true).performClick()
        waitUntilTagGone("p2p_tr_receive_dialog")
        awaitIdle(vm, server) { it.transfers.any { tr -> tr.id == "tr-1" && tr.workflowStatus == "received" } }
        assertTrue(server.requests.any { it.method == "POST" && it.url.endsWith("/api/v1/entities/ae-a/transfers/tr-1/receive") })

        // Tab 6: Stock Counts & Adjustments
        selectTab("p2p_tab_counts", "p2p_counts_list")
        scrollAndClickInList("p2p_counts_list", "p2p_toggle_new_count")
        composeRule.onNodeWithTag("p2p_counts_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_cnt_date_input"))
        composeRule.onNodeWithTag("p2p_cnt_date_input", useUnmergedTree = true).performScrollTo().performTextReplacement("2026-03-11")
        scrollAndClickInList("p2p_counts_list", "p2p_cnt_create_btn")
        awaitIdle(vm, server) { it.counts.any { c -> c.id == "cnt-1" && c.workflowStatus == "planned" } }
        scrollAndAssertVisible("p2p_counts_list", "p2p_cnt_record_btn_cnt-1")

        // Record count line
        scrollAndClickInList("p2p_counts_list", "p2p_cnt_record_btn_cnt-1")
        waitForTag("p2p_cnt_record_dialog")
        composeRule.onNodeWithTag("p2p_cnt_qty_input", useUnmergedTree = true).performScrollTo().performTextReplacement("95")
        composeRule.onNodeWithTag("p2p_cnt_record_submit_btn", useUnmergedTree = true).performClick()
        waitUntilTagGone("p2p_cnt_record_dialog")
        awaitIdle(vm, server) { it.counts.any { c -> c.id == "cnt-1" && c.workflowStatus == "counting" } }
        scrollAndAssertVisible("p2p_counts_list", "p2p_cnt_review_btn_cnt-1")

        // Review -> Require Recount -> Record Recount -> Review -> Approve -> Post
        scrollAndClickInList("p2p_counts_list", "p2p_cnt_review_btn_cnt-1")
        awaitIdle(vm, server) { it.counts.any { c -> c.id == "cnt-1" && c.workflowStatus == "reviewed" } }
        scrollAndAssertVisible("p2p_counts_list", "p2p_cnt_recount_btn_cnt-1")

        scrollAndClickInList("p2p_counts_list", "p2p_cnt_recount_btn_cnt-1")
        awaitIdle(vm, server) { it.counts.any { c -> c.id == "cnt-1" && c.workflowStatus == "recount_required" } }
        scrollAndAssertVisible("p2p_counts_list", "p2p_cnt_record_btn_cnt-1")

        scrollAndClickInList("p2p_counts_list", "p2p_cnt_record_btn_cnt-1")
        waitForTag("p2p_cnt_record_dialog")
        composeRule.onNodeWithTag("p2p_cnt_qty_input", useUnmergedTree = true).performScrollTo().performTextReplacement("95")
        composeRule.onNodeWithTag("p2p_cnt_record_submit_btn", useUnmergedTree = true).performClick()
        waitUntilTagGone("p2p_cnt_record_dialog")
        awaitIdle(vm, server) { it.counts.any { c -> c.id == "cnt-1" && c.workflowStatus == "counting" } }
        scrollAndAssertVisible("p2p_counts_list", "p2p_cnt_review_btn_cnt-1")

        scrollAndClickInList("p2p_counts_list", "p2p_cnt_review_btn_cnt-1")
        awaitIdle(vm, server) { it.counts.any { c -> c.id == "cnt-1" && c.workflowStatus == "reviewed" } }
        scrollAndAssertVisible("p2p_counts_list", "p2p_cnt_approve_btn_cnt-1")

        scrollAndClickInList("p2p_counts_list", "p2p_cnt_approve_btn_cnt-1")
        awaitIdle(vm, server) { it.counts.any { c -> c.id == "cnt-1" && c.workflowStatus == "approved" } }
        scrollAndAssertVisible("p2p_counts_list", "p2p_cnt_post_btn_cnt-1")

        scrollAndClickInList("p2p_counts_list", "p2p_cnt_post_btn_cnt-1")
        confirmPendingDialog()
        awaitIdle(vm, server) { it.counts.any { c -> c.id == "cnt-1" && c.status == "posted" } }

        // Direct Stock Adjustment (Append-Only)
        composeRule.onNodeWithTag("p2p_counts_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_adj_delta_input"))
        composeRule.onNodeWithTag("p2p_adj_delta_input", useUnmergedTree = true).performScrollTo().performTextReplacement("-5")
        composeRule.onNodeWithTag("p2p_counts_list", useUnmergedTree = true).performScrollToNode(hasTestTag("p2p_adj_reason_input"))
        composeRule.onNodeWithTag("p2p_adj_reason_input", useUnmergedTree = true).performScrollTo().performTextReplacement("Damaged unit")
        scrollAndClickInList("p2p_counts_list", "p2p_adj_post_btn")
        confirmPendingDialog()
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            server.requests.any { it.method == "POST" && it.url.endsWith("/api/v1/entities/ae-a/adjustments") }
        }
        awaitIdle(vm, server)

        assertTrue(server.requests.any { it.method == "POST" && it.url.endsWith("/api/v1/entities/ae-a/counts") })
        assertTrue(server.requests.any { it.method == "POST" && it.url.endsWith("/api/v1/entities/ae-a/counts/cnt-1/post") })
        assertTrue(server.requests.any { it.method == "POST" && it.url.endsWith("/api/v1/entities/ae-a/transfers/tr-1/receive") })
        server.requests.filter { it.method == "POST" }.forEach(::assertMutatingHeaders)
    }

    // 8. Cost masking, HTTP 401/403/409/422 banners, entity switch wipe + stale-response rejection, RTL/LTR, Room v8 SHA-256
    @Test
    fun rbacCostMasking_http401403409422Errors_entitySwitchWipe_rtlLtr_andRoomV8Frozen() = runBlocking {
        // Single setContent shared across Part A/B (maskedVm, LTR) and Part D (rtlVm, RTL)
        val maskedServer = trackServer(FakeP2pServer(permissionsJson = allP2pPermissionsJson, costVisible = false))
        val maskedVm = trackVm(P2pInventoryCloudViewModel(maskedServer.buildClient()))
        val rtlServer = trackServer(FakeP2pServer(permissionsJson = allP2pPermissionsJson))
        val rtlVm = trackVm(P2pInventoryCloudViewModel(rtlServer.buildClient()))

        var activeSlot by mutableStateOf(0)
        var activeVm by mutableStateOf(maskedVm)
        var activeArabic by mutableStateOf(false)
        composeRule.setContent {
            MizanTheme(isArabic = activeArabic) {
                key(activeSlot) {
                    P2pInventoryCloudScreen(
                        company = cloudCompanyA,
                        accountingEntityId = "ae-a",
                        userUid = "uid-owner-a",
                        isArabic = activeArabic,
                        viewModel = activeVm,
                        launchMode = AppLaunchMode.CLOUD,
                        activeCloudEntity = cloudEntityA
                    )
                }
            }
        }

        // Part A: Cost masking & visible valuation
        awaitWorkspaceReady(maskedVm, maskedServer)
        selectTab("p2p_tab_valuation", "p2p_valuation_list")
        scrollAndAssertVisible("p2p_valuation_list", "p2p_cost_masked_notice")

        // Part B: Structured HTTP 401 / 403 / 409 / 422 banners
        listOf(401, 403, 409, 422).forEach { status ->
            maskedServer.forcedErrorStatus.set(status)
            composeRule.onNodeWithTag("p2p_cloud_refresh_btn", useUnmergedTree = true).performClick()
            composeRule.waitUntil(timeoutMillis = 5_000) {
                ShadowLooper.idleMainLooper()
                !maskedVm.uiState.value.isLoading && maskedVm.uiState.value.errorCode == "ERR_$status"
            }
            waitForTag("p2p_cloud_error_banner")
            assertEquals("ERR_$status", maskedVm.uiState.value.errorCode)
        }
        maskedServer.forcedErrorStatus.set(null)

        // Part C: Entity switch wipes caches & ignores stale in-flight ae-a response
        val slowGateA = CompletableDeferred<Unit>().also { trackedGates += it }
        val switchServer = trackServer(FakeP2pServer(permissionsJson = allP2pPermissionsJson)).apply {
            contextGate = slowGateA
        }
        val switchVm = trackVm(P2pInventoryCloudViewModel(switchServer.buildClient()))
        val staleJob = async(Dispatchers.Default) {
            switchVm.loadWorkspace(cloudCompanyA, "ae-a", "uid-owner-a", AppLaunchMode.CLOUD, cloudEntityA)
        }.also { trackedJobs += it }

        withTimeout(5_000) {
            while (!switchServer.requests.any { it.method == "GET" && it.url.endsWith("/entities/ae-a/context") }) {
                delay(10)
            }
        }

        val compB = cloudCompanyA.copy(id = "comp-cloud-b", legalNameEn = "Entity Beta", baseCurrencyCode = "EUR", cloudWorkspaceId = "ws-b")
        val freshRes = switchVm.loadWorkspace(compB, "ae-b", "uid-owner-b", AppLaunchMode.CLOUD, cloudEntityB)
        assertTrue(freshRes.isSuccess)
        assertEquals("ae-b", switchVm.uiState.value.activeEntityId)
        assertEquals("EUR", switchVm.uiState.value.entityContext?.baseCurrency?.code)

        slowGateA.complete(Unit)
        val staleCancelled = withTimeout(5_000) {
            try {
                staleJob.await()
                false
            } catch (_: CancellationException) {
                true
            }
        }
        assertTrue("Stale ae-a workspace load must be cancelled after entity switch", staleCancelled)
        assertEquals("ae-b", switchVm.uiState.value.activeEntityId)
        assertEquals("EUR", switchVm.uiState.value.entityContext?.baseCurrency?.code)

        // Part D: RTL Arabic rendering retains stable testTags
        composeRule.runOnUiThread {
            activeVm = rtlVm
            activeArabic = true
            activeSlot = 1
        }
        waitForTag("p2p_cloud_workspace")
        awaitWorkspaceReady(rtlVm, rtlServer)
        composeRule.onNodeWithTag("p2p_tab_valuation", useUnmergedTree = true).performScrollTo().assertIsDisplayed()

        // Part E: Room v8 schema 8.json SHA-256 remains frozen
        val candidates = listOf(
            File("schemas/com.example.data.local.MizanDatabase/8.json"),
            File("app/schemas/com.example.data.local.MizanDatabase/8.json")
        )
        val schemaFile = candidates.firstOrNull { it.exists() }
        assertNotNull("Room v8 schema file 8.json not found", schemaFile)
        val sha256 = MessageDigest.getInstance("SHA-256")
            .digest(schemaFile!!.readBytes())
            .joinToString("") { "%02x".format(it) }
        assertEquals("c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d", sha256)
    }

    // 9. CloudBatchesExpiryScreen + BarcodeScannerDialog + HID IME search -> GET /items/by-barcode/..., 403 banner, zero writes
    @Test
    fun cloudBatchesExpiryScreen_barcodeScannerAndHidSearch_hitsLookupEndpointEnforcesIsolationAndSurfaces403() {
        val server = trackServer(FakeP2pServer(permissionsJson = allP2pPermissionsJson))
        val batchVm = trackBatchVm(CloudBatchesNotificationsViewModel(server.buildClient()))
        composeRule.setContent {
            MizanTheme(isArabic = false) {
                CloudBatchesExpiryScreen(
                    viewModel = batchVm,
                    userUid = "uid-owner-a",
                    accountingEntityId = "ae-a",
                    isArabic = false
                )
            }
        }
        waitForTag("cloud_batches_screen")
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            server.requests.any { it.method == "GET" && it.url.endsWith("/api/v1/entities/ae-a/batches") } &&
                !batchVm.uiState.value.isLoading
        }

        // Open BarcodeScannerDialog via Scan button -> enter manual barcode with slash & space -> confirm
        composeRule.onNodeWithText("Scan", useUnmergedTree = true).performScrollTo().performClick()
        waitForTag("barcode_manual_input")
        composeRule.onNodeWithTag("barcode_manual_input", useUnmergedTree = true).performTextReplacement("628/ABC 99")
        composeRule.onNodeWithTag("barcode_manual_submit_btn", useUnmergedTree = true).performClick()
        waitUntilTagGone("barcode_manual_input")

        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            !batchVm.uiState.value.isLoading && batchVm.uiState.value.lookupResult != null
        }
        composeRule.onNodeWithTag("cloud_barcode_lookup_card", useUnmergedTree = true).performScrollTo().assertIsDisplayed()
        assertTrue(server.requests.any { it.method == "GET" && it.url.endsWith("/api/v1/entities/ae-a/items/by-barcode/628%2FABC%2099") })

        // HID / IME search action on cloud_barcode_search_input
        composeRule.onNodeWithTag("cloud_barcode_search_input", useUnmergedTree = true).performScrollTo().performTextReplacement("777111")
        composeRule.onNodeWithTag("cloud_barcode_search_input", useUnmergedTree = true).performImeAction()
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            !batchVm.uiState.value.isLoading &&
                server.requests.any { it.method == "GET" && it.url.endsWith("/api/v1/entities/ae-a/items/by-barcode/777111") }
        }

        // 403 RBAC failure clears lookup card and displays error banner
        composeRule.onNodeWithTag("cloud_barcode_search_input", useUnmergedTree = true).performScrollTo().performTextReplacement("FORBIDDEN403")
        composeRule.onNodeWithTag("cloud_barcode_search_input", useUnmergedTree = true).performImeAction()
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            !batchVm.uiState.value.isLoading && batchVm.uiState.value.errorCode == "FORBIDDEN"
        }
        composeRule.onNodeWithTag("cloud_batches_error_banner", useUnmergedTree = true).performScrollTo().assertIsDisplayed()
        assertTrue(composeRule.onAllNodesWithTag("cloud_barcode_lookup_card", useUnmergedTree = true).fetchSemanticsNodes().isEmpty())

        // Zero inventory/batch mutating requests
        assertTrue(server.requests.isNotEmpty())
        assertTrue(server.requests.all { it.method == "GET" })
    }
}
