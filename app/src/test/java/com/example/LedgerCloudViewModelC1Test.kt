package com.example

import com.example.data.cloud.MizanBackendRestClient
import com.example.data.cloud.MizanCanonicalRequestHashV1
import com.example.data.cloud.RestCreateAccountPayload
import com.example.data.cloud.RestCreateItemPayload
import com.example.data.cloud.RestDeactivateAccountPayload
import com.example.data.cloud.RestHttpRequest
import com.example.data.cloud.RestHttpResponse
import com.example.data.cloud.RestHttpTransport
import com.example.data.cloud.RestPostDebitNotePayload
import com.example.data.cloud.RestReverseJournalPayload
import com.example.data.cloud.RestUpdateAccountPayload
import com.example.data.cloud.RestUpsertPostingMapPayload
import com.example.data.local.entity.CompanyEntity
import com.example.data.prefs.ActiveCloudEntityState
import com.example.data.prefs.AppLaunchMode
import com.example.ui.viewmodel.LedgerCloudViewModel
import com.example.ui.viewmodel.O2cCloudViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicReference

/**
 * Batch C1 Pure Unit Verification Suite (ViewModel-First — NO Compose / NO Robolectric).
 * Covers LedgerCloudViewModel & O2cCloudViewModel.createItemOnline with deterministic FakeTransport.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class LedgerCloudViewModelC1Test {

    companion object {
        private const val ENTITY_A_ID = "11111111-1111-4111-8111-111111111111"
        private const val ENTITY_B_ID = "22222222-2222-4222-8222-222222222222"
        private const val WORKSPACE_A_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
        private const val PERIOD_1_ID = "33333333-3333-4333-8333-333333333333"
        private const val ENTRY_1_ID = "44444444-4444-4444-8444-444444444444"
        private const val ACC_REV_ID = "55555555-5555-4555-8555-555555555555"
        private const val ACC_AP_ID = "66666666-6666-4666-8666-666666666666"
        private const val ACC_OFFSET_ID = "77777777-7777-4777-8777-777777777777"
        private const val SUP_1_ID = "88888888-8888-4888-8888-888888888888"
        private const val UOM_1_ID = "99999999-9999-4999-8999-999999999999"
        private const val UID_A = "uid-owner-alpha"
        private const val UID_B = "uid-owner-beta"
        private val HEX_64 = Regex("^[0-9a-f]{64}$")
        private const val FULL_PERMS_JSON = """[
            "journal_entry.read","journal_entry.post","journal_entry.reverse",
            "account.read","account.create","account.update","account.deactivate","account.posting_map.manage",
            "purchase_return.read","purchase_return.post","party_link.read",
            "report.financial.read","uom.read","item.read","item.create"
        ]"""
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
        id = "comp-c1-a",
        legalNameAr = "شركة ألفا",
        legalNameEn = "Alpha Co",
        taxNumber = "300000000000001",
        baseCurrencyCode = "SAR",
        cloudWorkspaceId = WORKSPACE_A_ID,
        isDemo = false
    )

    private val localCompany = CompanyEntity(
        id = "comp-c1-local",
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

    private class DeterministicLedgerTransport(
        private val defaultEntityId: String = ENTITY_A_ID
    ) : RestHttpTransport {
        val requests = CopyOnWriteArrayList<RestHttpRequest>()
        val forcedStatus = AtomicReference<Pair<Int, String>?>(null)
        @Volatile var mutationStarted: CompletableDeferred<Unit>? = null
        @Volatile var mutationGate: CompletableDeferred<Unit>? = null
        @Volatile var itemsListJson: String = """[{"id":"item-1","sku":"SKU-1","name":"Widget","item_type":"stock","uom_id":"$UOM_1_ID","uom_code":"PCS","unit_scale":2,"valuation_method":"fifo","default_unit_price_minor":"5000","is_active":true}]"""
        @Volatile var accountsJson: String = """[
            {"id":"$ACC_REV_ID","accounting_entity_id":"$ENTITY_A_ID","code":"4000","name":"Sales Revenue","account_class":"revenue","normal_side":"credit","currency_code":"SAR","parent_id":null,"is_postable":true,"is_fx_position":false,"is_active":true,"has_postings":false,"version":1,"created_at_utc":"2026-01-01T00:00:00Z"},
            {"id":"$ACC_AP_ID","accounting_entity_id":"$ENTITY_A_ID","code":"2100","name":"AP Control","account_class":"liability","normal_side":"credit","currency_code":"SAR","parent_id":null,"is_postable":true,"is_fx_position":false,"is_active":true,"has_postings":true,"version":2,"created_at_utc":"2026-01-01T00:00:00Z"},
            {"id":"$ACC_OFFSET_ID","accounting_entity_id":"$ENTITY_A_ID","code":"5100","name":"Purchase Allowance","account_class":"expense","normal_side":"debit","currency_code":"SAR","parent_id":null,"is_postable":true,"is_fx_position":false,"is_active":true,"has_postings":false,"version":1,"created_at_utc":"2026-01-01T00:00:00Z"}
        ]"""
        @Volatile var permissionsJson: String = FULL_PERMS_JSON
        @Volatile var journalDetailOverride: Pair<Int, String>? = null
        @Volatile var reverseOverride: Pair<Int, String>? = null
        @Volatile var uomsJson: String = """[
            {"id":"$UOM_1_ID","code":"PCS","name":"Pieces","unit_scale":2}
        ]"""

        override suspend fun execute(request: RestHttpRequest): RestHttpResponse {
            requests += request
            val isMutation = request.method in setOf("POST", "PATCH", "PUT")
            if (isMutation) {
                mutationStarted?.complete(Unit)
                mutationGate?.await()
            }
            forcedStatus.get()?.let { (code, body) ->
                return RestHttpResponse(code, body)
            }
            val url = request.url
            return when {
                request.method == "GET" && url.endsWith("/context") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{
                        "accounting_entity_id":"$defaultEntityId",
                        "accounting_entity_name":"Alpha SAR",
                        "workspace_id":"$WORKSPACE_A_ID",
                        "country_code":null,
                        "base_currency":{"code":"SAR","name":"Saudi Riyal","minor_unit_scale":2,"is_base":true},
                        "currencies":[{"code":"SAR","name":"Saudi Riyal","minor_unit_scale":2,"is_base":true}],
                        "fiscal_periods":[{"id":"$PERIOD_1_ID","period_code":"2026-01","start_date":"2026-01-01","end_date":"2026-01-31","status":"open"}],
                        "actor":{"role_code":"owner","permissions":$permissionsJson}
                    }}"""
                )
                request.method == "GET" && url.contains("/journal-entries?") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{
                        "accounting_entity_id":"$defaultEntityId","total_count":1,"limit":100,"offset":0,
                        "items":[{
                            "id":"$ENTRY_1_ID","document_number":"JE-2026-0001","entry_number":"1",
                            "fiscal_period_id":"$PERIOD_1_ID","fiscal_period_code":"2026-01",
                            "entry_date":"2026-01-10","description":"Opening entry","status":"posted",
                            "reversal_of_id":null,"reversed_by_id":null,"reversed_by_document_number":null,
                            "total_debit_base_minor":"10000","total_credit_base_minor":"10000",
                            "line_count":2,"created_by_user_id":"u-1","created_by_name":"Owner","created_at_utc":"2026-01-10T09:00:00Z"
                        }]
                    }}"""
                )
                request.method == "GET" && url.endsWith("/journal-entries/$ENTRY_1_ID") -> {
                    journalDetailOverride?.let { (code, body) -> return RestHttpResponse(code, body) }
                    RestHttpResponse(
                        200,
                        """{"ok":true,"data":{
                            "id":"$ENTRY_1_ID","document_number":"JE-2026-0001","entry_number":"1",
                            "fiscal_period_id":"$PERIOD_1_ID","fiscal_period_code":"2026-01",
                            "entry_date":"2026-01-10","description":"Opening entry","status":"posted",
                            "reversal_of_id":null,"reversed_by_id":null,"reversed_by_document_number":null,
                            "total_debit_base_minor":"10000","total_credit_base_minor":"10000",
                            "line_count":2,"created_by_user_id":"u-1","created_by_name":"Owner","created_at_utc":"2026-01-10T09:00:00Z",
                            "lines":[
                                {"id":"ln-1","line_no":1,"account_id":"$ACC_AP_ID","account_code":"2100","account_name":"AP Control","currency_code":"SAR","amount_minor":"10000","exchange_rate":"1.000000","base_amount_minor":"10000","memo":"Dr"},
                                {"id":"ln-2","line_no":2,"account_id":"$ACC_REV_ID","account_code":"4000","account_name":"Sales Revenue","currency_code":"SAR","amount_minor":"-10000","exchange_rate":"1.000000","base_amount_minor":"-10000","memo":"Cr"}
                            ]
                        }}"""
                    )
                }
                request.method == "POST" && url.endsWith("/journal-entries/$ENTRY_1_ID/reverse") -> {
                    reverseOverride?.let { (code, body) -> return RestHttpResponse(code, body) }
                    RestHttpResponse(
                        201,
                        """{"ok":true,"operation_state":"CLOUD_POSTED","data":{"id":"rev-1","document_number":"JE-2026-0002","replayed":false}}"""
                    )
                }
                request.method == "GET" && url.contains("/accounts") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"accounting_entity_id":"$defaultEntityId","total_count":3,"limit":200,"offset":0,"items":$accountsJson}}"""
                )
                request.method == "POST" && url.endsWith("/accounts") -> RestHttpResponse(
                    201,
                    """{"ok":true,"data":{"id":"acc-new","code":"4100","version":1}}"""
                )
                request.method == "PATCH" && url.contains("/accounts/") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"id":"$ACC_REV_ID","version":2}}"""
                )
                request.method == "POST" && url.endsWith("/deactivate") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"id":"$ACC_REV_ID","is_active":false,"version":2}}"""
                )
                request.method == "GET" && url.endsWith("/posting-maps") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"accounting_entity_id":"$defaultEntityId","items":[{"id":"pm-1","accounting_entity_id":"$defaultEntityId","mapping_key":"sales_revenue","account_id":"$ACC_REV_ID","account_code":"4000","account_name":"Sales Revenue","account_class":"revenue","is_active":true,"updated_by_user_id":"u-1","updated_at_utc":"2026-01-01T00:00:00Z"}]}}"""
                )
                request.method == "PUT" && url.contains("/posting-maps/") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"id":"pm-1","mapping_key":"sales_revenue","account_id":"$ACC_REV_ID","is_active":true}}"""
                )
                request.method == "GET" && url.endsWith("/supplier-debit-notes") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"accounting_entity_id":"$defaultEntityId","supplier_debit_notes":[]}}"""
                )
                request.method == "POST" && url.endsWith("/debit-notes") -> RestHttpResponse(
                    201,
                    """{"ok":true,"operation_state":"CLOUD_POSTED","data":{"id":"dn-1","document_number":"DN-2026-0001","replayed":false}}"""
                )
                request.method == "GET" && url.endsWith("/suppliers") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"accounting_entity_id":"$defaultEntityId","suppliers":[{"id":"$SUP_1_ID","code":"SUP-1","display_name":"Gulf Supply","is_active":true}]}}"""
                )
                request.method == "GET" && url.contains("/reconciliation/subledger-to-gl") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{
                        "accounting_entity_id":"$defaultEntityId","overall_status":"RECONCILED",
                        "rows":[
                            {"subledger_code":"AR","control_account_mapped":true,"subledger_minor":"0","gl_minor":"0","variance_minor":"0","reconciled":true,"fail_closed_reason":null},
                            {"subledger_code":"AP","control_account_mapped":true,"subledger_minor":"0","gl_minor":"0","variance_minor":"0","reconciled":true,"fail_closed_reason":null},
                            {"subledger_code":"INVENTORY","control_account_mapped":true,"subledger_minor":"0","gl_minor":"0","variance_minor":"0","reconciled":true,"fail_closed_reason":null},
                            {"subledger_code":"CASH","control_account_mapped":true,"subledger_minor":"0","gl_minor":"0","variance_minor":"0","reconciled":true,"fail_closed_reason":null}
                        ]
                    }}"""
                )
                request.method == "GET" && url.endsWith("/uoms") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"accounting_entity_id":"$defaultEntityId","items":$uomsJson}}"""
                )
                request.method == "GET" && url.contains("/items") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":$itemsListJson}"""
                )
                request.method == "POST" && url.endsWith("/items") -> RestHttpResponse(
                    201,
                    """{"ok":true,"operation_state":"CLOUD_POSTED","data":{"id":"item-2","document_number":"SKU-2","replayed":false}}"""
                )
                request.method == "GET" && (
                    url.contains("/customers") || url.contains("/warehouses") ||
                        url.contains("/sales-invoices") || url.contains("/sales-returns") ||
                        url.contains("/cash-receipts") || url.contains("/allocations") ||
                        url.contains("/cash-accounts") || url.contains("/bank-accounts")
                    ) -> RestHttpResponse(200, """{"ok":true,"data":[]}""")
                else -> RestHttpResponse(404, """{"ok":false,"error":{"code":"NOT_FOUND","message":"Unmocked route: ${request.method} $url"}}""")
            }
        }
    }

    private fun newClient(transport: DeterministicLedgerTransport): MizanBackendRestClient =
        MizanBackendRestClient(
            baseUrlProvider = { "https://api.mizan.test" },
            bearerTokenProvider = { "test-bearer-token-c1-123456" },
            transport = transport
        )

    @Test
    fun strictIsolationAndGuardChecksBlockWithoutNetworkCalls() = runTest {
        val transport = DeterministicLedgerTransport()
        val vm = LedgerCloudViewModel(newClient(transport))

        // LOCAL mode
        assertTrue(vm.loadWorkspace(localCompany, ENTITY_A_ID, UID_A, AppLaunchMode.LOCAL, entityA).isFailure)
        assertEquals(MizanBackendRestClient.ERR_STANDALONE_ISOLATED, vm.uiState.value.errorCode)

        // DEMO mode
        assertTrue(vm.loadWorkspace(cloudCompanyA.copy(isDemo = true), ENTITY_A_ID, UID_A, AppLaunchMode.DEMO, entityA).isFailure)
        assertEquals(MizanBackendRestClient.ERR_STANDALONE_ISOLATED, vm.uiState.value.errorCode)

        // UNCONFIGURED with cloud-linked company and null activeCloudEntity
        assertTrue(vm.loadWorkspace(cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.UNCONFIGURED, null).isFailure)
        assertEquals("CLOUD_ENTITY_CONTEXT_REQUIRED", vm.uiState.value.errorCode)

        // Blank UID
        assertTrue(vm.loadWorkspace(cloudCompanyA, ENTITY_A_ID, "", AppLaunchMode.CLOUD, entityA).isFailure)
        assertEquals("UNAUTHENTICATED_UID", vm.uiState.value.errorCode)

        // Mismatched entityId
        assertTrue(vm.loadWorkspace(cloudCompanyA, ENTITY_B_ID, UID_A, AppLaunchMode.CLOUD, entityA).isFailure)
        assertEquals("CLOUD_ENTITY_CONTEXT_REQUIRED", vm.uiState.value.errorCode)

        // Mismatched ownerUid
        assertTrue(vm.loadWorkspace(cloudCompanyA, ENTITY_A_ID, UID_B, AppLaunchMode.CLOUD, entityA).isFailure)
        assertEquals("CLOUD_ENTITY_OWNER_MISMATCH", vm.uiState.value.errorCode)

        assertEquals(0, transport.requests.size)
        vm.clearOnEntitySwitchOrSignOut()
    }

    @Test
    fun loadWorkspaceAndMutationsUseExactWireFormatsAndRequestHash() = runTest {
        val transport = DeterministicLedgerTransport()
        val vm = LedgerCloudViewModel(newClient(transport))

        val loaded = vm.loadWorkspace(cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA)
        assertTrue(loaded.isSuccess)
        assertEquals("SAR", vm.uiState.value.entityContext?.baseCurrency?.code)
        assertEquals(1, vm.uiState.value.journalEntries.size)
        assertTrue(vm.uiState.value.journalEntries.first().isBalanced)
        assertEquals(3, vm.uiState.value.accounts.size)
        assertEquals(1, vm.uiState.value.postingMaps.size)
        assertEquals("RECONCILED", vm.uiState.value.reconciliation?.overallStatus)

        // Journal detail load
        val detail = vm.loadJournalEntryDetailOnline(cloudCompanyA, ENTITY_A_ID, ENTRY_1_ID, UID_A, AppLaunchMode.CLOUD, entityA)
        assertTrue(detail.isSuccess)
        assertEquals(2, detail.getOrThrow().size)

        // Reverse journal entry (envelope signed command)
        val revRes = vm.reverseJournalEntryOnline(
            cloudCompanyA,
            ENTITY_A_ID,
            ENTRY_1_ID,
            RestReverseJournalPayload(PERIOD_1_ID, "2026-01-12", "Correction reversal"),
            UID_A,
            AppLaunchMode.CLOUD,
            entityA,
            idempotencyKey = "test-rev-key-0001"
        )
        assertTrue(revRes.isSuccess)
        val revReq = transport.requests.last { it.method == "POST" && it.url.endsWith("/reverse") }
        assertTrue(HEX_64.matches(revReq.headers["X-Request-Hash"].orEmpty()))
        assertEquals("test-rev-key-0001", revReq.headers["Idempotency-Key"])
        val revObj = json.parseToJsonElement(revReq.bodyJson!!).jsonObject
        assertEquals("\"CLOUD_LINKED_ONLINE_CENTRAL\"", revObj["execution_mode"].toString())
        assertTrue(revObj.containsKey("payload"))

        // Create account (raw signed JSON — NO envelope wrapper)
        val createAccRes = vm.createAccountOnline(
            cloudCompanyA,
            ENTITY_A_ID,
            RestCreateAccountPayload("4100", "Service Rev", "revenue", "credit", "SAR"),
            UID_A,
            AppLaunchMode.CLOUD,
            entityA,
            idempotencyKey = "test-acc-create-01"
        )
        assertTrue(createAccRes.isSuccess)
        val accCreateReq = transport.requests.last { it.method == "POST" && it.url.endsWith("/accounts") }
        val accCreateBody = json.parseToJsonElement(accCreateReq.bodyJson!!).jsonObject
        assertFalse(accCreateBody.containsKey("payload"))
        assertEquals(
            MizanCanonicalRequestHashV1.compute(
                "POST",
                "/api/v1/entities/$ENTITY_A_ID/accounts",
                ENTITY_A_ID,
                accCreateBody,
                expectedVersion = null
            ).requestHash,
            accCreateReq.headers["X-Request-Hash"]
        )

        // Update account (raw signed JSON + expectedVersion hash parity)
        val updAccRes = vm.updateAccountOnline(
            cloudCompanyA,
            ENTITY_A_ID,
            ACC_REV_ID,
            RestUpdateAccountPayload(expected_version = 1, name = "Sales Revenue Updated"),
            clearParent = false,
            uid = UID_A,
            launchMode = AppLaunchMode.CLOUD,
            activeCloudEntity = entityA,
            idempotencyKey = "test-acc-update-01"
        )
        assertTrue(updAccRes.isSuccess)
        val accUpdReq = transport.requests.last { it.method == "PATCH" && it.url.endsWith("/accounts/$ACC_REV_ID") }
        val accUpdBody = json.parseToJsonElement(accUpdReq.bodyJson!!).jsonObject
        assertEquals(
            MizanCanonicalRequestHashV1.compute(
                "PATCH",
                "/api/v1/entities/$ENTITY_A_ID/accounts/$ACC_REV_ID",
                ENTITY_A_ID,
                accUpdBody,
                expectedVersion = 1
            ).requestHash,
            accUpdReq.headers["X-Request-Hash"]
        )

        // Deactivate account (raw signed JSON + expectedVersion hash parity)
        val deactRes = vm.deactivateAccountOnline(
            cloudCompanyA,
            ENTITY_A_ID,
            ACC_REV_ID,
            RestDeactivateAccountPayload(expected_version = 2, reason = "No longer used"),
            UID_A,
            AppLaunchMode.CLOUD,
            entityA,
            idempotencyKey = "test-acc-deact-01"
        )
        assertTrue(deactRes.isSuccess)
        val deactReq = transport.requests.last { it.method == "POST" && it.url.endsWith("/deactivate") }
        val deactBody = json.parseToJsonElement(deactReq.bodyJson!!).jsonObject
        assertEquals(
            MizanCanonicalRequestHashV1.compute(
                "POST",
                "/api/v1/entities/$ENTITY_A_ID/accounts/$ACC_REV_ID/deactivate",
                ENTITY_A_ID,
                deactBody,
                expectedVersion = 2
            ).requestHash,
            deactReq.headers["X-Request-Hash"]
        )

        // Upsert posting map (invalid key rejected fail-closed; valid key uses PUT raw signed JSON)
        assertTrue(
            vm.upsertPostingMapOnline(
                cloudCompanyA, ENTITY_A_ID, "unknown_key", RestUpsertPostingMapPayload(ACC_REV_ID),
                UID_A, AppLaunchMode.CLOUD, entityA
            ).isFailure
        )
        val pmapRes = vm.upsertPostingMapOnline(
            cloudCompanyA, ENTITY_A_ID, "sales_revenue", RestUpsertPostingMapPayload(ACC_REV_ID, true),
            UID_A, AppLaunchMode.CLOUD, entityA, idempotencyKey = "test-pmap-key-01"
        )
        assertTrue(pmapRes.isSuccess)
        val pmapReq = transport.requests.last { it.method == "PUT" }
        assertTrue(HEX_64.matches(pmapReq.headers["X-Request-Hash"].orEmpty()))

        // Pure financial debit note (rejects float amount; valid sends NO item_id)
        assertTrue(
            vm.postDebitNoteOnline(
                cloudCompanyA, ENTITY_A_ID,
                RestPostDebitNotePayload(SUP_1_ID, null, PERIOD_1_ID, null, "2026-01-15", "SAR", "1.000000", "12.50", ACC_AP_ID, ACC_OFFSET_ID, "Allowance"),
                UID_A, AppLaunchMode.CLOUD, entityA
            ).isFailure
        )
        val dnRes = vm.postDebitNoteOnline(
            cloudCompanyA, ENTITY_A_ID,
            RestPostDebitNotePayload(SUP_1_ID, null, PERIOD_1_ID, null, "2026-01-15", "SAR", "1.000000", "2500", ACC_AP_ID, ACC_OFFSET_ID, "Supplier allowance"),
            UID_A, AppLaunchMode.CLOUD, entityA, idempotencyKey = "test-dn-key-0001"
        )
        assertTrue(dnRes.isSuccess)
        val dnReq = transport.requests.last { it.method == "POST" && it.url.endsWith("/debit-notes") }
        assertFalse(dnReq.bodyJson!!.contains("item_id"))
        assertFalse(vm.uiState.value.isSubmitting)
        vm.clearOnEntitySwitchOrSignOut()
    }

    @Test
    fun httpErrorsRetainedAndInFlightMutationFencedOnEntitySwitch() = runTest {
        val transport = DeterministicLedgerTransport()
        val vm = LedgerCloudViewModel(newClient(transport))
        assertTrue(vm.loadWorkspace(cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA).isSuccess)

        // HTTP 403 error retention
        transport.forcedStatus.set(403 to """{"ok":false,"error":{"code":"FORBIDDEN","message":"Role denied."}}""")
        val forbiddenRes = vm.createAccountOnline(
            cloudCompanyA, ENTITY_A_ID,
            RestCreateAccountPayload("4200", "Other", "revenue", "credit", "SAR"),
            UID_A, AppLaunchMode.CLOUD, entityA, idempotencyKey = "test-acc-403-key1"
        )
        assertTrue(forbiddenRes.isFailure)
        assertEquals("FORBIDDEN", vm.uiState.value.errorCode)
        assertFalse(vm.uiState.value.isSubmitting)
        transport.forcedStatus.set(null)

        // Cancellation fencing when switching entity mid-mutation
        val started = CompletableDeferred<Unit>()
        val gate = CompletableDeferred<Unit>()
        transport.mutationStarted = started
        transport.mutationGate = gate
        val deferred = async {
            vm.reverseJournalEntryOnline(
                cloudCompanyA, ENTITY_A_ID, ENTRY_1_ID,
                RestReverseJournalPayload(PERIOD_1_ID, "2026-01-14", "Mid-flight switch"),
                UID_A, AppLaunchMode.CLOUD, entityA, idempotencyKey = "test-fence-key-01"
            )
        }
        try {
            withTimeout(5_000) { started.await() }
            vm.clearOnEntitySwitchOrSignOut()
            gate.complete(Unit)
            val result = try {
                withTimeout(5_000) { deferred.await() }
            } catch (te: TimeoutCancellationException) {
                throw te
            } catch (_: CancellationException) {
                null
            }
            if (result != null) {
                assertTrue(result.isFailure)
            }
            assertNull(vm.uiState.value.lastOutcome)
            assertNull(vm.uiState.value.activeEntityId)
        } finally {
            gate.complete(Unit)
            deferred.cancel()
        }
    }

    @Test
    fun o2cCreateItemOnlineUsesServerUomsAndAccountsFailClosed() = runTest {
        val transport = DeterministicLedgerTransport()
        val vm = O2cCloudViewModel(newClient(transport))
        val ctxRes = vm.loadEntityContextAndSummary(cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA)
        assertTrue(ctxRes.isSuccess)
        assertEquals(1, vm.uiState.value.uoms.size)
        assertEquals(3, vm.uiState.value.ledgerAccounts.size)

        // Rejects unknown UOM and float price fail-closed
        assertTrue(
            vm.createItemOnline(
                cloudCompanyA, ENTITY_A_ID,
                RestCreateItemPayload("SKU-BAD", "Bad UOM", "stock", "uom-fake", "fifo", "1000", null, null, ACC_REV_ID),
                launchMode = AppLaunchMode.CLOUD, activeCloudEntity = entityA
            ).isFailure
        )
        assertEquals("INVALID_UOM_SELECTION", vm.uiState.value.errorCode)

        assertTrue(
            vm.createItemOnline(
                cloudCompanyA, ENTITY_A_ID,
                RestCreateItemPayload("SKU-BAD2", "Bad Price", "stock", UOM_1_ID, "fifo", "10.5", null, null, ACC_REV_ID),
                launchMode = AppLaunchMode.CLOUD, activeCloudEntity = entityA
            ).isFailure
        )
        assertEquals("INVALID_ITEM_PRICE", vm.uiState.value.errorCode)

        // Valid creation refreshes items strictly after Result.isSuccess
        transport.itemsListJson = """[
            {"id":"item-1","sku":"SKU-1","name":"Widget","item_type":"stock","uom_id":"$UOM_1_ID","uom_code":"PCS","unit_scale":2,"valuation_method":"fifo","default_unit_price_minor":"5000","is_active":true},
            {"id":"item-2","sku":"SKU-2","name":"Cable","item_type":"stock","uom_id":"$UOM_1_ID","uom_code":"PCS","unit_scale":2,"valuation_method":"fifo","default_unit_price_minor":"1200","is_active":true}
        ]"""
        val okRes = vm.createItemOnline(
            cloudCompanyA, ENTITY_A_ID,
            RestCreateItemPayload("SKU-2", "Cable", "stock", UOM_1_ID, "fifo", "1200", null, null, ACC_REV_ID),
            idempotencyKey = "test-item-create-01",
            launchMode = AppLaunchMode.CLOUD,
            activeCloudEntity = entityA
        )
        assertTrue(okRes.isSuccess)
        assertEquals(2, vm.uiState.value.items.size)
        vm.clearOnEntitySwitchOrSignOut()
    }

    @Test
    fun o2cCreateItemOnlineRejectsEmptyUomsListFailClosed() = runTest {
        val transport = DeterministicLedgerTransport()
        transport.uomsJson = "[]"
        val vm = O2cCloudViewModel(newClient(transport))
        assertTrue(vm.loadEntityContextAndSummary(cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA).isSuccess)
        assertTrue(vm.uiState.value.uoms.isEmpty())

        val res = vm.createItemOnline(
            cloudCompanyA, ENTITY_A_ID,
            RestCreateItemPayload("SKU-NO-UOM", "No UOM", "stock", UOM_1_ID, "fifo", "1000", null, null, ACC_REV_ID),
            launchMode = AppLaunchMode.CLOUD, activeCloudEntity = entityA
        )
        assertTrue(res.isFailure)
        assertEquals("UOM_OPTIONS_REQUIRED", vm.uiState.value.errorCode)
        assertTrue(transport.requests.none { it.method == "POST" && it.url.endsWith("/items") })
        vm.clearOnEntitySwitchOrSignOut()
    }

    @Test
    fun o2cCreateItemOnlineRejectsEmptyAccountsListFailClosed() = runTest {
        val transport = DeterministicLedgerTransport()
        transport.accountsJson = "[]"
        val vm = O2cCloudViewModel(newClient(transport))
        assertTrue(vm.loadEntityContextAndSummary(cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA).isSuccess)
        assertTrue(vm.uiState.value.ledgerAccounts.isEmpty())

        val res = vm.createItemOnline(
            cloudCompanyA, ENTITY_A_ID,
            RestCreateItemPayload("SKU-NO-ACC", "No Acc", "stock", UOM_1_ID, "fifo", "1000", null, null, ACC_REV_ID),
            launchMode = AppLaunchMode.CLOUD, activeCloudEntity = entityA
        )
        assertTrue(res.isFailure)
        assertEquals("ACCOUNTS_REQUIRED", vm.uiState.value.errorCode)
        assertTrue(transport.requests.none { it.method == "POST" && it.url.endsWith("/items") })
        vm.clearOnEntitySwitchOrSignOut()
    }

    @Test
    fun o2cCreateItemOnlineRejectsInvalidRevenueAndOptionalAccountsFailClosed() = runTest {
        val transport = DeterministicLedgerTransport()
        transport.accountsJson = """[
            {"id":"$ACC_REV_ID","accounting_entity_id":"$ENTITY_A_ID","code":"4000","name":"Inactive Rev","account_class":"revenue","normal_side":"credit","currency_code":"SAR","parent_id":null,"is_postable":true,"is_fx_position":false,"is_active":false,"has_postings":false,"version":1,"created_at_utc":"2026-01-01T00:00:00Z"},
            {"id":"$ACC_AP_ID","accounting_entity_id":"$ENTITY_A_ID","code":"2100","name":"AP Control","account_class":"liability","normal_side":"credit","currency_code":"SAR","parent_id":null,"is_postable":true,"is_fx_position":false,"is_active":true,"has_postings":false,"version":1,"created_at_utc":"2026-01-01T00:00:00Z"},
            {"id":"$ACC_OFFSET_ID","accounting_entity_id":"$ENTITY_A_ID","code":"4010","name":"Group Rev","account_class":"revenue","normal_side":"credit","currency_code":"SAR","parent_id":null,"is_postable":false,"is_fx_position":false,"is_active":true,"has_postings":false,"version":1,"created_at_utc":"2026-01-01T00:00:00Z"},
            {"id":"acc-rev-ok","accounting_entity_id":"$ENTITY_A_ID","code":"4020","name":"Valid Rev","account_class":"revenue","normal_side":"credit","currency_code":"SAR","parent_id":null,"is_postable":true,"is_fx_position":false,"is_active":true,"has_postings":false,"version":1,"created_at_utc":"2026-01-01T00:00:00Z"}
        ]"""
        val vm = O2cCloudViewModel(newClient(transport))
        assertTrue(vm.loadEntityContextAndSummary(cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA).isSuccess)

        listOf(
            "acc-missing",
            ACC_REV_ID,
            ACC_AP_ID,
            ACC_OFFSET_ID
        ).forEach { badRevId ->
            val res = vm.createItemOnline(
                cloudCompanyA, ENTITY_A_ID,
                RestCreateItemPayload("SKU-BAD-REV", "Bad Rev", "stock", UOM_1_ID, "fifo", "1000", null, null, badRevId),
                launchMode = AppLaunchMode.CLOUD, activeCloudEntity = entityA
            )
            assertTrue("Expected failure for revenue account $badRevId", res.isFailure)
            assertEquals("INVALID_ACCOUNT_SELECTION", vm.uiState.value.errorCode)
        }

        // Non-blank invalid optional inventory_account_id and cogs_account_id rejected
        assertTrue(
            vm.createItemOnline(
                cloudCompanyA, ENTITY_A_ID,
                RestCreateItemPayload("SKU-BAD-INV", "Bad Inv", "stock", UOM_1_ID, "fifo", "1000", ACC_REV_ID, null, "acc-rev-ok"),
                launchMode = AppLaunchMode.CLOUD, activeCloudEntity = entityA
            ).isFailure
        )
        assertEquals("INVALID_ACCOUNT_SELECTION", vm.uiState.value.errorCode)
        assertTrue(
            vm.createItemOnline(
                cloudCompanyA, ENTITY_A_ID,
                RestCreateItemPayload("SKU-BAD-COGS", "Bad COGS", "stock", UOM_1_ID, "fifo", "1000", null, "acc-cogs-missing", "acc-rev-ok"),
                launchMode = AppLaunchMode.CLOUD, activeCloudEntity = entityA
            ).isFailure
        )
        assertEquals("INVALID_ACCOUNT_SELECTION", vm.uiState.value.errorCode)
        assertTrue(transport.requests.none { it.method == "POST" && it.url.endsWith("/items") })
        vm.clearOnEntitySwitchOrSignOut()
    }

    @Test
    fun o2cCreateItemOnlineRejectsInvalidUomScaleFailClosed() = runTest {
        val transport = DeterministicLedgerTransport()
        transport.uomsJson = """[
            {"id":"uom-null-scale","code":"BAD1","name":"Null Scale","unit_scale":null},
            {"id":"uom-big-scale","code":"BAD2","name":"Big Scale","unit_scale":7}
        ]"""
        val vm = O2cCloudViewModel(newClient(transport))
        assertTrue(vm.loadEntityContextAndSummary(cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA).isSuccess)

        listOf("uom-unknown", "uom-null-scale", "uom-big-scale").forEach { badUom ->
            val res = vm.createItemOnline(
                cloudCompanyA, ENTITY_A_ID,
                RestCreateItemPayload("SKU-BAD-UOM", "Bad UOM", "stock", badUom, "fifo", "1000", null, null, ACC_REV_ID),
                launchMode = AppLaunchMode.CLOUD, activeCloudEntity = entityA
            )
            assertTrue("Expected failure for uom $badUom", res.isFailure)
            assertEquals("INVALID_UOM_SELECTION", vm.uiState.value.errorCode)
        }
        assertTrue(transport.requests.none { it.method == "POST" && it.url.endsWith("/items") })
        vm.clearOnEntitySwitchOrSignOut()
    }

    @Test
    fun reversalBlocksMissingPermissionAndRetains403And409Errors() = runTest {
        // 1) Loaded context lacking journal_entry.reverse blocks in ViewModel with zero POST /reverse
        val noPermTransport = DeterministicLedgerTransport()
        noPermTransport.permissionsJson = """["journal_entry.read","account.read"]"""
        val noPermVm = LedgerCloudViewModel(newClient(noPermTransport))
        assertTrue(noPermVm.loadWorkspace(cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA).isSuccess)

        val deniedLocal = noPermVm.reverseJournalEntryOnline(
            cloudCompanyA, ENTITY_A_ID, ENTRY_1_ID,
            RestReverseJournalPayload(PERIOD_1_ID, "2026-01-12", "Unauthorized reversal"),
            UID_A, AppLaunchMode.CLOUD, entityA, idempotencyKey = "test-rev-noperm-01"
        )
        assertTrue(deniedLocal.isFailure)
        assertEquals("FORBIDDEN", noPermVm.uiState.value.errorCode)
        assertNull(noPermVm.uiState.value.lastOutcome)
        assertFalse(noPermVm.uiState.value.isSubmitting)
        assertTrue(noPermTransport.requests.none { it.method == "POST" && it.url.endsWith("/reverse") })
        noPermVm.clearOnEntitySwitchOrSignOut()

        // 2) Direct call without loaded context hits backend 403 FORBIDDEN -> retained, no refresh
        val serverErrTransport = DeterministicLedgerTransport()
        val vm = LedgerCloudViewModel(newClient(serverErrTransport))
        serverErrTransport.reverseOverride = 403 to """{"ok":false,"error":{"code":"FORBIDDEN","message":"Missing permission."}}"""
        val deniedServer = vm.reverseJournalEntryOnline(
            cloudCompanyA, ENTITY_A_ID, ENTRY_1_ID,
            RestReverseJournalPayload(PERIOD_1_ID, "2026-01-12", "Server 403 reversal"),
            UID_A, AppLaunchMode.CLOUD, entityA, idempotencyKey = "test-rev-403-key01"
        )
        assertTrue(deniedServer.isFailure)
        assertEquals("FORBIDDEN", vm.uiState.value.errorCode)
        assertNull(vm.uiState.value.lastOutcome)
        assertFalse(vm.uiState.value.isSubmitting)
        assertEquals(1, serverErrTransport.requests.count { it.method == "POST" && it.url.endsWith("/reverse") })
        assertTrue(serverErrTransport.requests.none { it.method == "GET" && it.url.contains("/journal-entries?") })

        // 3) Reversal of already-reversed entry / reversal-of-reversal -> 409 CONFLICT retained, Idempotency & Hash sent
        serverErrTransport.requests.clear()
        serverErrTransport.reverseOverride = 409 to """{"ok":false,"error":{"code":"CONFLICT","message":"Cannot reverse an entry that is already a reversal.","details":{"conflict_reason":"DOUBLE_REVERSAL_FORBIDDEN"}}}"""
        val doubleRev = vm.reverseJournalEntryOnline(
            cloudCompanyA, ENTITY_A_ID, ENTRY_1_ID,
            RestReverseJournalPayload(PERIOD_1_ID, "2026-01-12", "Double reversal attempt"),
            UID_A, AppLaunchMode.CLOUD, entityA, idempotencyKey = "test-rev-409-dbl01"
        )
        assertTrue(doubleRev.isFailure)
        assertEquals("CONFLICT", vm.uiState.value.errorCode)
        assertNull(vm.uiState.value.lastOutcome)
        assertFalse(vm.uiState.value.isSubmitting)
        val dblReq = serverErrTransport.requests.single { it.method == "POST" && it.url.endsWith("/reverse") }
        assertEquals("test-rev-409-dbl01", dblReq.headers["Idempotency-Key"])
        assertTrue(HEX_64.matches(dblReq.headers["X-Request-Hash"].orEmpty()))
        assertTrue(serverErrTransport.requests.none { it.method == "GET" && it.url.contains("/journal-entries?") })

        // 3b) ALREADY_REVERSED DB constraint/trigger -> 409 CONFLICT retained
        serverErrTransport.requests.clear()
        serverErrTransport.reverseOverride = 409 to """{"ok":false,"error":{"code":"CONFLICT","message":"Journal entry already reversed.","details":{"conflict_reason":"ALREADY_REVERSED","sqlstate":"23505"}}}"""
        val alreadyRev = vm.reverseJournalEntryOnline(
            cloudCompanyA, ENTITY_A_ID, ENTRY_1_ID,
            RestReverseJournalPayload(PERIOD_1_ID, "2026-01-12", "Already reversed attempt"),
            UID_A, AppLaunchMode.CLOUD, entityA, idempotencyKey = "test-rev-409-alr01"
        )
        assertTrue(alreadyRev.isFailure)
        assertEquals("CONFLICT", vm.uiState.value.errorCode)
        assertNull(vm.uiState.value.lastOutcome)
        assertFalse(vm.uiState.value.isSubmitting)
        assertEquals(1, serverErrTransport.requests.count { it.method == "POST" && it.url.endsWith("/reverse") })
        assertTrue(serverErrTransport.requests.none { it.method == "GET" && it.url.contains("/journal-entries?") })

        // 4) Closed fiscal period -> 409 PERIOD_CLOSED retained, no refresh
        serverErrTransport.requests.clear()
        serverErrTransport.reverseOverride = 409 to """{"ok":false,"error":{"code":"PERIOD_CLOSED","message":"Fiscal period is closed."}}"""
        val closedRev = vm.reverseJournalEntryOnline(
            cloudCompanyA, ENTITY_A_ID, ENTRY_1_ID,
            RestReverseJournalPayload(PERIOD_1_ID, "2026-01-12", "Closed period reversal"),
            UID_A, AppLaunchMode.CLOUD, entityA, idempotencyKey = "test-rev-409-cls01"
        )
        assertTrue(closedRev.isFailure)
        assertEquals("PERIOD_CLOSED", vm.uiState.value.errorCode)
        assertNull(vm.uiState.value.lastOutcome)
        assertFalse(vm.uiState.value.isSubmitting)
        assertEquals(1, serverErrTransport.requests.count { it.method == "POST" && it.url.endsWith("/reverse") })
        assertTrue(serverErrTransport.requests.none { it.method == "GET" && it.url.contains("/journal-entries?") })

        // 5) Reversal-only permission does not fire forbidden follow-up read GETs after success
        serverErrTransport.reverseOverride = null
        serverErrTransport.permissionsJson = """["journal_entry.reverse"]"""
        assertTrue(vm.loadWorkspace(cloudCompanyA, ENTITY_A_ID, UID_A, AppLaunchMode.CLOUD, entityA).isSuccess)
        serverErrTransport.requests.clear()
        val okRev = vm.reverseJournalEntryOnline(
            cloudCompanyA, ENTITY_A_ID, ENTRY_1_ID,
            RestReverseJournalPayload(PERIOD_1_ID, "2026-01-12", "Reverse only role"),
            UID_A, AppLaunchMode.CLOUD, entityA, idempotencyKey = "test-rev-ok-only01"
        )
        assertTrue(okRev.isSuccess)
        assertTrue(serverErrTransport.requests.none { it.method == "GET" && it.url.contains("/journal-entries?") })
        assertTrue(serverErrTransport.requests.none { it.method == "GET" && it.url.contains("/reconciliation/") })
        vm.clearOnEntitySwitchOrSignOut()

        // 6) Fresh ViewModel executeRawMutation retains server 403 FORBIDDEN (no stale suppression)
        val rawTransport = DeterministicLedgerTransport()
        rawTransport.forcedStatus.set(403 to """{"ok":false,"error":{"code":"FORBIDDEN","message":"Account create denied."}}""")
        val rawVm = LedgerCloudViewModel(newClient(rawTransport))
        val rawDenied = rawVm.createAccountOnline(
            cloudCompanyA, ENTITY_A_ID,
            RestCreateAccountPayload("4300", "Denied Rev", "revenue", "credit", "SAR"),
            UID_A, AppLaunchMode.CLOUD, entityA, idempotencyKey = "test-raw-403-key01"
        )
        assertTrue(rawDenied.isFailure)
        assertEquals("FORBIDDEN", rawVm.uiState.value.errorCode)
        assertFalse(rawVm.uiState.value.isSubmitting)
        assertEquals(1, rawTransport.requests.count { it.method == "POST" && it.url.endsWith("/accounts") })
        rawVm.clearOnEntitySwitchOrSignOut()
    }

    @Test
    fun journalDetailLoadsBeforeWorkspaceAndFailsClosedOnMissingLines() = runTest {
        val transport = DeterministicLedgerTransport()
        val vm = LedgerCloudViewModel(newClient(transport))

        // Called directly before loadWorkspace -> must NOT falsely self-cancel
        val okDetail = vm.loadJournalEntryDetailOnline(
            cloudCompanyA, ENTITY_A_ID, ENTRY_1_ID, UID_A, AppLaunchMode.CLOUD, entityA
        )
        assertTrue(okDetail.isSuccess)
        assertEquals(2, okDetail.getOrThrow().size)
        assertFalse(vm.uiState.value.isLoadingEntryDetail)
        assertNull(vm.uiState.value.entryDetailErrorsById[ENTRY_1_ID])

        // Missing lines array -> INVALID_RESPONSE fail-closed scoped per entry ID
        transport.journalDetailOverride = 200 to """{"ok":true,"data":{"id":"$ENTRY_1_ID","document_number":"JE-2026-0001"}}"""
        val badDetail = vm.loadJournalEntryDetailOnline(
            cloudCompanyA, ENTITY_A_ID, ENTRY_1_ID, UID_A, AppLaunchMode.CLOUD, entityA
        )
        assertTrue(badDetail.isFailure)
        assertFalse(vm.uiState.value.isLoadingEntryDetail)
        assertTrue(vm.uiState.value.entryDetailErrorsById[ENTRY_1_ID]?.contains("INVALID_RESPONSE") == true)
        assertNull(vm.uiState.value.entryDetailErrorsById["other-entry-id"])
        vm.clearOnEntitySwitchOrSignOut()
    }
}
