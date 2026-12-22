package com.example

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performScrollToNode
import com.example.data.cloud.MizanBackendRestClient
import com.example.data.cloud.RestHttpRequest
import com.example.data.cloud.RestHttpResponse
import com.example.data.cloud.RestHttpTransport
import com.example.data.local.entity.ApprovalRequestEntity
import com.example.data.local.entity.CompanyEntity
import com.example.data.prefs.ActiveCloudEntityState
import com.example.data.prefs.AppLaunchMode
import com.example.ui.i18n.MizanStrings
import com.example.ui.screens.ApprovalsScreen
import com.example.ui.theme.MizanTheme
import com.example.ui.viewmodel.EnterpriseCompanyData
import com.example.ui.viewmodel.GovernanceCloudViewModel
import com.example.ui.viewmodel.MizanUiState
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
 * Batch C2 Part 1 Focused Robolectric Suite for ApprovalsScreen (6 tests, 1 setContent per @Test).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class ApprovalsCloudScreenC2RobolectricTest {

    @get:Rule
    val composeRule = createComposeRule()

    private val trackedVms = mutableListOf<GovernanceCloudViewModel>()

    @After
    fun tearDown() {
        trackedVms.forEach { runCatching { it.clearOnEntitySwitchOrSignOut() } }
        trackedVms.clear()
    }

    private companion object {
        const val ENTITY_A_ID = "11111111-1111-4111-8111-111111111111"
        const val WORKSPACE_A_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
        const val APPROVAL_1_ID = "33333333-3333-4333-8333-333333333333"
        const val APPROVAL_2_ID = "44444444-4444-4444-8444-444444444444"
        const val DOC_1_ID = "55555555-5555-4555-8555-555555555555"
        const val MAKER_UID = "66666666-6666-4666-8666-666666666666"
        const val UID_A = "uid-checker-alpha"
        const val FULL_PERMS = """["approval.read","approval.submit","approval.approve","approval.reject","audit_event.read","role.read"]"""
        const val READ_ONLY_PERMS = """["approval.read","audit_event.read","role.read"]"""
        const val NO_APPROVAL_READ_PERMS = """["sales_invoice.read"]"""
    }

    private val companyA = CompanyEntity(
        id = "comp-a", legalNameAr = "ألفا", legalNameEn = "Alpha",
        taxNumber = "300000000000001", baseCurrencyCode = "SAR", cloudWorkspaceId = WORKSPACE_A_ID, isDemo = false
    )
    private val entityA = ActiveCloudEntityState(
        workspaceId = WORKSPACE_A_ID, accountingEntityId = ENTITY_A_ID,
        entityName = "Alpha SAR", baseCurrencyCode = "SAR", entityProfileMode = "SMALL_BUSINESS",
        roleCode = "owner", ownerUid = UID_A
    )
    private val localRoomApproval = ApprovalRequestEntity(
        id = "local-apr-1",
        companyId = "comp-a",
        requestType = "expense_claim",
        entityId = "local-doc-1",
        titleAr = "طلب محلي سري لا يجب ظهوره سحابياً",
        titleEn = "LOCAL_ONLY_ROOM_APPROVAL",
        amountMinor = 5000L,
        currencyCode = "SAR",
        payloadHash = "abcdef1234567890abcdef",
        requestedBy = "local-u1",
        requestedAt = "2026-01-01T00:00:00Z",
        status = "pending"
    )

    private class FakeServer(
        private val roleCode: String = "owner",
        private val permissionsJson: String = FULL_PERMS,
        private val listOverride: Pair<Int, String>? = null,
        private val canDecideFirst: Boolean = true,
        private val itemsJsonOverride: String? = null
    ) : RestHttpTransport {
        val requests = CopyOnWriteArrayList<RestHttpRequest>()
        override suspend fun execute(request: RestHttpRequest): RestHttpResponse {
            requests += request
            val url = request.url
            return when {
                request.method == "GET" && url.endsWith("/context") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{
                        "accounting_entity_id":"$ENTITY_A_ID","accounting_entity_name":"Alpha SAR",
                        "workspace_id":"$WORKSPACE_A_ID","country_code":null,
                        "base_currency":{"code":"SAR","name":"SAR","minor_unit_scale":2,"is_base":true},
                        "currencies":[{"code":"SAR","name":"SAR","minor_unit_scale":2,"is_base":true}],
                        "fiscal_periods":[],
                        "actor":{"role_code":"$roleCode","permissions":$permissionsJson}
                    }}"""
                )
                request.method == "GET" && url.endsWith("/rbac/catalog") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"canonical_count":187,"actor_role":"$roleCode","actor_permissions":$permissionsJson,"catalog":[]}}"""
                )
                request.method == "GET" && url.contains("/approvals?") -> {
                    listOverride?.let { (c, b) -> return RestHttpResponse(c, b) }
                    val items = itemsJsonOverride ?: """[
                        {
                            "id":"$APPROVAL_1_ID","source":"approval_instance","document_type":"expense_claim",
                            "entity_table":"expense_claims","document_id":"$DOC_1_ID","document_number":"EXP-CLOUD-9001",
                            "status":"pending","workflow_status":"pending_approval","summary":"Cloud Travel Claim",
                            "expected_impact":"Posts expense","currency_code":"SAR","amount_minor":"1250050",
                            "version":2,"maker_user_id":"$MAKER_UID","maker_name":"Ali Maker",
                            "checker_user_id":null,"checker_name":null,"decision_note":null,
                            "created_at_utc":"2026-02-01T10:00:00Z","decided_at_utc":null,
                            "can_current_actor_decide":$canDecideFirst,"supports_reject":true,"reject_block_reason":null
                        }
                    ]"""
                    RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"accounting_entity_id":"$ENTITY_A_ID","total_count":1,"limit":25,"offset":0,"items":$items}}"""
                    )
                }
                else -> RestHttpResponse(404, """{"ok":false,"error":{"code":"NOT_FOUND","message":"Not mocked"}}""")
            }
        }
    }

    private fun newVm(server: FakeServer): GovernanceCloudViewModel =
        GovernanceCloudViewModel(
            MizanBackendRestClient(
                baseUrlProvider = { "https://api.mizan.test" },
                bearerTokenProvider = { "test-token-123456" },
                transport = server
            )
        ).also { trackedVms += it }

    private fun pumpUntilTag(tag: String) {
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            composeRule.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
        }
    }

    @Test
    fun cloudModeShowsServerApprovalsAndNeverLocalRoomApprovals() {
        val server = FakeServer()
        val vm = newVm(server)
        val state = MizanUiState(
            isReady = true,
            isArabic = false,
            launchMode = AppLaunchMode.CLOUD,
            activeCompany = companyA,
            activeCloudEntity = entityA,
            enterprise = EnterpriseCompanyData(approvalRequests = listOf(localRoomApproval))
        )

        composeRule.setContent {
            MizanTheme(darkTheme = false, isArabic = false) {
                ApprovalsScreen(state, MizanStrings(false), { _, _, _ -> }, vm, UID_A)
            }
        }

        pumpUntilTag("cloud_approval_card_$APPROVAL_1_ID")
        composeRule.onNodeWithTag("cloud_approvals_list").performScrollToNode(hasTestTag("cloud_approval_card_$APPROVAL_1_ID"))
        composeRule.onNodeWithText("EXP-CLOUD-9001").assertIsDisplayed()
        composeRule.onNodeWithTag("cloud_approval_approve_btn_$APPROVAL_1_ID").assertIsEnabled()
        composeRule.onNodeWithTag("cloud_approval_reject_btn_$APPROVAL_1_ID").assertIsEnabled()
        assertTrue(composeRule.onAllNodesWithText("LOCAL_ONLY_ROOM_APPROVAL").fetchSemanticsNodes().isEmpty())
    }

    @Test
    fun readOnlyRbacRoleDisablesApproveAndRejectButtons() {
        val server = FakeServer(roleCode = "viewer", permissionsJson = READ_ONLY_PERMS)
        val vm = newVm(server)
        val state = MizanUiState(
            isReady = true,
            isArabic = false,
            launchMode = AppLaunchMode.CLOUD,
            activeCompany = companyA,
            activeCloudEntity = entityA
        )

        composeRule.setContent {
            MizanTheme(darkTheme = false, isArabic = false) {
                ApprovalsScreen(state, MizanStrings(false), { _, _, _ -> }, vm, UID_A)
            }
        }

        pumpUntilTag("cloud_approval_card_$APPROVAL_1_ID")
        composeRule.onNodeWithTag("cloud_approvals_list").performScrollToNode(hasTestTag("cloud_approval_card_$APPROVAL_1_ID"))
        composeRule.onNodeWithTag("cloud_approval_approve_btn_$APPROVAL_1_ID").assertIsNotEnabled()
        composeRule.onNodeWithTag("cloud_approval_reject_btn_$APPROVAL_1_ID").assertIsNotEnabled()
    }

    @Test
    fun makerCheckerRestrictionDisplaysNoticeAndDisablesDecisions() {
        val server = FakeServer(canDecideFirst = false)
        val vm = newVm(server)
        val state = MizanUiState(
            isReady = true,
            isArabic = true,
            launchMode = AppLaunchMode.CLOUD,
            activeCompany = companyA,
            activeCloudEntity = entityA
        )

        composeRule.setContent {
            MizanTheme(darkTheme = false, isArabic = true) {
                ApprovalsScreen(state, MizanStrings(true), { _, _, _ -> }, vm, UID_A)
            }
        }

        pumpUntilTag("cloud_approval_maker_checker_notice_$APPROVAL_1_ID")
        composeRule.onNodeWithTag("cloud_approvals_list").performScrollToNode(hasTestTag("cloud_approval_card_$APPROVAL_1_ID"))
        composeRule.onNodeWithTag("cloud_approval_approve_btn_$APPROVAL_1_ID").assertIsNotEnabled()
        composeRule.onNodeWithTag("cloud_approval_reject_btn_$APPROVAL_1_ID").assertIsNotEnabled()
    }

    @Test
    fun standaloneLocalModePreservesRoomApprovalsWithoutCloudCalls() {
        val server = FakeServer()
        val vm = newVm(server)
        val state = MizanUiState(
            isReady = true,
            isArabic = false,
            launchMode = AppLaunchMode.LOCAL,
            activeCompany = companyA.copy(cloudWorkspaceId = null),
            enterprise = EnterpriseCompanyData(approvalRequests = listOf(localRoomApproval))
        )

        composeRule.setContent {
            MizanTheme(darkTheme = false, isArabic = false) {
                ApprovalsScreen(state, MizanStrings(false), { _, _, _ -> }, vm, "")
            }
        }

        ShadowLooper.idleMainLooper()
        composeRule.onNodeWithText("LOCAL_ONLY_ROOM_APPROVAL").assertIsDisplayed()
        composeRule.onNodeWithTag("btn_approve_local-apr-1").assertIsEnabled()
        assertTrue(server.requests.isEmpty())
    }

    @Test
    fun missingApprovalReadPermissionShowsForbiddenStateInArabicRtl() {
        val server = FakeServer(roleCode = "operator", permissionsJson = NO_APPROVAL_READ_PERMS)
        val vm = newVm(server)
        val state = MizanUiState(
            isReady = true,
            isArabic = true,
            launchMode = AppLaunchMode.CLOUD,
            activeCompany = companyA,
            activeCloudEntity = entityA
        )

        composeRule.setContent {
            MizanTheme(darkTheme = false, isArabic = true) {
                ApprovalsScreen(state, MizanStrings(true), { _, _, _ -> }, vm, UID_A)
            }
        }

        pumpUntilTag("cloud_approvals_forbidden")
        composeRule.onNodeWithTag("cloud_approvals_list").performScrollToNode(hasTestTag("cloud_approvals_forbidden"))
        composeRule.onNodeWithTag("cloud_approvals_forbidden").assertIsDisplayed()
    }

    @Test
    fun emptyAndServerErrorStatesRenderCleanly() {
        val server = FakeServer(listOverride = 500 to """{"ok":false,"error":{"code":"DB_ERROR","message":"Database unreachable"}}""")
        val vm = newVm(server)
        val state = MizanUiState(
            isReady = true,
            isArabic = false,
            launchMode = AppLaunchMode.CLOUD,
            activeCompany = companyA,
            activeCloudEntity = entityA
        )

        composeRule.setContent {
            MizanTheme(darkTheme = false, isArabic = false) {
                ApprovalsScreen(state, MizanStrings(false), { _, _, _ -> }, vm, UID_A)
            }
        }

        pumpUntilTag("cloud_approvals_error")
        composeRule.onNodeWithTag("cloud_approvals_list").performScrollToNode(hasTestTag("cloud_approvals_error"))
        composeRule.onNodeWithText("DB_ERROR: Database unreachable").assertIsDisplayed()
    }
}
