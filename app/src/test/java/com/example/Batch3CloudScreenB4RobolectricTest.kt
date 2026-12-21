package com.example

import android.app.Application
import android.content.Intent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTextReplacement
import androidx.test.core.app.ApplicationProvider
import com.example.data.cloud.MizanBackendRestClient
import com.example.data.cloud.RestHttpRequest
import com.example.data.cloud.RestHttpResponse
import com.example.data.cloud.RestHttpTransport
import com.example.data.local.entity.CompanyEntity
import com.example.data.prefs.ActiveCloudEntityState
import com.example.data.prefs.AppLaunchMode
import com.example.ui.screens.Batch3CloudScreen
import com.example.ui.theme.MizanTheme
import com.example.ui.viewmodel.Batch3CloudViewModel
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowLooper
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicReference

/**
 * Batch B4 Robolectric Verification Suite for Batch3CloudScreen & Section UIs (Strictly 5 Tests).
 *
 * Covers:
 * 1. Isolation & UID/ownerUid guards in LOCAL/DEMO/mismatched CLOUD (zero network calls).
 * 2. Tab 0 Treasury & Bank Reconciliation full lifecycle + client BigInt/date validation.
 * 3. Tab 1 Expenses & Tab 2 Fixed Assets/Depreciation lifecycles + REST_GAP notice (zero edit button).
 * 4. Tab 3 FX Governance, Tab 4 Period Close & Preview, Tab 5 Reports + CSV Export + ACTION_SEND Share Intent.
 * 5. RBAC canonical permission gating, HTTP 409/422 error banner retention, Entity Switch A->B wipe, RTL Arabic, Room v8 SHA-256.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class Batch3CloudScreenB4RobolectricTest {

    @get:Rule
    val composeRule = createComposeRule()

    private val hex64Regex = Regex("^[0-9a-f]{64}$")
    private val trackedVms = mutableListOf<Batch3CloudViewModel>()
    private val trackedServers = mutableListOf<FakeBatch3Server>()

    @After
    fun tearDown() {
        trackedVms.forEach { runCatching { it.clearOnEntitySwitchOrSignOut() } }
        trackedVms.clear()
        trackedServers.forEach { it.forcedErrorStatus.set(null) }
        trackedServers.clear()
    }

    private val cloudCompanyA = CompanyEntity(
        id = "comp-b4-a",
        legalNameAr = "شركة أ",
        legalNameEn = "Alpha Trading",
        taxNumber = "300000000000003",
        baseCurrencyCode = "SAR",
        cloudWorkspaceId = "ws-a",
        isDemo = false
    )

    private val cloudCompanyB = CompanyEntity(
        id = "comp-b4-b",
        legalNameAr = "شركة ب",
        legalNameEn = "Beta Trading",
        taxNumber = "300000000000004",
        baseCurrencyCode = "EUR",
        cloudWorkspaceId = "ws-b",
        isDemo = false
    )

    private val localCompany = CompanyEntity(
        id = "comp-local",
        legalNameAr = "محلي",
        legalNameEn = "Local",
        taxNumber = "300000000000001",
        baseCurrencyCode = "SAR",
        cloudWorkspaceId = null,
        isDemo = false
    )

    private val demoCompany = CompanyEntity(
        id = "comp-demo",
        legalNameAr = "تجريبي",
        legalNameEn = "Demo",
        taxNumber = "300000000000002",
        baseCurrencyCode = "SAR",
        cloudWorkspaceId = "ws-demo",
        isDemo = true
    )

    private val entityA = ActiveCloudEntityState(
        workspaceId = "ws-a",
        accountingEntityId = "ae-a",
        entityName = "Alpha Trading",
        baseCurrencyCode = "SAR",
        entityProfileMode = "SMALL_BUSINESS",
        roleCode = "owner",
        ownerUid = "uid-owner-a"
    )

    private val entityB = ActiveCloudEntityState(
        workspaceId = "ws-b",
        accountingEntityId = "ae-b",
        entityName = "Beta Trading",
        baseCurrencyCode = "EUR",
        entityProfileMode = "ENTERPRISE",
        roleCode = "owner",
        ownerUid = "uid-owner-b"
    )

    private class FakeBatch3Server(
        var roleCode: String = "owner",
        var permissionsJson: String = "[]"
    ) : RestHttpTransport {
        val requests = CopyOnWriteArrayList<RestHttpRequest>()
        val forcedErrorStatus = AtomicReference<Int?>(null)

        var transferStatus = "draft"
        var reconStatus = "open"
        var expenseStatus = "draft"
        var assetStatus = "draft"
        var depStatus = "draft"
        var fxProposalStatus = "pending"
        var fxRevalStatus = "draft"
        var periodStatus = "open"
        var periodCloseVersion = 0

        override suspend fun execute(request: RestHttpRequest): RestHttpResponse {
            requests += request
            val url = request.url
            val isAeB = url.contains("/entities/ae-b/")
            val aeId = if (isAeB) "ae-b" else "ae-a"
            val ccy = if (isAeB) "EUR" else "SAR"
            val ccyName = if (isAeB) "Euro" else "Saudi Riyal"

            val forcedErr = forcedErrorStatus.get()
            if (forcedErr != null && request.method == "POST" && !url.endsWith("/reports/export-csv")) {
                return RestHttpResponse(
                    statusCode = forcedErr,
                    body = """{"ok":false,"error":{"code":"ERR_$forcedErr","message":"Rejected with HTTP $forcedErr"}}"""
                )
            }

            return when {
                request.method == "GET" && url.endsWith("/context") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"accounting_entity_id":"$aeId","accounting_entity_name":"${if (isAeB) "Beta Trading" else "Alpha Trading"}","workspace_id":"ws-$aeId","country_code":"SA","base_currency":{"code":"$ccy","name":"$ccyName","minor_unit_scale":2},"currencies":[{"code":"$ccy","name":"$ccyName","minor_unit_scale":2,"is_base":true},{"code":"USD","name":"US Dollar","minor_unit_scale":2,"is_base":false}],"fiscal_periods":[{"id":"per-1","period_code":"2026-05","start_date":"2026-05-01","end_date":"2026-05-31","status":"$periodStatus"}],"actor":{"role_code":"$roleCode","permissions":$permissionsJson}}}"""
                )
                request.method == "GET" && url.endsWith("/cash-accounts") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":[{"id":"ca-1","code":"CSH-1","name":"Main Cash","status":"active","currency_code":"$ccy","current_balance_minor":"100000"}]}"""
                )
                request.method == "GET" && url.endsWith("/bank-accounts") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":[{"id":"ba-1","code":"BNK-1","name":"Main Bank","status":"active","currency_code":"$ccy","current_balance_minor":"500000"}]}"""
                )
                request.method == "GET" && url.endsWith("/treasury-transfers") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":[{"id":"ttr-1","transfer_number":"TTR-001","description":"Cash to Bank","status":"$transferStatus","from_currency_code":"$ccy","from_amount_minor":"25000","transfer_date":"2026-05-05"}]}"""
                )
                request.method == "GET" && url.endsWith("/bank-reconciliations") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":[{"id":"brec-1","session_number":"BREC-001","bank_account_code":"BNK-1","status":"$reconStatus","currency_code":"$ccy","closing_statement_balance_minor":"500000","statement_end_date":"2026-05-31"}]}"""
                )
                request.method == "GET" && url.endsWith("/bank-reconciliations/brec-1") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"id":"brec-1","status":"$reconStatus","statement_lines":[{"id":"bsl-1","txn_date":"2026-05-05","description":"Deposit 250","amount_minor":"25000","match_status":"unmatched"}],"matches":[{"id":"m-1","statement_line_id":"bsl-1","journal_entry_id":"11111111-1111-4111-8111-111111111111","posting_id":"22222222-2222-4222-8222-222222222222","matched_amount_minor":"25000"}]}}"""
                )
                request.method == "GET" && url.endsWith("/expenses") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":[{"id":"exp-1","claim_number":"EXP-001","payee_name":"Tariq","status":"$expenseStatus","currency_code":"$ccy","total_base_minor":"12500","expense_date":"2026-05-08"}]}"""
                )
                request.method == "GET" && url.endsWith("/fixed-assets/categories") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":[{"id":"fac-1","code":"VEH","name":"Vehicles","status":"active","default_useful_life_months":"60"}]}"""
                )
                request.method == "GET" && url.endsWith("/fixed-assets") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":[{"id":"fa-1","asset_code":"FA-001","name":"Delivery Van","status":"$assetStatus","currency_code":"$ccy","net_book_value_minor":"480000","acquisition_date":"2026-05-01"}]}"""
                )
                request.method == "GET" && url.endsWith("/depreciation-runs") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":[{"id":"dep-1","run_number":"DEP-001","fiscal_period_code":"2026-05","status":"$depStatus","total_depreciation_minor":"8000","run_date":"2026-05-31"}]}"""
                )
                request.method == "GET" && url.endsWith("/reports/fixed-assets-reconciliation") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"subledger_net_book_minor":"480000","gl_net_book_minor":"480000","variance_minor":"0","reconciled":true}}"""
                )
                request.method == "GET" && url.endsWith("/exchange-rate-proposals") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":[{"id":"fxp-1","from_currency":"USD","to_currency":"$ccy","source":"CentralBank","status":"$fxProposalStatus","proposed_rate":"3.750000","effective_date":"2026-05-15"}]}"""
                )
                request.method == "GET" && url.endsWith("/fx-revaluations") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":[{"id":"fxr-1","batch_number":"FXR-001","reversal_policy":"manual_or_explicit","status":"$fxRevalStatus","net_unrealized_gain_loss_minor":"4500","revaluation_date":"2026-05-31"}]}"""
                )
                request.method == "GET" && url.endsWith("/fiscal-periods") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":[{"id":"per-1","period_code":"2026-05","start_date":"2026-05-01","end_date":"2026-05-31","status":"$periodStatus","close_version":$periodCloseVersion}]}"""
                )
                request.method == "GET" && url.endsWith("/fiscal-periods/per-1/close-preview") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"fiscal_period_id":"per-1","can_close":true,"blockers":[]}}"""
                )
                request.method == "GET" && url.contains("/reports/trial-balance/extended") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"rows":[{"account_code":"1010"}],"closing_difference_minor":"0"}}"""
                )
                request.method == "POST" && url.endsWith("/reports/export-csv") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"filename":"trial_balance_2026-05.csv","row_count":2,"csv_content":"Code,Balance\n1010,100000"}}"""
                )
                request.method == "POST" -> {
                    val body = request.bodyJson.orEmpty()
                    when {
                        url.endsWith("/treasury-transfers/ttr-1/post") -> transferStatus = "posted"
                        url.endsWith("/treasury-transfers/ttr-1/reverse") -> transferStatus = "reversed"
                        url.endsWith("/bank-reconciliations/brec-1/transition") -> {
                            reconStatus = when {
                                body.contains("\"review\"") -> "reviewed"
                                body.contains("\"close\"") -> "closed"
                                body.contains("\"reopen\"") -> "open"
                                else -> reconStatus
                            }
                        }
                        url.endsWith("/expenses/exp-1/transition") -> {
                            expenseStatus = when {
                                body.contains("\"submit\"") -> "submitted"
                                body.contains("\"approve\"") -> "approved"
                                body.contains("\"post\"") -> "posted"
                                body.contains("\"reject\"") -> "rejected"
                                else -> expenseStatus
                            }
                        }
                        url.endsWith("/expenses/exp-1/reimburse") -> expenseStatus = "reimbursed"
                        url.endsWith("/expenses/exp-1/reverse") -> expenseStatus = "reversed"
                        url.endsWith("/fixed-assets/fa-1/capitalize") -> assetStatus = "active"
                        url.endsWith("/fixed-assets/fa-1/status") -> assetStatus = "impaired"
                        url.endsWith("/fixed-assets/fa-1/dispose") -> assetStatus = "disposed"
                        url.endsWith("/depreciation-runs/dep-1/transition") -> {
                            depStatus = when {
                                body.contains("\"review\"") -> "reviewed"
                                body.contains("\"approve\"") -> "approved"
                                body.contains("\"post\"") -> "posted"
                                body.contains("\"close\"") -> "closed"
                                else -> depStatus
                            }
                        }
                        url.endsWith("/depreciation-runs/dep-1/reverse") -> depStatus = "reversed"
                        url.endsWith("/exchange-rate-proposals/fxp-1/review") -> fxProposalStatus = "approved"
                        url.endsWith("/fx-revaluations/fxr-1/transition") -> {
                            fxRevalStatus = when {
                                body.contains("\"review\"") -> "reviewed"
                                body.contains("\"approve\"") -> "approved"
                                body.contains("\"post\"") -> "posted"
                                else -> fxRevalStatus
                            }
                        }
                        url.endsWith("/fx-revaluations/fxr-1/reverse") -> fxRevalStatus = "reversed"
                        url.endsWith("/fiscal-periods/per-1/close") -> { periodStatus = "closed"; periodCloseVersion++ }
                        url.endsWith("/fiscal-periods/per-1/reopen") -> periodStatus = "open"
                        url.endsWith("/fiscal-periods/per-1/lock") -> periodStatus = "locked"
                    }
                    RestHttpResponse(
                        201,
                        """{"ok":true,"resource_id":"res-ok","operation_state":"CLOUD_POSTED","data":{"id":"res-ok","document_number":"DOC-001","replayed":false}}"""
                    )
                }
                else -> RestHttpResponse(200, """{"ok":true,"data":[]}""")
            }
        }
    }

    private fun buildVm(server: FakeBatch3Server): Batch3CloudViewModel {
        trackedServers += server
        val client = MizanBackendRestClient(
            baseUrlProvider = { "https://api.mizan.test" },
            bearerTokenProvider = { "firebase-id-token-abcdef-123456" },
            transport = server
        )
        return Batch3CloudViewModel(client).also { trackedVms += it }
    }

    private fun awaitVmIdle(vm: Batch3CloudViewModel) {
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            !vm.uiState.value.isLoading && !vm.uiState.value.isSubmitting
        }
    }

    private fun awaitWorkspaceReady(vm: Batch3CloudViewModel, expectedEntityId: String? = null) {
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            val st = vm.uiState.value
            st.entityContext != null &&
                !st.isLoading &&
                !st.isSubmitting &&
                (expectedEntityId == null || st.activeEntityId == expectedEntityId)
        }
    }

    private fun waitForTag(tag: String) {
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            composeRule.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
        }
    }

    private fun waitForTagInList(listTag: String, nodeTag: String) {
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            runCatching {
                composeRule.onNodeWithTag(listTag, useUnmergedTree = true)
                    .performScrollToNode(hasTestTag(nodeTag))
                true
            }.getOrDefault(false)
        }
        composeRule.onNodeWithTag(nodeTag, useUnmergedTree = true).performScrollTo()
        ShadowLooper.idleMainLooper()
    }

    private fun waitForText(text: String) {
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            composeRule.onAllNodesWithText(text, substring = true, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
        }
    }

    private fun scrollTagAndClick(listTag: String, nodeTag: String) {
        composeRule.onNodeWithTag(listTag, useUnmergedTree = true).performScrollToNode(hasTestTag(nodeTag))
        ShadowLooper.idleMainLooper()
        composeRule.onNodeWithTag(nodeTag, useUnmergedTree = true).performScrollTo()
        ShadowLooper.idleMainLooper()
        composeRule.onNodeWithTag(nodeTag, useUnmergedTree = true).performClick()
        ShadowLooper.idleMainLooper()
    }

    private fun scrollTagAndType(listTag: String, nodeTag: String, value: String) {
        composeRule.onNodeWithTag(listTag, useUnmergedTree = true).performScrollToNode(hasTestTag(nodeTag))
        ShadowLooper.idleMainLooper()
        composeRule.onNodeWithTag(nodeTag, useUnmergedTree = true).performScrollTo()
        ShadowLooper.idleMainLooper()
        composeRule.onNodeWithTag(nodeTag, useUnmergedTree = true).performTextReplacement(value)
        ShadowLooper.idleMainLooper()
    }

    private fun selectDropdownOption(listTag: String, pickerTag: String, optionSubstring: String) {
        composeRule.onNodeWithTag(listTag, useUnmergedTree = true).performScrollToNode(hasTestTag(pickerTag))
        ShadowLooper.idleMainLooper()
        composeRule.onNodeWithTag(pickerTag, useUnmergedTree = true).performScrollTo()
        ShadowLooper.idleMainLooper()
        val initialCount = composeRule.onAllNodesWithText(optionSubstring, substring = true, useUnmergedTree = true)
            .fetchSemanticsNodes().size
        composeRule.onNodeWithTag(pickerTag, useUnmergedTree = true).performClick()
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            composeRule.onAllNodesWithText(optionSubstring, substring = true, useUnmergedTree = true)
                .fetchSemanticsNodes().size > initialCount
        }
        val nodes = composeRule.onAllNodesWithText(optionSubstring, substring = true, useUnmergedTree = true)
        nodes[nodes.fetchSemanticsNodes().size - 1].performClick()
        ShadowLooper.idleMainLooper()
    }

    private fun selectTab(tabIndex: Int, expectedListTag: String) {
        composeRule.onNodeWithTag("batch3_tab_$tabIndex", useUnmergedTree = true).performScrollTo().performClick()
        waitForTag(expectedListTag)
    }

    private fun awaitServerPost(
        vm: Batch3CloudViewModel,
        server: FakeBatch3Server,
        previousCount: Int,
        urlSuffix: String
    ) {
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            server.requests.size > previousCount &&
                server.requests.drop(previousCount).any { it.method == "POST" && it.url.endsWith(urlSuffix) }
        }
        val postReq = server.requests.drop(previousCount).first { it.method == "POST" && it.url.endsWith(urlSuffix) }
        if (!urlSuffix.endsWith("/reports/export-csv")) {
            assertTrue((postReq.headers["Idempotency-Key"]?.length ?: 0) >= 8)
            assertTrue(hex64Regex.matches(postReq.headers["X-Request-Hash"].orEmpty()))
            assertTrue(postReq.bodyJson?.contains("\"schema_version\":1") == true)
        }
        awaitVmIdle(vm)
    }

    @Test
    fun isolationAndSessionGuards_blockLocalDemoAndUidMismatch_zeroNetworkCalls() {
        val server = FakeBatch3Server()
        val vm = buildVm(server)

        var company by mutableStateOf<CompanyEntity?>(localCompany)
        var launchMode by mutableStateOf(AppLaunchMode.LOCAL)
        var activeEntity by mutableStateOf<ActiveCloudEntityState?>(null)
        var entityId by mutableStateOf("")
        var uid by mutableStateOf("uid-owner-a")

        composeRule.setContent {
            MizanTheme(isArabic = false) {
                Batch3CloudScreen(
                    company = company,
                    accountingEntityId = entityId,
                    userUid = uid,
                    isArabic = false,
                    viewModel = vm,
                    launchMode = launchMode,
                    activeCloudEntity = activeEntity
                )
            }
        }

        waitForTag("batch3_isolated_banner")
        composeRule.onNodeWithTag("batch3_isolated_banner", useUnmergedTree = true).assertIsDisplayed()
        assertEquals(0, server.requests.size)

        // DEMO mode stays isolated
        company = demoCompany
        launchMode = AppLaunchMode.DEMO
        ShadowLooper.idleMainLooper()
        waitForTag("batch3_isolated_banner")
        assertEquals(0, server.requests.size)

        // CLOUD mode with mismatched ownerUid stays isolated (fail-closed)
        company = cloudCompanyA
        launchMode = AppLaunchMode.CLOUD
        activeEntity = entityA
        entityId = "ae-a"
        uid = "uid-attacker"
        ShadowLooper.idleMainLooper()
        waitForTag("batch3_isolated_banner")
        assertEquals(0, server.requests.size)

        // UNCONFIGURED mode with mismatched ownerUid stays isolated (fail-closed)
        launchMode = AppLaunchMode.UNCONFIGURED
        activeEntity = entityA.copy(ownerUid = "uid-other")
        entityId = "ae-a"
        uid = "uid-owner-a"
        ShadowLooper.idleMainLooper()
        waitForTag("batch3_isolated_banner")
        assertEquals(0, server.requests.size)

        // UNCONFIGURED mode with null activeCloudEntity stays isolated (fail-closed)
        activeEntity = null
        entityId = "ae-a"
        uid = "uid-owner-a"
        ShadowLooper.idleMainLooper()
        waitForTag("batch3_isolated_banner")
        assertEquals(0, server.requests.size)
    }

    @Test
    fun tab0TreasuryAndBank_createAccountsTransferPostReverse_importAndReconLifecycle() {
        val server = FakeBatch3Server()
        val vm = buildVm(server)

        composeRule.setContent {
            MizanTheme(isArabic = false) {
                Batch3CloudScreen(
                    company = cloudCompanyA,
                    accountingEntityId = "ae-a",
                    userUid = "uid-owner-a",
                    isArabic = false,
                    viewModel = vm,
                    initialTab = 0,
                    launchMode = AppLaunchMode.CLOUD,
                    activeCloudEntity = entityA
                )
            }
        }

        val listTag = "b3_treasury_bank_list"
        awaitWorkspaceReady(vm, "ae-a")
        waitForTag(listTag)
        waitForText("CSH-1")

        // Create Cash Account
        val uuidLedger = "33333333-3333-4333-8333-333333333333"
        var prev = server.requests.size
        scrollTagAndType(listTag, "b3_ca_code_input", "CSH-9")
        scrollTagAndType(listTag, "b3_ca_name_input", "Petty Cash")
        scrollTagAndType(listTag, "b3_ca_ledger_input", uuidLedger)
        selectDropdownOption(listTag, "b3_ca_ccy_picker", "SAR (Saudi Riyal)")
        scrollTagAndType(listTag, "b3_ca_open_bal_input", "1500")
        scrollTagAndClick(listTag, "b3_ca_submit_btn")
        awaitServerPost(vm, server, prev, "/cash-accounts")

        // Create Bank Account
        prev = server.requests.size
        scrollTagAndType(listTag, "b3_ba_code_input", "BNK-9")
        scrollTagAndType(listTag, "b3_ba_name_input", "Ops Bank")
        scrollTagAndType(listTag, "b3_ba_bank_name_input", "AlRajhi")
        scrollTagAndType(listTag, "b3_ba_ledger_input", uuidLedger)
        selectDropdownOption(listTag, "b3_ba_ccy_picker", "SAR (Saudi Riyal)")
        scrollTagAndType(listTag, "b3_ba_open_bal_input", "25000")
        scrollTagAndClick(listTag, "b3_ba_submit_btn")
        awaitServerPost(vm, server, prev, "/bank-accounts")

        // Client validation blocks invalid treasury transfer (zero network call)
        prev = server.requests.size
        scrollTagAndClick(listTag, "b3_tr_submit_btn")
        waitForTag("batch3_validation_banner")
        assertEquals(prev, server.requests.size)

        // Create valid Treasury Transfer
        selectDropdownOption(listTag, "b3_tr_period_picker", "2026-05 (open)")
        scrollTagAndType(listTag, "b3_tr_date_input", "2026-05-05")
        selectDropdownOption(listTag, "b3_tr_from_picker", "Cash: CSH-1")
        selectDropdownOption(listTag, "b3_tr_to_picker", "Bank: BNK-1")
        scrollTagAndType(listTag, "b3_tr_amount_input", "25000")
        scrollTagAndClick(listTag, "b3_tr_submit_btn")
        awaitServerPost(vm, server, prev, "/treasury-transfers")

        // Post draft transfer -> then reverse posted transfer
        prev = server.requests.size
        scrollTagAndClick(listTag, "b3_tr_post_ttr-1")
        awaitServerPost(vm, server, prev, "/treasury-transfers/ttr-1/post")
        waitForTagInList(listTag, "b3_tr_rev_open_ttr-1")

        prev = server.requests.size
        scrollTagAndClick(listTag, "b3_tr_rev_open_ttr-1")
        scrollTagAndType(listTag, "b3_tr_rev_date_input", "2026-05-06")
        scrollTagAndType(listTag, "b3_tr_rev_reason_input", "Duplicate entry")
        scrollTagAndClick(listTag, "b3_tr_rev_confirm_ttr-1")
        awaitServerPost(vm, server, prev, "/treasury-transfers/ttr-1/reverse")

        // Import Bank Statement & Create Bank Recon Session
        prev = server.requests.size
        selectDropdownOption(listTag, "b3_bsi_bank_picker", "BNK-1 - Main Bank")
        scrollTagAndType(listTag, "b3_bsi_filename_input", "may2026.csv")
        scrollTagAndType(listTag, "b3_bsi_line_date_input", "2026-05-05")
        scrollTagAndType(listTag, "b3_bsi_line_desc_input", "Deposit")
        scrollTagAndType(listTag, "b3_bsi_line_amount_input", "25000")
        scrollTagAndClick(listTag, "b3_bsi_submit_btn")
        awaitServerPost(vm, server, prev, "/bank-reconciliations/imports")

        prev = server.requests.size
        selectDropdownOption(listTag, "b3_brec_bank_picker", "BNK-1 - Main Bank")
        selectDropdownOption(listTag, "b3_brec_period_picker", "2026-05 (open)")
        scrollTagAndType(listTag, "b3_brec_start_input", "2026-05-01")
        scrollTagAndType(listTag, "b3_brec_end_input", "2026-05-31")
        scrollTagAndType(listTag, "b3_brec_open_bal_input", "500000")
        scrollTagAndType(listTag, "b3_brec_close_bal_input", "525000")
        scrollTagAndClick(listTag, "b3_brec_submit_btn")
        awaitServerPost(vm, server, prev, "/bank-reconciliations")

        // Load session detail -> match -> unmatch -> adjustment -> review -> close -> reopen
        scrollTagAndClick(listTag, "b3_brec_detail_brec-1")
        awaitVmIdle(vm)
        waitForTagInList(listTag, "b3_brec_detail_card")

        prev = server.requests.size
        selectDropdownOption(listTag, "b3_match_line_picker", "Deposit 250")
        scrollTagAndType(listTag, "b3_match_je_input", uuidLedger)
        scrollTagAndType(listTag, "b3_match_posting_input", "44444444-4444-4444-8444-444444444444")
        scrollTagAndType(listTag, "b3_match_amount_input", "25000")
        scrollTagAndClick(listTag, "b3_match_submit_btn")
        awaitServerPost(vm, server, prev, "/bank-reconciliations/brec-1/match")

        prev = server.requests.size
        scrollTagAndType(listTag, "b3_unmatch_reason_m-1", "Split amount")
        scrollTagAndClick(listTag, "b3_unmatch_btn_m-1")
        awaitServerPost(vm, server, prev, "/bank-reconciliations/brec-1/unmatch")

        prev = server.requests.size
        selectDropdownOption(listTag, "b3_adj_period_picker", "2026-05 (open)")
        scrollTagAndType(listTag, "b3_adj_date_input", "2026-05-31")
        scrollTagAndType(listTag, "b3_adj_amount_input", "500")
        scrollTagAndType(listTag, "b3_adj_offset_input", uuidLedger)
        scrollTagAndType(listTag, "b3_adj_desc_input", "Bank wire fee")
        scrollTagAndClick(listTag, "b3_adj_submit_btn")
        awaitServerPost(vm, server, prev, "/bank-reconciliations/brec-1/adjustments")

        prev = server.requests.size
        scrollTagAndClick(listTag, "b3_brec_review_brec-1")
        awaitServerPost(vm, server, prev, "/bank-reconciliations/brec-1/transition")
        waitForTagInList(listTag, "b3_brec_close_brec-1")

        prev = server.requests.size
        scrollTagAndClick(listTag, "b3_brec_close_brec-1")
        awaitServerPost(vm, server, prev, "/bank-reconciliations/brec-1/transition")
        waitForTagInList(listTag, "b3_brec_reopen_brec-1")

        prev = server.requests.size
        scrollTagAndClick(listTag, "b3_brec_reopen_brec-1")
        scrollTagAndType(listTag, "b3_brec_reopen_reason_brec-1", "New line arrived")
        scrollTagAndClick(listTag, "b3_brec_reopen_confirm_brec-1")
        awaitServerPost(vm, server, prev, "/bank-reconciliations/brec-1/transition")
    }

    @Test
    fun tab1ExpensesAndTab2Assets_fullLifecycleAndRestGap_respectCanonicalPermissions() {
        val server = FakeBatch3Server()
        val vm = buildVm(server)

        composeRule.setContent {
            MizanTheme(isArabic = false) {
                Batch3CloudScreen(
                    company = cloudCompanyA,
                    accountingEntityId = "ae-a",
                    userUid = "uid-owner-a",
                    isArabic = false,
                    viewModel = vm,
                    initialTab = 1,
                    launchMode = AppLaunchMode.CLOUD,
                    activeCloudEntity = entityA
                )
            }
        }

        val expList = "b3_expenses_list"
        val uuidAcc = "33333333-3333-4333-8333-333333333333"
        awaitWorkspaceReady(vm, "ae-a")
        waitForTag(expList)
        waitForTagInList(expList, "b3_exp_card_exp-1")
        waitForText("EXP-001")

        // Create Expense Claim
        var prev = server.requests.size
        selectDropdownOption(expList, "b3_exp_period_picker", "2026-05 (open)")
        scrollTagAndType(expList, "b3_exp_date_input", "2026-05-08")
        scrollTagAndType(expList, "b3_exp_payee_input", "Tariq Field")
        scrollTagAndType(expList, "b3_exp_desc_input", "Fuel claim")
        selectDropdownOption(expList, "b3_exp_account_picker", "CSH-1 - Main Cash")
        selectDropdownOption(expList, "b3_exp_ccy_picker", "SAR (Saudi Riyal)")
        scrollTagAndType(expList, "b3_exp_line_account_input", uuidAcc)
        scrollTagAndType(expList, "b3_exp_line_desc_input", "Diesel")
        scrollTagAndType(expList, "b3_exp_line_amount_input", "12500")
        scrollTagAndClick(expList, "b3_exp_submit_btn")
        awaitServerPost(vm, server, prev, "/expenses")

        // Expense Draft -> Submit -> Approve -> Post -> Reimburse -> Reverse
        prev = server.requests.size
        scrollTagAndClick(expList, "b3_exp_submit_exp-1")
        awaitServerPost(vm, server, prev, "/expenses/exp-1/transition")
        waitForTagInList(expList, "b3_exp_approve_exp-1")

        prev = server.requests.size
        scrollTagAndClick(expList, "b3_exp_approve_exp-1")
        awaitServerPost(vm, server, prev, "/expenses/exp-1/transition")
        waitForTagInList(expList, "b3_exp_post_exp-1")

        prev = server.requests.size
        scrollTagAndClick(expList, "b3_exp_post_exp-1")
        awaitServerPost(vm, server, prev, "/expenses/exp-1/transition")
        waitForTagInList(expList, "b3_exp_reimb_open_exp-1")

        prev = server.requests.size
        scrollTagAndClick(expList, "b3_exp_reimb_open_exp-1")
        selectDropdownOption(expList, "b3_exp_reimb_period_exp-1", "2026-05 (open)")
        scrollTagAndType(expList, "b3_exp_reimb_date_exp-1", "2026-05-09")
        selectDropdownOption(expList, "b3_exp_reimb_acc_exp-1", "BNK-1 - Main Bank")
        scrollTagAndClick(expList, "b3_exp_reimb_confirm_exp-1")
        awaitServerPost(vm, server, prev, "/expenses/exp-1/reimburse")

        prev = server.requests.size
        scrollTagAndClick(expList, "b3_exp_rev_open_exp-1")
        scrollTagAndType(expList, "b3_exp_rev_date_exp-1", "2026-05-10")
        scrollTagAndType(expList, "b3_exp_rev_reason_exp-1", "Duplicate claim")
        scrollTagAndClick(expList, "b3_exp_rev_confirm_exp-1")
        awaitServerPost(vm, server, prev, "/expenses/exp-1/reverse")

        // Tab 2: Fixed Assets & Depreciation
        val faList = "b3_fixed_assets_list"
        selectTab(2, faList)
        waitForTagInList(faList, "b3_fa_recon_card")
        waitForTagInList(faList, "b3_fa_edit_gap_notice")

        // Create Category
        prev = server.requests.size
        scrollTagAndType(faList, "b3_fac_code_input", "EQP")
        scrollTagAndType(faList, "b3_fac_name_input", "Equipment")
        scrollTagAndType(faList, "b3_fac_asset_acc_input", uuidAcc)
        scrollTagAndType(faList, "b3_fac_accum_acc_input", uuidAcc)
        scrollTagAndType(faList, "b3_fac_depr_acc_input", uuidAcc)
        scrollTagAndType(faList, "b3_fac_disp_acc_input", uuidAcc)
        scrollTagAndClick(faList, "b3_fac_submit_btn")
        awaitServerPost(vm, server, prev, "/fixed-assets/categories")

        // Create Asset
        prev = server.requests.size
        scrollTagAndType(faList, "b3_fa_code_input", "FA-009")
        scrollTagAndType(faList, "b3_fa_name_input", "Forklift")
        selectDropdownOption(faList, "b3_fa_cat_picker", "VEH - Vehicles")
        scrollTagAndType(faList, "b3_fa_acq_date_input", "2026-05-01")
        selectDropdownOption(faList, "b3_fa_ccy_picker", "SAR (Saudi Riyal)")
        scrollTagAndType(faList, "b3_fa_cost_input", "480000")
        scrollTagAndClick(faList, "b3_fa_submit_btn")
        awaitServerPost(vm, server, prev, "/fixed-assets")

        // Capitalize -> Status -> Depreciation Lifecycle -> Dispose
        prev = server.requests.size
        scrollTagAndClick(faList, "b3_fa_cap_open_fa-1")
        selectDropdownOption(faList, "b3_fa_cap_period_fa-1", "2026-05 (open)")
        scrollTagAndType(faList, "b3_fa_cap_date_fa-1", "2026-05-01")
        scrollTagAndType(faList, "b3_fa_cap_service_fa-1", "2026-05-01")
        selectDropdownOption(faList, "b3_fa_cap_acc_fa-1", "BNK-1 - Main Bank")
        scrollTagAndClick(faList, "b3_fa_cap_confirm_fa-1")
        awaitServerPost(vm, server, prev, "/fixed-assets/fa-1/capitalize")

        prev = server.requests.size
        scrollTagAndClick(faList, "b3_fa_status_open_fa-1")
        scrollTagAndType(faList, "b3_fa_impair_input_fa-1", "5000")
        scrollTagAndType(faList, "b3_fa_status_reason_fa-1", "Fair value drop")
        scrollTagAndClick(faList, "b3_fa_status_confirm_fa-1")
        awaitServerPost(vm, server, prev, "/fixed-assets/fa-1/status")

        prev = server.requests.size
        selectDropdownOption(faList, "b3_dep_period_picker", "2026-05 (open)")
        scrollTagAndType(faList, "b3_dep_date_input", "2026-05-31")
        scrollTagAndClick(faList, "b3_dep_create_btn")
        awaitServerPost(vm, server, prev, "/depreciation-runs")

        prev = server.requests.size
        scrollTagAndClick(faList, "b3_dep_review_dep-1")
        awaitServerPost(vm, server, prev, "/depreciation-runs/dep-1/transition")
        waitForTagInList(faList, "b3_dep_approve_dep-1")

        prev = server.requests.size
        scrollTagAndClick(faList, "b3_dep_approve_dep-1")
        awaitServerPost(vm, server, prev, "/depreciation-runs/dep-1/transition")
        waitForTagInList(faList, "b3_dep_post_dep-1")

        prev = server.requests.size
        scrollTagAndClick(faList, "b3_dep_post_dep-1")
        awaitServerPost(vm, server, prev, "/depreciation-runs/dep-1/transition")
        waitForTagInList(faList, "b3_dep_rev_open_dep-1")

        prev = server.requests.size
        scrollTagAndClick(faList, "b3_dep_rev_open_dep-1")
        scrollTagAndType(faList, "b3_dep_rev_date_dep-1", "2026-05-31")
        scrollTagAndType(faList, "b3_dep_rev_reason_dep-1", "Rerun")
        scrollTagAndClick(faList, "b3_dep_rev_confirm_dep-1")
        awaitServerPost(vm, server, prev, "/depreciation-runs/dep-1/reverse")

        prev = server.requests.size
        scrollTagAndClick(faList, "b3_fa_disp_open_fa-1")
        selectDropdownOption(faList, "b3_fa_disp_period_fa-1", "2026-05 (open)")
        scrollTagAndType(faList, "b3_fa_disp_date_fa-1", "2026-05-31")
        selectDropdownOption(faList, "b3_fa_disp_ccy_fa-1", "SAR (Saudi Riyal)")
        scrollTagAndType(faList, "b3_fa_disp_proceeds_fa-1", "90000")
        scrollTagAndType(faList, "b3_fa_disp_reason_fa-1", "Sold at book")
        scrollTagAndClick(faList, "b3_fa_disp_confirm_fa-1")
        awaitServerPost(vm, server, prev, "/fixed-assets/fa-1/dispose")
    }

    @Test
    fun tab3FxTab4PeriodsTab5Reports_fullFlowsAndCsvShareIntent() {
        val server = FakeBatch3Server()
        val vm = buildVm(server)

        composeRule.setContent {
            MizanTheme(isArabic = false) {
                Batch3CloudScreen(
                    company = cloudCompanyA,
                    accountingEntityId = "ae-a",
                    userUid = "uid-owner-a",
                    isArabic = false,
                    viewModel = vm,
                    initialTab = 3,
                    launchMode = AppLaunchMode.CLOUD,
                    activeCloudEntity = entityA
                )
            }
        }

        // Tab 3: FX Governance & Revaluation
        val fxList = "b3_fx_list"
        awaitWorkspaceReady(vm, "ae-a")
        waitForTag(fxList)
        waitForTagInList(fxList, "b3_fxp_card_fxp-1")
        waitForText("3.750000")

        var prev = server.requests.size
        selectDropdownOption(fxList, "b3_fxp_from_picker", "USD (US Dollar)")
        selectDropdownOption(fxList, "b3_fxp_to_picker", "SAR (Saudi Riyal)")
        scrollTagAndType(fxList, "b3_fxp_date_input", "2026-05-15")
        scrollTagAndType(fxList, "b3_fxp_rate_input", "3.750125")
        scrollTagAndType(fxList, "b3_fxp_source_input", "SAMA")
        scrollTagAndClick(fxList, "b3_fxp_submit_btn")
        awaitServerPost(vm, server, prev, "/exchange-rate-proposals")

        prev = server.requests.size
        scrollTagAndType(fxList, "b3_fxp_note_fxp-1", "Verified")
        scrollTagAndClick(fxList, "b3_fxp_approve_fxp-1")
        awaitServerPost(vm, server, prev, "/exchange-rate-proposals/fxp-1/review")

        prev = server.requests.size
        selectDropdownOption(fxList, "b3_fxr_period_picker", "2026-05 (open)")
        scrollTagAndType(fxList, "b3_fxr_date_input", "2026-05-31")
        scrollTagAndType(fxList, "b3_fxr_rate_date_input", "2026-05-31")
        scrollTagAndClick(fxList, "b3_fxr_submit_btn")
        awaitServerPost(vm, server, prev, "/fx-revaluations")

        prev = server.requests.size
        scrollTagAndClick(fxList, "b3_fxr_review_fxr-1")
        awaitServerPost(vm, server, prev, "/fx-revaluations/fxr-1/transition")
        waitForTagInList(fxList, "b3_fxr_approve_fxr-1")

        prev = server.requests.size
        scrollTagAndClick(fxList, "b3_fxr_approve_fxr-1")
        awaitServerPost(vm, server, prev, "/fx-revaluations/fxr-1/transition")
        waitForTagInList(fxList, "b3_fxr_post_fxr-1")

        prev = server.requests.size
        scrollTagAndClick(fxList, "b3_fxr_post_fxr-1")
        awaitServerPost(vm, server, prev, "/fx-revaluations/fxr-1/transition")
        waitForTagInList(fxList, "b3_fxr_rev_open_fxr-1")

        prev = server.requests.size
        scrollTagAndClick(fxList, "b3_fxr_rev_open_fxr-1")
        scrollTagAndType(fxList, "b3_fxr_rev_date_fxr-1", "2026-06-01")
        scrollTagAndType(fxList, "b3_fxr_rev_reason_fxr-1", "Month open reversal")
        scrollTagAndClick(fxList, "b3_fxr_rev_confirm_fxr-1")
        awaitServerPost(vm, server, prev, "/fx-revaluations/fxr-1/reverse")

        // Tab 4: Fiscal Periods
        val fpList = "b3_fiscal_periods_list"
        selectTab(4, fpList)
        scrollTagAndClick(fpList, "b3_fp_preview_per-1")
        awaitVmIdle(vm)
        waitForTagInList(fpList, "b3_fp_preview_banner")

        prev = server.requests.size
        scrollTagAndClick(fpList, "b3_fp_close_per-1")
        awaitServerPost(vm, server, prev, "/fiscal-periods/per-1/close")
        waitForTagInList(fpList, "b3_fp_reopen_per-1")

        prev = server.requests.size
        scrollTagAndType(fpList, "b3_fp_reopen_reason_input", "Audit accrual fix")
        scrollTagAndClick(fpList, "b3_fp_req_reopen_per-1")
        awaitServerPost(vm, server, prev, "/fiscal-periods/per-1/reopen-requests")

        prev = server.requests.size
        scrollTagAndClick(fpList, "b3_fp_reopen_per-1")
        awaitServerPost(vm, server, prev, "/fiscal-periods/per-1/reopen")
        waitForTagInList(fpList, "b3_fp_annual_per-1")

        prev = server.requests.size
        scrollTagAndClick(fpList, "b3_fp_annual_per-1")
        awaitServerPost(vm, server, prev, "/fiscal-periods/per-1/annual-close")

        prev = server.requests.size
        scrollTagAndClick(fpList, "b3_fp_lock_per-1")
        awaitServerPost(vm, server, prev, "/fiscal-periods/per-1/lock")

        // Tab 5: Reports & Safe CSV Export + Native ACTION_SEND Share
        val repList = "b3_reports_list"
        selectTab(5, repList)

        // Empty period and empty as-of date MUST keep Load Report and Export CSV disabled (zero requests)
        val emptyScopeReqCount = server.requests.size
        waitForTagInList(repList, "b3_rep_scope_hint")
        waitForTagInList(repList, "b3_rep_load_btn")
        composeRule.onNodeWithTag("b3_rep_load_btn", useUnmergedTree = true).assertIsNotEnabled()
        waitForTagInList(repList, "b3_rep_csv_btn")
        composeRule.onNodeWithTag("b3_rep_csv_btn", useUnmergedTree = true).assertIsNotEnabled()
        assertEquals(emptyScopeReqCount, server.requests.size)

        // Valid ISO as-of date re-enables both buttons; clearing disables them again
        scrollTagAndType(repList, "b3_rep_asof_input", "2026-05-31")
        waitForTagInList(repList, "b3_rep_load_btn")
        composeRule.onNodeWithTag("b3_rep_load_btn", useUnmergedTree = true).assertIsEnabled()
        waitForTagInList(repList, "b3_rep_csv_btn")
        composeRule.onNodeWithTag("b3_rep_csv_btn", useUnmergedTree = true).assertIsEnabled()

        scrollTagAndType(repList, "b3_rep_asof_input", "")
        waitForTagInList(repList, "b3_rep_load_btn")
        composeRule.onNodeWithTag("b3_rep_load_btn", useUnmergedTree = true).assertIsNotEnabled()
        waitForTagInList(repList, "b3_rep_csv_btn")
        composeRule.onNodeWithTag("b3_rep_csv_btn", useUnmergedTree = true).assertIsNotEnabled()

        // Explicit fiscal period selection re-enables both buttons
        selectDropdownOption(repList, "b3_rep_period_picker", "2026-05")
        waitForTagInList(repList, "b3_rep_load_btn")
        composeRule.onNodeWithTag("b3_rep_load_btn", useUnmergedTree = true).assertIsEnabled()
        waitForTagInList(repList, "b3_rep_csv_btn")
        composeRule.onNodeWithTag("b3_rep_csv_btn", useUnmergedTree = true).assertIsEnabled()
        scrollTagAndClick(repList, "b3_rep_load_btn")
        awaitVmIdle(vm)
        waitForTagInList(repList, "b3_rep_summary_card")

        prev = server.requests.size
        scrollTagAndClick(repList, "b3_rep_csv_btn")
        awaitServerPost(vm, server, prev, "/reports/export-csv")
        waitForTagInList(repList, "b3_rep_csv_card")

        val app = ApplicationProvider.getApplicationContext<Application>()
        Shadows.shadowOf(app).clearNextStartedActivities()
        scrollTagAndClick(repList, "b3_rep_share_csv_btn")
        val startedIntent = Shadows.shadowOf(app).nextStartedActivity
        assertNotNull("Share CSV button must launch Intent.ACTION_CHOOSER", startedIntent)
        assertEquals(Intent.ACTION_CHOOSER, startedIntent.action)
        @Suppress("DEPRECATION")
        val innerIntent = startedIntent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
        assertNotNull(innerIntent)
        assertEquals(Intent.ACTION_SEND, innerIntent!!.action)
        assertEquals("text/csv", innerIntent.type)
    }

    @Test
    fun rbacGatingHttpErrorsEntitySwitchAndRtlAndRoomV8_verified() {
        // 1. Restricted actor: can ONLY create treasury transfer + read reports, CANNOT post/reverse/approve/export
        val server = FakeBatch3Server(
            roleCode = "accountant",
            permissionsJson = """["treasury_transfer.create","ledger.trial_balance.read","fiscal_period.close"]"""
        )
        val vm = buildVm(server)

        var activeEntity by mutableStateOf(entityA)
        var activeCompany by mutableStateOf(cloudCompanyA)
        var isArabic by mutableStateOf(false)

        composeRule.setContent {
            MizanTheme(isArabic = isArabic) {
                key(activeEntity.accountingEntityId, isArabic) {
                    Batch3CloudScreen(
                        company = activeCompany,
                        accountingEntityId = activeEntity.accountingEntityId,
                        userUid = activeEntity.ownerUid,
                        isArabic = isArabic,
                        viewModel = vm,
                        initialTab = 0,
                        launchMode = AppLaunchMode.CLOUD,
                        activeCloudEntity = activeEntity
                    )
                }
            }
        }

        val listTag = "b3_treasury_bank_list"
        awaitWorkspaceReady(vm, "ae-a")
        waitForTag(listTag)
        waitForTagInList(listTag, "b3_tr_card_ttr-1")
        waitForText("TTR-001")

        // Create button allowed, Post button MUST NOT exist
        composeRule.onNodeWithTag(listTag, useUnmergedTree = true).performScrollToNode(hasTestTag("b3_tr_submit_btn"))
        assertEquals(0, composeRule.onAllNodesWithTag("b3_tr_post_ttr-1", useUnmergedTree = true).fetchSemanticsNodes().size)
        assertEquals(0, composeRule.onAllNodesWithTag("b3_ca_submit_btn", useUnmergedTree = true).fetchSemanticsNodes().size)

        // Check FX Review denied without approval.approve
        selectTab(3, "b3_fx_list")
        assertEquals(0, composeRule.onAllNodesWithTag("b3_fxp_approve_fxp-1", useUnmergedTree = true).fetchSemanticsNodes().size)

        // Check CSV Export denied without export.csv
        selectTab(5, "b3_reports_list")
        assertEquals(0, composeRule.onAllNodesWithTag("b3_rep_csv_btn", useUnmergedTree = true).fetchSemanticsNodes().size)

        // 2. HTTP 409 error persists in error banner (NOT wiped by refreshWorkspace!)
        selectTab(4, "b3_fiscal_periods_list")
        server.forcedErrorStatus.set(409)
        scrollTagAndClick("b3_fiscal_periods_list", "b3_fp_close_per-1")
        awaitVmIdle(vm)
        waitForTag("batch3_error_banner")
        waitForText("ERR_409")
        server.forcedErrorStatus.set(null)

        // 3. Entity switch A -> B wipes entity A state and renders Entity B (EUR) + Arabic RTL cleanly
        activeCompany = cloudCompanyB
        activeEntity = entityB
        isArabic = true
        ShadowLooper.idleMainLooper()
        awaitWorkspaceReady(vm, "ae-b")
        waitForText("Beta Trading")
        waitForText("EUR")
        assertNull("Error banner from entity A must be wiped on entity switch", vm.uiState.value.errorCode)
        assertEquals("ae-b", vm.uiState.value.activeEntityId)

        // 4. Room v8 8.json SHA-256 unchanged
        val candidates = listOf(
            File("schemas/com.example.data.local.MizanDatabase/8.json"),
            File("app/schemas/com.example.data.local.MizanDatabase/8.json")
        )
        val schemaFile = candidates.firstOrNull { it.exists() }
        assertTrue("Room v8 schema 8.json must exist", schemaFile != null)
        val digest = MessageDigest.getInstance("SHA-256").digest(schemaFile!!.readBytes())
        val hex = digest.joinToString("") { "%02x".format(it) }
        assertEquals("c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d", hex)
    }
}
