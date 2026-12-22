package com.example

import com.example.data.cloud.MizanBackendRestClient
import com.example.data.cloud.MizanCanonicalRequestHashV1
import com.example.data.cloud.RestHttpRequest
import com.example.data.cloud.RestHttpResponse
import com.example.data.cloud.RestHttpTransport
import com.example.data.local.entity.CompanyEntity
import com.example.data.prefs.ActiveCloudEntityState
import com.example.data.prefs.AppLaunchMode
import com.example.ui.viewmodel.GovernanceCloudViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.CopyOnWriteArrayList

/**
 * Batch C2 Part 1 Pure Unit Test Suite (ViewModel-First — NO Compose / NO Robolectric).
 * Verifies M45 Approvals, M55 Audit Events, M48 RBAC catalog, Maker-Checker guards,
 * canonical request hashing, fail-closed parsing, and strict session isolation.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class GovernanceCloudViewModelC2Test {

    companion object {
        private const val ENTITY_A_ID = "11111111-1111-4111-8111-111111111111"
        private const val ENTITY_B_ID = "22222222-2222-4222-8222-222222222222"
        private const val WORKSPACE_A_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
        private const val APPROVAL_1_ID = "33333333-3333-4333-8333-333333333333"
        private const val APPROVAL_2_ID = "44444444-4444-4444-8444-444444444444"
        private const val DOC_1_ID = "55555555-5555-4555-8555-555555555555"
        private const val MAKER_UID = "66666666-6666-4666-8666-666666666666"
        private const val CHECKER_UID = "77777777-7777-4777-8777-777777777777"
        private const val AUDIT_1_ID = "88888888-8888-4888-8888-888888888888"
        private const val UID_A = "uid-checker-alpha"
        private const val UID_B = "uid-other-beta"
        private const val ROOM_V8_SHA256 = "c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d"

        private const val OWNER_PERMS_JSON = """["approval.read","approval.submit","approval.approve","approval.reject","audit_event.read","role.read"]"""
        private const val READ_ONLY_PERMS_JSON = """["approval.read","audit_event.read","role.read"]"""
        private const val NO_GOVERNANCE_PERMS_JSON = """["sales_invoice.read"]"""
    }

    private val testDispatcher = UnconfinedTestDispatcher()
    private val json = Json { ignoreUnknownKeys = true }

    @Before
    fun setUp() {
        Dispatchers.setMain(testDispatcher)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private val cloudCompanyA = CompanyEntity(
        id = "comp-c2-a",
        legalNameAr = "ألفا",
        legalNameEn = "Alpha Co",
        taxNumber = "300000000000001",
        baseCurrencyCode = "SAR",
        cloudWorkspaceId = WORKSPACE_A_ID,
        isDemo = false
    )

    private val localCompany = CompanyEntity(
        id = "comp-c2-local",
        legalNameAr = "محلي",
        legalNameEn = "Local Co",
        taxNumber = "",
        baseCurrencyCode = "SAR",
        cloudWorkspaceId = null,
        isDemo = false
    )

    private val entityA = ActiveCloudEntityState(
        workspaceId = WORKSPACE_A_ID,
        accountingEntityId = ENTITY_A_ID,
        entityName = "Alpha SAR",
        baseCurrencyCode = "SAR",
        entityProfileMode = "SMALL_BUSINESS",
        roleCode = "owner",
        ownerUid = UID_A
    )

    private val entityB = ActiveCloudEntityState(
        workspaceId = WORKSPACE_A_ID,
        accountingEntityId = ENTITY_B_ID,
        entityName = "Beta EUR",
        baseCurrencyCode = "EUR",
        entityProfileMode = "SMALL_BUSINESS",
        roleCode = "owner",
        ownerUid = UID_A
    )

    private class FakeGovernanceTransport : RestHttpTransport {
        val requests = CopyOnWriteArrayList<RestHttpRequest>()
        @Volatile var roleCode: String = "owner"
        @Volatile var permissionsJson: String = OWNER_PERMS_JSON
        @Volatile var approvalsItemsJson: String = defaultApprovalsJson()
        @Volatile var approvalsTotalCount: Int = 2
        @Volatile var approvalsListOverride: Pair<Int, String>? = null
        @Volatile var decideOverride: Pair<Int, String>? = null
        @Volatile var submitOverride: Pair<Int, String>? = null
        @Volatile var auditEventsResponseOverride: Pair<Int, String>? = null
        @Volatile var mutationStarted: CompletableDeferred<Unit>? = null
        @Volatile var mutationGate: CompletableDeferred<Unit>? = null

        override suspend fun execute(request: RestHttpRequest): RestHttpResponse {
            requests += request
            val url = request.url
            val isMutation = request.method in setOf("POST", "PATCH", "PUT")
            if (isMutation) {
                mutationStarted?.complete(Unit)
                mutationGate?.await()
            }
            val aeId = if (url.contains(ENTITY_B_ID)) ENTITY_B_ID else ENTITY_A_ID
            val ccy = if (aeId == ENTITY_B_ID) "EUR" else "SAR"

            return when {
                request.method == "GET" && url.endsWith("/context") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{
                        "accounting_entity_id":"$aeId",
                        "accounting_entity_name":"Entity",
                        "workspace_id":"$WORKSPACE_A_ID",
                        "country_code":null,
                        "base_currency":{"code":"$ccy","name":"Currency","minor_unit_scale":2,"is_base":true},
                        "currencies":[{"code":"$ccy","name":"Currency","minor_unit_scale":2,"is_base":true}],
                        "fiscal_periods":[],
                        "actor":{"role_code":"$roleCode","permissions":$permissionsJson}
                    }}"""
                )
                request.method == "GET" && url.endsWith("/rbac/catalog") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{
                        "canonical_count":187,
                        "actor_role":"$roleCode",
                        "actor_permissions":$permissionsJson,
                        "catalog":[{"key":"approval.read","resource":"approval","action":"read","moduleCode":"M45","category":"read","authoritySource":"canonical","allowedRoles":["owner","admin","accountant","viewer"]}]
                    }}"""
                )
                request.method == "GET" && url.contains("/approvals?") -> {
                    approvalsListOverride?.let { (c, b) -> return RestHttpResponse(c, b) }
                    RestHttpResponse(
                        200,
                        """{"ok":true,"data":{
                            "accounting_entity_id":"$aeId",
                            "total_count":$approvalsTotalCount,
                            "limit":25,
                            "offset":0,
                            "items":$approvalsItemsJson
                        }}"""
                    )
                }
                request.method == "GET" && url.endsWith("/approvals/$APPROVAL_1_ID") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{
                        "id":"$APPROVAL_1_ID","source":"approval_instance","document_type":"expense_claim",
                        "entity_table":"expense_claims","document_id":"$DOC_1_ID","document_number":"EXP-2026-0001",
                        "status":"pending","workflow_status":"pending_approval","summary":"Travel expense",
                        "expected_impact":"Posts Dr 5100 / Cr 2100","currency_code":"$ccy","amount_minor":"1250050",
                        "version":3,"maker_user_id":"$MAKER_UID","maker_name":"Maker Ali",
                        "checker_user_id":null,"checker_name":null,"decision_note":null,
                        "created_at_utc":"2026-02-01T10:00:00Z","decided_at_utc":null,
                        "can_current_actor_decide":true,"supports_reject":true,"reject_block_reason":null
                    }}"""
                )
                request.method == "POST" && url.endsWith("/approvals/submit") -> {
                    submitOverride?.let { (c, b) -> return RestHttpResponse(c, b) }
                    RestHttpResponse(
                        201,
                        """{"ok":true,"operation_state":"CLOUD_POSTED","data":{"id":"$APPROVAL_1_ID","status":"pending","replayed":false}}"""
                    )
                }
                request.method == "POST" && url.endsWith("/decide") -> {
                    decideOverride?.let { (c, b) -> return RestHttpResponse(c, b) }
                    RestHttpResponse(
                        200,
                        """{"ok":true,"operation_state":"CLOUD_POSTED","data":{"id":"$APPROVAL_1_ID","status":"approved","replayed":false}}"""
                    )
                }
                request.method == "GET" && url.contains("/audit-events?") -> {
                    auditEventsResponseOverride?.let { (c, b) -> return RestHttpResponse(c, b) }
                    RestHttpResponse(
                        200,
                        """{"ok":true,"data":{
                            "accounting_entity_id":"$aeId",
                            "total_count":42,
                            "limit":25,
                            "offset":0,
                            "events":[{
                                "id":"$AUDIT_1_ID","site_id":null,"actor_user_id":"$CHECKER_UID",
                                "actor_name":"Owner Sara","actor_role":"owner","action":"approval.approved",
                                "entity_table":"approval_requests","entity_id":"$APPROVAL_1_ID",
                                "document_number":"EXP-2026-0001","summary":"Approved expense claim",
                                "request_id":"req-abc123456789","created_at_utc":"2026-02-01T11:00:00Z"
                            }]
                        }}"""
                    )
                }
                else -> RestHttpResponse(404, """{"ok":false,"error":{"code":"NOT_FOUND","message":"Unmocked $url"}}""")
            }
        }

        private fun defaultApprovalsJson(): String = """[
        {
            "id":"$APPROVAL_1_ID","source":"approval_instance","document_type":"expense_claim",
            "entity_table":"expense_claims","document_id":"$DOC_1_ID","document_number":"EXP-2026-0001",
            "status":"pending","workflow_status":"pending_approval","summary":"Travel expense",
            "expected_impact":"Posts Dr 5100 / Cr 2100","currency_code":"SAR","amount_minor":"1250050",
            "version":3,"maker_user_id":"$MAKER_UID","maker_name":"Maker Ali",
            "checker_user_id":null,"checker_name":null,"decision_note":null,
            "created_at_utc":"2026-02-01T10:00:00Z","decided_at_utc":null,
            "can_current_actor_decide":true,"supports_reject":true,"reject_block_reason":null
        },
        {
            "id":"$APPROVAL_2_ID","source":"domain_document","document_type":"depreciation_run",
            "entity_table":"depreciation_runs","document_id":"$DOC_1_ID","document_number":"DEP-2026-0002",
            "status":"pending","workflow_status":"draft","summary":"Monthly depreciation",
            "expected_impact":"Posts depreciation journal","currency_code":"SAR","amount_minor":"99999999999999999999",
            "version":1,"maker_user_id":"$MAKER_UID","maker_name":"Self Maker",
            "checker_user_id":null,"checker_name":null,"decision_note":null,
            "created_at_utc":"2026-02-01T10:05:00Z","decided_at_utc":null,
            "can_current_actor_decide":false,"supports_reject":false,"reject_block_reason":"Domain run cannot be rejected from inbox."
        }
    ]"""
    }

    private fun client(transport: FakeGovernanceTransport): MizanBackendRestClient =
        MizanBackendRestClient(
            baseUrlProvider = { "https://api.mizan.test" },
            bearerTokenProvider = { "test-bearer-token-c2-123456" },
            transport = transport
        )

    @Test
    fun loadsApprovalsAndRbacCatalogWithExactQueryParamsAndIntegerMinorString() = runTest {
        val transport = FakeGovernanceTransport()
        val vm = GovernanceCloudViewModel(client(transport))

        val res = vm.loadApprovalsOnline(
            company = cloudCompanyA,
            accountingEntityId = ENTITY_A_ID,
            uid = UID_A,
            launchMode = AppLaunchMode.CLOUD,
            activeCloudEntity = entityA,
            status = "pending",
            documentType = "expense_claim",
            mine = true,
            limit = 25,
            offset = 0
        )

        assertTrue(res.isSuccess)
        val st = vm.uiState.value
        assertEquals(2, st.approvals.size)
        assertEquals("1250050", st.approvals[0].amountMinor)
        assertEquals("99999999999999999999", st.approvals[1].amountMinor)
        assertEquals(187, st.rbacCatalog?.canonicalCount)
        assertTrue(st.hasPermission("approval.approve"))
        val listReq = transport.requests.firstOrNull { it.url.contains("/approvals?") }
        assertNotNull(listReq)
        assertTrue(listReq!!.url.contains("status=pending"))
        assertTrue(listReq.url.contains("document_type=expense_claim"))
        assertTrue(listReq.url.contains("mine=true"))
        assertTrue(listReq.url.contains("limit=25"))
        assertTrue(listReq.url.contains("offset=0"))
    }

    @Test
    fun missingApprovalReadPermissionFailsClosedWithoutListGet() = runTest {
        val transport = FakeGovernanceTransport().apply {
            roleCode = "operator"
            permissionsJson = NO_GOVERNANCE_PERMS_JSON
        }
        val vm = GovernanceCloudViewModel(client(transport))

        val res = vm.loadApprovalsOnline(cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA)
        assertTrue(res.isFailure)
        assertEquals("FORBIDDEN", vm.uiState.value.approvalsErrorCode)
        assertTrue(transport.requests.none { it.url.contains("/approvals") })
        assertTrue(transport.requests.none { it.url.endsWith("/rbac/catalog") })
    }

    @Test
    fun decideApproveSignsWithCanonicalHashAndRefreshesOnlyAfterSuccess() = runTest {
        val transport = FakeGovernanceTransport()
        val vm = GovernanceCloudViewModel(client(transport))
        vm.loadApprovalsOnline(cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA)
        val getsBefore = transport.requests.count { it.url.contains("/approvals?") }

        val res = vm.decideApprovalOnline(
            company = cloudCompanyA,
            accountingEntityId = ENTITY_A_ID,
            uid = UID_A,
            launchMode = AppLaunchMode.CLOUD,
            activeCloudEntity = entityA,
            approvalId = APPROVAL_1_ID,
            decision = "approve",
            note = "Verified receipt",
            expectedVersion = 3,
            idempotencyKey = "idem-apr-approve-001"
        )

        assertTrue(res.isSuccess)
        val postReq = transport.requests.single { it.method == "POST" && it.url.endsWith("/approvals/$APPROVAL_1_ID/decide") }
        val expectedCanonical = MizanCanonicalRequestHashV1.compute(
            method = "POST",
            path = "/api/v1/entities/$ENTITY_A_ID/approvals/$APPROVAL_1_ID/decide",
            accountingEntityId = ENTITY_A_ID,
            payload = json.parseToJsonElement(postReq.bodyJson!!).jsonObject,
            expectedVersion = 3
        )
        assertEquals("idem-apr-approve-001", postReq.headers["Idempotency-Key"])
        assertEquals(expectedCanonical.requestHash, postReq.headers["X-Request-Hash"])
        assertEquals("1", postReq.headers["X-Request-Hash-Version"])
        assertEquals(getsBefore + 1, transport.requests.count { it.url.contains("/approvals?") })
        assertNotNull(vm.uiState.value.lastDecisionSuccessMessage)
    }

    @Test
    fun decideRejectEnforcesMinThreeCharNoteLocallyAndSendsValidReject() = runTest {
        val transport = FakeGovernanceTransport()
        val vm = GovernanceCloudViewModel(client(transport))
        vm.loadApprovalsOnline(cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA)

        val bad = vm.decideApprovalOnline(
            cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA,
            approvalId = APPROVAL_1_ID, decision = "reject", note = "no"
        )
        assertTrue(bad.isFailure)
        assertEquals("VALIDATION_FAILED", vm.uiState.value.decisionErrorCode)
        assertTrue(transport.requests.none { it.method == "POST" })

        val ok = vm.decideApprovalOnline(
            cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA,
            approvalId = APPROVAL_1_ID, decision = "reject", note = "Missing invoice copy",
            idempotencyKey = "idem-apr-reject-001"
        )
        assertTrue(ok.isSuccess)
        val postReq = transport.requests.single { it.method == "POST" }
        assertTrue(postReq.bodyJson!!.contains(""""decision":"reject""""))
        assertTrue(postReq.bodyJson!!.contains(""""expected_version":3"""))
    }

    @Test
    fun makerCheckerAndUnsupportedRejectBlockLocallyWithZeroPosts() = runTest {
        val transport = FakeGovernanceTransport()
        val vm = GovernanceCloudViewModel(client(transport))
        vm.loadApprovalsOnline(cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA)

        val makerBlocked = vm.decideApprovalOnline(
            cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA,
            approvalId = APPROVAL_2_ID, decision = "approve", note = "self approve"
        )
        assertTrue(makerBlocked.isFailure)
        assertEquals("FORBIDDEN", vm.uiState.value.decisionErrorCode)
        assertTrue(transport.requests.none { it.method == "POST" })

        // Now test supportsReject == false when actor CAN decide
        transport.approvalsItemsJson = """[{
            "id":"$APPROVAL_2_ID","source":"domain_document","document_type":"depreciation_run",
            "entity_table":"depreciation_runs","document_id":"$DOC_1_ID","document_number":"DEP-2026-0002",
            "status":"pending","workflow_status":"draft","summary":"Monthly depreciation",
            "expected_impact":"Posts journal","currency_code":"SAR","amount_minor":"5000",
            "version":2,"maker_user_id":"$MAKER_UID","maker_name":"Maker Ali",
            "checker_user_id":null,"checker_name":null,"decision_note":null,
            "created_at_utc":"2026-02-01T10:05:00Z","decided_at_utc":null,
            "can_current_actor_decide":true,"supports_reject":false,"reject_block_reason":"Cannot reject depreciation run."
        }]"""
        vm.loadApprovalsOnline(cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA)

        val rejectBlocked = vm.decideApprovalOnline(
            cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA,
            approvalId = APPROVAL_2_ID, decision = "reject", note = "Please reject"
        )
        assertTrue(rejectBlocked.isFailure)
        assertEquals("CONFLICT", vm.uiState.value.decisionErrorCode)
        assertEquals("Cannot reject depreciation run.", vm.uiState.value.decisionErrorMessage)
        assertTrue(transport.requests.none { it.method == "POST" })
    }

    @Test
    fun readOnlyRbacRoleBlocksDecideAndSubmitWithZeroPosts() = runTest {
        val transport = FakeGovernanceTransport().apply {
            roleCode = "accountant"
            permissionsJson = READ_ONLY_PERMS_JSON
        }
        val vm = GovernanceCloudViewModel(client(transport))
        val loadRes = vm.loadApprovalsOnline(cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA)
        assertTrue(loadRes.isSuccess)
        assertFalse(vm.uiState.value.hasPermission("approval.approve"))
        assertFalse(vm.uiState.value.hasPermission("approval.reject"))
        assertFalse(vm.uiState.value.hasPermission("approval.submit"))

        val decRes = vm.decideApprovalOnline(
            cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA,
            approvalId = APPROVAL_1_ID, decision = "approve"
        )
        val subRes = vm.submitApprovalRequestOnline(
            cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA,
            documentType = "expense_claim", documentId = DOC_1_ID
        )
        assertTrue(decRes.isFailure)
        assertTrue(subRes.isFailure)
        assertEquals("FORBIDDEN", vm.uiState.value.decisionErrorCode)
        assertTrue(transport.requests.none { it.method == "POST" })
    }

    @Test
    fun serverConflictStaleVersionAndAlreadyDecidedArePreservedWithoutRefresh() = runTest {
        val transport = FakeGovernanceTransport()
        val vm = GovernanceCloudViewModel(client(transport))
        vm.loadApprovalsOnline(cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA)
        val getsBefore = transport.requests.count { it.url.contains("/approvals?") }

        transport.decideOverride = 409 to """{"ok":false,"error":{"code":"STALE_VERSION","message":"Version conflict on approval item."}}"""
        val res1 = vm.decideApprovalOnline(
            cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA,
            approvalId = APPROVAL_1_ID, decision = "approve", idempotencyKey = "idem-stale-ver-001"
        )
        assertTrue(res1.isFailure)
        assertEquals("STALE_VERSION", vm.uiState.value.decisionErrorCode)
        assertNull(vm.uiState.value.lastDecisionSuccessMessage)
        assertEquals(getsBefore, transport.requests.count { it.url.contains("/approvals?") })

        transport.decideOverride = 409 to """{"ok":false,"error":{"code":"CONFLICT","message":"Approval request already decided.","details":{"conflict_reason":"APPROVAL_ALREADY_DECIDED"}}}"""
        val res2 = vm.decideApprovalOnline(
            cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA,
            approvalId = APPROVAL_1_ID, decision = "approve", idempotencyKey = "idem-already-dec-001"
        )
        assertTrue(res2.isFailure)
        assertEquals("CONFLICT", vm.uiState.value.decisionErrorCode)
        assertEquals(getsBefore, transport.requests.count { it.url.contains("/approvals?") })
    }

    @Test
    fun submitApprovalRequestValidatesAndSignsCanonicalHash() = runTest {
        val transport = FakeGovernanceTransport()
        val vm = GovernanceCloudViewModel(client(transport))

        val badUuid = vm.submitApprovalRequestOnline(
            cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA,
            documentType = "expense_claim", documentId = "not-a-uuid"
        )
        assertTrue(badUuid.isFailure)
        assertEquals("VALIDATION_FAILED", vm.uiState.value.decisionErrorCode)
        assertTrue(transport.requests.isEmpty())

        val ok = vm.submitApprovalRequestOnline(
            cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA,
            documentType = "expense_claim", documentId = DOC_1_ID,
            note = "Please review",
            idempotencyKey = "idem-submit-apr-001"
        )
        assertTrue(ok.isSuccess)
        val postReq = transport.requests.single { it.method == "POST" && it.url.endsWith("/approvals/submit") }
        val expectedCanonical = MizanCanonicalRequestHashV1.compute(
            method = "POST",
            path = "/api/v1/entities/$ENTITY_A_ID/approvals/submit",
            accountingEntityId = ENTITY_A_ID,
            payload = json.parseToJsonElement(postReq.bodyJson!!).jsonObject
        )
        assertEquals(expectedCanonical.requestHash, postReq.headers["X-Request-Hash"])
        assertEquals("idem-submit-apr-001", postReq.headers["Idempotency-Key"])
    }

    @Test
    fun auditEventsReadsEventsArrayWithPaginationAndFailsClosed() = runTest {
        val transport = FakeGovernanceTransport()
        val vm = GovernanceCloudViewModel(client(transport))

        val ok = vm.loadAuditEventsOnline(
            cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA,
            limit = 25, offset = 25
        )
        assertTrue(ok.isSuccess)
        val st = vm.uiState.value
        assertEquals(1, st.auditEvents.size)
        assertEquals(42, st.auditTotalCount)
        assertEquals("approval.approved", st.auditEvents[0].action)
        val req = transport.requests.first { it.url.contains("/audit-events?") }
        assertTrue(req.url.contains("limit=25"))
        assertTrue(req.url.contains("offset=25"))

        // Fail-closed when response omits `events` array (e.g. sends `items` instead)
        transport.auditEventsResponseOverride = 200 to """{"ok":true,"data":{"accounting_entity_id":"$ENTITY_A_ID","items":[]}}"""
        val bad = vm.loadAuditEventsOnline(cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA)
        assertTrue(bad.isFailure)
        assertEquals("INVALID_LIST_RESPONSE", vm.uiState.value.auditErrorCode)

        // Missing audit_event.read blocks with zero GET /audit-events
        val transportDenied = FakeGovernanceTransport().apply {
            roleCode = "operator"
            permissionsJson = NO_GOVERNANCE_PERMS_JSON
        }
        val vmDenied = GovernanceCloudViewModel(client(transportDenied))
        val deniedRes = vmDenied.loadAuditEventsOnline(cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA)
        assertTrue(deniedRes.isFailure)
        assertEquals("FORBIDDEN", vmDenied.uiState.value.auditErrorCode)
        assertTrue(transportDenied.requests.none { it.url.contains("/audit-events") })
    }

    @Test
    fun strictIsolationEntitySwitchWipingAndStaleMutationFencing() = runTest {
        val transport = FakeGovernanceTransport()
        val vm = GovernanceCloudViewModel(client(transport))

        // LOCAL / DEMO / UNCONFIGURED / blank UID / owner mismatch
        assertTrue(vm.loadApprovalsOnline(localCompany, ENTITY_A_ID, UID_A, AppLaunchMode.LOCAL, entityA).isFailure)
        assertEquals(MizanBackendRestClient.ERR_STANDALONE_ISOLATED, vm.uiState.value.guardErrorCode)
        assertTrue(vm.loadApprovalsOnline(cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.UNCONFIGURED, null).isFailure)
        assertEquals("CLOUD_ENTITY_CONTEXT_REQUIRED", vm.uiState.value.guardErrorCode)
        assertTrue(vm.loadApprovalsOnline(cloudCompanyA, ENTITY_A_ID, "", AppLaunchMode.CLOUD, entityA).isFailure)
        assertEquals("UNAUTHENTICATED_UID", vm.uiState.value.guardErrorCode)
        assertTrue(vm.loadApprovalsOnline(cloudCompanyA, ENTITY_A_ID, UID_B, AppLaunchMode.CLOUD, entityA).isFailure)
        assertEquals("CLOUD_ENTITY_OWNER_MISMATCH", vm.uiState.value.guardErrorCode)
        assertTrue(transport.requests.isEmpty())

        // Load Entity A then switch to Entity B -> wipes state
        assertTrue(vm.loadApprovalsOnline(cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA).isSuccess)
        assertTrue(vm.loadAuditEventsOnline(cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA).isSuccess)
        assertEquals(2, vm.uiState.value.approvals.size)
        assertEquals(1, vm.uiState.value.auditEvents.size)

        // Start in-flight mutation on A, switch to B before completing -> stale response cancelled
        transport.mutationStarted = CompletableDeferred()
        transport.mutationGate = CompletableDeferred()
        val deferredDecision = async {
            vm.decideApprovalOnline(
                cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA,
                approvalId = APPROVAL_1_ID, decision = "approve", idempotencyKey = "idem-fence-001"
            )
        }
        transport.mutationStarted!!.await()
        vm.clearOnEntitySwitchOrSignOut()
        transport.mutationGate!!.complete(Unit)

        var cancelled = false
        try {
            deferredDecision.await()
        } catch (_: CancellationException) {
            cancelled = true
        }
        assertTrue(cancelled)
        assertTrue(vm.uiState.value.approvals.isEmpty())
        assertTrue(vm.uiState.value.auditEvents.isEmpty())
        assertNull(vm.uiState.value.rbacCatalog)
        assertNull(vm.uiState.value.lastDecisionSuccessMessage)

        // Confirm Room v8 schema hash untouched
        val schemaFile = listOf(
            File("schemas/com.example.data.local.MizanDatabase/8.json"),
            File("app/schemas/com.example.data.local.MizanDatabase/8.json")
        ).firstOrNull { it.exists() }
        if (schemaFile != null) {
            val sha = MessageDigest.getInstance("SHA-256").digest(schemaFile.readBytes())
                .joinToString("") { "%02x".format(it) }
            assertEquals(ROOM_V8_SHA256, sha)
        }
    }
}
