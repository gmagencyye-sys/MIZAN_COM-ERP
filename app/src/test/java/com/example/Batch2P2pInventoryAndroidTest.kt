package com.example

import com.example.data.cloud.MizanBackendClientException
import com.example.data.cloud.MizanBackendRestClient
import com.example.data.cloud.MizanCanonicalRequestHashV1
import com.example.data.cloud.RestApplyPayableAllocationsPayload
import com.example.data.cloud.RestApproveOverridePayload
import com.example.data.cloud.RestApprovePaymentPayload
import com.example.data.cloud.RestCreateGoodsReceiptPayload
import com.example.data.cloud.RestCreatePurchaseReturnPayload
import com.example.data.cloud.RestCreateStockAdjustmentPayload
import com.example.data.cloud.RestCreateStockCountPayload
import com.example.data.cloud.RestCreateStockTransferPayload
import com.example.data.cloud.RestCreateSupplierDebitNotePayload
import com.example.data.cloud.RestCreateSupplierInvoicePayload
import com.example.data.cloud.RestCreateSupplierPayload
import com.example.data.cloud.RestCreateSupplierPaymentPayload
import com.example.data.cloud.RestDispatchStockTransferPayload
import com.example.data.cloud.RestDispatchTransferLineInput
import com.example.data.cloud.RestGoodsReceiptLineInput
import com.example.data.cloud.RestHttpRequest
import com.example.data.cloud.RestHttpResponse
import com.example.data.cloud.RestInspectGoodsReceiptLineInput
import com.example.data.cloud.RestInspectGoodsReceiptPayload
import com.example.data.cloud.RestMatchingTolerancesPayload
import com.example.data.cloud.RestPayableAllocationItemInput
import com.example.data.cloud.RestPurchaseReturnLineInput
import com.example.data.cloud.RestQuarantineDecisionPayload
import com.example.data.cloud.RestReceiveStockTransferPayload
import com.example.data.cloud.RestReceiveTransferLineInput
import com.example.data.cloud.RestRecordStockCountLinesPayload
import com.example.data.cloud.RestReviewStockCountPayload
import com.example.data.cloud.RestStockAdjustmentLineInput
import com.example.data.cloud.RestStockCountLineInput
import com.example.data.cloud.RestStockTransferLineInput
import com.example.data.cloud.RestSupplierBankChangeDecisionPayload
import com.example.data.cloud.RestSupplierBankChangeRequestPayload
import com.example.data.cloud.RestSupplierInvoiceLineInput
import com.example.data.cloud.RestTransitionPurchaseReturnPayload
import com.example.data.local.entity.CompanyEntity
import com.example.ui.viewmodel.P2pInventoryCloudViewModel
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.security.MessageDigest

/**
 * Batch 2 V1.0 P2P & Inventory Android Verification Suite:
 * 1. Verifies all Batch 2 P2P & Inventory REST routes, envelopes (schema_version=1),
 *    canonical X-Request-Hash, Idempotency-Key, and separate /payable-allocations + /supplier-debit-notes paths.
 * 2. Verifies float rejection on Batch 2 financial/qty keys.
 * 3. Verifies STANDALONE_LOCAL & TD-06 fail-closed isolation and entity-switch cache wipe.
 * 4. Verifies Room v8 schema (8.json) remains bit-for-bit frozen.
 */
class Batch2P2pInventoryAndroidTest {

    private val json = Json { ignoreUnknownKeys = true }

    @Test
    fun canonicalHashV1_rejectsFloatsOnBatch2FinancialAndQuantityKeys() {
        val badPayloads = listOf(
            """{"received_qty_scaled":12.5}""",
            """{"tax_tolerance_minor":5.5}""",
            """{"counted_qty_scaled":99.1}"""
        )
        for (raw in badPayloads) {
            var rejected = false
            try {
                MizanCanonicalRequestHashV1.compute(
                    method = "POST",
                    path = "/api/v1/entities/ae-1/goods-receipts",
                    accountingEntityId = "ae-1",
                    payload = json.parseToJsonElement(raw)
                )
            } catch (ex: MizanBackendClientException) {
                rejected = ex.httpStatus == 422
            }
            assertTrue("Expected float rejection for payload $raw", rejected)
        }
    }

    @Test
    fun p2pCloudViewModel_executesFullP2pInventoryCycle_enforcesIsolation_andWipesCache() = runBlocking {
        val captured = mutableListOf<RestHttpRequest>()
        var simulatedErrorStatus: Int? = null

        val client = MizanBackendRestClient(
            baseUrlProvider = { "https://erp.mizan.example" },
            bearerTokenProvider = { "firebase-id-token-live-batch2-0001" },
            transport = { req ->
                captured += req
                simulatedErrorStatus?.let { errCode ->
                    return@MizanBackendRestClient RestHttpResponse(
                        statusCode = errCode,
                        body = """{"ok":false,"error":{"code":"ERR_$errCode","message":"Simulated $errCode"}}"""
                    )
                }
                when {
                    req.url.endsWith("/context") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"accounting_entity_id":"ae-p2p","accounting_entity_name":"Al-Mizan P2P Entity","workspace_id":"ws-1","country_code":"SA","base_currency":{"code":"SAR","name":"Saudi Riyal","minor_unit_scale":2},"currencies":[{"code":"SAR","name":"Saudi Riyal","minor_unit_scale":2,"is_base":true}],"fiscal_periods":[{"id":"per-1","period_code":"2026-12","start_date":"2026-12-01","end_date":"2026-12-31","status":"open"}],"actor":{"role_code":"owner","permissions":["party_link.create","stock_adjustment.post","supplier_invoice.post","purchase_return.post","payment.post","allocation.apply"]}}}"""
                    )
                    req.method == "GET" && req.url.endsWith("/suppliers") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"accounting_entity_id":"ae-p2p","suppliers":[{"id":"sup-1","code":"SUP-01","display_name":"Gulf Industrial","party_kind":"both","supplier_status":"active","tax_number":"300111222300003","remittance_iban_masked":"SA**************8899","duplicate_tax_review_flag":false,"open_payable_minor":"50000","currency_code":"SAR"}]}}"""
                    )
                    req.method == "GET" && req.url.endsWith("/goods-receipts") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"accounting_entity_id":"ae-p2p","goods_receipts":[{"id":"gr-1","document_number":"GR-0001","status":"posted","workflow_status":"posted","receipt_date":"2026-12-15","supplier_name":"Gulf Industrial","total_accepted_base_minor":"50000","currency_code":"SAR"}]}}"""
                    )
                    req.method == "GET" && req.url.endsWith("/supplier-invoices") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"accounting_entity_id":"ae-p2p","supplier_invoices":[{"id":"si-1","document_number":"SINV-0001","status":"posted","workflow_status":"posted","match_status":"matched","issue_date":"2026-12-15","supplier_name":"Gulf Industrial","total_minor":"50000","currency_code":"SAR"}]}}"""
                    )
                    req.method == "GET" && req.url.endsWith("/purchase-returns") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"accounting_entity_id":"ae-p2p","purchase_returns":[]}}"""
                    )
                    req.method == "GET" && req.url.endsWith("/payments") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"accounting_entity_id":"ae-p2p","payments":[]}}"""
                    )
                    req.method == "GET" && req.url.endsWith("/payables") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"accounting_entity_id":"ae-p2p","total_open_payable_minor":"50000"}}"""
                    )
                    req.method == "GET" && req.url.endsWith("/transfers") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"accounting_entity_id":"ae-p2p","transfers":[]}}"""
                    )
                    req.method == "GET" && req.url.endsWith("/counts") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"accounting_entity_id":"ae-p2p","counts":[]}}"""
                    )
                    req.method == "GET" && req.url.endsWith("/valuation") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"accounting_entity_id":"ae-p2p","total_inventory_value_minor":"50000","gl_inventory_balance_minor":"50000","variance_minor":"0","reconciled":true,"items":[{"item_id":"it-1"}]}}"""
                    )
                    req.method == "GET" && req.url.contains("/reconciliation/subledger-to-gl") -> RestHttpResponse(
                        200,
                        """{"ok":true,"data":{"accounting_entity_id":"ae-p2p","overall_status":"RECONCILED","rows":[{"subledger_code":"AP","control_account_mapped":true,"subledger_minor":"50000","gl_minor":"50000","variance_minor":"0","reconciled":true,"fail_closed_reason":null},{"subledger_code":"INVENTORY","control_account_mapped":true,"subledger_minor":"50000","gl_minor":"50000","variance_minor":"0","reconciled":true,"fail_closed_reason":null}]}}"""
                    )
                    else -> RestHttpResponse(
                        201,
                        """{"ok":true,"resource_id":"res-p2p-1","operation_state":"CLOUD_POSTED","data":{"id":"res-p2p-1","document_number":"P2P-001","replayed":false}}"""
                    )
                }
            }
        )

        val cloudCompany = CompanyEntity(
            id = "co-cloud-p2p",
            legalNameAr = "شركة الميزان السحابية",
            legalNameEn = "Al-Mizan Cloud P2P",
            taxNumber = "300012345600003",
            baseCurrencyCode = "SAR",
            cloudWorkspaceId = "ws-1",
            isDemo = false
        )
        val localCompany = CompanyEntity(
            id = "co-local-p2p",
            legalNameAr = "شركة محلية",
            legalNameEn = "Standalone Local",
            taxNumber = "",
            baseCurrencyCode = "YER",
            cloudWorkspaceId = null,
            isDemo = false
        )

        val vm = P2pInventoryCloudViewModel(client)

        // 1. Standalone Local company MUST fail closed with zero network calls
        val localRes = vm.loadWorkspace(localCompany, "ae-p2p")
        assertTrue(localRes.isFailure)
        assertEquals(MizanBackendRestClient.ERR_STANDALONE_ISOLATED, vm.uiState.value.errorCode)
        assertEquals(0, captured.size)

        // 2. Cloud company loads live P2P workspace, masked IBAN, valuation & reconciliation
        val loadRes = vm.loadWorkspace(cloudCompany, "ae-p2p")
        assertTrue(loadRes.isSuccess)
        assertEquals("SAR", vm.uiState.value.entityContext?.baseCurrency?.code)
        assertEquals(1, vm.uiState.value.suppliers.size)
        assertEquals("SA**************8899", vm.uiState.value.suppliers.first().remittanceIbanMasked)
        assertEquals("50000", vm.uiState.value.openPayablesMinor)
        assertEquals("0", vm.uiState.value.valuation?.varianceMinor)
        assertTrue(vm.uiState.value.valuation?.reconciled == true)
        assertTrue(vm.uiState.value.hasPermission("supplier_invoice.post"))
        assertFalse(vm.uiState.value.hasPermission("nonexistent.permission"))

        // 3. TD-06 guard: non-explicit draft post MUST fail closed
        val td06Fail = vm.postGoodsReceiptOnline(cloudCompany, "ae-p2p", "gr-1", isExplicitOnlineAction = false)
        assertTrue(td06Fail.isFailure)
        assertEquals(MizanBackendRestClient.ERR_TD06_DRAFT_BLOCKED, vm.uiState.value.errorCode)

        // 4. Execute full Batch 2 P2P & Inventory command surface
        assertTrue(vm.createSupplierOnline(cloudCompany, "ae-p2p", RestCreateSupplierPayload("SUP-02", "Arabian Parts", "both")).isSuccess)
        assertTrue(vm.requestSupplierBankChangeOnline(cloudCompany, "ae-p2p", "sup-1", RestSupplierBankChangeRequestPayload("SNB", "1234", "SA001234567890", "Gulf", "Updated IBAN")).isSuccess)
        assertTrue(vm.approveSupplierBankChangeOnline(cloudCompany, "ae-p2p", "sup-1", RestSupplierBankChangeDecisionPayload("req-1", "approve", "Verified")).isSuccess)
        assertTrue(vm.upsertMatchingTolerancesOnline(cloudCompany, "ae-p2p", RestMatchingTolerancesPayload(200, 300, "50", "100000", true)).isSuccess)
        assertEquals("PUT", captured.last().method)
        assertTrue(captured.last().bodyJson!!.contains("\"schema_version\":1"))

        assertTrue(vm.createGoodsReceiptOnline(cloudCompany, "ae-p2p", RestCreateGoodsReceiptPayload("sup-1", "wh-1", "per-1", "2026-12-15", "SAR", lines = listOf(RestGoodsReceiptLineInput("it-1", "uom-1", "1000", "5000")))).isSuccess)
        assertTrue(vm.inspectGoodsReceiptOnline(cloudCompany, "ae-p2p", "gr-1", RestInspectGoodsReceiptPayload(listOf(RestInspectGoodsReceiptLineInput("grl-1", "800", "100", "100")))).isSuccess)
        assertTrue(vm.decideQuarantineOnline(cloudCompany, "ae-p2p", "gr-1", RestQuarantineDecisionPayload("grl-1", "release_to_stock", "100", "Passed lab")).isSuccess)
        assertTrue(vm.postGoodsReceiptOnline(cloudCompany, "ae-p2p", "gr-1").isSuccess)

        assertTrue(vm.createSupplierInvoiceOnline(cloudCompany, "ae-p2p", RestCreateSupplierInvoicePayload("sup-1", "per-1", "SUP-INV-01", "2026-12-15", "2026-12-15", "2027-01-14", "SAR", lines = listOf(RestSupplierInvoiceLineInput("stock", "grl-1", "it-1", "uom-1", 2, "Item A", "900", "5000")))).isSuccess)
        assertTrue(vm.matchSupplierInvoiceOnline(cloudCompany, "ae-p2p", "si-1").isSuccess)
        assertTrue(vm.approveSupplierInvoiceOverrideOnline(cloudCompany, "ae-p2p", "si-1", RestApproveOverridePayload("approve", "Checker approved")).isSuccess)
        assertTrue(vm.postSupplierInvoiceOnline(cloudCompany, "ae-p2p", "si-1").isSuccess)

        assertTrue(vm.createPurchaseReturnOnline(cloudCompany, "ae-p2p", RestCreatePurchaseReturnPayload("sup-1", "gr-1", "si-1", "per-1", "2026-12-15", "SAR", goods_condition = "defective", reason = "Defective batch", lines = listOf(RestPurchaseReturnLineInput("grl-1", "it-1", "wh-1", "100", 2)))).isSuccess)
        assertTrue(vm.transitionPurchaseReturnOnline(cloudCompany, "ae-p2p", "pr-1", RestTransitionPurchaseReturnPayload("requested")).isSuccess)
        assertTrue(vm.postPurchaseReturnOnline(cloudCompany, "ae-p2p", "pr-1").isSuccess)

        assertTrue(vm.createSupplierDebitNoteOnline(cloudCompany, "ae-p2p", RestCreateSupplierDebitNotePayload("sup-1", "si-1", null, "per-1", "price_variance", "2026-12-15", "SAR", amount_minor = "2000", tax_minor = "0", is_tax_recoverable = false, reason = "Price variance")).isSuccess)
        assertTrue("Must hit /supplier-debit-notes and NOT pure /debit-notes", captured.last().url.endsWith("/supplier-debit-notes"))

        assertTrue(vm.createSupplierPaymentOnline(cloudCompany, "ae-p2p", RestCreateSupplierPaymentPayload("sup-1", "per-1", "2026-12-15", "bank_transfer", "SAR", amount_minor = "40000", bank_account_id = "bank-1")).isSuccess)
        assertTrue(vm.approveSupplierPaymentOnline(cloudCompany, "ae-p2p", "pay-1", RestApprovePaymentPayload("approve", "Treasury approved")).isSuccess)
        assertTrue(vm.postSupplierPaymentOnline(cloudCompany, "ae-p2p", "pay-1").isSuccess)

        assertTrue(vm.applyPayableAllocationsOnline(cloudCompany, "ae-p2p", RestApplyPayableAllocationsPayload("pay-1", listOf(RestPayableAllocationItemInput("si-1", "40000")))).isSuccess)
        assertTrue("Must hit /payable-allocations and NOT O2C /allocations", captured.last().url.endsWith("/payable-allocations"))

        assertTrue(vm.createStockTransferOnline(cloudCompany, "ae-p2p", RestCreateStockTransferPayload("wh-1", "wh-2", "per-1", "2026-12-15", lines = listOf(RestStockTransferLineInput("it-1", "uom-1", 2, "300")))).isSuccess)
        assertTrue(vm.approveStockTransferOnline(cloudCompany, "ae-p2p", "tr-1").isSuccess)
        assertTrue(vm.dispatchStockTransferOnline(cloudCompany, "ae-p2p", "tr-1", RestDispatchStockTransferPayload(listOf(RestDispatchTransferLineInput("trl-1", "300")))).isSuccess)
        assertTrue(vm.receiveStockTransferOnline(cloudCompany, "ae-p2p", "tr-1", RestReceiveStockTransferPayload(listOf(RestReceiveTransferLineInput("trl-1", "290", "Transit shortage")))).isSuccess)

        assertTrue(vm.createStockCountOnline(cloudCompany, "ae-p2p", RestCreateStockCountPayload("wh-1", "per-1", "2026-12-15")).isSuccess)
        assertTrue(vm.recordStockCountLinesOnline(cloudCompany, "ae-p2p", "cnt-1", RestRecordStockCountLinesPayload("first", false, listOf(RestStockCountLineInput("it-1", "490")))).isSuccess)
        assertTrue(vm.reviewOrApproveStockCountOnline(cloudCompany, "ae-p2p", "cnt-1", RestReviewStockCountPayload("approve")).isSuccess)
        assertTrue(vm.postStockCountOnline(cloudCompany, "ae-p2p", "cnt-1", "Approved count").isSuccess)
        assertTrue(vm.createStockAdjustmentOnline(cloudCompany, "ae-p2p", RestCreateStockAdjustmentPayload("wh-1", "per-1", "2026-12-15", "Damaged unit write-off", listOf(RestStockAdjustmentLineInput("it-1", "-100")))).isSuccess)

        // Every mutating request carried Authorization, Idempotency-Key, 64-hex X-Request-Hash, and schema_version=1
        val mutating = captured.filter { it.method != "GET" }
        assertTrue(mutating.size >= 25)
        for (req in mutating) {
            assertTrue(req.headers["Authorization"]?.startsWith("Bearer ") == true)
            assertTrue((req.headers["Idempotency-Key"]?.length ?: 0) >= 8)
            assertEquals(64, req.headers["X-Request-Hash"]?.length)
            assertTrue(req.bodyJson?.contains("\"schema_version\":1") == true)
        }

        // 5. Verify structured HTTP error propagation
        for (status in listOf(401, 403, 409, 422)) {
            simulatedErrorStatus = status
            val res = vm.postSupplierInvoiceOnline(cloudCompany, "ae-p2p", "si-1")
            assertTrue(res.isFailure)
            assertEquals("ERR_$status", vm.uiState.value.errorCode)
        }
        simulatedErrorStatus = null

        // 6. Entity switch / sign-out wipes all volatile P2P state
        vm.clearOnEntitySwitchOrSignOut()
        assertNull(vm.uiState.value.activeEntityId)
        assertNull(vm.uiState.value.entityContext)
        assertTrue(vm.uiState.value.suppliers.isEmpty())
        assertNull(vm.uiState.value.valuation)
    }

    @Test
    fun roomSchemaV8_remainsBitForBitFrozen() {
        val candidates = listOf(
            File("schemas/com.example.data.local.MizanDatabase/8.json"),
            File("app/schemas/com.example.data.local.MizanDatabase/8.json")
        )
        val schemaFile = candidates.firstOrNull { it.exists() }
        assertTrue("Room v8 schema 8.json must exist", schemaFile != null)
        val digest = MessageDigest.getInstance("SHA-256").digest(schemaFile!!.readBytes())
        val hex = digest.joinToString("") { "%02x".format(it) }
        assertEquals(
            "Room v8 schema MUST remain frozen!",
            "c86a20fe1e0209d3de5582fa7a97c21136b11fbd731f81b393d4e3737f8dba2d",
            hex
        )
    }
}
