package com.example

import com.example.data.cloud.MizanBackendRestClient
import com.example.data.cloud.RestAnnualCloseFiscalPeriodPayload
import com.example.data.cloud.RestBankStatementImportLineInput
import com.example.data.cloud.RestCapitalizeFixedAssetPayload
import com.example.data.cloud.RestCloseFiscalPeriodPayload
import com.example.data.cloud.RestCreateBankAccountPayload
import com.example.data.cloud.RestCreateBankReconAdjustmentPayload
import com.example.data.cloud.RestCreateBankReconciliationSessionPayload
import com.example.data.cloud.RestCreateCashAccountPayload
import com.example.data.cloud.RestCreateDepreciationRunPayload
import com.example.data.cloud.RestCreateExpenseClaimPayload
import com.example.data.cloud.RestCreateFixedAssetCategoryPayload
import com.example.data.cloud.RestCreateFixedAssetPayload
import com.example.data.cloud.RestCreateFxRevaluationBatchPayload
import com.example.data.cloud.RestCreateTreasuryTransferPayload
import com.example.data.cloud.RestDisposeFixedAssetPayload
import com.example.data.cloud.RestExpenseClaimLineInput
import com.example.data.cloud.RestFinancialReportExportCsvPayload
import com.example.data.cloud.RestHttpRequest
import com.example.data.cloud.RestHttpResponse
import com.example.data.cloud.RestHttpTransport
import com.example.data.cloud.RestImportBankStatementPayload
import com.example.data.cloud.RestMatchBankAllocationInput
import com.example.data.cloud.RestMatchBankStatementLinePayload
import com.example.data.cloud.RestPeriodExceptionOverrideInput
import com.example.data.cloud.RestProposeExchangeRatePayload
import com.example.data.cloud.RestReimburseExpenseClaimPayload
import com.example.data.cloud.RestReopenFiscalPeriodPayload
import com.example.data.cloud.RestRequestReopenFiscalPeriodPayload
import com.example.data.cloud.RestReverseDepreciationRunPayload
import com.example.data.cloud.RestReverseExpenseClaimPayload
import com.example.data.cloud.RestReverseFxRevaluationBatchPayload
import com.example.data.cloud.RestReverseTreasuryTransferPayload
import com.example.data.cloud.RestReviewExchangeRateProposalPayload
import com.example.data.cloud.RestTransitionBankReconPayload
import com.example.data.cloud.RestTransitionDepreciationRunPayload
import com.example.data.cloud.RestTransitionExpenseClaimPayload
import com.example.data.cloud.RestTransitionFixedAssetStatusPayload
import com.example.data.cloud.RestTransitionFxRevaluationBatchPayload
import com.example.data.cloud.RestUnmatchBankStatementPayload
import com.example.data.local.entity.CompanyEntity
import com.example.data.prefs.ActiveCloudEntityState
import com.example.data.prefs.AppLaunchMode
import com.example.ui.viewmodel.Batch3CloudViewModel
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
 * Pure unit verification suite for Batch3CloudViewModel (NO Compose / NO Robolectric).
 *
 * Verifies:
 * 1. Strict isolation in LOCAL/DEMO and fail-closed UID / ownerUid / entityId mismatches.
 * 2. Complete 33 signed mutating commands + 2 detail readers + 5 report queries + raw CSV export.
 * 3. Canonical Request Hash v1 (64-hex), Idempotency-Key, Bearer token, schema_version=1, pure BigInt/FX decimal strings.
 * 4. Independent isSubmitting transitions and CancellationException fencing on session/entity switch during in-flight mutation.
 * 5. Structured HTTP 401/403/409/422 error propagation and error state retention (never silently cleared).
 * 6. Canonical permission checks via hasPermission().
 */
@OptIn(ExperimentalCoroutinesApi::class)
class Batch3CloudViewModelB4Test {

    companion object {
        private const val DEFAULT_ENTITY_A_ID = "11111111-1111-4111-8111-111111111111"
    }

    private val mainTestDispatcher = UnconfinedTestDispatcher()
    private val hex64Regex = Regex("^[0-9a-f]{64}$")

    @Before
    fun setUp() {
        Dispatchers.setMain(mainTestDispatcher)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private val cloudCompany = CompanyEntity(
        id = "comp-b4-1",
        legalNameAr = "شركة ميزان",
        legalNameEn = "Mizan Trading",
        taxNumber = "300000000000003",
        baseCurrencyCode = "SAR",
        cloudWorkspaceId = "ws-b4-1",
        isDemo = false
    )

    private val localCompany = CompanyEntity(
        id = "comp-local-1",
        legalNameAr = "محلي",
        legalNameEn = "Local",
        taxNumber = "300000000000001",
        baseCurrencyCode = "SAR",
        cloudWorkspaceId = null,
        isDemo = false
    )

    private val demoCompany = CompanyEntity(
        id = "comp-demo-1",
        legalNameAr = "تجريبي",
        legalNameEn = "Demo",
        taxNumber = "300000000000002",
        baseCurrencyCode = "SAR",
        cloudWorkspaceId = "ws-demo",
        isDemo = true
    )

    private val entityA = ActiveCloudEntityState(
        workspaceId = "ws-a",
        accountingEntityId = DEFAULT_ENTITY_A_ID,
        entityName = "Entity Alpha",
        baseCurrencyCode = "SAR",
        entityProfileMode = "SMALL_BUSINESS",
        roleCode = "owner",
        ownerUid = "uid-alpha"
    )

    private val entityB = ActiveCloudEntityState(
        workspaceId = "ws-b",
        accountingEntityId = "22222222-2222-4222-8222-222222222222",
        entityName = "Entity Beta",
        baseCurrencyCode = "EUR",
        entityProfileMode = "ENTERPRISE",
        roleCode = "owner",
        ownerUid = "uid-beta"
    )

    private class DeterministicTransport(
        private val accountingEntityId: String = DEFAULT_ENTITY_A_ID,
        private val permsJson: String = """["cash_account.create","journal_entry.reverse","approval.approve"]"""
    ) : RestHttpTransport {
        val requests = CopyOnWriteArrayList<RestHttpRequest>()
        val forcedErrorStatus = AtomicReference<Int?>(null)
        var mutationStartedGate: CompletableDeferred<Unit>? = null
        var mutationReleaseGate: CompletableDeferred<RestHttpResponse>? = null

        override suspend fun execute(request: RestHttpRequest): RestHttpResponse {
            requests += request
            val errStatus = forcedErrorStatus.get()
            if (errStatus != null && request.method == "POST" && !request.url.endsWith("/reports/export-csv")) {
                return RestHttpResponse(
                    statusCode = errStatus,
                    body = """{"ok":false,"error":{"code":"HTTP_ERR_$errStatus","message":"Simulated backend $errStatus failure"}}"""
                )
            }
            val url = request.url
            if (request.method == "POST" && mutationReleaseGate != null && !url.endsWith("/reports/export-csv")) {
                mutationStartedGate?.complete(Unit)
                return mutationReleaseGate!!.await()
            }
            return when {
                request.method == "GET" && url.endsWith("/context") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"accounting_entity_id":"$accountingEntityId","accounting_entity_name":"Entity Alpha","workspace_id":"ws-a","country_code":"SA","base_currency":{"code":"SAR","name":"Saudi Riyal","minor_unit_scale":2},"currencies":[{"code":"SAR","name":"Saudi Riyal","minor_unit_scale":2,"is_base":true},{"code":"EUR","name":"Euro","minor_unit_scale":2,"is_base":false}],"fiscal_periods":[{"id":"per-1","period_code":"2026-05","start_date":"2026-05-01","end_date":"2026-05-31","status":"open"}],"actor":{"role_code":"accountant","permissions":$permsJson}}}"""
                )
                request.method == "GET" && url.endsWith("/cash-accounts") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":[{"id":"ca-1","code":"CSH-1","name":"Main Cash","status":"active","currency_code":"SAR","current_balance_minor":"9007199254740993123"}]}"""
                )
                request.method == "GET" && url.endsWith("/bank-accounts") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":[{"id":"ba-1","code":"BNK-1","name":"Main Bank","status":"active","currency_code":"SAR","current_balance_minor":"500000"}]}"""
                )
                request.method == "GET" && url.endsWith("/bank-reconciliations/brec-1") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"id":"brec-1","status":"open","statement_lines":[{"id":"bsl-1","txn_date":"2026-05-05","description":"Deposit","amount_minor":"25000","match_status":"unmatched"}],"matches":[{"id":"m-1","statement_line_id":"bsl-1","journal_entry_id":"je-1","posting_id":"post-1","matched_amount_minor":"25000"}]}}"""
                )
                request.method == "GET" && url.endsWith("/fiscal-periods/per-1/close-preview") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"fiscal_period_id":"per-1","can_close":false,"blockers":[{"code":"UNPOSTED_ENTRIES","message":"1 unposted draft"}]}}"""
                )
                request.method == "GET" && url.contains("/reports/trial-balance/extended") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"rows":[{"account_code":"1010"}],"closing_difference_minor":"0"}}"""
                )
                request.method == "GET" && url.contains("/reports/income-statement") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"total_revenue_minor":"200000","total_expense_minor":"125000","net_income_minor":"75000"}}"""
                )
                request.method == "GET" && url.contains("/reports/balance-sheet") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"total_assets_minor":"500000","total_liabilities_and_equity_minor":"500000","equation_balanced":true}}"""
                )
                request.method == "GET" && url.contains("/reports/general-ledger") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"entries":[{"id":"gle-1"}],"closing_balance_minor":"100000"}}"""
                )
                request.method == "GET" && url.contains("/reports/cash-flow") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"net_operating_minor":"75000","net_investing_minor":"0","net_financing_minor":"0","cash_bridge_reconciled":true}}"""
                )
                request.method == "POST" && url.endsWith("/reports/export-csv") -> RestHttpResponse(
                    200,
                    """{"ok":true,"data":{"filename":"income_statement_2026-05.csv","row_count":4,"csv_content":"Account,Amount\nRevenue,200000"}}"""
                )
                request.method == "GET" -> RestHttpResponse(200, """{"ok":true,"data":[]}""")
                else -> RestHttpResponse(
                    201,
                    """{"ok":true,"resource_id":"res-1","operation_state":"CLOUD_POSTED","data":{"id":"res-1","document_number":"DOC-B4-01","replayed":false}}"""
                )
            }
        }
    }

    private fun buildClient(transport: DeterministicTransport): MizanBackendRestClient =
        MizanBackendRestClient(
            baseUrlProvider = { "https://api.mizan.test" },
            bearerTokenProvider = { "firebase-id-token-abcdef-123456" },
            transport = transport
        )

    @Test
    fun strictIsolationAndSessionGuards_blockLocalDemoAndUidMismatch_zeroNetworkCalls() = runTest {
        val transport = DeterministicTransport(accountingEntityId = entityA.accountingEntityId)
        val vm = Batch3CloudViewModel(buildClient(transport))

        // 1. LOCAL company fails closed with zero calls
        val localRes = vm.loadWorkspace(localCompany, entityA.accountingEntityId, "uid-alpha", AppLaunchMode.LOCAL, null)
        assertTrue(localRes.isFailure)
        assertEquals(MizanBackendRestClient.ERR_STANDALONE_ISOLATED, vm.uiState.value.errorCode)
        assertEquals(0, transport.requests.size)

        // 2. DEMO company fails closed with zero calls
        val demoRes = vm.loadWorkspace(demoCompany, entityA.accountingEntityId, "uid-alpha", AppLaunchMode.DEMO, null)
        assertTrue(demoRes.isFailure)
        assertEquals(0, transport.requests.size)

        // 3. CLOUD mode with ownerUid != cleanUid fails closed with zero calls
        val uidMismatchRes = vm.loadWorkspace(cloudCompany, entityA.accountingEntityId, "uid-other", AppLaunchMode.CLOUD, entityA)
        assertTrue(uidMismatchRes.isFailure)
        assertEquals("UNAUTHENTICATED_UID", vm.uiState.value.errorCode)
        assertEquals(0, transport.requests.size)

        // 4. CLOUD mutation with mismatched accountingEntityId fails closed with zero calls
        vm.setCloudContext(AppLaunchMode.CLOUD, entityA)
        val mismatchCmd = vm.createCashAccountOnline(
            cloudCompany,
            entityB.accountingEntityId,
            RestCreateCashAccountPayload("CSH-9", "Cash", "acc-1", "SAR")
        )
        assertTrue(mismatchCmd.isFailure)
        assertEquals("CLOUD_ENTITY_CONTEXT_REQUIRED", vm.uiState.value.errorCode)
        assertEquals(0, transport.requests.size)

        // 5. UNCONFIGURED mode with blank ownerUid fails closed with zero calls
        val unconfBlankOwner = vm.loadWorkspace(
            cloudCompany,
            entityA.accountingEntityId,
            "uid-alpha",
            AppLaunchMode.UNCONFIGURED,
            entityA.copy(ownerUid = "")
        )
        assertTrue(unconfBlankOwner.isFailure)
        assertEquals("UNAUTHENTICATED_UID", vm.uiState.value.errorCode)
        assertEquals(0, transport.requests.size)

        // 6. UNCONFIGURED mode with mismatched ownerUid fails closed with zero calls
        val unconfMismatchOwner = vm.loadWorkspace(
            cloudCompany,
            entityA.accountingEntityId,
            "uid-alpha",
            AppLaunchMode.UNCONFIGURED,
            entityA.copy(ownerUid = "uid-other")
        )
        assertTrue(unconfMismatchOwner.isFailure)
        assertEquals("UNAUTHENTICATED_UID", vm.uiState.value.errorCode)
        assertEquals(0, transport.requests.size)

        // 7. UNCONFIGURED reports, CSV export, and mutation fail closed when activeCloudEntity ownerUid mismatches
        vm.setCloudContext(AppLaunchMode.UNCONFIGURED, entityA.copy(ownerUid = "uid-other"))
        val unconfRep = vm.loadFinancialReportSummaryOnline(
            cloudCompany,
            entityA.accountingEntityId,
            "trial_balance",
            "per-1",
            launchMode = AppLaunchMode.UNCONFIGURED,
            activeCloudEntity = entityA.copy(ownerUid = "uid-other")
        )
        assertTrue(unconfRep.isFailure)
        assertTrue(unconfRep.exceptionOrNull()?.message?.contains("owner UID") == true)

        val unconfCsv = vm.exportFinancialReportCsvOnline(
            cloudCompany,
            entityA.accountingEntityId,
            RestFinancialReportExportCsvPayload("trial_balance", "en", fiscal_period_id = "per-1"),
            launchMode = AppLaunchMode.UNCONFIGURED,
            activeCloudEntity = entityA.copy(ownerUid = "uid-other")
        )
        assertTrue(unconfCsv.isFailure)
        assertTrue(unconfCsv.exceptionOrNull()?.message?.contains("owner UID") == true)

        val unconfCmd = vm.createCashAccountOnline(
            cloudCompany,
            entityA.accountingEntityId,
            RestCreateCashAccountPayload("CSH-8", "Cash", "acc-1", "SAR")
        )
        assertTrue(unconfCmd.isFailure)
        assertEquals("UNAUTHENTICATED_UID", vm.uiState.value.errorCode)
        assertEquals(0, transport.requests.size)

        // 8. UNCONFIGURED + cloud-linked company + null activeCloudEntity blocks ALL operations with zero calls
        vm.setCloudContext(AppLaunchMode.UNCONFIGURED, null)
        val unconfNullLoad = vm.loadWorkspace(cloudCompany, entityA.accountingEntityId, "uid-alpha", AppLaunchMode.UNCONFIGURED, null)
        assertTrue(unconfNullLoad.isFailure)
        assertEquals("CLOUD_ENTITY_CONTEXT_REQUIRED", vm.uiState.value.errorCode)

        vm.launchRefresh(cloudCompany, entityA.accountingEntityId, "uid-alpha", AppLaunchMode.UNCONFIGURED, null)
        assertFalse(vm.uiState.value.isLoading)
        assertEquals("CLOUD_ENTITY_CONTEXT_REQUIRED", vm.uiState.value.errorCode)

        val unconfNullRep = vm.loadFinancialReportSummaryOnline(
            cloudCompany,
            entityA.accountingEntityId,
            "trial_balance",
            "per-1",
            launchMode = AppLaunchMode.UNCONFIGURED,
            activeCloudEntity = null
        )
        assertTrue(unconfNullRep.isFailure)
        assertTrue(unconfNullRep.exceptionOrNull()?.message?.contains("entity", ignoreCase = true) == true)

        val unconfNullCsv = vm.exportFinancialReportCsvOnline(
            cloudCompany,
            entityA.accountingEntityId,
            RestFinancialReportExportCsvPayload("trial_balance", "en", fiscal_period_id = "per-1"),
            launchMode = AppLaunchMode.UNCONFIGURED,
            activeCloudEntity = null
        )
        assertTrue(unconfNullCsv.isFailure)
        assertTrue(unconfNullCsv.exceptionOrNull()?.message?.contains("entity", ignoreCase = true) == true)

        val unconfNullCmd = vm.createCashAccountOnline(
            cloudCompany,
            entityA.accountingEntityId,
            RestCreateCashAccountPayload("CSH-7", "Cash", "acc-1", "SAR")
        )
        assertTrue(unconfNullCmd.isFailure)
        assertEquals("CLOUD_ENTITY_CONTEXT_REQUIRED", vm.uiState.value.errorCode)
        assertEquals(0, transport.requests.size)

        // 9. Blank accountingEntityId and invalid activeCloudEntity (blank workspaceId) fail closed with zero calls
        val blankEntityRes = vm.loadWorkspace(cloudCompany, "", "uid-alpha", AppLaunchMode.UNCONFIGURED, entityA)
        assertTrue(blankEntityRes.isFailure)
        assertEquals("CLOUD_ENTITY_CONTEXT_REQUIRED", vm.uiState.value.errorCode)

        val invalidWorkspaceEntity = entityA.copy(workspaceId = "")
        val invalidEntityRes = vm.loadWorkspace(
            cloudCompany,
            entityA.accountingEntityId,
            "uid-alpha",
            AppLaunchMode.CLOUD,
            invalidWorkspaceEntity
        )
        assertTrue(invalidEntityRes.isFailure)
        assertEquals("CLOUD_ENTITY_CONTEXT_REQUIRED", vm.uiState.value.errorCode)
        assertEquals(0, transport.requests.size)

        // 10. Local company in UNCONFIGURED with null activeCloudEntity MUST still return ERR_STANDALONE_ISOLATED
        val localUnconfRes = vm.loadWorkspace(localCompany, entityA.accountingEntityId, "uid-alpha", AppLaunchMode.UNCONFIGURED, null)
        assertTrue(localUnconfRes.isFailure)
        assertEquals(MizanBackendRestClient.ERR_STANDALONE_ISOLATED, vm.uiState.value.errorCode)
        assertEquals(0, transport.requests.size)
    }

    @Test
    fun fullBatch3Surface_carriesSignedHeadersAndExactBigIntStrings_andExcludesHashOnReadsAndCsvExport() = runTest {
        val transport = DeterministicTransport(accountingEntityId = entityA.accountingEntityId)
        val vm = Batch3CloudViewModel(buildClient(transport))

        val loadRes = vm.loadWorkspace(cloudCompany, entityA.accountingEntityId, "uid-alpha", AppLaunchMode.CLOUD, entityA)
        assertTrue(loadRes.isSuccess)
        assertFalse(vm.uiState.value.isLoading)
        assertFalse(vm.uiState.value.isSubmitting)
        assertEquals("9007199254740993123", vm.uiState.value.cashAccounts.first().amountMinor)
        assertTrue(vm.uiState.value.hasPermission("journal_entry.reverse"))
        assertTrue(vm.uiState.value.hasPermission("approval.approve"))
        assertFalse(vm.uiState.value.hasPermission("fiscal_period.lock"))

        val aeId = entityA.accountingEntityId
        assertTrue(vm.createCashAccountOnline(cloudCompany, aeId, RestCreateCashAccountPayload("CSH-2", "Petty", "acc-1", "SAR", opening_balance_minor = "9007199254740993999")).isSuccess)
        assertTrue(vm.createBankAccountOnline(cloudCompany, aeId, RestCreateBankAccountPayload("BNK-2", "Bank 2", "SNB", "acc-2", "SAR")).isSuccess)
        assertTrue(vm.createTreasuryTransferOnline(cloudCompany, aeId, RestCreateTreasuryTransferPayload("per-1", transfer_date = "2026-05-05", from_account_type = "cash", from_account_id = "ca-1", to_account_type = "bank", to_account_id = "ba-1", from_amount_minor = "50000", from_exchange_rate = "3.750125")).isSuccess)
        assertTrue(vm.postTreasuryTransferOnline(cloudCompany, aeId, "ttr-1").isSuccess)
        assertTrue(vm.reverseTreasuryTransferOnline(cloudCompany, aeId, "ttr-1", RestReverseTreasuryTransferPayload("2026-05-06", "Correction")).isSuccess)

        assertTrue(vm.importBankStatementOnline(cloudCompany, aeId, RestImportBankStatementPayload("ba-1", "stmt.csv", lines = listOf(RestBankStatementImportLineInput("2026-05-05", description = "Dep", amount_minor = "25000")))).isSuccess)
        assertTrue(vm.createBankReconciliationOnline(cloudCompany, aeId, RestCreateBankReconciliationSessionPayload("ba-1", "per-1", statement_start_date = "2026-05-01", statement_end_date = "2026-05-31", opening_statement_balance_minor = "1000", closing_statement_balance_minor = "26000")).isSuccess)
        assertTrue(vm.loadBankReconciliationDetailOnline(cloudCompany, aeId, "brec-1").isSuccess)
        assertEquals(1, vm.uiState.value.selectedBankReconDetail?.statementLines?.size)
        assertTrue(vm.matchBankStatementLineOnline(cloudCompany, aeId, "brec-1", RestMatchBankStatementLinePayload("bsl-1", listOf(RestMatchBankAllocationInput("je-1", "post-1", "25000")))).isSuccess)
        assertTrue(vm.unmatchBankStatementLineOnline(cloudCompany, aeId, "brec-1", RestUnmatchBankStatementPayload("m-1", "Rematch")).isSuccess)
        assertTrue(vm.createBankReconAdjustmentOnline(cloudCompany, aeId, "brec-1", RestCreateBankReconAdjustmentPayload("per-1", adjustment_date = "2026-05-31", adjustment_type = "bank_fee", amount_minor = "500", offset_account_id = "acc-fee", description = "Fee")).isSuccess)
        assertTrue(vm.transitionBankReconciliationOnline(cloudCompany, aeId, "brec-1", RestTransitionBankReconPayload("close")).isSuccess)

        assertTrue(vm.createExpenseOnline(cloudCompany, aeId, RestCreateExpenseClaimPayload("per-1", expense_date = "2026-05-08", payee_name = "Ali", payment_source_type = "cash", cash_account_id = "ca-1", currency_code = "SAR", exchange_rate = "1.000000", description = "Travel", lines = listOf(RestExpenseClaimLineInput("acc-exp", "Fuel", amount_minor = "1500")))).isSuccess)
        assertTrue(vm.transitionExpenseOnline(cloudCompany, aeId, "exp-1", RestTransitionExpenseClaimPayload("post", confirm_post = true)).isSuccess)
        assertTrue(vm.reimburseExpenseOnline(cloudCompany, aeId, "exp-1", RestReimburseExpenseClaimPayload("per-1", "2026-05-09", "bank", bank_account_id = "ba-1", exchange_rate = "1.000000")).isSuccess)
        assertTrue(vm.reverseExpenseOnline(cloudCompany, aeId, "exp-1", RestReverseExpenseClaimPayload("2026-05-10", "Wrong period")).isSuccess)

        assertTrue(vm.createFixedAssetCategoryOnline(cloudCompany, aeId, RestCreateFixedAssetCategoryPayload("VEH", "Vehicles", 60, "a1", "a2", "a3", "a4")).isSuccess)
        assertTrue(vm.createFixedAssetOnline(cloudCompany, aeId, RestCreateFixedAssetPayload("FA-1", "Van", "fac-1", acquisition_date = "2026-05-01", currency_code = "SAR", exchange_rate = "1.000000", acquisition_cost_minor = "120000", useful_life_months = 60, source_type = "manual_bank")).isSuccess)
        assertTrue(vm.capitalizeFixedAssetOnline(cloudCompany, aeId, "fa-1", RestCapitalizeFixedAssetPayload("per-1", "2026-05-01", "2026-05-01", "bank", bank_account_id = "ba-1")).isSuccess)
        assertTrue(vm.transitionFixedAssetStatusOnline(cloudCompany, aeId, "fa-1", RestTransitionFixedAssetStatusPayload("impaired", "1000", "Wear")).isSuccess)
        assertTrue(vm.disposeFixedAssetOnline(cloudCompany, aeId, "fa-1", RestDisposeFixedAssetPayload("per-1", "2026-05-31", "sale", "SAR", "1.000000", "90000")).isSuccess)
        assertTrue(vm.createDepreciationRunOnline(cloudCompany, aeId, RestCreateDepreciationRunPayload("per-1", "2026-05-31")).isSuccess)
        assertTrue(vm.transitionDepreciationRunOnline(cloudCompany, aeId, "dep-1", RestTransitionDepreciationRunPayload("post", confirm_post = true)).isSuccess)
        assertTrue(vm.reverseDepreciationRunOnline(cloudCompany, aeId, "dep-1", RestReverseDepreciationRunPayload("2026-05-31", "Recompute")).isSuccess)

        assertTrue(vm.proposeExchangeRateOnline(cloudCompany, aeId, RestProposeExchangeRatePayload("EUR", "SAR", "2026-05-31", "4.125000", "SAMA")).isSuccess)
        assertTrue(vm.reviewExchangeRateProposalOnline(cloudCompany, aeId, "fxp-1", RestReviewExchangeRateProposalPayload("approved", "Checked")).isSuccess)
        assertTrue(vm.createFxRevaluationOnline(cloudCompany, aeId, RestCreateFxRevaluationBatchPayload("per-1", "2026-05-31", "2026-05-31")).isSuccess)
        assertTrue(vm.transitionFxRevaluationOnline(cloudCompany, aeId, "fxr-1", RestTransitionFxRevaluationBatchPayload("post", confirm_post = true)).isSuccess)
        assertTrue(vm.reverseFxRevaluationOnline(cloudCompany, aeId, "fxr-1", RestReverseFxRevaluationBatchPayload("2026-06-01", "Opening reversal")).isSuccess)

        val prevRes = vm.previewFiscalPeriodCloseOnline(cloudCompany, aeId, "per-1")
        assertTrue(prevRes.isSuccess)
        assertFalse(prevRes.getOrThrow().canClose)
        assertTrue(vm.closeFiscalPeriodOnline(cloudCompany, aeId, "per-1", RestCloseFiscalPeriodPayload(RestPeriodExceptionOverrideInput("Reviewed", "2026-06-01T00:00:00Z"))).isSuccess)
        assertTrue(vm.annualCloseFiscalPeriodOnline(cloudCompany, aeId, "per-1", RestAnnualCloseFiscalPeriodPayload("2026-05-31", "Annual close")).isSuccess)
        assertTrue(vm.requestReopenFiscalPeriodOnline(cloudCompany, aeId, "per-1", RestRequestReopenFiscalPeriodPayload("Audit adjustment")).isSuccess)
        assertTrue(vm.reopenFiscalPeriodOnline(cloudCompany, aeId, "per-1", RestReopenFiscalPeriodPayload("req-1", "Approved reopen")).isSuccess)
        assertTrue(vm.lockFiscalPeriodOnline(cloudCompany, aeId, "per-1").isSuccess)

        val signedCommands = transport.requests.filter { it.method != "GET" && !it.url.endsWith("/reports/export-csv") }
        assertEquals(33, signedCommands.size)
        for (req in signedCommands) {
            assertTrue((req.headers["Authorization"] ?: "").startsWith("Bearer "))
            assertTrue((req.headers["Idempotency-Key"]?.length ?: 0) >= 8)
            assertTrue(hex64Regex.matches(req.headers["X-Request-Hash"].orEmpty()))
            assertTrue(req.bodyJson?.contains("\"schema_version\":1") == true)
        }

        // Exact BigInt + 6-decimal FX rate strings preserved
        val cashReq = signedCommands.first { it.url.endsWith("/cash-accounts") }
        assertTrue(cashReq.bodyJson!!.contains("\"opening_balance_minor\":\"9007199254740993999\""))
        val transferReq = signedCommands.first { it.url.endsWith("/treasury-transfers") }
        assertTrue(transferReq.bodyJson!!.contains("\"from_exchange_rate\":\"3.750125\""))

        // Non-mutating reports & raw CSV export
        assertTrue(vm.loadFinancialReportSummaryOnline(cloudCompany, aeId, "trial_balance", "per-1").isSuccess)
        assertTrue(vm.loadFinancialReportSummaryOnline(cloudCompany, aeId, "income_statement", "per-1").isSuccess)
        assertTrue(vm.loadFinancialReportSummaryOnline(cloudCompany, aeId, "balance_sheet", asOfDate = "2026-05-31").isSuccess)
        assertTrue(vm.loadFinancialReportSummaryOnline(cloudCompany, aeId, "general_ledger", accountId = "acc-1").isSuccess)
        assertTrue(vm.loadFinancialReportSummaryOnline(cloudCompany, aeId, "cash_flow", "per-1").isSuccess)

        val csvRes = vm.exportFinancialReportCsvOnline(cloudCompany, aeId, RestFinancialReportExportCsvPayload("income_statement", "en", fiscal_period_id = "per-1"))
        assertTrue(csvRes.isSuccess)
        val csvReq = transport.requests.last()
        assertTrue(csvReq.url.endsWith("/reports/export-csv"))
        assertNull(csvReq.headers["X-Request-Hash"])
        assertNull(csvReq.headers["Idempotency-Key"])
        assertFalse(csvReq.bodyJson!!.contains("\"schema_version\""))
    }

    @Test
    fun inFlightMutation_tracksIsSubmitting_throwsCancellationOnSwitch_andRetainsHttpErrors() = runTest {
        val transport = DeterministicTransport(accountingEntityId = entityA.accountingEntityId)
        val vm = Batch3CloudViewModel(buildClient(transport))
        vm.loadWorkspace(cloudCompany, entityA.accountingEntityId, "uid-alpha", AppLaunchMode.CLOUD, entityA)

        // 1. In-flight isSubmitting == true, then stale entity switch throws CancellationException
        val started = CompletableDeferred<Unit>()
        val release = CompletableDeferred<RestHttpResponse>()
        transport.mutationStartedGate = started
        transport.mutationReleaseGate = release

        val staleJob = async {
            vm.createCashAccountOnline(
                cloudCompany,
                entityA.accountingEntityId,
                RestCreateCashAccountPayload("CSH-X", "Stale", "acc-1", "SAR")
            )
        }
        try {
            withTimeout(5_000) { started.await() }
            assertTrue(vm.uiState.value.isSubmitting)
            assertFalse(vm.uiState.value.isLoading)

            // Switch entity while mutation is in flight
            vm.clearOnEntitySwitchOrSignOut()
            assertFalse(vm.uiState.value.isSubmitting)
            assertNull(vm.uiState.value.activeEntityId)

            // Release stale response and assert CancellationException (never treat timeout as pass)
            release.complete(
                RestHttpResponse(201, """{"ok":true,"resource_id":"stale-1","operation_state":"CLOUD_POSTED","data":{"id":"stale-1"}}""")
            )
            val cancelled = try {
                withTimeout(5_000) { staleJob.await() }
                false
            } catch (_: TimeoutCancellationException) {
                false
            } catch (_: CancellationException) {
                true
            }
            assertTrue("Stale mutation after session/entity switch must throw CancellationException", cancelled)
            assertNull("Stale response must not repopulate lastOutcome after switch", vm.uiState.value.lastOutcome)
        } finally {
            if (!release.isCompleted) {
                release.cancel()
            }
            if (staleJob.isActive) {
                staleJob.cancel()
            }
            transport.mutationStartedGate = null
            transport.mutationReleaseGate = null
        }

        // 2. HTTP 401/403/409/422 reset isSubmitting=false and retain errorCode/errorMessage
        transport.mutationStartedGate = null
        transport.mutationReleaseGate = null
        vm.loadWorkspace(cloudCompany, entityA.accountingEntityId, "uid-alpha", AppLaunchMode.CLOUD, entityA)
        for (status in listOf(401, 403, 409, 422)) {
            transport.forcedErrorStatus.set(status)
            val errRes = vm.closeFiscalPeriodOnline(cloudCompany, entityA.accountingEntityId, "per-1")
            assertTrue(errRes.isFailure)
            assertFalse(vm.uiState.value.isSubmitting)
            assertEquals("HTTP_ERR_$status", vm.uiState.value.errorCode)
            assertEquals("Simulated backend $status failure", vm.uiState.value.errorMessage)
            assertNull(vm.uiState.value.lastOutcome)
        }
    }
}
