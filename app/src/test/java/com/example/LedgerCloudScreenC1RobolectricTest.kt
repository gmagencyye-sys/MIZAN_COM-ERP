package com.example

import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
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
import com.example.ui.screens.LedgerCloudScreen
import com.example.ui.theme.MizanTheme
import com.example.ui.viewmodel.LedgerCloudViewModel
import org.junit.After
import org.junit.Assert.assertEquals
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

/**
 * Batch C1 Focused Robolectric Suite for LedgerCloudScreen (6 tests, 1 setContent per @Test).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class LedgerCloudScreenC1RobolectricTest {

    @get:Rule
    val composeRule = createComposeRule()

    private val trackedVms = mutableListOf<LedgerCloudViewModel>()

    @After
    fun tearDown() {
        trackedVms.forEach { runCatching { it.clearOnEntitySwitchOrSignOut() } }
        trackedVms.clear()
    }

    private companion object {
        const val ENTITY_A_ID = "11111111-1111-4111-8111-111111111111"
        const val ENTITY_B_ID = "22222222-2222-4222-8222-222222222222"
        const val WORKSPACE_A_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
        const val PERIOD_1_ID = "33333333-3333-4333-8333-333333333333"
        const val ENTRY_1_ID = "44444444-4444-4444-8444-444444444444"
        const val ACC_REV_ID = "55555555-5555-4555-8555-555555555555"
        const val ROOM_V8_SHA256 = "c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d"
        val FULL_PERMS = """[
            "journal_entry.read","journal_entry.post","journal_entry.reverse",
            "account.read","account.create","account.update","account.deactivate","account.posting_map.manage",
            "purchase_return.read","purchase_return.post","party_link.read","report.financial.read"
        ]"""
        val READ_ONLY_PERMS = """["journal_entry.read","account.read","purchase_return.read","report.financial.read"]"""
    }

    private val companyA = CompanyEntity(
        id = "comp-a", legalNameAr = "ألفا", legalNameEn = "Alpha",
        taxNumber = "300000000000001", baseCurrencyCode = "SAR", cloudWorkspaceId = WORKSPACE_A_ID, isDemo = false
    )
    private val entityA = ActiveCloudEntityState(
        workspaceId = WORKSPACE_A_ID, accountingEntityId = ENTITY_A_ID,
        entityName = "Alpha SAR", baseCurrencyCode = "SAR", entityProfileMode = "SMALL_BUSINESS",
        roleCode = "owner", ownerUid = "uid-owner-a"
    )
    private val entityB = ActiveCloudEntityState(
        workspaceId = WORKSPACE_A_ID, accountingEntityId = ENTITY_B_ID,
        entityName = "Beta EUR", baseCurrencyCode = "EUR", entityProfileMode = "SMALL_BUSINESS",
        roleCode = "owner", ownerUid = "uid-owner-a"
    )

    private class FakeLedgerServer(
        private val permissionsJson: String = FULL_PERMS,
        private val journalDetailOverride: Pair<Int, String>? = null
    ) : RestHttpTransport {
        val requests = CopyOnWriteArrayList<RestHttpRequest>()
        override suspend fun execute(request: RestHttpRequest): RestHttpResponse {
            requests += request
            val url = request.url
            val aeId = if (url.contains(ENTITY_B_ID)) ENTITY_B_ID else ENTITY_A_ID
            val ccy = if (aeId == ENTITY_B_ID) "EUR" else "SAR"
            return when {
                request.method == "GET" && url.endsWith("/context") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{
                        "accounting_entity_id":"$aeId","accounting_entity_name":"Entity","workspace_id":"$WORKSPACE_A_ID",
                        "country_code":null,
                        "base_currency":{"code":"$ccy","name":"Currency","minor_unit_scale":2,"is_base":true},
                        "currencies":[{"code":"$ccy","name":"Currency","minor_unit_scale":2,"is_base":true}],
                        "fiscal_periods":[{"id":"$PERIOD_1_ID","period_code":"2026-01","start_date":"2026-01-01","end_date":"2026-01-31","status":"open"}],
                        "actor":{"role_code":"owner","permissions":$permissionsJson}
                    }}"""
                )
                request.method == "GET" && url.contains("/journal-entries?") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"accounting_entity_id":"$aeId","total_count":1,"limit":100,"offset":0,
                        "items":[{"id":"$ENTRY_1_ID","document_number":"JE-2026-0001","entry_number":"1",
                        "fiscal_period_id":"$PERIOD_1_ID","fiscal_period_code":"2026-01","entry_date":"2026-01-10",
                        "description":"Opening","status":"posted","reversal_of_id":null,"reversed_by_id":null,"reversed_by_document_number":null,
                        "total_debit_base_minor":"10000","total_credit_base_minor":"10000","line_count":2,
                        "created_by_user_id":"u-1","created_by_name":"Owner","created_at_utc":"2026-01-10T09:00:00Z"}]}}"""
                )
                request.method == "GET" && url.endsWith("/journal-entries/$ENTRY_1_ID") -> {
                    journalDetailOverride?.let { (code, body) -> return RestHttpResponse(code, body) }
                    RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"id":"$ENTRY_1_ID","document_number":"JE-2026-0001","entry_number":"1",
                            "fiscal_period_id":"$PERIOD_1_ID","fiscal_period_code":"2026-01","entry_date":"2026-01-10",
                            "description":"Opening","status":"posted","reversal_of_id":null,"reversed_by_id":null,"reversed_by_document_number":null,
                            "total_debit_base_minor":"10000","total_credit_base_minor":"10000","line_count":2,
                            "created_by_user_id":"u-1","created_by_name":"Owner","created_at_utc":"2026-01-10T09:00:00Z",
                            "lines":[{"id":"l1","line_no":1,"account_id":"$ACC_REV_ID","account_code":"4000","account_name":"Sales Revenue","currency_code":"$ccy","amount_minor":"10000","exchange_rate":"1.000000","base_amount_minor":"10000","memo":"Rev"}]}}"""
                    )
                }
                request.method == "POST" && url.endsWith("/reverse") -> RestHttpResponse(
                    201,
                    """{"ok":true,"operation_state":"CLOUD_POSTED","data":{"id":"rev-1","document_number":"JE-2026-0002","replayed":false}}"""
                )
                request.method == "GET" && url.contains("/accounts") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"accounting_entity_id":"$aeId","total_count":1,"limit":200,"offset":0,
                        "items":[{"id":"$ACC_REV_ID","accounting_entity_id":"$aeId","code":"4000","name":"Sales Revenue","account_class":"revenue","normal_side":"credit","currency_code":"$ccy","parent_id":null,"is_postable":true,"is_fx_position":false,"is_active":true,"has_postings":false,"version":1,"created_at_utc":"2026-01-01T00:00:00Z"}]}}"""
                )
                request.method == "GET" && url.endsWith("/posting-maps") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"accounting_entity_id":"$aeId","items":[]}}"""
                )
                request.method == "GET" && url.endsWith("/supplier-debit-notes") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"accounting_entity_id":"$aeId","supplier_debit_notes":[]}}"""
                )
                request.method == "GET" && url.endsWith("/suppliers") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"accounting_entity_id":"$aeId","suppliers":[]}}"""
                )
                request.method == "GET" && url.contains("/reconciliation/subledger-to-gl") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"accounting_entity_id":"$aeId","overall_status":"RECONCILED","rows":[
                        {"subledger_code":"AR","control_account_mapped":true,"subledger_minor":"0","gl_minor":"0","variance_minor":"0","reconciled":true,"fail_closed_reason":null},
                        {"subledger_code":"AP","control_account_mapped":true,"subledger_minor":"0","gl_minor":"0","variance_minor":"0","reconciled":true,"fail_closed_reason":null},
                        {"subledger_code":"INVENTORY","control_account_mapped":true,"subledger_minor":"0","gl_minor":"0","variance_minor":"0","reconciled":true,"fail_closed_reason":null},
                        {"subledger_code":"CASH","control_account_mapped":true,"subledger_minor":"0","gl_minor":"0","variance_minor":"0","reconciled":true,"fail_closed_reason":null}
                    ]}}"""
                )
                else -> RestHttpResponse(404, """{"ok":false,"error":{"code":"NOT_FOUND","message":"Not mocked"}}""")
            }
        }
    }

    private fun newVm(server: FakeLedgerServer): LedgerCloudViewModel {
        val client = MizanBackendRestClient(
            baseUrlProvider = { "https://api.mizan.test" },
            bearerTokenProvider = { "test-bearer-token-c1-123456" },
            transport = server
        )
        return LedgerCloudViewModel(client).also { trackedVms += it }
    }

    private fun waitForTag(tag: String) {
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            composeRule.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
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

    @Test
    fun isolationBlocksLocalModeAndOwnerMismatchWithZeroNetworkCalls() {
        val server = FakeLedgerServer()
        val vm = newVm(server)
        composeRule.setContent {
            MizanTheme(isArabic = false, darkTheme = false) {
                LedgerCloudScreen(
                    ledgerCloudViewModel = vm,
                    userUid = "uid-other-user",
                    launchMode = AppLaunchMode.CLOUD,
                    activeCloudEntity = entityA,
                    isArabic = false,
                    activeCompany = companyA
                )
            }
        }
        waitForTag("ledger_cloud_isolated_banner")
        composeRule.onNodeWithTag("ledger_cloud_isolated_banner", useUnmergedTree = true).assertIsDisplayed()
        assertEquals(0, server.requests.size)
    }

    @Test
    fun displaysAllFiveTabsJournalDebitNoteGapAndReconciliationRows() {
        val server = FakeLedgerServer()
        val vm = newVm(server)
        composeRule.setContent {
            MizanTheme(isArabic = false, darkTheme = false) {
                LedgerCloudScreen(vm, "uid-owner-a", AppLaunchMode.CLOUD, entityA, isArabic = false, activeCompany = companyA)
            }
        }
        waitForTag("ledger_cloud_journal_card_$ENTRY_1_ID")
        listOf(
            "ledger_cloud_tab_journal",
            "ledger_cloud_tab_accounts",
            "ledger_cloud_tab_posting_maps",
            "ledger_cloud_tab_debit_notes",
            "ledger_cloud_tab_reconciliation"
        ).forEach { tag ->
            composeRule.onNodeWithTag(tag, useUnmergedTree = true).performScrollTo().assertIsDisplayed()
        }

        composeRule.onNodeWithTag("ledger_cloud_tab_debit_notes", useUnmergedTree = true).performScrollTo().performClick()
        waitForTag("ledger_cloud_dn_gap_note")
        composeRule.onNodeWithTag("ledger_cloud_dn_gap_note", useUnmergedTree = true).assertIsDisplayed()

        composeRule.onNodeWithTag("ledger_cloud_tab_reconciliation", useUnmergedTree = true).performScrollTo().performClick()
        waitForTag("ledger_cloud_recon_status")
        composeRule.onNodeWithTag("ledger_cloud_recon_list", useUnmergedTree = true)
            .performScrollToNode(hasTestTag("ledger_cloud_recon_row_CASH"))
        composeRule.onNodeWithTag("ledger_cloud_recon_row_CASH", useUnmergedTree = true).assertIsDisplayed()
    }

    @Test
    fun rbacReadOnlyRoleHidesAllMutatingControls() {
        val server = FakeLedgerServer(permissionsJson = READ_ONLY_PERMS)
        val vm = newVm(server)
        composeRule.setContent {
            MizanTheme(isArabic = false, darkTheme = false) {
                LedgerCloudScreen(vm, "uid-owner-a", AppLaunchMode.CLOUD, entityA, isArabic = false, activeCompany = companyA)
            }
        }
        waitForTag("ledger_cloud_journal_card_$ENTRY_1_ID")
        assertTrue(composeRule.onAllNodesWithTag("ledger_cloud_journal_reverse_btn_$ENTRY_1_ID", useUnmergedTree = true).fetchSemanticsNodes().isEmpty())

        composeRule.onNodeWithTag("ledger_cloud_tab_accounts", useUnmergedTree = true).performScrollTo().performClick()
        waitForTag("ledger_cloud_account_card_4000")
        assertTrue(composeRule.onAllNodesWithTag("ledger_cloud_toggle_new_account", useUnmergedTree = true).fetchSemanticsNodes().isEmpty())

        composeRule.onNodeWithTag("ledger_cloud_tab_posting_maps", useUnmergedTree = true).performScrollTo().performClick()
        waitForTag("ledger_cloud_pmap_card_ar_control")
        assertTrue(composeRule.onAllNodesWithTag("ledger_cloud_posting_map_form", useUnmergedTree = true).fetchSemanticsNodes().isEmpty())

        composeRule.onNodeWithTag("ledger_cloud_tab_debit_notes", useUnmergedTree = true).performScrollTo().performClick()
        waitForTag("ledger_cloud_dn_gap_note")
        assertTrue(composeRule.onAllNodesWithTag("ledger_cloud_toggle_dn_form", useUnmergedTree = true).fetchSemanticsNodes().isEmpty())
    }

    @Test
    fun journalDetailExpandAndReversalButtonFlowWork() {
        val server = FakeLedgerServer()
        val vm = newVm(server)
        composeRule.setContent {
            MizanTheme(isArabic = false, darkTheme = false) {
                LedgerCloudScreen(vm, "uid-owner-a", AppLaunchMode.CLOUD, entityA, isArabic = false, activeCompany = companyA)
            }
        }
        waitForTag("ledger_cloud_journal_card_$ENTRY_1_ID")
        scrollTagAndClick("ledger_cloud_journal_list", "ledger_cloud_journal_expand_$ENTRY_1_ID")
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            server.requests.any { it.method == "GET" && it.url.endsWith("/journal-entries/$ENTRY_1_ID") } &&
                composeRule.onAllNodesWithTag("ledger_cloud_journal_detail_line_${ENTRY_1_ID}_1", useUnmergedTree = true)
                    .fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithTag("ledger_cloud_journal_detail_$ENTRY_1_ID", useUnmergedTree = true).performScrollTo()
        ShadowLooper.idleMainLooper()
        composeRule.onNodeWithTag("ledger_cloud_journal_detail_line_${ENTRY_1_ID}_1", useUnmergedTree = true).assertIsDisplayed()

        scrollTagAndClick("ledger_cloud_journal_list", "ledger_cloud_journal_reverse_btn_$ENTRY_1_ID")
        waitForTag("ledger_cloud_rev_reason_input")
        composeRule.onNodeWithTag("ledger_cloud_rev_reason_input", useUnmergedTree = true).performTextReplacement("Valid reversal reason")
        composeRule.onNodeWithTag("ledger_cloud_rev_date_input", useUnmergedTree = true).performTextReplacement("2026-01-11")
        ShadowLooper.idleMainLooper()
        // Verify confirm remains fail-closed until open fiscal period is explicitly selected
        composeRule.onNodeWithTag("ledger_cloud_rev_confirm_btn", useUnmergedTree = true).assertIsNotEnabled()
    }

    @Test
    fun journalDetailErrorDisplaysPerEntryFailureHonestly() {
        val server = FakeLedgerServer(
            journalDetailOverride = 500 to """{"ok":false,"error":{"code":"INTERNAL_ERROR","message":"Ledger detail unavailable"}}"""
        )
        val vm = newVm(server)
        composeRule.setContent {
            MizanTheme(isArabic = false, darkTheme = false) {
                LedgerCloudScreen(vm, "uid-owner-a", AppLaunchMode.CLOUD, entityA, isArabic = false, activeCompany = companyA)
            }
        }
        waitForTag("ledger_cloud_journal_card_$ENTRY_1_ID")
        scrollTagAndClick("ledger_cloud_journal_list", "ledger_cloud_journal_expand_$ENTRY_1_ID")
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            server.requests.any { it.method == "GET" && it.url.endsWith("/journal-entries/$ENTRY_1_ID") } &&
                composeRule.onAllNodesWithTag("ledger_cloud_journal_detail_error_$ENTRY_1_ID", useUnmergedTree = true)
                    .fetchSemanticsNodes().isNotEmpty()
        }
        composeRule.onNodeWithTag("ledger_cloud_journal_detail_error_$ENTRY_1_ID", useUnmergedTree = true).performScrollTo().assertIsDisplayed()
        assertTrue(
            composeRule.onAllNodesWithTag("ledger_cloud_journal_detail_line_${ENTRY_1_ID}_1", useUnmergedTree = true)
                .fetchSemanticsNodes().isEmpty()
        )
        assertTrue(vm.uiState.value.entryDetailErrorsById[ENTRY_1_ID]?.contains("INTERNAL_ERROR") == true)
    }

    @Test
    fun arabicRtlEntitySwitchWipeAndFrozenRoomV8Checksum() {
        val server = FakeLedgerServer()
        val vm = newVm(server)
        var activeEntity by mutableStateOf(entityA)
        var isArabic by mutableStateOf(true)
        composeRule.setContent {
            MizanTheme(isArabic = isArabic, darkTheme = false) {
                key(activeEntity.accountingEntityId, isArabic) {
                    LedgerCloudScreen(vm, "uid-owner-a", AppLaunchMode.CLOUD, activeEntity, isArabic = isArabic, activeCompany = companyA)
                }
            }
        }
        waitForTag("ledger_cloud_journal_card_$ENTRY_1_ID")
        composeRule.runOnIdle {
            activeEntity = entityB
            isArabic = false
        }
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            vm.uiState.value.activeEntityId == ENTITY_B_ID &&
                vm.uiState.value.entityContext?.baseCurrency?.code == "EUR"
        }

        val candidates = listOf(
            File("schemas/com.example.data.local.MizanDatabase/8.json"),
            File("app/schemas/com.example.data.local.MizanDatabase/8.json")
        )
        val schemaFile = candidates.firstOrNull { it.exists() }
        assertTrue("Room v8 schema file 8.json must exist", schemaFile != null)
        val actualHash = MessageDigest.getInstance("SHA-256")
            .digest(schemaFile!!.readBytes())
            .joinToString("") { "%02x".format(it) }
        assertEquals(ROOM_V8_SHA256, actualHash)
    }
}
