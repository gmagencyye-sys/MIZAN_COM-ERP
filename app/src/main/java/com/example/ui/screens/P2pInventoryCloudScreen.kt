package com.example.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.ScrollableTabRow
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.data.cloud.RestApplyPayableAllocationsPayload
import com.example.data.cloud.RestApproveOverridePayload
import com.example.data.cloud.RestApprovePaymentPayload
import com.example.data.cloud.RestApproveStockTransferPayload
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
import com.example.data.cloud.RestDisputeOrVoidSupplierInvoicePayload
import com.example.data.cloud.RestGoodsReceiptLineInput
import com.example.data.cloud.RestInspectGoodsReceiptLineInput
import com.example.data.cloud.RestInspectGoodsReceiptPayload
import com.example.data.cloud.RestMatchingTolerancesPayload
import com.example.data.cloud.RestP2pDocumentSummary
import com.example.data.cloud.RestPayableAllocationItemInput
import com.example.data.cloud.RestPostPurchaseReturnPayload
import com.example.data.cloud.RestPreviewPayableAllocationPayload
import com.example.data.cloud.RestPurchaseReturnLineInput
import com.example.data.cloud.RestQuarantineDecisionPayload
import com.example.data.cloud.RestReceiveStockTransferPayload
import com.example.data.cloud.RestReceiveTransferLineInput
import com.example.data.cloud.RestRecordStockCountLinesPayload
import com.example.data.cloud.RestReverseGoodsReceiptPayload
import com.example.data.cloud.RestReviewStockCountPayload
import com.example.data.cloud.RestStockAdjustmentLineInput
import com.example.data.cloud.RestStockCountLineInput
import com.example.data.cloud.RestStockTransferLineInput
import com.example.data.cloud.RestSupplierBankChangeDecisionPayload
import com.example.data.cloud.RestSupplierBankChangeRequestPayload
import com.example.data.cloud.RestSupplierInvoiceLineInput
import com.example.data.cloud.RestSupplierLifecyclePayload
import com.example.data.cloud.RestTransitionPurchaseReturnPayload
import com.example.data.cloud.RestUpdateSupplierPayload
import com.example.data.local.entity.CompanyEntity
import com.example.data.prefs.ActiveCloudEntityState
import com.example.data.prefs.AppLaunchMode
import com.example.ui.components.MizanDropdownField
import com.example.ui.viewmodel.P2pInventoryCloudViewModel
import kotlinx.coroutines.launch
import java.math.BigInteger

private val P2P_POS_INT_REGEX = Regex("^[1-9][0-9]{0,17}$")
private val P2P_NON_NEG_INT_REGEX = Regex("^(0|[1-9][0-9]{0,17})$")
private val P2P_SIGNED_NON_ZERO_INT_REGEX = Regex("^-?[1-9][0-9]{0,17}$")
private val P2P_ISO_DATE_REGEX = Regex("^\\d{4}-\\d{2}-\\d{2}$")

private fun parseP2pPositiveInt(raw: String): BigInteger? {
    val clean = raw.trim()
    if (!P2P_POS_INT_REGEX.matches(clean)) return null
    return clean.toBigIntegerOrNull()?.takeIf { it > BigInteger.ZERO }
}

private fun parseP2pNonNegInt(raw: String): BigInteger? {
    val clean = raw.trim()
    if (!P2P_NON_NEG_INT_REGEX.matches(clean)) return null
    return clean.toBigIntegerOrNull()?.takeIf { it >= BigInteger.ZERO }
}

private fun parseP2pSignedNonZeroInt(raw: String): BigInteger? {
    val clean = raw.trim()
    if (!P2P_SIGNED_NON_ZERO_INT_REGEX.matches(clean)) return null
    return clean.toBigIntegerOrNull()?.takeIf { it != BigInteger.ZERO }
}

private data class P2pConfirmAction(
    val title: String,
    val message: String,
    val onConfirm: () -> Unit
)

/**
 * Operational Jetpack Compose workspace for Batch 2 + Batch B3 P2P & Inventory (Online PostgreSQL Only).
 *
 * - Strictly honors STANDALONE_LOCAL vs CLOUD_LINKED_ONLINE_CENTRAL isolation (CON-11) & UID ownership.
 * - Displays authoritative server statuses, masked IBANs, valuation & reconciliation (zero local accounting math).
 * - Zero Float/Double money or quantity math; uses integer strings and BigInteger validation only (CON-13).
 * - Gates all mutating actions strictly by canonical RBAC permissions from `/context`.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun P2pInventoryCloudScreen(
    company: CompanyEntity?,
    accountingEntityId: String,
    userUid: String,
    isArabic: Boolean,
    viewModel: P2pInventoryCloudViewModel,
    launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
    activeCloudEntity: ActiveCloudEntityState? = null,
    onClose: (() -> Unit)? = null
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    var selectedTab by rememberSaveable { mutableIntStateOf(0) }

    fun pick(ar: String, en: String): String = if (isArabic) ar else en

    val activeCompany = company?.takeIf { !it.isDemo && !it.cloudWorkspaceId.isNullOrBlank() }
    val effectiveEntityId = accountingEntityId.trim().ifBlank {
        if (launchMode == AppLaunchMode.CLOUD) activeCloudEntity?.accountingEntityId?.trim().orEmpty() else ""
    }
    val isCloudEligible = when (launchMode) {
        AppLaunchMode.CLOUD -> activeCloudEntity?.isValid == true &&
            effectiveEntityId.isNotBlank() &&
            userUid.isNotBlank() &&
            activeCloudEntity.ownerUid == userUid
        AppLaunchMode.LOCAL, AppLaunchMode.DEMO -> false
        AppLaunchMode.UNCONFIGURED -> activeCompany != null && effectiveEntityId.isNotBlank()
    }
    val isBusy = state.isLoading || state.isSubmitting

    val refreshWorkspace = {
        viewModel.setCloudContext(launchMode, activeCloudEntity)
        if (isCloudEligible && userUid.isNotBlank()) {
            viewModel.launchRefresh(activeCompany, effectiveEntityId, userUid, launchMode, activeCloudEntity)
        } else {
            viewModel.clearOnEntitySwitchOrSignOut()
        }
    }

    LaunchedEffect(
        activeCompany?.id,
        launchMode,
        activeCloudEntity?.workspaceId,
        activeCloudEntity?.accountingEntityId,
        activeCloudEntity?.ownerUid,
        effectiveEntityId,
        userUid
    ) {
        viewModel.setCloudContext(launchMode, activeCloudEntity)
        if (isCloudEligible && userUid.isNotBlank()) {
            viewModel.launchRefresh(activeCompany, effectiveEntityId, userUid, launchMode, activeCloudEntity)
        } else {
            viewModel.clearOnEntitySwitchOrSignOut()
        }
    }

    val ctx = state.entityContext
    val baseCurrencyCode = ctx?.baseCurrency?.code?.trim().orEmpty()
    val availableCurrencies = ctx?.currencies.orEmpty()
    val openPeriods = remember(ctx?.fiscalPeriods) {
        ctx?.fiscalPeriods?.filter { it.status == "open" }.orEmpty()
    }
    val defaultOpenPeriod = openPeriods.firstOrNull()
    val defaultDateStr = defaultOpenPeriod?.startDate.orEmpty()

    var pendingConfirm by remember { mutableStateOf<P2pConfirmAction?>(null) }

    // --- Tab 0: Suppliers ---
    var showCreateSupplier by remember { mutableStateOf(false) }
    var supCode by remember { mutableStateOf("") }
    var supName by remember { mutableStateOf("") }
    var supRole by remember { mutableStateOf("supplier") }
    var supTax by remember { mutableStateOf("") }
    var supIban by remember { mutableStateOf("") }
    var supTerms by remember { mutableStateOf("30") }

    var editSupplierId by remember { mutableStateOf<String?>(null) }
    var editSupName by remember { mutableStateOf("") }
    var editSupTax by remember { mutableStateOf("") }
    var editSupPhone by remember { mutableStateOf("") }
    var editSupTerms by remember { mutableStateOf("") }
    var editSupNotes by remember { mutableStateOf("") }

    var lifecycleSupplierId by remember { mutableStateOf<String?>(null) }
    var lifecycleTargetStatus by remember { mutableStateOf("on_hold") }
    var lifecycleReason by remember { mutableStateOf("") }

    var bankReqSupplierId by remember { mutableStateOf<String?>(null) }
    var bankProposedBank by remember { mutableStateOf("") }
    var bankProposedAccount by remember { mutableStateOf("") }
    var bankProposedIban by remember { mutableStateOf("") }
    var bankProposedHolder by remember { mutableStateOf("") }
    var bankReason by remember { mutableStateOf("") }

    var bankReviewReqId by remember { mutableStateOf("") }
    var bankReviewNote by remember { mutableStateOf("Checker verified") }

    // --- Tab 1: Goods Receipts ---
    var showCreateGr by remember { mutableStateOf(false) }
    var grSupplierId by remember { mutableStateOf("") }
    var grWarehouseId by remember { mutableStateOf("") }
    var grItemId by remember { mutableStateOf("") }
    var grPeriodId by remember { mutableStateOf("") }
    var grCurrency by remember { mutableStateOf("") }
    var grDate by remember { mutableStateOf("") }
    var grQtyScaled by remember { mutableStateOf("100") }
    var grUnitCostMinor by remember { mutableStateOf("1500") }
    var grPoRef by remember { mutableStateOf("") }
    var grFormError by remember { mutableStateOf<String?>(null) }

    var inspectGrId by remember { mutableStateOf<String?>(null) }
    var inspectLineId by remember { mutableStateOf("") }
    var inspectAcceptedQty by remember { mutableStateOf("") }
    var inspectRejectedQty by remember { mutableStateOf("0") }
    var inspectReason by remember { mutableStateOf("") }

    var decideGrId by remember { mutableStateOf<String?>(null) }
    var decideDecision by remember { mutableStateOf("accept") }
    var decideReason by remember { mutableStateOf("") }
    var decideNotes by remember { mutableStateOf("") }

    var reverseGrId by remember { mutableStateOf<String?>(null) }
    var reverseGrPeriodId by remember { mutableStateOf("") }
    var reverseGrDate by remember { mutableStateOf("") }
    var reverseGrReason by remember { mutableStateOf("") }

    // --- Tab 2: Supplier Invoices & Matching Tolerances ---
    var showTolerances by remember { mutableStateOf(false) }
    var tolQtyBps by remember { mutableStateOf("") }
    var tolPriceBps by remember { mutableStateOf("") }
    var tolTaxMinor by remember { mutableStateOf("0") }
    var tolMcAboveMinor by remember { mutableStateOf("0") }
    var tolBlockHold by remember { mutableStateOf(true) }
    var tolAllowAdv by remember { mutableStateOf(false) }
    var tolError by remember { mutableStateOf<String?>(null) }

    var showCreateSinv by remember { mutableStateOf(false) }
    var sinvSupplierId by remember { mutableStateOf("") }
    var sinvPeriodId by remember { mutableStateOf("") }
    var sinvCurrency by remember { mutableStateOf("") }
    var sinvGrLineId by remember { mutableStateOf("") }
    var sinvLineKind by remember { mutableStateOf("stock") }
    var sinvItemId by remember { mutableStateOf("") }
    var sinvWhId by remember { mutableStateOf("") }
    var sinvRef by remember { mutableStateOf("") }
    var sinvIssueDate by remember { mutableStateOf("") }
    var sinvDueDate by remember { mutableStateOf("") }
    var sinvDesc by remember { mutableStateOf("") }
    var sinvQtyScaled by remember { mutableStateOf("") }
    var sinvUnitCostMinor by remember { mutableStateOf("") }
    var sinvTaxBps by remember { mutableStateOf("") }
    var sinvUnitScaleInput by remember { mutableStateOf("") }
    var sinvFormError by remember { mutableStateOf<String?>(null) }

    var overrideInvoiceId by remember { mutableStateOf<String?>(null) }
    var overrideNote by remember { mutableStateOf("Checker override approved") }

    var statusInvoiceId by remember { mutableStateOf<String?>(null) }
    var statusInvoiceAction by remember { mutableStateOf("dispute") }
    var statusInvoiceReason by remember { mutableStateOf("") }
    var voidPeriodId by remember { mutableStateOf("") }
    var voidDate by remember { mutableStateOf("") }

    // --- Tab 3: Purchase Returns & Supplier Debit Notes ---
    var showCreatePret by remember { mutableStateOf(false) }
    var pretSupplierId by remember { mutableStateOf("") }
    var pretGrId by remember { mutableStateOf("") }
    var pretGrLineId by remember { mutableStateOf("") }
    var pretItemId by remember { mutableStateOf("") }
    var pretWhId by remember { mutableStateOf("") }
    var pretPeriodId by remember { mutableStateOf("") }
    var pretCurrency by remember { mutableStateOf("") }
    var pretCondition by remember { mutableStateOf("defective") }
    var pretDate by remember { mutableStateOf("") }
    var pretQtyScaled by remember { mutableStateOf("") }
    var pretUnitScaleInput by remember { mutableStateOf("") }
    var pretReason by remember { mutableStateOf("") }
    var pretFormError by remember { mutableStateOf<String?>(null) }

    var showCreateSdn by remember { mutableStateOf(false) }
    var sdnSupplierId by remember { mutableStateOf("") }
    var sdnInvoiceId by remember { mutableStateOf("") }
    var sdnPeriodId by remember { mutableStateOf("") }
    var sdnKind by remember { mutableStateOf("price_variance") }
    var sdnCurrency by remember { mutableStateOf("") }
    var sdnDate by remember { mutableStateOf("") }
    var sdnAmountMinor by remember { mutableStateOf("") }
    var sdnTaxMinor by remember { mutableStateOf("0") }
    var sdnReason by remember { mutableStateOf("") }
    var sdnFormError by remember { mutableStateOf<String?>(null) }

    // --- Tab 4: Supplier Payments & Payable Allocations ---
    var showCreateSpay by remember { mutableStateOf(false) }
    var spaySupplierId by remember { mutableStateOf("") }
    var spayPeriodId by remember { mutableStateOf("") }
    var spayCurrency by remember { mutableStateOf("") }
    var spayMethod by remember { mutableStateOf("bank_transfer") }
    var spayAccountId by remember { mutableStateOf("") }
    var spayDate by remember { mutableStateOf("") }
    var spayAmountMinor by remember { mutableStateOf("") }
    var spayRef by remember { mutableStateOf("") }
    var spayFormError by remember { mutableStateOf<String?>(null) }

    var pallocPaymentId by remember { mutableStateOf("") }
    val pallocAmounts = remember { mutableStateMapOf<String, String>() }
    var pallocFormError by remember { mutableStateOf<String?>(null) }

    // --- Tab 5: Stock Transfers ---
    var showCreateTransfer by remember { mutableStateOf(false) }
    var trFromWhId by remember { mutableStateOf("") }
    var trToWhId by remember { mutableStateOf("") }
    var trItemId by remember { mutableStateOf("") }
    var trDate by remember { mutableStateOf("") }
    var trQtyScaled by remember { mutableStateOf("") }
    var trFormError by remember { mutableStateOf<String?>(null) }

    var receiveTransferId by remember { mutableStateOf<String?>(null) }
    var receiveLineId by remember { mutableStateOf("") }
    var receiveQtyScaled by remember { mutableStateOf("") }
    var receiveDiscScaled by remember { mutableStateOf("0") }
    var receiveDiscReason by remember { mutableStateOf("") }
    var receiveCloseTransfer by remember { mutableStateOf(true) }

    var cancelTransferId by remember { mutableStateOf<String?>(null) }
    var cancelTransferReason by remember { mutableStateOf("") }

    // --- Tab 6: Stock Counts & Adjustments ---
    var showCreateCount by remember { mutableStateOf(false) }
    var cntWhId by remember { mutableStateOf("") }
    var cntPeriodId by remember { mutableStateOf("") }
    var cntDate by remember { mutableStateOf("") }

    var recordCountId by remember { mutableStateOf<String?>(null) }
    var recordPass by remember { mutableStateOf("first") }
    var recordRefreshSnap by remember { mutableStateOf(false) }
    var recordItemId by remember { mutableStateOf("") }
    var recordCountedQty by remember { mutableStateOf("") }
    var recordReason by remember { mutableStateOf("") }

    var adjWhId by remember { mutableStateOf("") }
    var adjItemId by remember { mutableStateOf("") }
    var adjPeriodId by remember { mutableStateOf("") }
    var adjDate by remember { mutableStateOf("") }
    var adjDeltaScaled by remember { mutableStateOf("-100") }
    var adjUnitCostMinor by remember { mutableStateOf("") }
    var adjReason by remember { mutableStateOf("Cycle adjustment") }
    var adjFormError by remember { mutableStateOf<String?>(null) }

    // Clear volatile form state when entity / user changes
    LaunchedEffect(effectiveEntityId, userUid) {
        grSupplierId = ""
        grWarehouseId = ""
        grItemId = ""
        grPeriodId = ""
        grCurrency = ""
        sinvSupplierId = ""
        sinvPeriodId = ""
        sinvCurrency = ""
        sinvGrLineId = ""
        pretSupplierId = ""
        pretGrId = ""
        pretGrLineId = ""
        pretPeriodId = ""
        pretCurrency = ""
        sdnSupplierId = ""
        sdnInvoiceId = ""
        sdnPeriodId = ""
        sdnCurrency = ""
        spaySupplierId = ""
        spayPeriodId = ""
        spayCurrency = ""
        spayAccountId = ""
        pallocPaymentId = ""
        pallocAmounts.clear()
        trFromWhId = ""
        trToWhId = ""
        trItemId = ""
        cntWhId = ""
        cntPeriodId = ""
        adjWhId = ""
        adjItemId = ""
        adjPeriodId = ""
    }

    // Sync sensible defaults once context arrives (CON-13: zero hardcoded currency/period)
    LaunchedEffect(state.entityContext, state.suppliers, state.warehouses, state.items, state.matchingTolerances) {
        if (grSupplierId.isBlank()) grSupplierId = state.suppliers.firstOrNull()?.id.orEmpty()
        if (grWarehouseId.isBlank()) grWarehouseId = state.warehouses.firstOrNull()?.id.orEmpty()
        if (grItemId.isBlank()) grItemId = state.items.firstOrNull()?.id.orEmpty()
        if (grPeriodId.isBlank()) grPeriodId = defaultOpenPeriod?.id.orEmpty()
        if (grCurrency.isBlank()) grCurrency = baseCurrencyCode
        if (grDate.isBlank() && defaultDateStr.isNotBlank()) grDate = defaultDateStr

        if (sinvSupplierId.isBlank()) sinvSupplierId = state.suppliers.firstOrNull()?.id.orEmpty()
        if (sinvPeriodId.isBlank()) sinvPeriodId = defaultOpenPeriod?.id.orEmpty()
        if (sinvCurrency.isBlank()) sinvCurrency = baseCurrencyCode
        if (sinvItemId.isBlank()) sinvItemId = state.items.firstOrNull()?.id.orEmpty()
        if (sinvWhId.isBlank()) sinvWhId = state.warehouses.firstOrNull()?.id.orEmpty()
        if (sinvIssueDate.isBlank() && defaultDateStr.isNotBlank()) sinvIssueDate = defaultDateStr
        if (sinvDueDate.isBlank() && defaultDateStr.isNotBlank()) sinvDueDate = defaultDateStr

        if (pretSupplierId.isBlank()) pretSupplierId = state.suppliers.firstOrNull()?.id.orEmpty()
        if (pretPeriodId.isBlank()) pretPeriodId = defaultOpenPeriod?.id.orEmpty()
        if (pretCurrency.isBlank()) pretCurrency = baseCurrencyCode
        if (pretItemId.isBlank()) pretItemId = state.items.firstOrNull()?.id.orEmpty()
        if (pretWhId.isBlank()) pretWhId = state.warehouses.firstOrNull()?.id.orEmpty()
        if (pretDate.isBlank() && defaultDateStr.isNotBlank()) pretDate = defaultDateStr

        if (sdnSupplierId.isBlank()) sdnSupplierId = state.suppliers.firstOrNull()?.id.orEmpty()
        if (sdnPeriodId.isBlank()) sdnPeriodId = defaultOpenPeriod?.id.orEmpty()
        if (sdnCurrency.isBlank()) sdnCurrency = baseCurrencyCode
        if (sdnDate.isBlank() && defaultDateStr.isNotBlank()) sdnDate = defaultDateStr

        if (spaySupplierId.isBlank()) spaySupplierId = state.suppliers.firstOrNull()?.id.orEmpty()
        if (spayPeriodId.isBlank()) spayPeriodId = defaultOpenPeriod?.id.orEmpty()
        if (spayCurrency.isBlank()) spayCurrency = baseCurrencyCode
        if (spayDate.isBlank() && defaultDateStr.isNotBlank()) spayDate = defaultDateStr

        if (trFromWhId.isBlank()) trFromWhId = state.warehouses.firstOrNull()?.id.orEmpty()
        if (trToWhId.isBlank()) trToWhId = state.warehouses.getOrNull(1)?.id ?: state.warehouses.firstOrNull()?.id.orEmpty()
        if (trItemId.isBlank()) trItemId = state.items.firstOrNull()?.id.orEmpty()
        if (trDate.isBlank() && defaultDateStr.isNotBlank()) trDate = defaultDateStr

        if (cntWhId.isBlank()) cntWhId = state.warehouses.firstOrNull()?.id.orEmpty()
        if (cntPeriodId.isBlank()) cntPeriodId = defaultOpenPeriod?.id.orEmpty()
        if (cntDate.isBlank() && defaultDateStr.isNotBlank()) cntDate = defaultDateStr

        if (adjWhId.isBlank()) adjWhId = state.warehouses.firstOrNull()?.id.orEmpty()
        if (adjItemId.isBlank()) adjItemId = state.items.firstOrNull()?.id.orEmpty()
        if (adjPeriodId.isBlank()) adjPeriodId = defaultOpenPeriod?.id.orEmpty()
        if (adjDate.isBlank() && defaultDateStr.isNotBlank()) adjDate = defaultDateStr

        state.matchingTolerances?.let { tol ->
            if (tolQtyBps.isBlank() && tol.qtyToleranceBps != null) tolQtyBps = tol.qtyToleranceBps.toString()
            if (tolPriceBps.isBlank() && tol.priceToleranceBps != null) tolPriceBps = tol.priceToleranceBps.toString()
            if (tol.taxToleranceMinor != null && tolTaxMinor == "0") tolTaxMinor = tol.taxToleranceMinor
            if (tol.requireMakerCheckerAboveMinor != null && tolMcAboveMinor == "0") tolMcAboveMinor = tol.requireMakerCheckerAboveMinor
            tolBlockHold = tol.blockPaymentOnHold
            tolAllowAdv = tol.allowUnallocatedSupplierAdvance
        }
    }

    val tabs = if (isArabic) {
        listOf("الموردون", "الاستلامات", "فواتير الموردين", "المرتجعات", "المدفوعات", "التحويلات", "الجرد", "التقييم")
    } else {
        listOf("Suppliers", "Receipts", "Invoices", "Returns", "Payments", "Transfers", "Counts", "Valuation")
    }
    val tabTags = listOf(
        "p2p_tab_suppliers",
        "p2p_tab_receipts",
        "p2p_tab_invoices",
        "p2p_tab_returns",
        "p2p_tab_payments",
        "p2p_tab_transfers",
        "p2p_tab_counts",
        "p2p_tab_valuation"
    )

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(12.dp)
            .testTag("p2p_cloud_workspace")
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = pick("المشتريات والمخزون السحابي (P2P)", "Cloud P2P & Inventory"),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    text = ctx?.let {
                        "${it.accountingEntityName} • ${it.baseCurrency?.code ?: "—"} • ${it.actorRoleCode}"
                    } ?: pick("وضع سحابي مباشر عبر PostgreSQL", "Online PostgreSQL Authoritative Ledger"),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (isCloudEligible) {
                    OutlinedButton(
                        onClick = { refreshWorkspace() },
                        enabled = !isBusy,
                        modifier = Modifier.testTag("p2p_cloud_refresh_btn")
                    ) {
                        Text(pick("تحديث", "Refresh"), maxLines = 1)
                    }
                }
                if (onClose != null) {
                    OutlinedButton(onClick = onClose, modifier = Modifier.testTag("p2p_cloud_close_btn")) {
                        Text(pick("إغلاق", "Close"), maxLines = 1)
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(8.dp))

        if (!isCloudEligible) {
            Card(
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer),
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("p2p_standalone_isolated_banner")
            ) {
                Column(modifier = Modifier.padding(14.dp)) {
                    Text(
                        text = pick("الوضع المحلي المستقل (معزول عن السحابة)", "Standalone Local Mode (Cloud Isolated)"),
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.Bold
                    )
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = pick(
                            "هذه المنشأة محلية مستقلة ولا ترتبط بدفتر PostgreSQL السحابي (CON-11). اربط منشأة سحابية صالحة ومصادقاً عليها لإدارة المشتريات والمخزون.",
                            "This session is strictly isolated in Standalone Local mode (CON-11). Switch to an authenticated Cloud-Linked entity to access P2P & Inventory."
                        ),
                        style = MaterialTheme.typography.bodySmall
                    )
                }
            }
            return
        }

        state.lastOutcome?.let { outcome ->
            Card(
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 6.dp)
                    .testTag("p2p_cloud_outcome_banner")
            ) {
                Text(
                    text = "${outcome.operationState}: ${outcome.documentNumber.ifBlank { outcome.resourceId }} (HTTP ${outcome.httpStatus})",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onPrimaryContainer,
                    modifier = Modifier.padding(10.dp)
                )
            }
        }

        state.errorMessage?.let { errMsg ->
            Card(
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 8.dp)
                    .testTag("p2p_cloud_error_banner")
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "${state.errorCode ?: "ERROR"}: $errMsg",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onErrorContainer,
                        modifier = Modifier.weight(1f)
                    )
                    if (effectiveEntityId.isNotBlank()) {
                        OutlinedButton(
                            onClick = { refreshWorkspace() },
                            enabled = !isBusy,
                            modifier = Modifier.testTag("p2p_cloud_retry_btn")
                        ) {
                            Text(pick("إعادة المحاولة", "Retry"), maxLines = 1)
                        }
                    }
                }
            }
        }

        if (isBusy) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 8.dp),
                horizontalArrangement = Arrangement.Center
            ) {
                CircularProgressIndicator()
            }
        }

        ScrollableTabRow(selectedTabIndex = selectedTab, edgePadding = 4.dp) {
            tabs.forEachIndexed { idx, title ->
                Tab(
                    selected = selectedTab == idx,
                    onClick = { selectedTab = idx },
                    text = { Text(title, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    modifier = Modifier.testTag(tabTags[idx])
                )
            }
        }

        Spacer(modifier = Modifier.height(8.dp))

        when (selectedTab) {
            // =========================================================================
            // TAB 0: SUPPLIERS (Create, Edit, Lifecycle, Remittance Maker-Checker, Statement)
            // =========================================================================
            0 -> LazyColumn(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .testTag("p2p_suppliers_list"),
                contentPadding = PaddingValues(bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                if (state.hasPermission("party_link.create")) {
                    item {
                        OutlinedButton(
                            onClick = { showCreateSupplier = !showCreateSupplier },
                            enabled = !isBusy,
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("p2p_toggle_new_supplier")
                        ) {
                            Text(
                                if (showCreateSupplier) pick("إخفاء نموذج المورد", "Hide Supplier Form")
                                else pick("+ مورد جديد سحابياً", "+ New Cloud Supplier")
                            )
                        }
                    }
                    if (showCreateSupplier) {
                        item {
                            Card(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("p2p_supplier_form")
                            ) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    OutlinedTextField(
                                        value = supCode,
                                        onValueChange = { supCode = it },
                                        label = { Text(pick("رمز المورد *", "Supplier Code *")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_sup_code_input")
                                    )
                                    OutlinedTextField(
                                        value = supName,
                                        onValueChange = { supName = it },
                                        label = { Text(pick("اسم المورد *", "Supplier Name *")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_sup_name_input")
                                    )
                                    MizanDropdownField(
                                        label = pick("الدور", "Party Role"),
                                        selectedText = supRole,
                                        options = listOf("supplier", "both"),
                                        optionLabel = { it },
                                        onSelect = { supRole = it },
                                        modifier = Modifier.testTag("p2p_sup_role_picker")
                                    )
                                }
                            }
                        }
                        item {
                            Card(modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    OutlinedTextField(
                                        value = supTax,
                                        onValueChange = { supTax = it },
                                        label = { Text(pick("الرقم الضريبي", "Tax Number")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_sup_tax_input")
                                    )
                                    OutlinedTextField(
                                        value = supIban,
                                        onValueChange = { supIban = it },
                                        label = { Text("IBAN") },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_sup_iban_input")
                                    )
                                    OutlinedTextField(
                                        value = supTerms,
                                        onValueChange = { supTerms = it.filter(Char::isDigit) },
                                        label = { Text(pick("شروط السداد (أيام)", "Payment Terms (Days)")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_sup_terms_input")
                                    )
                                    Button(
                                        onClick = {
                                            scope.launch {
                                                val terms = supTerms.trim().toIntOrNull()?.coerceIn(0, 3650) ?: 0
                                                val res = viewModel.createSupplierOnline(
                                                    activeCompany,
                                                    effectiveEntityId,
                                                    RestCreateSupplierPayload(
                                                        code = supCode.trim(),
                                                        display_name = supName.trim(),
                                                        party_role = supRole,
                                                        tax_number = supTax.trim().ifBlank { null },
                                                        payment_terms_days = terms,
                                                        remittance_iban = supIban.trim().ifBlank { null }
                                                    )
                                                )
                                                if (res.isSuccess) {
                                                    supCode = ""
                                                    supName = ""
                                                    supTax = ""
                                                    supIban = ""
                                                    showCreateSupplier = false
                                                    refreshWorkspace()
                                                }
                                            }
                                        },
                                        enabled = !isBusy && supCode.isNotBlank() && supName.isNotBlank(),
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_sup_save_btn")
                                    ) {
                                        Text(pick("حفظ المورد سحابياً", "Save Cloud Supplier"))
                                    }
                                }
                            }
                        }
                    }
                }
                if (state.hasPermission("approval.approve")) {
                    item {
                        Card(modifier = Modifier.fillMaxWidth().testTag("p2p_bank_review_card")) {
                            Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text(pick("مراجعة طلبات تغيير الحساب البنكي", "Review Bank Change Request"), style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold)
                                OutlinedTextField(
                                    value = bankReviewReqId,
                                    onValueChange = { bankReviewReqId = it },
                                    label = { Text(pick("معرف طلب تغيير البنك UUID", "Bank Request UUID")) },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth().testTag("p2p_bank_review_req_id_input")
                                )
                                OutlinedTextField(
                                    value = bankReviewNote,
                                    onValueChange = { bankReviewNote = it },
                                    label = { Text(pick("ملاحظة المراجع *", "Review Note *")) },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth().testTag("p2p_bank_review_note_input")
                                )
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Button(
                                        onClick = {
                                            scope.launch {
                                                val res = viewModel.approveSupplierBankChangeOnline(
                                                    activeCompany,
                                                    effectiveEntityId,
                                                    bankReviewReqId.trim(),
                                                    RestSupplierBankChangeDecisionPayload("approve", bankReviewNote.trim())
                                                )
                                                if (res.isSuccess) {
                                                    bankReviewReqId = ""
                                                    refreshWorkspace()
                                                }
                                            }
                                        },
                                        enabled = !isBusy && bankReviewReqId.isNotBlank() && bankReviewNote.trim().length >= 2,
                                        modifier = Modifier.weight(1f).testTag("p2p_bank_approve_btn")
                                    ) {
                                        Text(pick("اعتماد البنك", "Approve Bank"), maxLines = 1)
                                    }
                                    OutlinedButton(
                                        onClick = {
                                            scope.launch {
                                                val res = viewModel.approveSupplierBankChangeOnline(
                                                    activeCompany,
                                                    effectiveEntityId,
                                                    bankReviewReqId.trim(),
                                                    RestSupplierBankChangeDecisionPayload("reject", bankReviewNote.trim())
                                                )
                                                if (res.isSuccess) {
                                                    bankReviewReqId = ""
                                                    refreshWorkspace()
                                                }
                                            }
                                        },
                                        enabled = !isBusy && bankReviewReqId.isNotBlank() && bankReviewNote.trim().length >= 2,
                                        modifier = Modifier.weight(1f).testTag("p2p_bank_reject_btn")
                                    ) {
                                        Text(pick("رفض", "Reject"), maxLines = 1)
                                    }
                                }
                            }
                        }
                    }
                }
                if (state.suppliers.isEmpty()) {
                    item { EmptyP2pNotice(isArabic) }
                } else {
                    items(state.suppliers, key = { it.id }) { sup ->
                        val supMeta = state.supplierMetaById[sup.id]
                        Card(modifier = Modifier.fillMaxWidth().testTag("p2p_supplier_card_${sup.code}")) {
                            Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text("${sup.code} — ${sup.displayName}", fontWeight = FontWeight.Bold)
                                Text(
                                    text = "${sup.partyKind.uppercase()} • ${sup.supplierStatus.uppercase()} • Open AP: ${sup.openPayableMinor} ${sup.currencyCode}",
                                    style = MaterialTheme.typography.bodySmall
                                )
                                if (state.canReadRemittance() && sup.remittanceIbanMasked != null) {
                                    Text(
                                        text = "IBAN (${sup.remittanceBankName ?: "Bank"}): ${sup.remittanceIbanMasked}",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.primary
                                    )
                                }
                                if (sup.duplicateTaxReviewFlag) {
                                    Text(
                                        text = pick("تنبيه: رقم ضريبي مكرر للمراجعة", "Flag: Duplicate Tax Review"),
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.error
                                    )
                                }
                                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    if (state.hasPermission("party_link.statement.read")) {
                                        OutlinedButton(
                                            onClick = {
                                                scope.launch {
                                                    viewModel.loadSupplierStatementOnline(activeCompany, effectiveEntityId, sup.id)
                                                }
                                            },
                                            enabled = !isBusy,
                                            modifier = Modifier.testTag("p2p_sup_stmt_btn_${sup.code}")
                                        ) {
                                            Text(pick("كشف حساب", "Statement"))
                                        }
                                    }
                                    if (state.hasPermission("party_link.update")) {
                                        OutlinedButton(
                                            onClick = {
                                                editSupName = sup.displayName
                                                editSupTax = sup.taxNumber.orEmpty()
                                                editSupPhone = supMeta?.phone.orEmpty()
                                                editSupTerms = (supMeta?.paymentTermsDays ?: 30).toString()
                                                editSupNotes = supMeta?.notes.orEmpty()
                                                editSupplierId = sup.id
                                            },
                                            enabled = !isBusy,
                                            modifier = Modifier.testTag("p2p_sup_edit_btn_${sup.code}")
                                        ) {
                                            Text(pick("تعديل", "Edit"))
                                        }
                                        OutlinedButton(
                                            onClick = { bankReqSupplierId = sup.id },
                                            enabled = !isBusy,
                                            modifier = Modifier.testTag("p2p_sup_bank_btn_${sup.code}")
                                        ) {
                                            Text(pick("تغيير البنك", "Change Bank"))
                                        }
                                        OutlinedButton(
                                            onClick = {
                                                lifecycleTargetStatus = if (sup.supplierStatus == "active") "on_hold" else "active"
                                                lifecycleReason = ""
                                                lifecycleSupplierId = sup.id
                                            },
                                            enabled = !isBusy,
                                            modifier = Modifier.testTag("p2p_sup_lifecycle_btn_${sup.code}")
                                        ) {
                                            Text(pick("الحالة", "Lifecycle"))
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // =========================================================================
            // TAB 1: GOODS RECEIPTS (Create, Inspect QC, Decide Quarantine, Post GRNI, Reverse)
            // =========================================================================
            1 -> LazyColumn(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .testTag("p2p_receipts_list"),
                contentPadding = PaddingValues(bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                if (state.hasPermission("stock_adjustment.create") && state.suppliers.isNotEmpty() && state.warehouses.isNotEmpty() && state.items.isNotEmpty() && openPeriods.isNotEmpty() && baseCurrencyCode.isNotBlank()) {
                    item {
                        OutlinedButton(
                            onClick = {
                                grFormError = null
                                showCreateGr = !showCreateGr
                            },
                            enabled = !isBusy,
                            modifier = Modifier.fillMaxWidth().testTag("p2p_toggle_new_gr")
                        ) {
                            Text(if (showCreateGr) pick("إخفاء إنشاء الاستلام", "Hide GR Form") else pick("+ سند استلام مخزني", "+ New Goods Receipt"))
                        }
                    }
                    if (showCreateGr) {
                        val selectedSup = state.suppliers.firstOrNull { it.id == grSupplierId } ?: state.suppliers.first()
                        val selectedWh = state.warehouses.firstOrNull { it.id == grWarehouseId } ?: state.warehouses.first()
                        val selectedItem = state.items.firstOrNull { it.id == grItemId } ?: state.items.first()
                        val selectedPeriod = openPeriods.firstOrNull { it.id == grPeriodId } ?: openPeriods.first()
                        val selectedCcy = grCurrency.ifBlank { baseCurrencyCode }
                        item {
                            Card(modifier = Modifier.fillMaxWidth().testTag("p2p_gr_form")) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    MizanDropdownField(
                                        label = pick("المورد *", "Supplier *"),
                                        selectedText = "${selectedSup.code} — ${selectedSup.displayName}",
                                        options = state.suppliers,
                                        optionLabel = { "${it.code} — ${it.displayName}" },
                                        onSelect = { grSupplierId = it.id; grFormError = null },
                                        modifier = Modifier.testTag("p2p_gr_supplier_picker")
                                    )
                                    MizanDropdownField(
                                        label = pick("المستودع *", "Warehouse *"),
                                        selectedText = selectedWh.label,
                                        options = state.warehouses,
                                        optionLabel = { it.label },
                                        onSelect = { grWarehouseId = it.id; grFormError = null },
                                        modifier = Modifier.testTag("p2p_gr_warehouse_picker")
                                    )
                                    MizanDropdownField(
                                        label = pick("الصنف *", "Item *"),
                                        selectedText = selectedItem.label,
                                        options = state.items,
                                        optionLabel = { it.label },
                                        onSelect = { grItemId = it.id; grFormError = null },
                                        modifier = Modifier.testTag("p2p_gr_item_picker")
                                    )
                                }
                            }
                        }
                        item {
                            Card(modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    MizanDropdownField(
                                        label = pick("الفترة المالية *", "Fiscal Period *"),
                                        selectedText = selectedPeriod.periodCode,
                                        options = openPeriods,
                                        optionLabel = { "${it.periodCode} (${it.startDate}..${it.endDate})" },
                                        onSelect = { grPeriodId = it.id; grFormError = null },
                                        modifier = Modifier.testTag("p2p_gr_period_picker")
                                    )
                                    if (availableCurrencies.isNotEmpty()) {
                                        MizanDropdownField(
                                            label = pick("العملة *", "Currency *"),
                                            selectedText = selectedCcy,
                                            options = availableCurrencies,
                                            optionLabel = { "${it.code} — ${it.name}" },
                                            onSelect = { grCurrency = it.code; grFormError = null },
                                            modifier = Modifier.testTag("p2p_gr_currency_picker")
                                        )
                                    }
                                    OutlinedTextField(
                                        value = grDate,
                                        onValueChange = { grDate = it; grFormError = null },
                                        label = { Text(pick("تاريخ الاستلام YYYY-MM-DD *", "Receipt Date *")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_gr_date_input")
                                    )
                                }
                            }
                        }
                        item {
                            Card(modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    OutlinedTextField(
                                        value = grQtyScaled,
                                        onValueChange = { grQtyScaled = it; grFormError = null },
                                        label = { Text(pick("الكمية المستلمة (مقاسة) *", "Received Qty (scaled) *")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_gr_qty_input")
                                    )
                                    OutlinedTextField(
                                        value = grUnitCostMinor,
                                        onValueChange = { grUnitCostMinor = it; grFormError = null },
                                        label = { Text(pick("تكلفة الوحدة (أصغر وحدة) *", "Unit Cost (minor) *")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_gr_cost_input")
                                    )
                                    OutlinedTextField(
                                        value = grPoRef,
                                        onValueChange = { grPoRef = it },
                                        label = { Text(pick("مرجع أمر الشراء", "PO Reference")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_gr_po_input")
                                    )
                                }
                            }
                        }
                        item {
                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                grFormError?.let { err ->
                                    Text(err, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall, modifier = Modifier.testTag("p2p_gr_form_error"))
                                }
                                Button(
                                    onClick = {
                                        val uomId = selectedItem.secondaryId?.trim().orEmpty()
                                        val qty = parseP2pPositiveInt(grQtyScaled)
                                        val cost = parseP2pNonNegInt(grUnitCostMinor)
                                        val dateClean = grDate.trim()
                                        when {
                                            uomId.isBlank() -> grFormError = pick("الصنف يفتقد وحدة القياس (uom_id).", "Selected item is missing unit of measure.")
                                            !P2P_ISO_DATE_REGEX.matches(dateClean) -> grFormError = pick("أدخل تاريخاً بصيغة YYYY-MM-DD.", "Enter a valid YYYY-MM-DD receipt date.")
                                            qty == null -> grFormError = pick("الكمية يجب أن تكون عدداً صحيحاً موجباً.", "Received quantity must be a positive integer.")
                                            cost == null -> grFormError = pick("التكلفة يجب أن تكون عدداً صحيحاً غير سالب.", "Unit cost must be a non-negative integer.")
                                            else -> scope.launch {
                                                val res = viewModel.createGoodsReceiptOnline(
                                                    activeCompany,
                                                    effectiveEntityId,
                                                    RestCreateGoodsReceiptPayload(
                                                        party_link_id = selectedSup.id,
                                                        warehouse_id = selectedWh.id,
                                                        fiscal_period_id = selectedPeriod.id,
                                                        receipt_date = dateClean,
                                                        currency_code = selectedCcy,
                                                        external_po_reference = grPoRef.trim().ifBlank { null },
                                                        lines = listOf(
                                                            RestGoodsReceiptLineInput(
                                                                item_id = selectedItem.id,
                                                                uom_id = uomId,
                                                                received_qty_scaled = qty.toString(),
                                                                unit_cost_minor = cost.toString()
                                                            )
                                                        )
                                                    )
                                                )
                                                if (res.isSuccess) {
                                                    showCreateGr = false
                                                    grPoRef = ""
                                                    refreshWorkspace()
                                                }
                                            }
                                        }
                                    },
                                    enabled = !isBusy,
                                    modifier = Modifier.fillMaxWidth().testTag("p2p_gr_create_btn")
                                ) {
                                    Text(pick("إنشاء مسودة الاستلام", "Create GR Draft"))
                                }
                            }
                        }
                    }
                }
                P2pDocumentListItems(
                    scope = this,
                    docs = state.goodsReceipts,
                    isArabic = isArabic,
                    actions = { doc ->
                        val grMeta = state.goodsReceiptMetaById[doc.id]
                        if (doc.status == "draft" && state.hasPermission("stock_adjustment.create") && grMeta?.lines?.isNotEmpty() == true) {
                            OutlinedButton(
                                onClick = {
                                    val firstLine = grMeta.lines.first()
                                    inspectLineId = firstLine.id
                                    inspectAcceptedQty = firstLine.receivedQtyScaled
                                    inspectRejectedQty = "0"
                                    inspectReason = ""
                                    inspectGrId = doc.id
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("p2p_gr_inspect_btn_${doc.id}")
                            ) {
                                Text(pick("فحص الجودة", "Inspect QC"))
                            }
                        }
                        if (doc.status == "draft" && state.hasPermission("approval.approve")) {
                            OutlinedButton(
                                onClick = {
                                    decideDecision = "accept"
                                    decideReason = ""
                                    decideNotes = ""
                                    decideGrId = doc.id
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("p2p_gr_decide_btn_${doc.id}")
                            ) {
                                Text(pick("قرار الحجر", "Quarantine Decision"))
                            }
                        }
                        if (doc.status == "draft" && state.hasPermission("stock_adjustment.post")) {
                            Button(
                                onClick = {
                                    pendingConfirm = P2pConfirmAction(
                                        title = pick("تأكيد ترحيل الاستلام GRNI", "Confirm Post GRNI"),
                                        message = pick(
                                            "سيتم ترحيل سند الاستلام ${doc.documentNumber} إلى المخزون والأستاذ العام. لا يمكن التراجع إلا بعكس السند.",
                                            "Post goods receipt ${doc.documentNumber} to inventory and GL? Posted documents require reversal to correct."
                                        ),
                                        onConfirm = {
                                            scope.launch {
                                                val res = viewModel.postGoodsReceiptOnline(activeCompany, effectiveEntityId, doc.id)
                                                if (res.isSuccess) refreshWorkspace()
                                            }
                                        }
                                    )
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("p2p_gr_post_btn_${doc.id}")
                            ) {
                                Text(pick("ترحيل GRNI", "Post GRNI"))
                            }
                        }
                        if (doc.status == "posted" && state.hasPermission("stock_adjustment.post") && openPeriods.isNotEmpty()) {
                            OutlinedButton(
                                onClick = {
                                    reverseGrPeriodId = openPeriods.first().id
                                    reverseGrDate = defaultDateStr
                                    reverseGrReason = ""
                                    reverseGrId = doc.id
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("p2p_gr_reverse_btn_${doc.id}")
                            ) {
                                Text(pick("عكس الاستلام", "Reverse"))
                            }
                        }
                    }
                )
            }

            // =========================================================================
            // TAB 2: SUPPLIER INVOICES & MATCHING TOLERANCES
            // =========================================================================
            2 -> LazyColumn(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .testTag("p2p_invoices_list"),
                contentPadding = PaddingValues(bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                if (state.hasPermission("entity.settings.manage")) {
                    item {
                        OutlinedButton(
                            onClick = { tolError = null; showTolerances = !showTolerances },
                            enabled = !isBusy,
                            modifier = Modifier.fillMaxWidth().testTag("p2p_toggle_tolerances")
                        ) {
                            Text(
                                if (showTolerances) pick("إخفاء حدود المطابقة", "Hide Matching Tolerances")
                                else pick("إعدادات حدود المطابقة الثلاثية", "3-Way Matching Tolerances")
                            )
                        }
                    }
                    if (showTolerances) {
                        item {
                            Card(modifier = Modifier.fillMaxWidth().testTag("p2p_tolerances_form")) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    state.matchingTolerances?.let { cur ->
                                        Text(
                                            text = if (cur.configured) {
                                                pick(
                                                    "مفعّل: كمية=${cur.qtyToleranceBps ?: 0} bps | سعر=${cur.priceToleranceBps ?: 0} bps | ضريبة=${cur.taxToleranceMinor ?: "0"}",
                                                    "Configured: qty=${cur.qtyToleranceBps ?: 0} bps | price=${cur.priceToleranceBps ?: 0} bps | tax=${cur.taxToleranceMinor ?: "0"}"
                                                )
                                            } else {
                                                pick("غير مهيأ بعد (CON-13 يتطلب التحديد الصريح)", "Not yet configured (CON-13 explicit config required)")
                                            },
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.primary
                                        )
                                    }
                                    OutlinedTextField(
                                        value = tolQtyBps,
                                        onValueChange = { tolQtyBps = it.filter(Char::isDigit); tolError = null },
                                        label = { Text(pick("سماحية الكمية (bps 0..100000) *", "Qty Tolerance (bps) *")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_tol_qty_bps_input")
                                    )
                                    OutlinedTextField(
                                        value = tolPriceBps,
                                        onValueChange = { tolPriceBps = it.filter(Char::isDigit); tolError = null },
                                        label = { Text(pick("سماحية السعر (bps 0..100000) *", "Price Tolerance (bps) *")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_tol_price_bps_input")
                                    )
                                    OutlinedTextField(
                                        value = tolTaxMinor,
                                        onValueChange = { tolTaxMinor = it.filter(Char::isDigit); tolError = null },
                                        label = { Text(pick("سماحية الضريبة (أصغر وحدة) *", "Tax Tolerance (minor) *")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_tol_tax_minor_input")
                                    )
                                }
                            }
                        }
                        item {
                            Card(modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    OutlinedTextField(
                                        value = tolMcAboveMinor,
                                        onValueChange = { tolMcAboveMinor = it.filter(Char::isDigit); tolError = null },
                                        label = { Text(pick("حد الرقابة الثنائية (أصغر وحدة)", "Maker-Checker Above (minor)")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_tol_mc_above_input")
                                    )
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Checkbox(
                                            checked = tolBlockHold,
                                            onCheckedChange = { tolBlockHold = it },
                                            modifier = Modifier.testTag("p2p_tol_block_hold_check")
                                        )
                                        Text(pick("حظر الدفع للمورد المجمّد", "Block payment on hold"), style = MaterialTheme.typography.bodySmall)
                                    }
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Checkbox(
                                            checked = tolAllowAdv,
                                            onCheckedChange = { tolAllowAdv = it },
                                            modifier = Modifier.testTag("p2p_tol_allow_adv_check")
                                        )
                                        Text(pick("السماح بدفعة مقدمة غير مخصصة", "Allow unallocated supplier advance"), style = MaterialTheme.typography.bodySmall)
                                    }
                                    tolError?.let { err ->
                                        Text(err, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall, modifier = Modifier.testTag("p2p_tol_form_error"))
                                    }
                                    Button(
                                        onClick = {
                                            val qBps = tolQtyBps.trim().toIntOrNull()
                                            val pBps = tolPriceBps.trim().toIntOrNull()
                                            val tMinor = parseP2pNonNegInt(tolTaxMinor)
                                            val mcMinor = parseP2pNonNegInt(tolMcAboveMinor.ifBlank { "0" })
                                            when {
                                                qBps == null || qBps !in 0..100_000 -> tolError = pick("سماحية الكمية يجب أن تكون بين 0 و 100000.", "Qty tolerance bps must be 0..100000.")
                                                pBps == null || pBps !in 0..100_000 -> tolError = pick("سماحية السعر يجب أن تكون بين 0 و 100000.", "Price tolerance bps must be 0..100000.")
                                                tMinor == null -> tolError = pick("سماحية الضريبة غير صالحة.", "Tax tolerance minor must be a non-negative integer.")
                                                mcMinor == null -> tolError = pick("حد الرقابة الثنائية غير صالح.", "Maker-checker threshold must be a non-negative integer.")
                                                else -> scope.launch {
                                                    val res = viewModel.upsertMatchingTolerancesOnline(
                                                        activeCompany,
                                                        effectiveEntityId,
                                                        RestMatchingTolerancesPayload(
                                                            qty_tolerance_bps = qBps,
                                                            price_tolerance_bps = pBps,
                                                            tax_tolerance_minor = tMinor.toString(),
                                                            require_maker_checker_above_minor = mcMinor.toString(),
                                                            block_payment_on_hold = tolBlockHold,
                                                            allow_unallocated_supplier_advance = tolAllowAdv
                                                        )
                                                    )
                                                    if (res.isSuccess) {
                                                        showTolerances = false
                                                        refreshWorkspace()
                                                    }
                                                }
                                            }
                                        },
                                        enabled = !isBusy,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_tol_save_btn")
                                    ) {
                                        Text(pick("حفظ حدود المطابقة", "Save Matching Tolerances"))
                                    }
                                }
                            }
                        }
                    }
                }

                if (state.hasPermission("supplier_invoice.create") && state.suppliers.isNotEmpty() && openPeriods.isNotEmpty() && baseCurrencyCode.isNotBlank()) {
                    item {
                        OutlinedButton(
                            onClick = { sinvFormError = null; showCreateSinv = !showCreateSinv },
                            enabled = !isBusy,
                            modifier = Modifier.fillMaxWidth().testTag("p2p_toggle_new_sinv")
                        ) {
                            Text(if (showCreateSinv) pick("إخفاء نموذج فاتورة المورد", "Hide Supplier Invoice Form") else pick("+ فاتورة مورد جديدة", "+ New Supplier Invoice"))
                        }
                    }
                    if (showCreateSinv) {
                        val selSup = state.suppliers.firstOrNull { it.id == sinvSupplierId } ?: state.suppliers.first()
                        val selPeriod = openPeriods.firstOrNull { it.id == sinvPeriodId } ?: openPeriods.first()
                        val selCcy = sinvCurrency.ifBlank { baseCurrencyCode }
                        val grLinesForSup = state.goodsReceipts
                            .filter { it.status == "posted" }
                            .flatMap { gr ->
                                val meta = state.goodsReceiptMetaById[gr.id]
                                if (meta == null || meta.partyLinkId != selSup.id) emptyList()
                                else meta.lines.map { line -> gr to line }
                            }
                        val linkedGrPair = grLinesForSup.firstOrNull { it.second.id == sinvGrLineId }
                        val selItem = state.items.firstOrNull { it.id == sinvItemId } ?: state.items.firstOrNull()
                        val selWh = state.warehouses.firstOrNull { it.id == sinvWhId } ?: state.warehouses.firstOrNull()
                        item {
                            Card(modifier = Modifier.fillMaxWidth().testTag("p2p_sinv_form")) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    MizanDropdownField(
                                        label = pick("المورد *", "Supplier *"),
                                        selectedText = "${selSup.code} — ${selSup.displayName}",
                                        options = state.suppliers,
                                        optionLabel = { "${it.code} — ${it.displayName}" },
                                        onSelect = { sinvSupplierId = it.id; sinvGrLineId = ""; sinvFormError = null },
                                        modifier = Modifier.testTag("p2p_sinv_supplier_picker")
                                    )
                                    MizanDropdownField(
                                        label = pick("الفترة المالية *", "Fiscal Period *"),
                                        selectedText = selPeriod.periodCode,
                                        options = openPeriods,
                                        optionLabel = { "${it.periodCode} (${it.startDate}..${it.endDate})" },
                                        onSelect = { sinvPeriodId = it.id; sinvFormError = null },
                                        modifier = Modifier.testTag("p2p_sinv_period_picker")
                                    )
                                    if (availableCurrencies.isNotEmpty()) {
                                        MizanDropdownField(
                                            label = pick("العملة *", "Currency *"),
                                            selectedText = selCcy,
                                            options = availableCurrencies,
                                            optionLabel = { "${it.code} — ${it.name}" },
                                            onSelect = { sinvCurrency = it.code; sinvFormError = null },
                                            modifier = Modifier.testTag("p2p_sinv_currency_picker")
                                        )
                                    }
                                }
                            }
                        }
                        item {
                            Card(modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    if (grLinesForSup.isNotEmpty()) {
                                        val grOptions = listOf<Pair<String, String>>("" to pick("سطر يدوي بدون ربط", "Manual / No GR Link")) +
                                            grLinesForSup.map { (gr, l) ->
                                                l.id to "${gr.documentNumber} • ${l.sku} (rem:${l.remainingInvoiceableQtyScaled})"
                                            }
                                        MizanDropdownField(
                                            label = pick("ربط بسطر استلام (3-Way)", "Link GR Line (Optional)"),
                                            selectedLabel = grOptions.firstOrNull { it.first == sinvGrLineId }?.second ?: grOptions.first().second,
                                            options = grOptions,
                                            onSelect = { chosenId ->
                                                sinvGrLineId = chosenId
                                                val pair = grLinesForSup.firstOrNull { it.second.id == chosenId }
                                                if (pair != null) {
                                                    sinvLineKind = "stock"
                                                    sinvItemId = pair.second.itemId
                                                    sinvWhId = state.goodsReceiptMetaById[pair.first.id]?.warehouseId.orEmpty()
                                                    if (sinvDesc.isBlank()) sinvDesc = pair.second.itemName.ifBlank { pair.second.sku }
                                                    if (sinvQtyScaled.isBlank()) sinvQtyScaled = pair.second.remainingInvoiceableQtyScaled
                                                    if (sinvUnitCostMinor.isBlank() && pair.second.unitCostMinor != "0") sinvUnitCostMinor = pair.second.unitCostMinor
                                                }
                                            },
                                            modifier = Modifier.testTag("p2p_sinv_gr_line_picker")
                                        )
                                    }
                                    MizanDropdownField(
                                        label = pick("نوع السطر *", "Line Kind *"),
                                        selectedText = sinvLineKind,
                                        options = listOf("stock", "service", "expense", "asset"),
                                        optionLabel = { it },
                                        onSelect = { sinvLineKind = it; sinvFormError = null },
                                        modifier = Modifier.testTag("p2p_sinv_line_kind_picker")
                                    )
                                    if (sinvLineKind == "stock" && linkedGrPair == null && selItem != null) {
                                        MizanDropdownField(
                                            label = pick("الصنف *", "Item *"),
                                            selectedText = selItem.label,
                                            options = state.items,
                                            optionLabel = { it.label },
                                            onSelect = { sinvItemId = it.id; if (sinvDesc.isBlank()) sinvDesc = it.label },
                                            modifier = Modifier.testTag("p2p_sinv_item_picker")
                                        )
                                    }
                                    if (sinvLineKind == "stock" && linkedGrPair == null && selWh != null) {
                                        MizanDropdownField(
                                            label = pick("المستودع *", "Warehouse *"),
                                            selectedText = selWh.label,
                                            options = state.warehouses,
                                            optionLabel = { it.label },
                                            onSelect = { sinvWhId = it.id },
                                            modifier = Modifier.testTag("p2p_sinv_wh_picker")
                                        )
                                    }
                                }
                            }
                        }
                        item {
                            Card(modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    OutlinedTextField(
                                        value = sinvRef,
                                        onValueChange = { sinvRef = it; sinvFormError = null },
                                        label = { Text(pick("رقم فاتورة المورد (المرجع) *", "Supplier Reference *")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_sinv_ref_input")
                                    )
                                    OutlinedTextField(
                                        value = sinvIssueDate,
                                        onValueChange = { sinvIssueDate = it; sinvFormError = null },
                                        label = { Text(pick("تاريخ الفاتورة YYYY-MM-DD *", "Issue Date *")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_sinv_issue_date_input")
                                    )
                                    OutlinedTextField(
                                        value = sinvDueDate,
                                        onValueChange = { sinvDueDate = it; sinvFormError = null },
                                        label = { Text(pick("تاريخ الاستحقاق YYYY-MM-DD *", "Due Date *")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_sinv_due_date_input")
                                    )
                                }
                            }
                        }
                        item {
                            Card(modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    OutlinedTextField(
                                        value = sinvDesc,
                                        onValueChange = { sinvDesc = it; sinvFormError = null },
                                        label = { Text(pick("وصف السطر *", "Line Description *")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_sinv_desc_input")
                                    )
                                    OutlinedTextField(
                                        value = sinvQtyScaled,
                                        onValueChange = { sinvQtyScaled = it; sinvFormError = null },
                                        label = { Text(pick("الكمية (مقاسة) *", "Quantity (scaled) *")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_sinv_qty_input")
                                    )
                                    if (linkedGrPair == null) {
                                        OutlinedTextField(
                                            value = sinvUnitScaleInput,
                                            onValueChange = { sinvUnitScaleInput = it.filter(Char::isDigit).take(1); sinvFormError = null },
                                            label = { Text(pick("مقياس الوحدة (0..6) *", "Unit Scale (0..6) *")) },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth().testTag("p2p_sinv_unit_scale_input")
                                        )
                                    }
                                    OutlinedTextField(
                                        value = sinvUnitCostMinor,
                                        onValueChange = { sinvUnitCostMinor = it; sinvFormError = null },
                                        label = { Text(pick("تكلفة الوحدة (أصغر وحدة) *", "Unit Cost (minor) *")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_sinv_cost_input")
                                    )
                                    OutlinedTextField(
                                        value = sinvTaxBps,
                                        onValueChange = { sinvTaxBps = it.filter(Char::isDigit); sinvFormError = null },
                                        label = { Text(pick("الضريبة (bps اختياري، اتركه فارغاً لعدم إرسال ضريبة)", "Tax Rate bps (optional; blank = omitted)")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_sinv_tax_bps_input")
                                    )
                                }
                            }
                        }
                        item {
                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                sinvFormError?.let { err ->
                                    Text(err, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall, modifier = Modifier.testTag("p2p_sinv_form_error"))
                                }
                                Button(
                                    onClick = {
                                        val qty = parseP2pPositiveInt(sinvQtyScaled)
                                        val cost = parseP2pNonNegInt(sinvUnitCostMinor)
                                        val trimmedTaxBps = sinvTaxBps.trim()
                                        val parsedTaxBps = if (trimmedTaxBps.isEmpty()) null else trimmedTaxBps.toIntOrNull()
                                        val taxBpsInvalid = trimmedTaxBps.isNotEmpty() && (parsedTaxBps == null || parsedTaxBps !in 0..100_000)
                                        val issueD = sinvIssueDate.trim()
                                        val dueD = sinvDueDate.trim()
                                        val effectiveItemId = linkedGrPair?.second?.itemId ?: if (sinvLineKind == "stock") selItem?.id else null
                                        val effectiveWhId = linkedGrPair?.let { state.goodsReceiptMetaById[it.first.id]?.warehouseId } ?: if (sinvLineKind == "stock") selWh?.id else null
                                        val effectiveUomId = linkedGrPair?.second?.uomId ?: if (sinvLineKind == "stock") selItem?.secondaryId else null
                                        val unitScale = linkedGrPair?.second?.unitScale
                                            ?: sinvUnitScaleInput.trim().toIntOrNull()?.takeIf { it in 0..6 }
                                        when {
                                            sinvRef.isBlank() -> sinvFormError = pick("أدخل مرجع فاتورة المورد.", "Supplier reference is required.")
                                            !P2P_ISO_DATE_REGEX.matches(issueD) || !P2P_ISO_DATE_REGEX.matches(dueD) -> sinvFormError = pick("أدخل تواريخ صحيحة YYYY-MM-DD.", "Valid YYYY-MM-DD issue and due dates are required.")
                                            sinvDesc.isBlank() -> sinvFormError = pick("أدخل وصف السطر.", "Line description is required.")
                                            qty == null -> sinvFormError = pick("الكمية يجب أن تكون عدداً صحيحاً موجباً.", "Quantity must be a positive integer.")
                                            unitScale == null -> sinvFormError = pick("أدخل مقياس الوحدة (0..6) بشكل صريح.", "Explicit unit scale (0..6) is required.")
                                            cost == null -> sinvFormError = pick("سعر الوحدة غير صالح.", "Unit cost must be a non-negative integer.")
                                            taxBpsInvalid -> sinvFormError = pick("نسبة الضريبة bps غير صالحة.", "Tax rate bps must be 0..100000.")
                                            sinvLineKind == "stock" && effectiveItemId.isNullOrBlank() -> sinvFormError = pick("اختر الصنف لسطر المخزون.", "Select an item for stock invoice line.")
                                            else -> scope.launch {
                                                val res = viewModel.createSupplierInvoiceOnline(
                                                    activeCompany,
                                                    effectiveEntityId,
                                                    RestCreateSupplierInvoicePayload(
                                                        party_link_id = selSup.id,
                                                        fiscal_period_id = selPeriod.id,
                                                        supplier_reference = sinvRef.trim(),
                                                        supplier_invoice_date = issueD,
                                                        issue_date = issueD,
                                                        due_date = dueD,
                                                        currency_code = selCcy,
                                                        lines = listOf(
                                                            RestSupplierInvoiceLineInput(
                                                                line_kind = sinvLineKind,
                                                                goods_receipt_line_id = linkedGrPair?.second?.id,
                                                                item_id = effectiveItemId,
                                                                warehouse_id = effectiveWhId,
                                                                uom_id = effectiveUomId,
                                                                description = sinvDesc.trim(),
                                                                quantity_scaled = qty.toString(),
                                                                unit_scale = unitScale,
                                                                unit_cost_minor = cost.toString(),
                                                                tax_rate_bps = parsedTaxBps
                                                            )
                                                        )
                                                    )
                                                )
                                                if (res.isSuccess) {
                                                    showCreateSinv = false
                                                    sinvRef = ""
                                                    sinvDesc = ""
                                                    sinvQtyScaled = ""
                                                    sinvUnitScaleInput = ""
                                                    sinvUnitCostMinor = ""
                                                    sinvTaxBps = ""
                                                    sinvGrLineId = ""
                                                    refreshWorkspace()
                                                }
                                            }
                                        }
                                    },
                                    enabled = !isBusy,
                                    modifier = Modifier.fillMaxWidth().testTag("p2p_sinv_create_btn")
                                ) {
                                    Text(pick("إنشاء مسودة فاتورة المورد", "Create Supplier Invoice Draft"))
                                }
                            }
                        }
                    }
                }

                P2pDocumentListItems(
                    scope = this,
                    docs = state.supplierInvoices,
                    isArabic = isArabic,
                    actions = { doc ->
                        if (doc.status == "draft" && state.hasPermission("supplier_invoice.match")) {
                            OutlinedButton(
                                onClick = {
                                    scope.launch {
                                        val res = viewModel.matchSupplierInvoiceOnline(activeCompany, effectiveEntityId, doc.id)
                                        if (res.isSuccess) refreshWorkspace()
                                    }
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("p2p_sinv_match_btn_${doc.id}")
                            ) {
                                Text(pick("مطابقة ثلاثية", "Match 3-Way"))
                            }
                        }
                        if (doc.status == "draft" && doc.extraBadge == "exception_blocked" && state.hasPermission("approval.approve")) {
                            OutlinedButton(
                                onClick = {
                                    overrideNote = "Checker override approved"
                                    overrideInvoiceId = doc.id
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("p2p_sinv_approve_btn_${doc.id}")
                            ) {
                                Text(pick("اعتماد التجاوز", "Approve Override"))
                            }
                        }
                        if (doc.status == "draft" && (doc.extraBadge == "matched" || doc.extraBadge == "override_approved") && state.hasPermission("supplier_invoice.post")) {
                            Button(
                                onClick = {
                                    pendingConfirm = P2pConfirmAction(
                                        title = pick("تأكيد ترحيل فاتورة المورد", "Confirm Post Supplier Invoice"),
                                        message = pick(
                                            "سيتم ترحيل فاتورة المورد ${doc.documentNumber} وإثبات الذمم الدائنة.",
                                            "Post supplier invoice ${doc.documentNumber} to AP and General Ledger?"
                                        ),
                                        onConfirm = {
                                            scope.launch {
                                                val res = viewModel.postSupplierInvoiceOnline(activeCompany, effectiveEntityId, doc.id)
                                                if (res.isSuccess) refreshWorkspace()
                                            }
                                        }
                                    )
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("p2p_sinv_post_btn_${doc.id}")
                            ) {
                                Text(pick("ترحيل الفاتورة", "Post Invoice"))
                            }
                        }
                        if (doc.status == "posted" && doc.workflowStatus != "voided" && state.hasPermission("supplier_invoice.reverse")) {
                            OutlinedButton(
                                onClick = {
                                    statusInvoiceAction = if (doc.workflowStatus == "disputed") "resolve_dispute" else "dispute"
                                    statusInvoiceReason = ""
                                    statusInvoiceId = doc.id
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("p2p_sinv_dispute_btn_${doc.id}")
                            ) {
                                Text(if (doc.workflowStatus == "disputed") pick("رفع النزاع", "Resolve Dispute") else pick("نزاع", "Dispute"))
                            }
                            if (openPeriods.isNotEmpty()) {
                                OutlinedButton(
                                    onClick = {
                                        statusInvoiceAction = "void"
                                        voidPeriodId = openPeriods.first().id
                                        voidDate = defaultDateStr
                                        statusInvoiceReason = ""
                                        statusInvoiceId = doc.id
                                    },
                                    enabled = !isBusy,
                                    modifier = Modifier.testTag("p2p_sinv_void_btn_${doc.id}")
                                ) {
                                    Text(pick("إلغاء / عكس", "Void"))
                                }
                            }
                        }
                    }
                )
            }

            // =========================================================================
            // TAB 3: PURCHASE RETURNS & SUPPLIER DEBIT NOTES
            // =========================================================================
            3 -> LazyColumn(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .testTag("p2p_returns_list"),
                contentPadding = PaddingValues(bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                if (state.hasPermission("purchase_return.create") && state.suppliers.isNotEmpty() && openPeriods.isNotEmpty() && baseCurrencyCode.isNotBlank()) {
                    item {
                        OutlinedButton(
                            onClick = { pretFormError = null; showCreatePret = !showCreatePret },
                            enabled = !isBusy,
                            modifier = Modifier.fillMaxWidth().testTag("p2p_toggle_new_pret")
                        ) {
                            Text(if (showCreatePret) pick("إخفاء مرتجع المشتريات", "Hide Purchase Return Form") else pick("+ مرتجع مشتريات جديد", "+ New Purchase Return"))
                        }
                    }
                    if (showCreatePret) {
                        val selSup = state.suppliers.firstOrNull { it.id == pretSupplierId } ?: state.suppliers.first()
                        val selPeriod = openPeriods.firstOrNull { it.id == pretPeriodId } ?: openPeriods.first()
                        val selCcy = pretCurrency.ifBlank { baseCurrencyCode }
                        val postedGrsForSup = state.goodsReceipts.filter {
                            it.status == "posted" && state.goodsReceiptMetaById[it.id]?.partyLinkId == selSup.id
                        }
                        val selectedGrMeta = state.goodsReceiptMetaById[pretGrId]
                        val selectedGrLine = selectedGrMeta?.lines?.firstOrNull { it.id == pretGrLineId } ?: selectedGrMeta?.lines?.firstOrNull()
                        val selItem = state.items.firstOrNull { it.id == pretItemId } ?: state.items.firstOrNull()
                        val selWh = state.warehouses.firstOrNull { it.id == pretWhId } ?: state.warehouses.firstOrNull()
                        item {
                            Card(modifier = Modifier.fillMaxWidth().testTag("p2p_pret_form")) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    MizanDropdownField(
                                        label = pick("المورد *", "Supplier *"),
                                        selectedText = "${selSup.code} — ${selSup.displayName}",
                                        options = state.suppliers,
                                        optionLabel = { "${it.code} — ${it.displayName}" },
                                        onSelect = { pretSupplierId = it.id; pretGrId = ""; pretGrLineId = ""; pretFormError = null },
                                        modifier = Modifier.testTag("p2p_pret_supplier_picker")
                                    )
                                    if (postedGrsForSup.isNotEmpty()) {
                                        val grOpts = listOf("" to pick("بدون ربط بسند استلام", "Direct Return (No GR)")) +
                                            postedGrsForSup.map { it.id to "${it.documentNumber} (${it.date})" }
                                        MizanDropdownField(
                                            label = pick("سند الاستلام (اختياري)", "Goods Receipt (Optional)"),
                                            selectedLabel = grOpts.firstOrNull { it.first == pretGrId }?.second ?: grOpts.first().second,
                                            options = grOpts,
                                            onSelect = { id ->
                                                pretGrId = id
                                                val firstLine = state.goodsReceiptMetaById[id]?.lines?.firstOrNull()
                                                pretGrLineId = firstLine?.id.orEmpty()
                                                pretFormError = null
                                            },
                                            modifier = Modifier.testTag("p2p_pret_gr_picker")
                                        )
                                    }
                                    if (selectedGrMeta != null && selectedGrMeta.lines.isNotEmpty()) {
                                        MizanDropdownField(
                                            label = pick("سطر الاستلام *", "GR Line *"),
                                            selectedText = selectedGrLine?.let { "${it.sku} (rem:${it.remainingReturnableQtyScaled})" } ?: "-",
                                            options = selectedGrMeta.lines,
                                            optionLabel = { "${it.sku} — ${it.itemName} (rem:${it.remainingReturnableQtyScaled})" },
                                            onSelect = { pretGrLineId = it.id; pretFormError = null },
                                            modifier = Modifier.testTag("p2p_pret_gr_line_picker")
                                        )
                                    }
                                }
                            }
                        }
                        item {
                            Card(modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    if ((selectedGrMeta == null || selectedGrMeta.lines.isEmpty()) && selItem != null && selWh != null) {
                                        MizanDropdownField(
                                            label = pick("الصنف *", "Item *"),
                                            selectedText = selItem.label,
                                            options = state.items,
                                            optionLabel = { it.label },
                                            onSelect = { pretItemId = it.id; pretFormError = null },
                                            modifier = Modifier.testTag("p2p_pret_item_picker")
                                        )
                                        MizanDropdownField(
                                            label = pick("المستودع *", "Warehouse *"),
                                            selectedText = selWh.label,
                                            options = state.warehouses,
                                            optionLabel = { it.label },
                                            onSelect = { pretWhId = it.id; pretFormError = null },
                                            modifier = Modifier.testTag("p2p_pret_wh_picker")
                                        )
                                    }
                                    MizanDropdownField(
                                        label = pick("الفترة المالية *", "Fiscal Period *"),
                                        selectedText = selPeriod.periodCode,
                                        options = openPeriods,
                                        optionLabel = { it.periodCode },
                                        onSelect = { pretPeriodId = it.id; pretFormError = null },
                                        modifier = Modifier.testTag("p2p_pret_period_picker")
                                    )
                                    MizanDropdownField(
                                        label = pick("حالة البضاعة *", "Goods Condition *"),
                                        selectedText = pretCondition,
                                        options = listOf("defective", "damaged", "excess", "wrong_item", "expired"),
                                        optionLabel = { it },
                                        onSelect = { pretCondition = it },
                                        modifier = Modifier.testTag("p2p_pret_condition_picker")
                                    )
                                }
                            }
                        }
                        item {
                            Card(modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    OutlinedTextField(
                                        value = pretDate,
                                        onValueChange = { pretDate = it; pretFormError = null },
                                        label = { Text(pick("تاريخ الإرجاع YYYY-MM-DD *", "Return Date *")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_pret_date_input")
                                    )
                                    OutlinedTextField(
                                        value = pretQtyScaled,
                                        onValueChange = { pretQtyScaled = it; pretFormError = null },
                                        label = { Text(pick("الكمية المرتجعة (مقاسة) *", "Return Qty (scaled) *")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_pret_qty_input")
                                    )
                                    if (selectedGrLine == null) {
                                        OutlinedTextField(
                                            value = pretUnitScaleInput,
                                            onValueChange = { pretUnitScaleInput = it.filter(Char::isDigit).take(1); pretFormError = null },
                                            label = { Text(pick("مقياس الوحدة (0..6) *", "Unit Scale (0..6) *")) },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth().testTag("p2p_pret_unit_scale_input")
                                        )
                                    }
                                    OutlinedTextField(
                                        value = pretReason,
                                        onValueChange = { pretReason = it; pretFormError = null },
                                        label = { Text(pick("سبب الإرجاع (3 أحرف على الأقل) *", "Reason (min 3 chars) *")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_pret_reason_input")
                                    )
                                }
                            }
                        }
                        item {
                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                pretFormError?.let { err ->
                                    Text(err, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall, modifier = Modifier.testTag("p2p_pret_form_error"))
                                }
                                Button(
                                    onClick = {
                                        val qty = parseP2pPositiveInt(pretQtyScaled)
                                        val dateClean = pretDate.trim()
                                        val reasonClean = pretReason.trim()
                                        val rem = selectedGrLine?.remainingReturnableQtyScaled?.toBigIntegerOrNull()
                                        val itemId = selectedGrLine?.itemId ?: selItem?.id.orEmpty()
                                        val whId = selectedGrMeta?.warehouseId ?: selWh?.id.orEmpty()
                                        val pretUnitScale = selectedGrLine?.unitScale
                                            ?: pretUnitScaleInput.trim().toIntOrNull()?.takeIf { it in 0..6 }
                                        when {
                                            !P2P_ISO_DATE_REGEX.matches(dateClean) -> pretFormError = pick("أدخل تاريخاً صحيحاً YYYY-MM-DD.", "Enter a valid YYYY-MM-DD date.")
                                            qty == null -> pretFormError = pick("الكمية يجب أن تكون عدداً صحيحاً موجباً.", "Quantity must be a positive integer.")
                                            pretUnitScale == null -> pretFormError = pick("أدخل مقياس الوحدة (0..6) بشكل صريح.", "Explicit unit scale (0..6) is required.")
                                            selectedGrLine != null && (rem == null || rem <= BigInteger.ZERO) -> pretFormError = pick("لا توجد كمية متبقية قابلة للإرجاع في سطر الاستلام.", "No remaining returnable quantity on selected GR line.")
                                            selectedGrLine != null && rem != null && qty > rem -> pretFormError = pick("الكمية المطلوبة ($qty) تتجاوز المتبقي للإرجاع ($rem).", "Requested quantity ($qty) exceeds remaining returnable quantity ($rem).")
                                            itemId.isBlank() || whId.isBlank() -> pretFormError = pick("الصنف والمستودع مطلوبان.", "Item and warehouse are required.")
                                            reasonClean.length < 3 -> pretFormError = pick("السبب يجب أن يكون 3 أحرف على الأقل.", "Reason must be at least 3 characters.")
                                            else -> scope.launch {
                                                val res = viewModel.createPurchaseReturnOnline(
                                                    activeCompany,
                                                    effectiveEntityId,
                                                    RestCreatePurchaseReturnPayload(
                                                        party_link_id = selSup.id,
                                                        goods_receipt_id = selectedGrMeta?.id,
                                                        fiscal_period_id = selPeriod.id,
                                                        return_date = dateClean,
                                                        currency_code = selCcy,
                                                        goods_condition = pretCondition,
                                                        reason = reasonClean,
                                                        lines = listOf(
                                                            RestPurchaseReturnLineInput(
                                                                goods_receipt_line_id = selectedGrLine?.id,
                                                                item_id = itemId,
                                                                warehouse_id = whId,
                                                                quantity_scaled = qty.toString(),
                                                                unit_scale = pretUnitScale
                                                            )
                                                        )
                                                    )
                                                )
                                                if (res.isSuccess) {
                                                    showCreatePret = false
                                                    pretQtyScaled = ""
                                                    pretUnitScaleInput = ""
                                                    pretReason = ""
                                                    refreshWorkspace()
                                                }
                                            }
                                        }
                                    },
                                    enabled = !isBusy,
                                    modifier = Modifier.fillMaxWidth().testTag("p2p_pret_create_btn")
                                ) {
                                    Text(pick("إنشاء مسودة المرتجع", "Create Purchase Return Draft"))
                                }
                            }
                        }
                    }
                }

                P2pDocumentListItems(
                    scope = this,
                    docs = state.purchaseReturns,
                    isArabic = isArabic,
                    actions = { doc ->
                        if (doc.status == "draft" && doc.workflowStatus == "draft" && state.hasPermission("purchase_return.create")) {
                            OutlinedButton(
                                onClick = {
                                    scope.launch {
                                        val res = viewModel.transitionPurchaseReturnOnline(
                                            activeCompany,
                                            effectiveEntityId,
                                            doc.id,
                                            RestTransitionPurchaseReturnPayload(target_status = "requested")
                                        )
                                        if (res.isSuccess) refreshWorkspace()
                                    }
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("p2p_pret_request_btn_${doc.id}")
                            ) {
                                Text(pick("إرسال للاعتماد", "Submit"))
                            }
                        }
                        if (doc.status == "draft" && doc.workflowStatus == "requested" && state.hasPermission("approval.approve")) {
                            OutlinedButton(
                                onClick = {
                                    scope.launch {
                                        val res = viewModel.transitionPurchaseReturnOnline(
                                            activeCompany,
                                            effectiveEntityId,
                                            doc.id,
                                            RestTransitionPurchaseReturnPayload(target_status = "approved")
                                        )
                                        if (res.isSuccess) refreshWorkspace()
                                    }
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("p2p_pret_approve_btn_${doc.id}")
                            ) {
                                Text(pick("اعتماد", "Approve"))
                            }
                            OutlinedButton(
                                onClick = {
                                    scope.launch {
                                        val res = viewModel.transitionPurchaseReturnOnline(
                                            activeCompany,
                                            effectiveEntityId,
                                            doc.id,
                                            RestTransitionPurchaseReturnPayload(target_status = "rejected", note = "Rejected by reviewer")
                                        )
                                        if (res.isSuccess) refreshWorkspace()
                                    }
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("p2p_pret_reject_btn_${doc.id}")
                            ) {
                                Text(pick("رفض", "Reject"))
                            }
                        }
                        if (doc.status == "draft" && doc.workflowStatus == "approved" && state.hasPermission("purchase_return.create")) {
                            OutlinedButton(
                                onClick = {
                                    scope.launch {
                                        val res = viewModel.transitionPurchaseReturnOnline(
                                            activeCompany,
                                            effectiveEntityId,
                                            doc.id,
                                            RestTransitionPurchaseReturnPayload(target_status = "dispatched")
                                        )
                                        if (res.isSuccess) refreshWorkspace()
                                    }
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("p2p_pret_dispatch_btn_${doc.id}")
                            ) {
                                Text(pick("شحن للمورد", "Dispatch"))
                            }
                        }
                        if (doc.status == "draft" && doc.workflowStatus == "dispatched" && state.hasPermission("purchase_return.create")) {
                            OutlinedButton(
                                onClick = {
                                    scope.launch {
                                        val res = viewModel.transitionPurchaseReturnOnline(
                                            activeCompany,
                                            effectiveEntityId,
                                            doc.id,
                                            RestTransitionPurchaseReturnPayload(target_status = "received")
                                        )
                                        if (res.isSuccess) refreshWorkspace()
                                    }
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("p2p_pret_receive_btn_${doc.id}")
                            ) {
                                Text(pick("تأكيد الاستلام", "Mark Received"))
                            }
                        }
                        if (doc.status == "draft" && doc.workflowStatus == "received" && state.hasPermission("purchase_return.post")) {
                            Button(
                                onClick = {
                                    pendingConfirm = P2pConfirmAction(
                                        title = pick("تأكيد ترحيل مرتجع المشتريات", "Confirm Post Purchase Return"),
                                        message = pick("ترحيل مرتجع المشتريات ${doc.documentNumber} إلى المخزون والأستاذ العام؟", "Post purchase return ${doc.documentNumber}?"),
                                        onConfirm = {
                                            scope.launch {
                                                val res = viewModel.postPurchaseReturnOnline(activeCompany, effectiveEntityId, doc.id)
                                                if (res.isSuccess) refreshWorkspace()
                                            }
                                        }
                                    )
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("p2p_pret_post_btn_${doc.id}")
                            ) {
                                Text(pick("ترحيل المرتجع", "Post Return"))
                            }
                        }
                    }
                )

                if (state.hasPermission("purchase_return.post") && state.suppliers.isNotEmpty() && openPeriods.isNotEmpty() && baseCurrencyCode.isNotBlank()) {
                    item {
                        OutlinedButton(
                            onClick = { sdnFormError = null; showCreateSdn = !showCreateSdn },
                            enabled = !isBusy,
                            modifier = Modifier.fillMaxWidth().padding(top = 8.dp).testTag("p2p_toggle_new_sdn")
                        ) {
                            Text(if (showCreateSdn) pick("إخفاء إشعار مدين المورد", "Hide Supplier Debit Note Form") else pick("+ إشعار مدين مورد (مالي)", "+ New Supplier Debit Note"))
                        }
                    }
                    if (showCreateSdn) {
                        val selSup = state.suppliers.firstOrNull { it.id == sdnSupplierId } ?: state.suppliers.first()
                        val selPeriod = openPeriods.firstOrNull { it.id == sdnPeriodId } ?: openPeriods.first()
                        val selCcy = sdnCurrency.ifBlank { baseCurrencyCode }
                        val postedInvsForSup = state.supplierInvoices.filter {
                            it.status == "posted" && state.supplierInvoiceMetaById[it.id]?.partyLinkId == selSup.id
                        }
                        item {
                            Card(modifier = Modifier.fillMaxWidth().testTag("p2p_sdn_form")) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    MizanDropdownField(
                                        label = pick("المورد *", "Supplier *"),
                                        selectedText = "${selSup.code} — ${selSup.displayName}",
                                        options = state.suppliers,
                                        optionLabel = { "${it.code} — ${it.displayName}" },
                                        onSelect = { sdnSupplierId = it.id; sdnInvoiceId = ""; sdnFormError = null },
                                        modifier = Modifier.testTag("p2p_sdn_supplier_picker")
                                    )
                                    if (postedInvsForSup.isNotEmpty()) {
                                        val invOpts = listOf("" to pick("بدون ربط بفاتورة", "Unlinked")) + postedInvsForSup.map { it.id to it.documentNumber }
                                        MizanDropdownField(
                                            label = pick("فاتورة المورد (اختياري)", "Supplier Invoice (Optional)"),
                                            selectedLabel = invOpts.firstOrNull { it.first == sdnInvoiceId }?.second ?: invOpts.first().second,
                                            options = invOpts,
                                            onSelect = { sdnInvoiceId = it },
                                            modifier = Modifier.testTag("p2p_sdn_invoice_picker")
                                        )
                                    }
                                    MizanDropdownField(
                                        label = pick("نوع الإشعار *", "Debit Note Kind *"),
                                        selectedText = sdnKind,
                                        options = listOf("price_variance", "tax_variance", "qty_variance", "return_linked"),
                                        optionLabel = { it },
                                        onSelect = { sdnKind = it },
                                        modifier = Modifier.testTag("p2p_sdn_kind_picker")
                                    )
                                }
                            }
                        }
                        item {
                            Card(modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    MizanDropdownField(
                                        label = pick("الفترة المالية *", "Fiscal Period *"),
                                        selectedText = selPeriod.periodCode,
                                        options = openPeriods,
                                        optionLabel = { it.periodCode },
                                        onSelect = { sdnPeriodId = it.id },
                                        modifier = Modifier.testTag("p2p_sdn_period_picker")
                                    )
                                    if (availableCurrencies.isNotEmpty()) {
                                        MizanDropdownField(
                                            label = pick("العملة *", "Currency *"),
                                            selectedText = selCcy,
                                            options = availableCurrencies,
                                            optionLabel = { it.code },
                                            onSelect = { sdnCurrency = it.code },
                                            modifier = Modifier.testTag("p2p_sdn_currency_picker")
                                        )
                                    }
                                    OutlinedTextField(
                                        value = sdnDate,
                                        onValueChange = { sdnDate = it; sdnFormError = null },
                                        label = { Text(pick("التاريخ YYYY-MM-DD *", "Issue Date *")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_sdn_date_input")
                                    )
                                }
                            }
                        }
                        item {
                            Card(modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    OutlinedTextField(
                                        value = sdnAmountMinor,
                                        onValueChange = { sdnAmountMinor = it.filter(Char::isDigit); sdnFormError = null },
                                        label = { Text(pick("المبلغ (أصغر وحدة) *", "Amount (minor) *")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_sdn_amount_input")
                                    )
                                    OutlinedTextField(
                                        value = sdnTaxMinor,
                                        onValueChange = { sdnTaxMinor = it.filter(Char::isDigit); sdnFormError = null },
                                        label = { Text(pick("الضريبة (أصغر وحدة)", "Tax (minor)")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_sdn_tax_input")
                                    )
                                    OutlinedTextField(
                                        value = sdnReason,
                                        onValueChange = { sdnReason = it; sdnFormError = null },
                                        label = { Text(pick("السبب (3 أحرف على الأقل) *", "Reason (min 3 chars) *")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_sdn_reason_input")
                                    )
                                }
                            }
                        }
                        item {
                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                sdnFormError?.let { err ->
                                    Text(err, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall, modifier = Modifier.testTag("p2p_sdn_form_error"))
                                }
                                Button(
                                    onClick = {
                                        val amt = parseP2pPositiveInt(sdnAmountMinor)
                                        val tax = parseP2pNonNegInt(sdnTaxMinor.ifBlank { "0" })
                                        val dateClean = sdnDate.trim()
                                        val reasonClean = sdnReason.trim()
                                        when {
                                            !P2P_ISO_DATE_REGEX.matches(dateClean) -> sdnFormError = pick("أدخل تاريخاً صحيحاً YYYY-MM-DD.", "Enter a valid YYYY-MM-DD date.")
                                            amt == null -> sdnFormError = pick("المبلغ يجب أن يكون عدداً صحيحاً موجباً.", "Amount must be a positive integer.")
                                            tax == null -> sdnFormError = pick("الضريبة يجب أن تكون عدداً صحيحاً غير سالب.", "Tax must be a non-negative integer.")
                                            reasonClean.length < 3 -> sdnFormError = pick("السبب يجب أن يكون 3 أحرف على الأقل.", "Reason must be at least 3 characters.")
                                            else -> scope.launch {
                                                val res = viewModel.createSupplierDebitNoteOnline(
                                                    activeCompany,
                                                    effectiveEntityId,
                                                    RestCreateSupplierDebitNotePayload(
                                                        party_link_id = selSup.id,
                                                        supplier_invoice_id = sdnInvoiceId.ifBlank { null },
                                                        goods_receipt_id = null,
                                                        purchase_return_id = null,
                                                        fiscal_period_id = selPeriod.id,
                                                        debit_note_kind = sdnKind,
                                                        issue_date = dateClean,
                                                        currency_code = selCcy,
                                                        amount_minor = amt.toString(),
                                                        tax_minor = tax.toString(),
                                                        reason = reasonClean
                                                    )
                                                )
                                                if (res.isSuccess) {
                                                    showCreateSdn = false
                                                    sdnAmountMinor = ""
                                                    sdnReason = ""
                                                    refreshWorkspace()
                                                }
                                            }
                                        }
                                    },
                                    enabled = !isBusy,
                                    modifier = Modifier.fillMaxWidth().testTag("p2p_sdn_create_btn")
                                ) {
                                    Text(pick("إصدار إشعار مدين المورد", "Create Supplier Debit Note"))
                                }
                            }
                        }
                    }
                }

                if (state.debitNotes.isNotEmpty()) {
                    item {
                        Text(
                            text = pick("إشعارات مدين الموردين", "Supplier Debit Notes"),
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(top = 8.dp)
                        )
                    }
                    P2pDocumentListItems(scope = this, docs = state.debitNotes, isArabic = isArabic)
                }
            }

            // =========================================================================
            // TAB 4: SUPPLIER PAYMENTS & PAYABLE ALLOCATIONS
            // =========================================================================
            4 -> LazyColumn(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .testTag("p2p_payments_list"),
                contentPadding = PaddingValues(bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                item {
                    Card(modifier = Modifier.fillMaxWidth().testTag("p2p_open_payables_card")) {
                        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                text = pick("إجمالي الذمم الدائنة المفتوحة", "Total Open Payables"),
                                style = MaterialTheme.typography.labelMedium
                            )
                            Text(
                                text = "${state.openPayablesMinor} ${baseCurrencyCode.ifBlank { "minor" }}",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold
                            )
                            state.payableAllocationPreviewText?.let { previewTxt ->
                                Text(previewTxt, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary, modifier = Modifier.testTag("p2p_palloc_preview_text"))
                            }
                        }
                    }
                }

                if (state.hasPermission("payment.create") && state.suppliers.isNotEmpty() && openPeriods.isNotEmpty() && baseCurrencyCode.isNotBlank()) {
                    item {
                        OutlinedButton(
                            onClick = { spayFormError = null; showCreateSpay = !showCreateSpay },
                            enabled = !isBusy,
                            modifier = Modifier.fillMaxWidth().testTag("p2p_toggle_new_payment")
                        ) {
                            Text(if (showCreateSpay) pick("إخفاء نموذج الدفعة", "Hide Payment Form") else pick("+ سند صرف مورد جديد", "+ New Supplier Payment"))
                        }
                    }
                    if (showCreateSpay) {
                        val selSup = state.suppliers.firstOrNull { it.id == spaySupplierId } ?: state.suppliers.first()
                        val selPeriod = openPeriods.firstOrNull { it.id == spayPeriodId } ?: openPeriods.first()
                        val selCcy = spayCurrency.ifBlank { baseCurrencyCode }
                        val pool = if (spayMethod == "cash") state.cashAccounts else state.bankAccounts
                        val matchingTreasury = pool.filter { it.status == "active" && it.currencyCode.equals(selCcy, ignoreCase = true) }
                        val selectedTreasury = matchingTreasury.firstOrNull { it.id == spayAccountId } ?: matchingTreasury.firstOrNull()
                        item {
                            Card(modifier = Modifier.fillMaxWidth().testTag("p2p_spay_form")) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    MizanDropdownField(
                                        label = pick("المورد *", "Supplier *"),
                                        selectedText = "${selSup.code} — ${selSup.displayName}",
                                        options = state.suppliers,
                                        optionLabel = { "${it.code} — ${it.displayName}" },
                                        onSelect = { spaySupplierId = it.id; spayFormError = null },
                                        modifier = Modifier.testTag("p2p_spay_supplier_picker")
                                    )
                                    MizanDropdownField(
                                        label = pick("الفترة المالية *", "Fiscal Period *"),
                                        selectedText = selPeriod.periodCode,
                                        options = openPeriods,
                                        optionLabel = { it.periodCode },
                                        onSelect = { spayPeriodId = it.id },
                                        modifier = Modifier.testTag("p2p_spay_period_picker")
                                    )
                                    MizanDropdownField(
                                        label = pick("طريقة الدفع *", "Payment Method *"),
                                        selectedText = spayMethod,
                                        options = listOf("bank_transfer", "cash", "cheque", "card", "other"),
                                        optionLabel = { it },
                                        onSelect = { spayMethod = it; spayAccountId = ""; spayFormError = null },
                                        modifier = Modifier.testTag("p2p_spay_method_picker")
                                    )
                                }
                            }
                        }
                        item {
                            Card(modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    if (availableCurrencies.isNotEmpty()) {
                                        MizanDropdownField(
                                            label = pick("العملة *", "Currency *"),
                                            selectedText = selCcy,
                                            options = availableCurrencies,
                                            optionLabel = { it.code },
                                            onSelect = { spayCurrency = it.code; spayAccountId = ""; spayFormError = null },
                                            modifier = Modifier.testTag("p2p_spay_currency_picker")
                                        )
                                    }
                                    if (matchingTreasury.isNotEmpty() && selectedTreasury != null) {
                                        MizanDropdownField(
                                            label = pick("الحساب المالي المطابق للعملة *", "Matching-Currency Account *"),
                                            selectedText = "${selectedTreasury.code} — ${selectedTreasury.name} (${selectedTreasury.currencyCode})",
                                            options = matchingTreasury,
                                            optionLabel = { "${it.code} — ${it.name} (${it.currencyCode})" },
                                            onSelect = { spayAccountId = it.id; spayFormError = null },
                                            modifier = Modifier.testTag("p2p_spay_account_picker")
                                        )
                                    }
                                    OutlinedTextField(
                                        value = spayDate,
                                        onValueChange = { spayDate = it; spayFormError = null },
                                        label = { Text(pick("تاريخ الدفع YYYY-MM-DD *", "Payment Date *")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_spay_date_input")
                                    )
                                }
                            }
                        }
                        item {
                            Card(modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    OutlinedTextField(
                                        value = spayAmountMinor,
                                        onValueChange = { spayAmountMinor = it.filter(Char::isDigit); spayFormError = null },
                                        label = { Text(pick("المبلغ (أصغر وحدة) *", "Amount (minor) *")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_spay_amount_input")
                                    )
                                    OutlinedTextField(
                                        value = spayRef,
                                        onValueChange = { spayRef = it },
                                        label = { Text(pick("المرجع الخارجي / رقم الحوالة", "External Reference")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_spay_ref_input")
                                    )
                                }
                            }
                        }
                        item {
                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                spayFormError?.let { err ->
                                    Text(err, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall, modifier = Modifier.testTag("p2p_spay_form_error"))
                                }
                                Button(
                                    onClick = {
                                        val amt = parseP2pPositiveInt(spayAmountMinor)
                                        val dateClean = spayDate.trim()
                                        val loadedPool = if (spayMethod == "cash") state.cashAccounts else state.bankAccounts
                                        val accountMissingForCurrency = loadedPool.isNotEmpty() && selectedTreasury == null
                                        when {
                                            !P2P_ISO_DATE_REGEX.matches(dateClean) -> spayFormError = pick("أدخل تاريخاً صحيحاً YYYY-MM-DD.", "Enter a valid YYYY-MM-DD date.")
                                            amt == null -> spayFormError = pick("المبلغ يجب أن يكون عدداً صحيحاً موجباً.", "Amount must be a positive integer.")
                                            accountMissingForCurrency -> spayFormError = pick("لا يوجد حساب خزينة نشط يطابق عملة الدفع ($selCcy).", "No active treasury account matches currency $selCcy.")
                                            else -> scope.launch {
                                                val res = viewModel.createSupplierPaymentOnline(
                                                    activeCompany,
                                                    effectiveEntityId,
                                                    RestCreateSupplierPaymentPayload(
                                                        party_link_id = selSup.id,
                                                        fiscal_period_id = selPeriod.id,
                                                        payment_date = dateClean,
                                                        currency_code = selCcy,
                                                        amount_minor = amt.toString(),
                                                        payment_method = spayMethod,
                                                        cash_account_id = if (spayMethod == "cash") selectedTreasury?.id else null,
                                                        bank_account_id = if (spayMethod != "cash") selectedTreasury?.id else null,
                                                        external_reference = spayRef.trim().ifBlank { null }
                                                    )
                                                )
                                                if (res.isSuccess) {
                                                    showCreateSpay = false
                                                    spayAmountMinor = ""
                                                    spayRef = ""
                                                    refreshWorkspace()
                                                }
                                            }
                                        }
                                    },
                                    enabled = !isBusy,
                                    modifier = Modifier.fillMaxWidth().testTag("p2p_spay_create_btn")
                                ) {
                                    Text(pick("إنشاء مسودة الدفعة", "Create Payment Draft"))
                                }
                            }
                        }
                    }
                }

                P2pDocumentListItems(
                    scope = this,
                    docs = state.payments,
                    isArabic = isArabic,
                    actions = { doc ->
                        val payMeta = state.paymentMetaById[doc.id]
                        if (doc.status == "draft" && doc.workflowStatus != "approved" && state.hasPermission("approval.approve")) {
                            OutlinedButton(
                                onClick = {
                                    scope.launch {
                                        val res = viewModel.approveSupplierPaymentOnline(
                                            activeCompany,
                                            effectiveEntityId,
                                            doc.id,
                                            RestApprovePaymentPayload(approval_note = "Treasury approved")
                                        )
                                        if (res.isSuccess) refreshWorkspace()
                                    }
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("p2p_spay_approve_btn_${doc.id}")
                            ) {
                                Text(pick("اعتماد الدفعة", "Approve"))
                            }
                        }
                        if (doc.status == "draft" && doc.workflowStatus == "approved" && state.hasPermission("payment.post")) {
                            Button(
                                onClick = {
                                    pendingConfirm = P2pConfirmAction(
                                        title = pick("تأكيد ترحيل سند الصرف", "Confirm Post Supplier Payment"),
                                        message = pick("ترحيل سند الصرف ${doc.documentNumber} إلى الخزينة والأستاذ العام؟", "Post supplier payment ${doc.documentNumber}?"),
                                        onConfirm = {
                                            scope.launch {
                                                val res = viewModel.postSupplierPaymentOnline(activeCompany, effectiveEntityId, doc.id)
                                                if (res.isSuccess) refreshWorkspace()
                                            }
                                        }
                                    )
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("p2p_spay_post_btn_${doc.id}")
                            ) {
                                Text(pick("ترحيل الدفعة", "Post Payment"))
                            }
                        }
                        val partyIdForPreview = payMeta?.partyLinkId?.trim().orEmpty()
                        val ccyForPreview = payMeta?.currencyCode?.trim().orEmpty().ifBlank { doc.currencyCode.trim() }
                        if (doc.status == "posted" && state.hasPermission("allocation.read") && partyIdForPreview.isNotBlank() && ccyForPreview.isNotBlank()) {
                            OutlinedButton(
                                onClick = {
                                    scope.launch {
                                        viewModel.previewPayableAllocationsOnline(
                                            activeCompany,
                                            effectiveEntityId,
                                            RestPreviewPayableAllocationPayload(
                                                party_link_id = partyIdForPreview,
                                                currency_code = ccyForPreview,
                                                amount_minor = payMeta?.unallocatedMinor?.takeIf { (it.toBigIntegerOrNull() ?: BigInteger.ZERO) > BigInteger.ZERO } ?: doc.amountMinor
                                            )
                                        )
                                    }
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("p2p_spay_preview_btn_${doc.id}")
                            ) {
                                Text(pick("معاينة FIFO", "Preview FIFO"))
                            }
                        }
                    }
                )

                // --- Payable Allocations (Canonical allocation.apply ONLY; fail-closed party & currency match) ---
                if (!state.hasPermission("allocation.apply")) {
                    item {
                        Card(modifier = Modifier.fillMaxWidth().padding(top = 8.dp).testTag("p2p_payable_allocations_section")) {
                            Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text(pick("تخصيص مدفوعات الموردين (Payable Allocations)", "Payable Allocations (M30)"), fontWeight = FontWeight.Bold)
                                Text(
                                    text = pick("ليس لديك صلاحية تخصيص المدفوعات (allocation.apply).", "Missing canonical permission allocation.apply to allocate payables."),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.testTag("p2p_palloc_permission_notice")
                                )
                            }
                        }
                    }
                } else {
                    val allocatablePayments = state.payments.filter { p ->
                        val m = state.paymentMetaById[p.id]
                        p.status == "posted" &&
                            m != null &&
                            !m.partyLinkId.isNullOrBlank() &&
                            m.currencyCode.isNotBlank() &&
                            (m.unallocatedMinor.toBigIntegerOrNull() ?: BigInteger.ZERO) > BigInteger.ZERO
                    }
                    if (allocatablePayments.isEmpty()) {
                        item {
                            Card(modifier = Modifier.fillMaxWidth().padding(top = 8.dp).testTag("p2p_payable_allocations_section")) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Text(pick("تخصيص مدفوعات الموردين (Payable Allocations)", "Payable Allocations (M30)"), fontWeight = FontWeight.Bold)
                                    Text(
                                        text = pick("لا توجد دفعات مرحلة برصيد غير مخصص.", "No posted payments with unallocated balance."),
                                        style = MaterialTheme.typography.bodySmall,
                                        modifier = Modifier.testTag("p2p_palloc_no_payments")
                                    )
                                }
                            }
                        }
                    } else {
                        val selPayDoc = allocatablePayments.firstOrNull { it.id == pallocPaymentId } ?: allocatablePayments.first()
                        val selPayMeta = state.paymentMetaById[selPayDoc.id]
                        val payParty = selPayMeta?.partyLinkId?.trim().orEmpty()
                        val payCcy = selPayMeta?.currencyCode?.trim().orEmpty()
                        val payUnallocated = selPayMeta?.unallocatedMinor?.toBigIntegerOrNull() ?: BigInteger.ZERO
                        val eligibleInvoices = state.supplierInvoices.filter { inv ->
                            val im = state.supplierInvoiceMetaById[inv.id]
                            val outAmt = im?.outstandingMinor?.toBigIntegerOrNull() ?: BigInteger.ZERO
                            inv.status == "posted" &&
                                inv.workflowStatus != "voided" &&
                                im != null &&
                                payParty.isNotBlank() &&
                                im.partyLinkId.isNotBlank() &&
                                im.partyLinkId == payParty &&
                                payCcy.isNotBlank() &&
                                im.currencyCode.isNotBlank() &&
                                im.currencyCode == payCcy &&
                                outAmt > BigInteger.ZERO
                        }
                        item {
                            Card(modifier = Modifier.fillMaxWidth().padding(top = 8.dp).testTag("p2p_payable_allocations_section")) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Text(pick("تخصيص مدفوعات الموردين (Payable Allocations)", "Payable Allocations (M30)"), fontWeight = FontWeight.Bold)
                                    MizanDropdownField(
                                        label = pick("الدفعة المرحلة *", "Posted Payment *"),
                                        selectedText = "${selPayDoc.documentNumber} (unalloc: $payUnallocated $payCcy)",
                                        options = allocatablePayments,
                                        optionLabel = {
                                            val m = state.paymentMetaById[it.id]
                                            "${it.documentNumber} (${m?.unallocatedMinor ?: it.amountMinor} ${m?.currencyCode ?: it.currencyCode})"
                                        },
                                        onSelect = {
                                            pallocPaymentId = it.id
                                            pallocAmounts.clear()
                                            pallocFormError = null
                                        },
                                        modifier = Modifier.testTag("p2p_palloc_payment_picker")
                                    )
                                    if (eligibleInvoices.isEmpty()) {
                                        Text(
                                            text = pick("لا توجد فواتير مورد مطابقة للعميل والعملة برصيد مستحق.", "No matching supplier & currency posted invoices with open balance."),
                                            style = MaterialTheme.typography.bodySmall,
                                            modifier = Modifier.testTag("p2p_palloc_no_invoices")
                                        )
                                    }
                                }
                            }
                        }
                        if (eligibleInvoices.isNotEmpty()) {
                            items(eligibleInvoices, key = { "palloc_inv_${it.id}" }) { inv ->
                                val im = state.supplierInvoiceMetaById[inv.id]
                                Card(modifier = Modifier.fillMaxWidth()) {
                                    Column(modifier = Modifier.padding(10.dp)) {
                                        OutlinedTextField(
                                            value = pallocAmounts[inv.id].orEmpty(),
                                            onValueChange = { raw ->
                                                pallocAmounts[inv.id] = raw.filter(Char::isDigit)
                                                pallocFormError = null
                                            },
                                            label = { Text("${inv.documentNumber} (open: ${im?.outstandingMinor ?: "0"} $payCcy)") },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth().testTag("p2p_palloc_amount_${inv.id}")
                                        )
                                    }
                                }
                            }
                        }
                        item {
                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                pallocFormError?.let { err ->
                                    Text(err, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall, modifier = Modifier.testTag("p2p_palloc_form_error"))
                                }
                                Button(
                                    onClick = {
                                        val items = mutableListOf<RestPayableAllocationItemInput>()
                                        var totalAlloc = BigInteger.ZERO
                                        var localErr: String? = null
                                        for (inv in eligibleInvoices) {
                                            val rawAmt = pallocAmounts[inv.id].orEmpty().trim()
                                            if (rawAmt.isEmpty()) continue
                                            val parsed = parseP2pPositiveInt(rawAmt)
                                            val invOut = state.supplierInvoiceMetaById[inv.id]?.outstandingMinor?.toBigIntegerOrNull() ?: BigInteger.ZERO
                                            if (parsed == null) {
                                                localErr = pick("أدخل مبلغاً صحيحاً موجباً للفاتورة ${inv.documentNumber}.", "Enter a positive integer amount for ${inv.documentNumber}.")
                                                break
                                            }
                                            if (parsed > invOut) {
                                                localErr = pick("المبلغ المخصص لـ ${inv.documentNumber} يتجاوز الرصيد المستحق ($invOut).", "Allocation for ${inv.documentNumber} exceeds invoice outstanding ($invOut).")
                                                break
                                            }
                                            totalAlloc += parsed
                                            items += RestPayableAllocationItemInput(supplier_invoice_id = inv.id, allocated_minor = parsed.toString())
                                        }
                                        if (localErr == null && items.isEmpty()) {
                                            localErr = pick("أدخل مبلغ تخصيص واحد على الأقل.", "Enter at least one allocation amount.")
                                        }
                                        if (localErr == null && totalAlloc > payUnallocated) {
                                            localErr = pick("إجمالي التخصيص ($totalAlloc) يتجاوز الرصيد غير المخصص للدفعة ($payUnallocated).", "Total allocation ($totalAlloc) exceeds unallocated payment balance ($payUnallocated).")
                                        }
                                        if (localErr != null) {
                                            pallocFormError = localErr
                                        } else {
                                            scope.launch {
                                                val res = viewModel.applyPayableAllocationsOnline(
                                                    activeCompany,
                                                    effectiveEntityId,
                                                    RestApplyPayableAllocationsPayload(
                                                        payment_id = selPayDoc.id,
                                                        allocations = items
                                                    )
                                                )
                                                if (res.isSuccess) {
                                                    pallocAmounts.clear()
                                                    refreshWorkspace()
                                                }
                                            }
                                        }
                                    },
                                    enabled = !isBusy && eligibleInvoices.isNotEmpty(),
                                    modifier = Modifier.fillMaxWidth().testTag("p2p_palloc_apply_btn")
                                ) {
                                    Text(pick("تطبيق تخصيص المدفوعات", "Apply Payable Allocations"))
                                }
                            }
                        }
                    }
                }
                if (state.payableAllocations.isNotEmpty()) {
                    items(state.payableAllocations, key = { it.id }) { alloc ->
                        Card(modifier = Modifier.fillMaxWidth().testTag("p2p_palloc_card_${alloc.id}")) {
                            Column(modifier = Modifier.padding(10.dp)) {
                                Text("${alloc.paymentDocNumber} -> ${alloc.invoiceDocNumber}", fontWeight = FontWeight.SemiBold)
                                Text("${alloc.allocatedMinor} ${alloc.currencyCode}", style = MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                }
            }

            // =========================================================================
            // TAB 5: STOCK TRANSFERS (Create, Approve, Dispatch, Receive, Cancel)
            // =========================================================================
            5 -> LazyColumn(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .testTag("p2p_transfers_list"),
                contentPadding = PaddingValues(bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                if (state.hasPermission("stock_transfer.create") && state.warehouses.size >= 2 && state.items.isNotEmpty()) {
                    item {
                        OutlinedButton(
                            onClick = { trFormError = null; showCreateTransfer = !showCreateTransfer },
                            enabled = !isBusy,
                            modifier = Modifier.fillMaxWidth().testTag("p2p_toggle_new_transfer")
                        ) {
                            Text(if (showCreateTransfer) pick("إخفاء نموذج التحويل", "Hide Transfer Form") else pick("+ تحويل مخزني جديد", "+ New Stock Transfer"))
                        }
                    }
                    if (showCreateTransfer) {
                        val fromWh = state.warehouses.firstOrNull { it.id == trFromWhId } ?: state.warehouses.first()
                        val toWh = state.warehouses.firstOrNull { it.id == trToWhId } ?: state.warehouses.getOrElse(1) { state.warehouses.first() }
                        val selItem = state.items.firstOrNull { it.id == trItemId } ?: state.items.first()
                        item {
                            Card(modifier = Modifier.fillMaxWidth().testTag("p2p_transfer_form")) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    MizanDropdownField(
                                        label = pick("من مستودع *", "From Warehouse *"),
                                        selectedText = fromWh.label,
                                        options = state.warehouses,
                                        optionLabel = { it.label },
                                        onSelect = { trFromWhId = it.id; trFormError = null },
                                        modifier = Modifier.testTag("p2p_tr_from_wh_picker")
                                    )
                                    MizanDropdownField(
                                        label = pick("إلى مستودع *", "To Warehouse *"),
                                        selectedText = toWh.label,
                                        options = state.warehouses,
                                        optionLabel = { it.label },
                                        onSelect = { trToWhId = it.id; trFormError = null },
                                        modifier = Modifier.testTag("p2p_tr_to_wh_picker")
                                    )
                                    MizanDropdownField(
                                        label = pick("الصنف *", "Item *"),
                                        selectedText = selItem.label,
                                        options = state.items,
                                        optionLabel = { it.label },
                                        onSelect = { trItemId = it.id; trFormError = null },
                                        modifier = Modifier.testTag("p2p_tr_item_picker")
                                    )
                                }
                            }
                        }
                        item {
                            Card(modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    OutlinedTextField(
                                        value = trDate,
                                        onValueChange = { trDate = it; trFormError = null },
                                        label = { Text(pick("تاريخ التحويل YYYY-MM-DD *", "Transfer Date *")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_tr_date_input")
                                    )
                                    OutlinedTextField(
                                        value = trQtyScaled,
                                        onValueChange = { trQtyScaled = it; trFormError = null },
                                        label = { Text(pick("الكمية المطلوبة (مقاسة) *", "Requested Qty (scaled) *")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_tr_qty_input")
                                    )
                                    trFormError?.let { err ->
                                        Text(err, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall, modifier = Modifier.testTag("p2p_tr_form_error"))
                                    }
                                    Button(
                                        onClick = {
                                            val uomId = selItem.secondaryId?.trim().orEmpty()
                                            val qty = parseP2pPositiveInt(trQtyScaled)
                                            val dateClean = trDate.trim()
                                            when {
                                                fromWh.id == toWh.id -> trFormError = pick("مستودع المصدر والوجهة يجب أن يختلفا.", "Source and destination warehouses must differ.")
                                                uomId.isBlank() -> trFormError = pick("الصنف يفتقد وحدة القياس.", "Selected item is missing UoM.")
                                                !P2P_ISO_DATE_REGEX.matches(dateClean) -> trFormError = pick("أدخل تاريخاً صحيحاً YYYY-MM-DD.", "Enter a valid YYYY-MM-DD date.")
                                                qty == null -> trFormError = pick("الكمية يجب أن تكون عدداً صحيحاً موجباً.", "Requested quantity must be a positive integer.")
                                                else -> scope.launch {
                                                    val res = viewModel.createStockTransferOnline(
                                                        activeCompany,
                                                        effectiveEntityId,
                                                        RestCreateStockTransferPayload(
                                                            from_warehouse_id = fromWh.id,
                                                            to_warehouse_id = toWh.id,
                                                            transfer_date = dateClean,
                                                            lines = listOf(
                                                                RestStockTransferLineInput(
                                                                    item_id = selItem.id,
                                                                    uom_id = uomId,
                                                                    requested_qty_scaled = qty.toString()
                                                                )
                                                            )
                                                        )
                                                    )
                                                    if (res.isSuccess) {
                                                        showCreateTransfer = false
                                                        trQtyScaled = ""
                                                        refreshWorkspace()
                                                    }
                                                }
                                            }
                                        },
                                        enabled = !isBusy,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_tr_create_btn")
                                    ) {
                                        Text(pick("إنشاء مسودة التحويل", "Create Transfer Draft"))
                                    }
                                }
                            }
                        }
                    }
                }

                P2pDocumentListItems(
                    scope = this,
                    docs = state.transfers,
                    isArabic = isArabic,
                    actions = { doc ->
                        val trMeta = state.transferMetaById[doc.id]
                        if (doc.status == "draft" && doc.workflowStatus == "draft" && state.hasPermission("approval.approve")) {
                            OutlinedButton(
                                onClick = {
                                    scope.launch {
                                        val res = viewModel.approveStockTransferOnline(
                                            activeCompany,
                                            effectiveEntityId,
                                            doc.id,
                                            RestApproveStockTransferPayload(reserve_stock = true)
                                        )
                                        if (res.isSuccess) refreshWorkspace()
                                    }
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("p2p_tr_approve_btn_${doc.id}")
                            ) {
                                Text(pick("اعتماد وحجز", "Approve & Reserve"))
                            }
                        }
                        if (doc.status == "draft" && (doc.workflowStatus == "approved" || doc.workflowStatus == "reserved") && state.hasPermission("stock_transfer.dispatch")) {
                            Button(
                                onClick = {
                                    scope.launch {
                                        val res = viewModel.dispatchStockTransferOnline(activeCompany, effectiveEntityId, doc.id)
                                        if (res.isSuccess) refreshWorkspace()
                                    }
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("p2p_tr_dispatch_btn_${doc.id}")
                            ) {
                                Text(pick("إرسال", "Dispatch"))
                            }
                        }
                        if ((doc.workflowStatus == "in_transit" || doc.workflowStatus == "dispatched" || doc.workflowStatus == "partially_received") &&
                            state.hasPermission("stock_transfer.receive") &&
                            trMeta?.lines?.isNotEmpty() == true
                        ) {
                            Button(
                                onClick = {
                                    val firstLine = trMeta.lines.first()
                                    receiveLineId = firstLine.id
                                    receiveQtyScaled = firstLine.dispatchedQtyScaled.takeIf { it != "0" } ?: firstLine.requestedQtyScaled
                                    receiveDiscScaled = "0"
                                    receiveDiscReason = ""
                                    receiveCloseTransfer = true
                                    receiveTransferId = doc.id
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("p2p_tr_receive_btn_${doc.id}")
                            ) {
                                Text(pick("استلام التحويل", "Receive Transfer"))
                            }
                        }
                        if (doc.status == "draft" && doc.workflowStatus !in listOf("cancelled", "closed", "received") && state.hasPermission("stock_transfer.cancel")) {
                            OutlinedButton(
                                onClick = {
                                    cancelTransferReason = ""
                                    cancelTransferId = doc.id
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("p2p_tr_cancel_btn_${doc.id}")
                            ) {
                                Text(pick("إلغاء", "Cancel"))
                            }
                        }
                    }
                )
            }

            // =========================================================================
            // TAB 6: STOCK COUNTS & APPEND-ONLY ADJUSTMENTS
            // =========================================================================
            6 -> LazyColumn(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .testTag("p2p_counts_list"),
                contentPadding = PaddingValues(bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                if (state.hasPermission("stock_count.create") && state.warehouses.isNotEmpty() && openPeriods.isNotEmpty()) {
                    item {
                        OutlinedButton(
                            onClick = { showCreateCount = !showCreateCount },
                            enabled = !isBusy,
                            modifier = Modifier.fillMaxWidth().testTag("p2p_toggle_new_count")
                        ) {
                            Text(if (showCreateCount) pick("إخفاء نموذج الجرد", "Hide Count Form") else pick("+ بدء جلسة جرد مخزني", "+ Start Stock Count Session"))
                        }
                    }
                    if (showCreateCount) {
                        val selWh = state.warehouses.firstOrNull { it.id == cntWhId } ?: state.warehouses.first()
                        val selPeriod = openPeriods.firstOrNull { it.id == cntPeriodId } ?: openPeriods.first()
                        item {
                            Card(modifier = Modifier.fillMaxWidth().testTag("p2p_count_form")) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    MizanDropdownField(
                                        label = pick("المستودع *", "Warehouse *"),
                                        selectedText = selWh.label,
                                        options = state.warehouses,
                                        optionLabel = { it.label },
                                        onSelect = { cntWhId = it.id },
                                        modifier = Modifier.testTag("p2p_cnt_wh_picker")
                                    )
                                    MizanDropdownField(
                                        label = pick("الفترة المالية *", "Fiscal Period *"),
                                        selectedText = selPeriod.periodCode,
                                        options = openPeriods,
                                        optionLabel = { it.periodCode },
                                        onSelect = { cntPeriodId = it.id },
                                        modifier = Modifier.testTag("p2p_cnt_period_picker")
                                    )
                                    OutlinedTextField(
                                        value = cntDate,
                                        onValueChange = { cntDate = it },
                                        label = { Text(pick("تاريخ الجرد YYYY-MM-DD *", "Count Date *")) },
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_cnt_date_input")
                                    )
                                    Button(
                                        onClick = {
                                            val dateClean = cntDate.trim()
                                            if (!P2P_ISO_DATE_REGEX.matches(dateClean)) return@Button
                                            scope.launch {
                                                val res = viewModel.createStockCountOnline(
                                                    activeCompany,
                                                    effectiveEntityId,
                                                    RestCreateStockCountPayload(
                                                        warehouse_id = selWh.id,
                                                        fiscal_period_id = selPeriod.id,
                                                        count_date = dateClean
                                                    )
                                                )
                                                if (res.isSuccess) {
                                                    showCreateCount = false
                                                    refreshWorkspace()
                                                }
                                            }
                                        },
                                        enabled = !isBusy && P2P_ISO_DATE_REGEX.matches(cntDate.trim()),
                                        modifier = Modifier.fillMaxWidth().testTag("p2p_cnt_create_btn")
                                    ) {
                                        Text(pick("بدء جلسة الجرد", "Start Stock Count"))
                                    }
                                }
                            }
                        }
                    }
                }

                P2pDocumentListItems(
                    scope = this,
                    docs = state.counts,
                    isArabic = isArabic,
                    actions = { doc ->
                        val cntMeta = state.countMetaById[doc.id]
                        if (doc.status == "draft" && doc.workflowStatus in listOf("planned", "counting", "recount_required") && state.hasPermission("stock_count.record_line")) {
                            OutlinedButton(
                                onClick = {
                                    recordPass = if (doc.workflowStatus == "recount_required") "recount" else "first"
                                    recordRefreshSnap = doc.workflowStatus == "recount_required" || doc.extraBadge == "STALE_SNAPSHOT"
                                    recordItemId = cntMeta?.lines?.firstOrNull()?.itemId ?: state.items.firstOrNull()?.id.orEmpty()
                                    recordCountedQty = ""
                                    recordReason = ""
                                    recordCountId = doc.id
                                },
                                enabled = !isBusy && (cntMeta?.lines?.isNotEmpty() == true || state.items.isNotEmpty()),
                                modifier = Modifier.testTag("p2p_cnt_record_btn_${doc.id}")
                            ) {
                                Text(pick("تسجيل الكميات", "Record Lines"))
                            }
                        }
                        if (doc.status == "draft" && doc.workflowStatus == "counting" && state.hasPermission("stock_count.finalize")) {
                            OutlinedButton(
                                onClick = {
                                    scope.launch {
                                        val res = viewModel.reviewOrApproveStockCountOnline(
                                            activeCompany,
                                            effectiveEntityId,
                                            doc.id,
                                            RestReviewStockCountPayload(decision = "review")
                                        )
                                        if (res.isSuccess) refreshWorkspace()
                                    }
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("p2p_cnt_review_btn_${doc.id}")
                            ) {
                                Text(pick("مراجعة", "Review"))
                            }
                        }
                        if (doc.status == "draft" && doc.workflowStatus in listOf("counting", "reviewed") && state.hasPermission("stock_count.finalize")) {
                            OutlinedButton(
                                onClick = {
                                    scope.launch {
                                        val res = viewModel.reviewOrApproveStockCountOnline(
                                            activeCompany,
                                            effectiveEntityId,
                                            doc.id,
                                            RestReviewStockCountPayload(decision = "require_recount", note = "Recount requested")
                                        )
                                        if (res.isSuccess) refreshWorkspace()
                                    }
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("p2p_cnt_recount_btn_${doc.id}")
                            ) {
                                Text(pick("إعادة جرد", "Recount"))
                            }
                        }
                        if (doc.status == "draft" && doc.workflowStatus == "reviewed" && state.hasPermission("approval.approve")) {
                            OutlinedButton(
                                onClick = {
                                    scope.launch {
                                        val res = viewModel.reviewOrApproveStockCountOnline(
                                            activeCompany,
                                            effectiveEntityId,
                                            doc.id,
                                            RestReviewStockCountPayload(decision = "approve")
                                        )
                                        if (res.isSuccess) refreshWorkspace()
                                    }
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("p2p_cnt_approve_btn_${doc.id}")
                            ) {
                                Text(pick("اعتماد الفروقات", "Approve Variance"))
                            }
                        }
                        if (doc.status == "draft" && doc.workflowStatus == "approved" && state.hasPermission("stock_count.post_variance")) {
                            Button(
                                onClick = {
                                    pendingConfirm = P2pConfirmAction(
                                        title = pick("تأكيد ترحيل فروقات الجرد", "Confirm Post Count Variance"),
                                        message = pick("ترحيل فروقات الجرد ${doc.documentNumber} إلى المخزون والأستاذ العام؟", "Post variance for stock count ${doc.documentNumber}?"),
                                        onConfirm = {
                                            scope.launch {
                                                val res = viewModel.postStockCountOnline(activeCompany, effectiveEntityId, doc.id, "Posted variance")
                                                if (res.isSuccess) refreshWorkspace()
                                            }
                                        }
                                    )
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("p2p_cnt_post_btn_${doc.id}")
                            ) {
                                Text(pick("ترحيل الجرد", "Post Variance"))
                            }
                        }
                    }
                )

                if (state.hasPermission("stock_adjustment.post") && state.warehouses.isNotEmpty() && state.items.isNotEmpty() && openPeriods.isNotEmpty()) {
                    val adjWh = state.warehouses.firstOrNull { it.id == adjWhId } ?: state.warehouses.first()
                    val adjItem = state.items.firstOrNull { it.id == adjItemId } ?: state.items.first()
                    val adjPeriod = openPeriods.firstOrNull { it.id == adjPeriodId } ?: openPeriods.first()
                    item {
                        Card(modifier = Modifier.fillMaxWidth().testTag("p2p_adj_form")) {
                            Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text(pick("تسوية مخزنية مباشرة (Append-Only)", "Direct Stock Adjustment (Append-Only)"), fontWeight = FontWeight.Bold)
                                MizanDropdownField(
                                    label = pick("المستودع *", "Warehouse *"),
                                    selectedText = adjWh.label,
                                    options = state.warehouses,
                                    optionLabel = { it.label },
                                    onSelect = { adjWhId = it.id; adjFormError = null },
                                    modifier = Modifier.testTag("p2p_adj_wh_picker")
                                )
                                MizanDropdownField(
                                    label = pick("الصنف *", "Item *"),
                                    selectedText = adjItem.label,
                                    options = state.items,
                                    optionLabel = { it.label },
                                    onSelect = { adjItemId = it.id; adjFormError = null },
                                    modifier = Modifier.testTag("p2p_adj_item_picker")
                                )
                                MizanDropdownField(
                                    label = pick("الفترة المالية *", "Fiscal Period *"),
                                    selectedText = adjPeriod.periodCode,
                                    options = openPeriods,
                                    optionLabel = { it.periodCode },
                                    onSelect = { adjPeriodId = it.id; adjFormError = null },
                                    modifier = Modifier.testTag("p2p_adj_period_picker")
                                )
                            }
                        }
                    }
                    item {
                        Card(modifier = Modifier.fillMaxWidth()) {
                            Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                OutlinedTextField(
                                    value = adjDeltaScaled,
                                    onValueChange = { adjDeltaScaled = it; adjFormError = null },
                                    label = { Text(pick("فارق الكمية (+/-) *", "Qty Delta (scaled) *")) },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth().testTag("p2p_adj_delta_input")
                                )
                                OutlinedTextField(
                                    value = adjUnitCostMinor,
                                    onValueChange = { adjUnitCostMinor = it.filter(Char::isDigit); adjFormError = null },
                                    label = { Text(pick("تكلفة الوحدة للزيادة (اختياري)", "Unit Cost Minor (optional for +)")) },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth().testTag("p2p_adj_cost_input")
                                )
                                OutlinedTextField(
                                    value = adjReason,
                                    onValueChange = { adjReason = it; adjFormError = null },
                                    label = { Text(pick("سبب التسوية (3 أحرف على الأقل) *", "Reason (min 3 chars) *")) },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth().testTag("p2p_adj_reason_input")
                                )
                            }
                        }
                    }
                    item {
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            adjFormError?.let { err ->
                                Text(err, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall, modifier = Modifier.testTag("p2p_adj_form_error"))
                            }
                            Button(
                                onClick = {
                                    val delta = parseP2pSignedNonZeroInt(adjDeltaScaled)
                                    val unitCost = adjUnitCostMinor.trim().takeIf { it.isNotEmpty() }?.let { parseP2pNonNegInt(it) }
                                    val dateClean = adjDate.trim().ifBlank { defaultDateStr }
                                    val reasonClean = adjReason.trim()
                                    when {
                                        delta == null -> adjFormError = pick("أدخل فارق كمية صحيحاً غير صفري.", "Enter a valid non-zero integer delta.")
                                        adjUnitCostMinor.trim().isNotEmpty() && unitCost == null -> adjFormError = pick("تكلفة الوحدة غير صالحة.", "Invalid unit cost minor.")
                                        !P2P_ISO_DATE_REGEX.matches(dateClean) -> adjFormError = pick("تاريخ التسوية غير صالح.", "Invalid adjustment date.")
                                        reasonClean.length < 3 -> adjFormError = pick("السبب يجب أن يكون 3 أحرف على الأقل.", "Reason must be at least 3 characters.")
                                        else -> pendingConfirm = P2pConfirmAction(
                                            title = pick("تأكيد ترحيل التسوية المخزنية", "Confirm Post Stock Adjustment"),
                                            message = pick("ترحيل تسوية مخزنية غير قابلة للتعديل للصنف ${adjItem.label} بمقدار $delta؟", "Post append-only stock adjustment for ${adjItem.label} ($delta)?"),
                                            onConfirm = {
                                                scope.launch {
                                                    val res = viewModel.createStockAdjustmentOnline(
                                                        activeCompany,
                                                        effectiveEntityId,
                                                        RestCreateStockAdjustmentPayload(
                                                            warehouse_id = adjWh.id,
                                                            fiscal_period_id = adjPeriod.id,
                                                            adjustment_date = dateClean,
                                                            reason = reasonClean,
                                                            lines = listOf(
                                                                RestStockAdjustmentLineInput(
                                                                    item_id = adjItem.id,
                                                                    quantity_delta_scaled = delta.toString(),
                                                                    unit_cost_minor = unitCost?.toString()
                                                                )
                                                            )
                                                        )
                                                    )
                                                    if (res.isSuccess) {
                                                        adjUnitCostMinor = ""
                                                        refreshWorkspace()
                                                    }
                                                }
                                            }
                                        )
                                    }
                                },
                                enabled = !isBusy,
                                modifier = Modifier.fillMaxWidth().testTag("p2p_adj_post_btn")
                            ) {
                                Text(pick("ترحيل التسوية", "Post Adjustment"))
                            }
                        }
                    }
                }
            }

            // =========================================================================
            // TAB 7: INVENTORY VALUATION & GL RECONCILIATION
            // =========================================================================
            7 -> LazyColumn(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .testTag("p2p_valuation_list"),
                contentPadding = PaddingValues(bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                item {
                    Card(modifier = Modifier.fillMaxWidth().testTag("p2p_valuation_card")) {
                        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                text = pick("تقييم المخزون ومطابقة الأستاذ العام", "Inventory Valuation & GL Reconciliation"),
                                fontWeight = FontWeight.Bold
                            )
                            val v = state.valuation
                            if (v == null) {
                                Text(pick("لا توجد بيانات تقييم بعد.", "No valuation data loaded."))
                            } else {
                                if (v.costVisible && state.canReadInventoryCost()) {
                                    Text("Inventory Valuation (minor): ${v.totalValuationMinor ?: "0"}")
                                    Text("Subledger Inventory (minor): ${v.subledgerMinor ?: "—"}")
                                    Text("GL Inventory Balance (minor): ${v.glMinor ?: "—"}")
                                } else {
                                    Text(
                                        text = pick("مبالغ التكلفة مخفية حسب صلاحيات الدور", "Unit/valuation costs hidden for your RBAC role"),
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.secondary,
                                        modifier = Modifier.testTag("p2p_cost_masked_notice")
                                    )
                                }
                                Text("Variance (minor): ${v.varianceMinor} • ${if (v.reconciled) "RECONCILED" else "UNRECONCILED"}")
                                Text("Active Cost Layers: ${v.layerCount}")
                            }
                            state.reconciliation?.let { rec ->
                                Spacer(modifier = Modifier.height(6.dp))
                                Text(
                                    text = "Subledger-to-GL Status: ${rec.overallStatus}",
                                    fontWeight = FontWeight.SemiBold,
                                    modifier = Modifier.testTag("p2p_reconciliation_card")
                                )
                                rec.rows.forEach { row ->
                                    Text(
                                        text = if (state.canReadInventoryCost()) {
                                            "${row.subledgerCode}: sub=${row.subledgerMinor} | gl=${row.glMinor} | var=${row.varianceMinor}"
                                        } else {
                                            "${row.subledgerCode}: var=${row.varianceMinor} | reconciled=${row.reconciled}"
                                        },
                                        style = MaterialTheme.typography.bodySmall
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // =========================================================================
    // DIALOGS (Compact, verticalScroll-safe on 320x470dp)
    // =========================================================================

    pendingConfirm?.let { confirm ->
        AlertDialog(
            onDismissRequest = { pendingConfirm = null },
            modifier = Modifier.testTag("p2p_confirm_dialog"),
            title = { Text(confirm.title) },
            text = { Text(confirm.message) },
            confirmButton = {
                Button(
                    onClick = {
                        pendingConfirm = null
                        confirm.onConfirm()
                    },
                    modifier = Modifier.testTag("p2p_confirm_ok_btn")
                ) {
                    Text(pick("تأكيد", "Confirm"))
                }
            },
            dismissButton = {
                TextButton(
                    onClick = { pendingConfirm = null },
                    modifier = Modifier.testTag("p2p_confirm_cancel_btn")
                ) {
                    Text(pick("إلغاء", "Cancel"))
                }
            }
        )
    }

    val editSupId = editSupplierId
    if (isCloudEligible && editSupId != null) {
        val supVersion = state.supplierMetaById[editSupId]?.version ?: 1
        AlertDialog(
            onDismissRequest = { editSupplierId = null },
            modifier = Modifier.testTag("p2p_edit_supplier_dialog"),
            title = { Text(pick("تعديل بيانات المورد", "Edit Supplier")) },
            text = {
                Column(modifier = Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = editSupName,
                        onValueChange = { editSupName = it },
                        label = { Text(pick("اسم المورد *", "Display Name *")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("p2p_edit_sup_name_input")
                    )
                    OutlinedTextField(
                        value = editSupTax,
                        onValueChange = { editSupTax = it },
                        label = { Text(pick("الرقم الضريبي", "Tax Number")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("p2p_edit_sup_tax_input")
                    )
                    OutlinedTextField(
                        value = editSupPhone,
                        onValueChange = { editSupPhone = it },
                        label = { Text(pick("الهاتف", "Phone")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("p2p_edit_sup_phone_input")
                    )
                    OutlinedTextField(
                        value = editSupTerms,
                        onValueChange = { editSupTerms = it.filter(Char::isDigit) },
                        label = { Text(pick("شروط السداد (أيام)", "Payment Terms (days)")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("p2p_edit_sup_terms_input")
                    )
                    OutlinedTextField(
                        value = editSupNotes,
                        onValueChange = { editSupNotes = it },
                        label = { Text(pick("ملاحظات", "Notes")) },
                        modifier = Modifier.fillMaxWidth().testTag("p2p_edit_sup_notes_input")
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        scope.launch {
                            val res = viewModel.updateSupplierOnline(
                                activeCompany,
                                effectiveEntityId,
                                editSupId,
                                supVersion,
                                RestUpdateSupplierPayload(
                                    display_name = editSupName.trim(),
                                    tax_number = editSupTax.trim().ifBlank { null },
                                    phone = editSupPhone.trim().ifBlank { null },
                                    payment_terms_days = editSupTerms.trim().toIntOrNull()?.coerceIn(0, 3650),
                                    notes = editSupNotes.trim().ifBlank { null }
                                )
                            )
                            if (res.isSuccess) {
                                editSupplierId = null
                                refreshWorkspace()
                            }
                        }
                    },
                    enabled = !isBusy && editSupName.isNotBlank(),
                    modifier = Modifier.testTag("p2p_edit_sup_save_btn")
                ) {
                    Text(pick("حفظ التعديل", "Save"))
                }
            },
            dismissButton = {
                TextButton(onClick = { editSupplierId = null }) { Text(pick("إلغاء", "Cancel")) }
            }
        )
    }

    val lifeSupId = lifecycleSupplierId
    if (isCloudEligible && lifeSupId != null) {
        AlertDialog(
            onDismissRequest = { lifecycleSupplierId = null },
            modifier = Modifier.testTag("p2p_sup_lifecycle_dialog"),
            title = { Text(pick("تغيير حالة المورد", "Supplier Lifecycle")) },
            text = {
                Column(modifier = Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    MizanDropdownField(
                        label = pick("الحالة المستهدفة *", "Target Status *"),
                        selectedText = lifecycleTargetStatus,
                        options = listOf("active", "on_hold", "suspended", "closed"),
                        optionLabel = { it },
                        onSelect = { lifecycleTargetStatus = it },
                        modifier = Modifier.testTag("p2p_sup_lifecycle_picker")
                    )
                    OutlinedTextField(
                        value = lifecycleReason,
                        onValueChange = { lifecycleReason = it },
                        label = { Text(pick("السبب (اختياري >= 2 حرف)", "Reason (optional, min 2 chars)")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("p2p_sup_lifecycle_reason_input")
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        scope.launch {
                            val res = viewModel.transitionSupplierLifecycleOnline(
                                activeCompany,
                                effectiveEntityId,
                                lifeSupId,
                                RestSupplierLifecyclePayload(
                                    target_status = lifecycleTargetStatus,
                                    reason = lifecycleReason.trim().takeIf { it.length >= 2 }
                                )
                            )
                            if (res.isSuccess) {
                                lifecycleSupplierId = null
                                refreshWorkspace()
                            }
                        }
                    },
                    enabled = !isBusy,
                    modifier = Modifier.testTag("p2p_sup_lifecycle_confirm_btn")
                ) {
                    Text(pick("تطبيق", "Apply"))
                }
            },
            dismissButton = {
                TextButton(onClick = { lifecycleSupplierId = null }) { Text(pick("إلغاء", "Cancel")) }
            }
        )
    }

    val dialogSupplierId = bankReqSupplierId
    if (isCloudEligible && dialogSupplierId != null) {
        AlertDialog(
            onDismissRequest = { bankReqSupplierId = null },
            modifier = Modifier.testTag("p2p_bank_change_dialog"),
            title = { Text(pick("طلب تغيير الحساب البنكي (Maker-Checker)", "Request Remittance Change")) },
            text = {
                Column(modifier = Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(value = bankProposedBank, onValueChange = { bankProposedBank = it }, label = { Text(pick("اسم البنك *", "Bank Name *")) }, singleLine = true, modifier = Modifier.fillMaxWidth().testTag("p2p_bank_name_input"))
                    OutlinedTextField(value = bankProposedAccount, onValueChange = { bankProposedAccount = it }, label = { Text(pick("رقم الحساب *", "Account Number *")) }, singleLine = true, modifier = Modifier.fillMaxWidth().testTag("p2p_bank_acc_input"))
                    OutlinedTextField(value = bankProposedIban, onValueChange = { bankProposedIban = it }, label = { Text("IBAN") }, singleLine = true, modifier = Modifier.fillMaxWidth().testTag("p2p_bank_iban_input"))
                    OutlinedTextField(value = bankProposedHolder, onValueChange = { bankProposedHolder = it }, label = { Text(pick("المستفيد *", "Beneficiary Name *")) }, singleLine = true, modifier = Modifier.fillMaxWidth().testTag("p2p_bank_holder_input"))
                    OutlinedTextField(value = bankReason, onValueChange = { bankReason = it }, label = { Text(pick("السبب *", "Reason *")) }, singleLine = true, modifier = Modifier.fillMaxWidth().testTag("p2p_bank_reason_input"))
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        scope.launch {
                            val res = viewModel.requestSupplierBankChangeOnline(
                                activeCompany,
                                effectiveEntityId,
                                dialogSupplierId,
                                RestSupplierBankChangeRequestPayload(
                                    proposed_bank_name = bankProposedBank.trim(),
                                    proposed_account_number = bankProposedAccount.trim(),
                                    proposed_iban = bankProposedIban.trim().ifBlank { null },
                                    proposed_beneficiary_name = bankProposedHolder.trim(),
                                    reason = bankReason.trim()
                                )
                            )
                            if (res.isSuccess) {
                                bankReqSupplierId = null
                                refreshWorkspace()
                            }
                        }
                    },
                    enabled = !isBusy && bankProposedBank.isNotBlank() && bankProposedAccount.trim().length >= 4 && bankProposedHolder.isNotBlank() && bankReason.trim().length >= 3,
                    modifier = Modifier.testTag("p2p_bank_change_submit_btn")
                ) {
                    Text(pick("إرسال الطلب", "Submit"))
                }
            },
            dismissButton = {
                TextButton(onClick = { bankReqSupplierId = null }) { Text(pick("إلغاء", "Cancel")) }
            }
        )
    }

    val inspGrId = inspectGrId
    if (isCloudEligible && inspGrId != null) {
        val grLines = state.goodsReceiptMetaById[inspGrId]?.lines.orEmpty()
        val selLine = grLines.firstOrNull { it.id == inspectLineId } ?: grLines.firstOrNull()
        AlertDialog(
            onDismissRequest = { inspectGrId = null },
            modifier = Modifier.testTag("p2p_gr_inspect_dialog"),
            title = { Text(pick("فحص الجودة للاستلام", "Inspect Goods Receipt")) },
            text = {
                Column(modifier = Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (grLines.isNotEmpty() && selLine != null) {
                        MizanDropdownField(
                            label = pick("السطر *", "Line *"),
                            selectedText = "${selLine.sku} (recv:${selLine.receivedQtyScaled})",
                            options = grLines,
                            optionLabel = { "${it.sku} — ${it.itemName} (recv:${it.receivedQtyScaled})" },
                            onSelect = {
                                inspectLineId = it.id
                                inspectAcceptedQty = it.receivedQtyScaled
                            },
                            modifier = Modifier.testTag("p2p_gr_inspect_line_picker")
                        )
                    }
                    OutlinedTextField(
                        value = inspectAcceptedQty,
                        onValueChange = { inspectAcceptedQty = it.filter(Char::isDigit) },
                        label = { Text(pick("الكمية المقبولة (مقاسة) *", "Accepted Qty (scaled) *")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("p2p_gr_inspect_accept_input")
                    )
                    OutlinedTextField(
                        value = inspectRejectedQty,
                        onValueChange = { inspectRejectedQty = it.filter(Char::isDigit) },
                        label = { Text(pick("الكمية المرفوضة (مقاسة) *", "Rejected Qty (scaled) *")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("p2p_gr_inspect_reject_input")
                    )
                    OutlinedTextField(
                        value = inspectReason,
                        onValueChange = { inspectReason = it },
                        label = { Text(pick("سبب الرفض (إن وجد)", "Rejection Reason (if any)")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("p2p_gr_inspect_reason_input")
                    )
                }
            },
            confirmButton = {
                val acc = parseP2pNonNegInt(inspectAcceptedQty)
                val rej = parseP2pNonNegInt(inspectRejectedQty.ifBlank { "0" })
                Button(
                    onClick = {
                        val lineId = selLine?.id ?: return@Button
                        if (acc == null || rej == null) return@Button
                        scope.launch {
                            val res = viewModel.inspectGoodsReceiptOnline(
                                activeCompany,
                                effectiveEntityId,
                                inspGrId,
                                RestInspectGoodsReceiptPayload(
                                    lines = listOf(
                                        RestInspectGoodsReceiptLineInput(
                                            line_id = lineId,
                                            accepted_qty_scaled = acc.toString(),
                                            rejected_qty_scaled = rej.toString(),
                                            rejection_reason = inspectReason.trim().ifBlank { null }
                                        )
                                    )
                                )
                            )
                            if (res.isSuccess) {
                                inspectGrId = null
                                refreshWorkspace()
                            }
                        }
                    },
                    enabled = !isBusy && selLine != null && acc != null && rej != null,
                    modifier = Modifier.testTag("p2p_gr_inspect_submit_btn")
                ) {
                    Text(pick("حفظ نتيجة الفحص", "Save Inspection"))
                }
            },
            dismissButton = {
                TextButton(onClick = { inspectGrId = null }) { Text(pick("إلغاء", "Cancel")) }
            }
        )
    }

    val decGrId = decideGrId
    if (isCloudEligible && decGrId != null) {
        AlertDialog(
            onDismissRequest = { decideGrId = null },
            modifier = Modifier.testTag("p2p_gr_decide_dialog"),
            title = { Text(pick("قرار الحجر الصحي للاستلام", "Quarantine Decision")) },
            text = {
                Column(modifier = Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    MizanDropdownField(
                        label = pick("القرار *", "Decision *"),
                        selectedText = decideDecision,
                        options = listOf("accept", "reject"),
                        optionLabel = { it },
                        onSelect = { decideDecision = it },
                        modifier = Modifier.testTag("p2p_gr_decide_picker")
                    )
                    OutlinedTextField(
                        value = decideReason,
                        onValueChange = { decideReason = it },
                        label = { Text(pick("سبب الرفض (مطلوب عند الرفض)", "Rejection Reason")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("p2p_gr_decide_reason_input")
                    )
                    OutlinedTextField(
                        value = decideNotes,
                        onValueChange = { decideNotes = it },
                        label = { Text(pick("ملاحظات", "Notes")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("p2p_gr_decide_notes_input")
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        scope.launch {
                            val res = viewModel.decideQuarantineOnline(
                                activeCompany,
                                effectiveEntityId,
                                decGrId,
                                RestQuarantineDecisionPayload(
                                    decision = decideDecision,
                                    rejection_reason = decideReason.trim().ifBlank { null },
                                    notes = decideNotes.trim().ifBlank { null }
                                )
                            )
                            if (res.isSuccess) {
                                decideGrId = null
                                refreshWorkspace()
                            }
                        }
                    },
                    enabled = !isBusy && (decideDecision == "accept" || decideReason.trim().length >= 3),
                    modifier = Modifier.testTag("p2p_gr_decide_submit_btn")
                ) {
                    Text(pick("تنفيذ القرار", "Submit Decision"))
                }
            },
            dismissButton = {
                TextButton(onClick = { decideGrId = null }) { Text(pick("إلغاء", "Cancel")) }
            }
        )
    }

    val revGrId = reverseGrId
    if (isCloudEligible && revGrId != null && openPeriods.isNotEmpty()) {
        val selRevPeriod = openPeriods.firstOrNull { it.id == reverseGrPeriodId } ?: openPeriods.first()
        AlertDialog(
            onDismissRequest = { reverseGrId = null },
            modifier = Modifier.testTag("p2p_gr_reverse_dialog"),
            title = { Text(pick("عكس سند الاستلام", "Reverse Goods Receipt")) },
            text = {
                Column(modifier = Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    MizanDropdownField(
                        label = pick("الفترة المالية *", "Fiscal Period *"),
                        selectedText = selRevPeriod.periodCode,
                        options = openPeriods,
                        optionLabel = { it.periodCode },
                        onSelect = { reverseGrPeriodId = it.id },
                        modifier = Modifier.testTag("p2p_gr_reverse_period_picker")
                    )
                    OutlinedTextField(
                        value = reverseGrDate,
                        onValueChange = { reverseGrDate = it },
                        label = { Text(pick("تاريخ العكس YYYY-MM-DD *", "Reversal Date *")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("p2p_gr_reverse_date_input")
                    )
                    OutlinedTextField(
                        value = reverseGrReason,
                        onValueChange = { reverseGrReason = it },
                        label = { Text(pick("سبب العكس (3 أحرف على الأقل) *", "Reason (min 3 chars) *")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("p2p_gr_reverse_reason_input")
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        scope.launch {
                            val res = viewModel.reverseGoodsReceiptOnline(
                                activeCompany,
                                effectiveEntityId,
                                revGrId,
                                RestReverseGoodsReceiptPayload(
                                    fiscal_period_id = selRevPeriod.id,
                                    reversal_date = reverseGrDate.trim(),
                                    reason = reverseGrReason.trim()
                                )
                            )
                            if (res.isSuccess) {
                                reverseGrId = null
                                refreshWorkspace()
                            }
                        }
                    },
                    enabled = !isBusy && P2P_ISO_DATE_REGEX.matches(reverseGrDate.trim()) && reverseGrReason.trim().length >= 3,
                    modifier = Modifier.testTag("p2p_gr_reverse_submit_btn")
                ) {
                    Text(pick("تأكيد العكس", "Reverse"))
                }
            },
            dismissButton = {
                TextButton(onClick = { reverseGrId = null }) { Text(pick("إلغاء", "Cancel")) }
            }
        )
    }

    val ovrInvId = overrideInvoiceId
    if (isCloudEligible && ovrInvId != null) {
        AlertDialog(
            onDismissRequest = { overrideInvoiceId = null },
            modifier = Modifier.testTag("p2p_sinv_override_dialog"),
            title = { Text(pick("اعتماد تجاوز استثناء المطابقة", "Approve Exception Override")) },
            text = {
                Column(modifier = Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = overrideNote,
                        onValueChange = { overrideNote = it },
                        label = { Text(pick("ملاحظة الاعتماد (حرفان على الأقل)", "Approval Note")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("p2p_sinv_override_note_input")
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        scope.launch {
                            val res = viewModel.approveSupplierInvoiceOverrideOnline(
                                activeCompany,
                                effectiveEntityId,
                                ovrInvId,
                                RestApproveOverridePayload(approval_note = overrideNote.trim().takeIf { it.length >= 2 })
                            )
                            if (res.isSuccess) {
                                overrideInvoiceId = null
                                refreshWorkspace()
                            }
                        }
                    },
                    enabled = !isBusy,
                    modifier = Modifier.testTag("p2p_sinv_override_submit_btn")
                ) {
                    Text(pick("اعتماد التجاوز", "Approve"))
                }
            },
            dismissButton = {
                TextButton(onClick = { overrideInvoiceId = null }) { Text(pick("إلغاء", "Cancel")) }
            }
        )
    }

    val stInvId = statusInvoiceId
    if (isCloudEligible && stInvId != null) {
        val isVoid = statusInvoiceAction == "void"
        val selVoidPeriod = openPeriods.firstOrNull { it.id == voidPeriodId } ?: openPeriods.firstOrNull()
        AlertDialog(
            onDismissRequest = { statusInvoiceId = null },
            modifier = Modifier.testTag(if (isVoid) "p2p_sinv_void_dialog" else "p2p_sinv_status_dialog"),
            title = {
                Text(
                    when (statusInvoiceAction) {
                        "void" -> pick("إلغاء وعكس فاتورة المورد", "Void Supplier Invoice")
                        "resolve_dispute" -> pick("رفع النزاع عن الفاتورة", "Resolve Invoice Dispute")
                        else -> pick("تسجيل نزاع على الفاتورة", "Dispute Supplier Invoice")
                    }
                )
            },
            text = {
                Column(modifier = Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (isVoid && selVoidPeriod != null) {
                        MizanDropdownField(
                            label = pick("فترة العكس *", "Reversal Period *"),
                            selectedText = selVoidPeriod.periodCode,
                            options = openPeriods,
                            optionLabel = { it.periodCode },
                            onSelect = { voidPeriodId = it.id },
                            modifier = Modifier.testTag("p2p_sinv_void_period_picker")
                        )
                        OutlinedTextField(
                            value = voidDate,
                            onValueChange = { voidDate = it },
                            label = { Text(pick("تاريخ العكس YYYY-MM-DD *", "Reversal Date *")) },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("p2p_sinv_void_date_input")
                        )
                    }
                    OutlinedTextField(
                        value = statusInvoiceReason,
                        onValueChange = { statusInvoiceReason = it },
                        label = { Text(pick("السبب (3 أحرف على الأقل) *", "Reason (min 3 chars) *")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("p2p_sinv_status_reason_input")
                    )
                }
            },
            confirmButton = {
                val canSubmit = statusInvoiceReason.trim().length >= 3 &&
                    (!isVoid || (selVoidPeriod != null && P2P_ISO_DATE_REGEX.matches(voidDate.trim())))
                Button(
                    onClick = {
                        scope.launch {
                            val res = viewModel.disputeOrVoidSupplierInvoiceOnline(
                                activeCompany,
                                effectiveEntityId,
                                stInvId,
                                RestDisputeOrVoidSupplierInvoicePayload(
                                    action = statusInvoiceAction,
                                    reason = statusInvoiceReason.trim(),
                                    fiscal_period_id = if (isVoid) selVoidPeriod?.id else null,
                                    reversal_date = if (isVoid) voidDate.trim() else null
                                )
                            )
                            if (res.isSuccess) {
                                statusInvoiceId = null
                                refreshWorkspace()
                            }
                        }
                    },
                    enabled = !isBusy && canSubmit,
                    modifier = Modifier.testTag("p2p_sinv_status_submit_btn")
                ) {
                    Text(pick("تنفيذ", "Confirm"))
                }
            },
            dismissButton = {
                TextButton(onClick = { statusInvoiceId = null }) { Text(pick("إلغاء", "Cancel")) }
            }
        )
    }

    val recvTrId = receiveTransferId
    if (isCloudEligible && recvTrId != null) {
        val trLines = state.transferMetaById[recvTrId]?.lines.orEmpty()
        val selLine = trLines.firstOrNull { it.id == receiveLineId } ?: trLines.firstOrNull()
        AlertDialog(
            onDismissRequest = { receiveTransferId = null },
            modifier = Modifier.testTag("p2p_tr_receive_dialog"),
            title = { Text(pick("استلام التحويل المخزني", "Receive Stock Transfer")) },
            text = {
                Column(modifier = Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (trLines.isNotEmpty() && selLine != null) {
                        MizanDropdownField(
                            label = pick("السطر *", "Transfer Line *"),
                            selectedText = "${selLine.sku} (disp:${selLine.dispatchedQtyScaled})",
                            options = trLines,
                            optionLabel = { "${it.sku} — ${it.itemName} (disp:${it.dispatchedQtyScaled})" },
                            onSelect = {
                                receiveLineId = it.id
                                receiveQtyScaled = it.dispatchedQtyScaled.takeIf { d -> d != "0" } ?: it.requestedQtyScaled
                            },
                            modifier = Modifier.testTag("p2p_tr_receive_line_picker")
                        )
                    }
                    OutlinedTextField(
                        value = receiveQtyScaled,
                        onValueChange = { receiveQtyScaled = it.filter(Char::isDigit) },
                        label = { Text(pick("الكمية المستلمة (مقاسة) *", "Receive Qty (scaled) *")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("p2p_tr_receive_qty_input")
                    )
                    OutlinedTextField(
                        value = receiveDiscScaled,
                        onValueChange = { receiveDiscScaled = it.filter(Char::isDigit) },
                        label = { Text(pick("كمية العجز/الفرق (مقاسة)", "Discrepancy Qty (scaled)")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("p2p_tr_receive_disc_input")
                    )
                    OutlinedTextField(
                        value = receiveDiscReason,
                        onValueChange = { receiveDiscReason = it },
                        label = { Text(pick("سبب الفرق (اختياري)", "Discrepancy Reason")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("p2p_tr_receive_reason_input")
                    )
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(
                            checked = receiveCloseTransfer,
                            onCheckedChange = { receiveCloseTransfer = it },
                            modifier = Modifier.testTag("p2p_tr_receive_close_check")
                        )
                        Text(pick("إغلاق التحويل بعد الاستلام", "Close transfer on receipt"), style = MaterialTheme.typography.bodySmall)
                    }
                }
            },
            confirmButton = {
                val rQty = parseP2pNonNegInt(receiveQtyScaled)
                val dQty = parseP2pNonNegInt(receiveDiscScaled.ifBlank { "0" })
                Button(
                    onClick = {
                        val lineId = selLine?.id ?: return@Button
                        if (rQty == null || dQty == null) return@Button
                        scope.launch {
                            val res = viewModel.receiveStockTransferOnline(
                                activeCompany,
                                effectiveEntityId,
                                recvTrId,
                                RestReceiveStockTransferPayload(
                                    lines = listOf(
                                        RestReceiveTransferLineInput(
                                            line_id = lineId,
                                            receive_qty_scaled = rQty.toString(),
                                            discrepancy_qty_scaled = dQty.toString(),
                                            discrepancy_reason = receiveDiscReason.trim().ifBlank { null }
                                        )
                                    ),
                                    close_transfer = receiveCloseTransfer
                                )
                            )
                            if (res.isSuccess) {
                                receiveTransferId = null
                                refreshWorkspace()
                            }
                        }
                    },
                    enabled = !isBusy && selLine != null && rQty != null && dQty != null,
                    modifier = Modifier.testTag("p2p_tr_receive_submit_btn")
                ) {
                    Text(pick("تأكيد الاستلام", "Confirm Receive"))
                }
            },
            dismissButton = {
                TextButton(onClick = { receiveTransferId = null }) { Text(pick("إلغاء", "Cancel")) }
            }
        )
    }

    val cancTrId = cancelTransferId
    if (isCloudEligible && cancTrId != null) {
        AlertDialog(
            onDismissRequest = { cancelTransferId = null },
            modifier = Modifier.testTag("p2p_tr_cancel_dialog"),
            title = { Text(pick("إلغاء التحويل المخزني", "Cancel Stock Transfer")) },
            text = {
                Column(modifier = Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = cancelTransferReason,
                        onValueChange = { cancelTransferReason = it },
                        label = { Text(pick("سبب الإلغاء (3 أحرف على الأقل) *", "Reason (min 3 chars) *")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("p2p_tr_cancel_reason_input")
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        scope.launch {
                            val res = viewModel.cancelStockTransferOnline(
                                activeCompany,
                                effectiveEntityId,
                                cancTrId,
                                cancelTransferReason.trim()
                            )
                            if (res.isSuccess) {
                                cancelTransferId = null
                                refreshWorkspace()
                            }
                        }
                    },
                    enabled = !isBusy && cancelTransferReason.trim().length >= 3,
                    modifier = Modifier.testTag("p2p_tr_cancel_submit_btn")
                ) {
                    Text(pick("تأكيد الإلغاء", "Cancel Transfer"))
                }
            },
            dismissButton = {
                TextButton(onClick = { cancelTransferId = null }) { Text(pick("رجوع", "Back")) }
            }
        )
    }

    val recCntId = recordCountId
    if (isCloudEligible && recCntId != null) {
        val cntLines = state.countMetaById[recCntId]?.lines.orEmpty()
        val itemChoices = if (cntLines.isNotEmpty()) {
            cntLines.map { it.itemId to "${it.sku} — ${it.itemName} (exp:${it.expectedQtyScaled})" }
        } else {
            state.items.map { it.id to it.label }
        }
        val selItemChoice = itemChoices.firstOrNull { it.first == recordItemId } ?: itemChoices.firstOrNull()
        AlertDialog(
            onDismissRequest = { recordCountId = null },
            modifier = Modifier.testTag("p2p_cnt_record_dialog"),
            title = { Text(pick("تسجيل كميات الجرد الفعلي", "Record Stock Count Lines")) },
            text = {
                Column(modifier = Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    MizanDropdownField(
                        label = pick("الجولة *", "Count Pass *"),
                        selectedText = recordPass,
                        options = listOf("first", "second", "recount"),
                        optionLabel = { it },
                        onSelect = { recordPass = it },
                        modifier = Modifier.testTag("p2p_cnt_pass_picker")
                    )
                    if (selItemChoice != null) {
                        MizanDropdownField(
                            label = pick("الصنف *", "Item *"),
                            selectedLabel = selItemChoice.second,
                            options = itemChoices,
                            onSelect = { recordItemId = it },
                            modifier = Modifier.testTag("p2p_cnt_item_picker")
                        )
                    }
                    OutlinedTextField(
                        value = recordCountedQty,
                        onValueChange = { recordCountedQty = it.filter(Char::isDigit) },
                        label = { Text(pick("الكمية المعدودة (مقاسة >= 0) *", "Counted Qty (scaled) *")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("p2p_cnt_qty_input")
                    )
                    OutlinedTextField(
                        value = recordReason,
                        onValueChange = { recordReason = it },
                        label = { Text(pick("سبب الفارق (اختياري)", "Variance Reason")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("p2p_cnt_reason_input")
                    )
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(
                            checked = recordRefreshSnap,
                            onCheckedChange = { recordRefreshSnap = it },
                            modifier = Modifier.testTag("p2p_cnt_refresh_snap_check")
                        )
                        Text(pick("تحديث اللقطة إذا كان إعادة جرد", "Refresh snapshot if recount"), style = MaterialTheme.typography.bodySmall)
                    }
                }
            },
            confirmButton = {
                val cQty = parseP2pNonNegInt(recordCountedQty)
                Button(
                    onClick = {
                        val itemId = selItemChoice?.first ?: return@Button
                        if (cQty == null) return@Button
                        scope.launch {
                            val res = viewModel.recordStockCountLinesOnline(
                                activeCompany,
                                effectiveEntityId,
                                recCntId,
                                RestRecordStockCountLinesPayload(
                                    pass = recordPass,
                                    refresh_snapshot_if_recount = recordRefreshSnap,
                                    lines = listOf(
                                        RestStockCountLineInput(
                                            item_id = itemId,
                                            counted_qty_scaled = cQty.toString(),
                                            reason = recordReason.trim().ifBlank { null }
                                        )
                                    )
                                )
                            )
                            if (res.isSuccess) {
                                recordCountId = null
                                refreshWorkspace()
                            }
                        }
                    },
                    enabled = !isBusy && selItemChoice != null && cQty != null,
                    modifier = Modifier.testTag("p2p_cnt_record_submit_btn")
                ) {
                    Text(pick("حفظ الكمية", "Save Count Line"))
                }
            },
            dismissButton = {
                TextButton(onClick = { recordCountId = null }) { Text(pick("إلغاء", "Cancel")) }
            }
        )
    }

    state.selectedStatement?.let { stmt ->
        AlertDialog(
            onDismissRequest = { viewModel.clearStatement() },
            modifier = Modifier.testTag("p2p_statement_dialog"),
            title = { Text("${stmt.supplierCode} — ${stmt.supplierName}") },
            text = {
                LazyColumn(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    item {
                        Text(
                            text = "${pick("الرصيد الدائن النهائي", "Closing Payable")}: ${stmt.closingPayableMinor} ${stmt.currencyCode}",
                            fontWeight = FontWeight.Bold
                        )
                    }
                    items(stmt.entries) { e ->
                        Text(
                            text = "${e.entryDate} | ${e.documentNumber} (${e.entryType}) | Dr:${e.debitMinor} Cr:${e.creditMinor} -> Bal:${e.runningBalanceMinor}",
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                }
            },
            confirmButton = {
                Button(onClick = { viewModel.clearStatement() }) {
                    Text(pick("إغلاق", "Close"))
                }
            }
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
private fun P2pDocumentListItems(
    scope: androidx.compose.foundation.lazy.LazyListScope,
    docs: List<RestP2pDocumentSummary>,
    isArabic: Boolean,
    actions: @Composable (RestP2pDocumentSummary) -> Unit = {}
) {
    if (docs.isEmpty()) {
        scope.item { EmptyP2pNotice(isArabic) }
    } else {
        scope.items(docs, key = { it.id }) { doc ->
            Card(modifier = Modifier.fillMaxWidth().testTag("p2p_doc_card_${doc.id}")) {
                Column(modifier = Modifier.padding(12.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(doc.documentNumber.ifBlank { doc.id.take(8) }, fontWeight = FontWeight.Bold)
                        Text(
                            text = "${doc.status.uppercase()} / ${doc.workflowStatus.uppercase()}",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.primary
                        )
                    }
                    if (doc.counterpartyName.isNotBlank()) {
                        Text(doc.counterpartyName, style = MaterialTheme.typography.bodySmall)
                    }
                    Text(
                        text = "${doc.date} • ${doc.amountMinor} ${doc.currencyCode}${doc.extraBadge?.let { " • $it" } ?: ""}",
                        style = MaterialTheme.typography.bodySmall
                    )
                    Spacer(modifier = Modifier.height(6.dp))
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        actions(doc)
                    }
                }
            }
        }
    }
}

@Composable
private fun EmptyP2pNotice(isArabic: Boolean) {
    Card(modifier = Modifier.fillMaxWidth().testTag("p2p_empty_notice")) {
        Text(
            text = if (isArabic) "لا توجد سجلات سحابية حالياً." else "No cloud records found.",
            modifier = Modifier.padding(16.dp),
            style = MaterialTheme.typography.bodyMedium
        )
    }
}
