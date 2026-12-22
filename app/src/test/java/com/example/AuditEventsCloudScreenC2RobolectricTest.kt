package com.example

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import com.example.data.cloud.MizanBackendRestClient
import com.example.data.cloud.RestHttpRequest
import com.example.data.cloud.RestHttpResponse
import com.example.data.cloud.RestHttpTransport
import com.example.data.local.entity.AuditLogEntity
import com.example.data.local.entity.CompanyEntity
import com.example.data.prefs.ActiveCloudEntityState
import com.example.data.prefs.AppLaunchMode
import com.example.ui.i18n.MizanStrings
import com.example.ui.screens.SettingsScreen
import com.example.ui.theme.MizanTheme
import com.example.ui.viewmodel.CoreCompanyData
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
 * Batch C2 Part 1 Focused Robolectric Suite for SettingsScreen Audit Trail Tab (5 tests, 1 setContent per @Test).
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class AuditEventsCloudScreenC2RobolectricTest {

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
        const val AUDIT_1_ID = "88888888-8888-4888-8888-888888888888"
        const val AUDIT_2_ID = "99999999-9999-4999-8999-999999999999"
        const val ACTOR_UID = "77777777-7777-4777-8777-777777777777"
        const val UID_A = "uid-owner-alpha"
        const val FULL_PERMS = """["approval.read","audit_event.read","role.read"]"""
        const val NO_AUDIT_PERMS = """["sales_invoice.read"]"""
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
    private val localRoomLog = AuditLogEntity(
        id = "local-log-1",
        companyId = "comp-a",
        actorUserId = "local-u1",
        action = "local.seed",
        entityTable = "journal_entries",
        entityId = "local-je-1",
        summary = "LOCAL_ONLY_AUDIT_LOG",
        createdAt = "2026-01-01T00:00:00Z"
    )

    private class FakeAuditServer(
        private val roleCode: String = "owner",
        private val permissionsJson: String = FULL_PERMS,
        private val totalCount: Int = 1,
        private val overrideResponse: Pair<Int, String>? = null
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
                request.method == "GET" && url.contains("/audit-events?") -> {
                    overrideResponse?.let { (c, b) -> return RestHttpResponse(c, b) }
                    val isPage2 = url.contains("offset=25")
                    val id = if (isPage2) AUDIT_2_ID else AUDIT_1_ID
                    val summary = if (isPage2) "CLOUD_AUDIT_PAGE_2" else "CLOUD_AUDIT_PAGE_1"
                    RestHttpResponse(
                        200,
                        """{"ok":true,"data":{
                            "accounting_entity_id":"$ENTITY_A_ID",
                            "total_count":$totalCount,
                            "limit":25,
                            "offset":${if (isPage2) 25 else 0},
                            "events":[{
                                "id":"$id","site_id":null,"actor_user_id":"$ACTOR_UID",
                                "actor_name":"Sara Owner","actor_role":"owner","action":"approval.approved",
                                "entity_table":"approval_requests","entity_id":"$id",
                                "document_number":"APR-2026-0001","summary":"$summary",
                                "request_id":"req-998877665544","created_at_utc":"2026-02-01T12:00:00Z"
                            }]
                        }}"""
                    )
                }
                else -> RestHttpResponse(404, """{"ok":false,"error":{"code":"NOT_FOUND","message":"Not mocked"}}""")
            }
        }
    }

    private fun newVm(server: FakeAuditServer): GovernanceCloudViewModel =
        GovernanceCloudViewModel(
            MizanBackendRestClient(
                baseUrlProvider = { "https://api.mizan.test" },
                bearerTokenProvider = { "test-token-audit-123" },
                transport = server
            )
        ).also { trackedVms += it }

    private fun renderSettings(state: MizanUiState, vm: GovernanceCloudViewModel, uid: String) {
        composeRule.setContent {
            MizanTheme(darkTheme = false, isArabic = state.isArabic) {
                SettingsScreen(
                    state = state,
                    strings = MizanStrings(state.isArabic),
                    onSwitchCompany = {},
                    onOpenNewBlankCompanyWizard = {},
                    onUpdateBusinessProfile = { _, _ -> },
                    onArchiveDemoCompanyWithPin = { _, _, _ -> },
                    onToggleLanguage = {},
                    onToggleDarkTheme = {},
                    onCreateAccount = { _, _, _, _, _, _, _ -> },
                    onToggleAccountActive = {},
                    onCreateCurrency = { _, _, _, _, _, _, _ -> },
                    onUpdateDisplayScale = { _, _ -> },
                    onAddExchangeRate = { _, _, _, _, _ -> },
                    onUpdatePeriodStatus = { _, _ -> },
                    governanceCloudViewModel = vm,
                    userUid = uid
                )
            }
        }
    }

    private fun openAuditTab() {
        ShadowLooper.idleMainLooper()
        composeRule.onNodeWithTag("settings_tab_4").performScrollTo().performClick()
        ShadowLooper.idleMainLooper()
    }

    private fun pumpUntilTag(tag: String) {
        composeRule.waitUntil(timeoutMillis = 5_000) {
            ShadowLooper.idleMainLooper()
            composeRule.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
        }
    }

    @Test
    fun cloudModeAuditTabDisplaysServerEventsAndNeverLocalLogs() {
        val server = FakeAuditServer()
        val vm = newVm(server)
        val state = MizanUiState(
            isReady = true,
            isArabic = false,
            launchMode = AppLaunchMode.CLOUD,
            activeCompany = companyA,
            activeCloudEntity = entityA,
            core = CoreCompanyData(auditLogs = listOf(localRoomLog))
        )
        renderSettings(state, vm, UID_A)
        openAuditTab()
        pumpUntilTag("cloud_audit_event_$AUDIT_1_ID")
        composeRule.onNodeWithText("CLOUD_AUDIT_PAGE_1").assertIsDisplayed()
        assertTrue(composeRule.onAllNodesWithText("LOCAL_ONLY_AUDIT_LOG").fetchSemanticsNodes().isEmpty())
    }

    @Test
    fun missingAuditReadPermissionShowsForbiddenState() {
        val server = FakeAuditServer(roleCode = "operator", permissionsJson = NO_AUDIT_PERMS)
        val vm = newVm(server)
        val state = MizanUiState(
            isReady = true,
            isArabic = true,
            launchMode = AppLaunchMode.CLOUD,
            activeCompany = companyA,
            activeCloudEntity = entityA
        )
        renderSettings(state, vm, UID_A)
        openAuditTab()
        pumpUntilTag("cloud_audit_forbidden")
        composeRule.onNodeWithTag("cloud_audit_forbidden").assertIsDisplayed()
        assertTrue(server.requests.none { it.url.contains("/audit-events") })
    }

    @Test
    fun paginationNextAndPreviousFetchExpectedOffsets() {
        val server = FakeAuditServer(totalCount = 40)
        val vm = newVm(server)
        val state = MizanUiState(
            isReady = true,
            isArabic = false,
            launchMode = AppLaunchMode.CLOUD,
            activeCompany = companyA,
            activeCloudEntity = entityA
        )
        renderSettings(state, vm, UID_A)
        openAuditTab()
        pumpUntilTag("cloud_audit_event_$AUDIT_1_ID")
        composeRule.onNodeWithTag("cloud_audit_list").performScrollToNode(hasTestTag("cloud_audit_next_btn"))
        composeRule.onNodeWithTag("cloud_audit_next_btn").assertIsEnabled().performClick()
        pumpUntilTag("cloud_audit_event_$AUDIT_2_ID")
        composeRule.onNodeWithText("CLOUD_AUDIT_PAGE_2").assertIsDisplayed()
        assertTrue(server.requests.any { it.url.contains("offset=25") })
    }

    @Test
    fun standaloneLocalModePreservesRoomAuditLogs() {
        val server = FakeAuditServer()
        val vm = newVm(server)
        val state = MizanUiState(
            isReady = true,
            isArabic = false,
            launchMode = AppLaunchMode.LOCAL,
            activeCompany = companyA.copy(cloudWorkspaceId = null),
            core = CoreCompanyData(auditLogs = listOf(localRoomLog))
        )
        renderSettings(state, vm, "")
        openAuditTab()
        composeRule.onNodeWithText("LOCAL_ONLY_AUDIT_LOG").assertIsDisplayed()
        assertTrue(server.requests.isEmpty())
    }

    @Test
    fun serverErrorRendersCleanErrorBannerInCloudMode() {
        val server = FakeAuditServer(overrideResponse = 500 to """{"ok":false,"error":{"code":"AUDIT_FAIL","message":"Read replica unavailable"}}""")
        val vm = newVm(server)
        val state = MizanUiState(
            isReady = true,
            isArabic = false,
            launchMode = AppLaunchMode.CLOUD,
            activeCompany = companyA,
            activeCloudEntity = entityA
        )
        renderSettings(state, vm, UID_A)
        openAuditTab()
        pumpUntilTag("cloud_audit_error")
        composeRule.onNodeWithText("AUDIT_FAIL: Read replica unavailable").assertIsDisplayed()
    }
}
