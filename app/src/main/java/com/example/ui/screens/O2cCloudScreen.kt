package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ReceiptLong
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.CloudDone
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.ErrorOutline
import androidx.compose.material.icons.filled.Inventory2
import androidx.compose.material.icons.filled.AccountBalanceWallet
import androidx.compose.material.icons.filled.AssignmentReturn
import androidx.compose.material.icons.filled.CompareArrows
import androidx.compose.material.icons.filled.People
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Warehouse
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.ScrollableTabRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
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
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.data.cloud.RestAllocationItemInput
import com.example.data.cloud.RestApplyAllocationsPayload
import com.example.data.cloud.RestCreateCashReceiptPayload
import com.example.data.cloud.RestCreateCustomerPayload
import com.example.data.cloud.RestCreateItemPayload
import com.example.data.cloud.RestCreateSalesInvoicePayload
import com.example.data.cloud.RestCreateSalesReturnPayload
import com.example.data.cloud.RestCreateWarehousePayload
import com.example.data.cloud.RestSalesInvoiceLineInput
import com.example.data.cloud.RestSalesReturnLineInput
import com.example.data.local.entity.CompanyEntity
import com.example.data.prefs.ActiveCloudEntityState
import com.example.data.prefs.AppLaunchMode
import com.example.domain.money.MoneyEngine
import com.example.ui.components.MizanDropdownField
import com.example.ui.components.MizanEmptyState
import com.example.ui.components.MizanStatusBadge
import com.example.ui.theme.LocalMizanSemanticColors
import com.example.ui.theme.MizanMonoNumericStyle
import com.example.ui.viewmodel.O2cCloudAllocationSummary
import com.example.ui.viewmodel.O2cCloudCashReceiptSummary
import com.example.ui.viewmodel.O2cCloudSalesReturnSummary
import com.example.ui.viewmodel.O2cCloudViewModel
import kotlinx.coroutines.launch
import java.math.BigInteger
import java.time.LocalDate

private data class O2cDraftLineEntry(
    val localId: Int,
    val itemId: String?,
    val warehouseId: String?,
    val itemLabel: String,
    val description: String,
    val quantityScaled: String,
    val unitScale: Int,
    val unitPriceMinor: String,
    val taxRateBps: Int,
    val lineGrossMinor: Long,
    val lineTaxMinor: Long
) {
    fun toPayload(): RestSalesInvoiceLineInput = RestSalesInvoiceLineInput(
        item_id = itemId,
        warehouse_id = warehouseId,
        description = description,
        quantity_scaled = quantityScaled,
        unit_scale = unitScale,
        unit_price_minor = unitPriceMinor,
        tax_rate_bps = taxRateBps
    )
}

/**
 * Native Android O2C Cloud Workspace — Batch B1 + Batch B2 (Full O2C Cycle).
 *
 * Strictly executes all reads and writes via O2cCloudViewModel -> MizanBackendRestClient -> REST /api/v1 -> PostgreSQL.
 * Zero Room database reads or writes. Zero hardcoded currency, country, tax rate, or unit scale (CON-13).
 * Covers: Customers (M04), Catalog/Warehouses (M18/M19), Sales Invoices (M10/M11),
 * Sales Returns (M12), Cash Receipts (M28), and Receipt Allocations (M30).
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun O2cCloudScreen(
    o2cCloudViewModel: O2cCloudViewModel,
    userUid: String,
    launchMode: AppLaunchMode,
    activeCloudEntity: ActiveCloudEntityState?,
    isArabic: Boolean,
    activeCompany: CompanyEntity? = null,
    onClose: (() -> Unit)? = null
) {
    val state by o2cCloudViewModel.uiState.collectAsStateWithLifecycle()
    val semantic = LocalMizanSemanticColors.current
    val scope = rememberCoroutineScope()
    var selectedTab by rememberSaveable { mutableIntStateOf(0) }

    fun pick(ar: String, en: String): String = if (isArabic) ar else en

    val effectiveEntityId = activeCloudEntity?.accountingEntityId?.trim().orEmpty()
    val isCloudEligible = launchMode == AppLaunchMode.CLOUD &&
        activeCloudEntity?.isValid == true &&
        effectiveEntityId.isNotBlank() &&
        userUid.isNotBlank() &&
        activeCloudEntity.ownerUid == userUid
    val isBusy = state.isLoading || state.isSubmitting

    val refreshAll = {
        if (isCloudEligible) {
            o2cCloudViewModel.launchRefresh(
                company = activeCompany,
                accountingEntityId = effectiveEntityId,
                uid = userUid,
                launchMode = launchMode,
                activeCloudEntity = activeCloudEntity
            )
        } else {
            o2cCloudViewModel.clearOnEntitySwitchOrSignOut()
        }
    }

    LaunchedEffect(
        launchMode,
        activeCloudEntity?.workspaceId,
        activeCloudEntity?.accountingEntityId,
        activeCloudEntity?.ownerUid,
        userUid,
        activeCompany?.id
    ) {
        if (isCloudEligible) {
            o2cCloudViewModel.launchRefresh(
                company = activeCompany,
                accountingEntityId = effectiveEntityId,
                uid = userUid,
                launchMode = launchMode,
                activeCloudEntity = activeCloudEntity
            )
        } else {
            o2cCloudViewModel.clearOnEntitySwitchOrSignOut()
        }
    }

    val baseCurrency = state.entityContext?.baseCurrency
    val baseCurrencyCode = baseCurrency?.code?.trim().orEmpty()
    val baseCurrencyScale = baseCurrency?.minorUnitScale
    val hasValidBaseCurrency = baseCurrency != null &&
        baseCurrencyCode.isNotBlank() &&
        baseCurrencyScale != null &&
        baseCurrencyScale in 0..6

    val canCreateCustomer = state.hasPermission("party_link.create")
    val canCreateItem = state.hasPermission("item.create")
    val canCreateWarehouse = state.hasPermission("warehouse.create")
    val canCreateInvoice = state.hasPermission("sales_invoice.create")
    val canPostInvoice = state.hasPermission("sales_invoice.post")
    val canCreateReturn = state.hasPermission("sales_return.create")
    val canPostReturn = state.hasPermission("sales_return.post")
    val canCreateReceipt = state.hasPermission("cash_receipt.create")
    val canPostReceipt = state.hasPermission("cash_receipt.post")
    // Canonical allocation permission key only (fail-closed; backend remains authoritative with HTTP 403).
    val canApplyAllocation = state.hasPermission("allocation.apply")

    // C2 Part 2 permissions
    val canUpdateCustomer = state.hasPermission("party_link.update")
    val canActivateWarehouse = state.hasPermission("warehouse.activate")
    val canSuspendWarehouse = state.hasPermission("warehouse.suspend")
    val canCloseWarehouse = state.hasPermission("warehouse.close")

    val validUomOptions = remember(state.uoms) {
        state.uoms
            .filter { it.unitScale != null && it.unitScale in 0..6 }
            .map { it.id to "${it.code} — ${it.name} (scale=${it.unitScale})" }
    }
    val postableAccountOptions = remember(state.ledgerAccounts) {
        state.ledgerAccounts
            .filter { it.isActive && it.isPostable }
            .map { it.id to "${it.code} — ${it.name} (${it.accountClass})" }
    }
    val revenueAccountOptions = remember(state.ledgerAccounts) {
        state.ledgerAccounts
            .filter { it.isActive && it.isPostable && it.accountClass == "revenue" }
            .map { it.id to "${it.code} — ${it.name} (${it.currencyCode})" }
    }
    val canSubmitNewItemPrereqs = validUomOptions.isNotEmpty() && revenueAccountOptions.isNotEmpty()

    // --- Tab 0: Customers form state ---
    var showCustomerForm by remember { mutableStateOf(false) }
    var custCode by remember { mutableStateOf("") }
    var custName by remember { mutableStateOf("") }
    var custTax by remember { mutableStateOf("") }
    var custPhone by remember { mutableStateOf("") }
    var custEmail by remember { mutableStateOf("") }
    var custCreditLimit by remember { mutableStateOf("") }
    var custTermsDays by remember { mutableStateOf("") }
    var custFormError by remember { mutableStateOf<String?>(null) }

    // --- Tab 1: Warehouse form state ---
    var showWarehouseForm by remember { mutableStateOf(false) }
    var whCode by remember { mutableStateOf("") }
    var whName by remember { mutableStateOf("") }
    var whAllowNegative by remember { mutableStateOf(false) }
    var whFormError by remember { mutableStateOf<String?>(null) }

    // --- Tab 1: Item creation form state (zero defaults — CON-13 fail-closed) ---
    var showItemForm by remember { mutableStateOf(false) }
    var newItemSku by remember { mutableStateOf("") }
    var newItemName by remember { mutableStateOf("") }
    var newItemType by remember { mutableStateOf("") }
    var newItemUomId by remember { mutableStateOf("") }
    var newItemValuation by remember { mutableStateOf("") }
    var newItemPriceMinor by remember { mutableStateOf("") }
    var newItemRevenueAccId by remember { mutableStateOf("") }
    var newItemInventoryAccId by remember { mutableStateOf("") }
    var newItemCogsAccId by remember { mutableStateOf("") }
    var itemFormError by remember { mutableStateOf<String?>(null) }

    // --- Tab 2: Sales Invoice draft form state ---
    var showInvoiceForm by remember { mutableStateOf(false) }
    var selectedCustomerId by remember { mutableStateOf("") }
    var selectedPeriodId by remember { mutableStateOf("") }
    var invIssueDate by remember { mutableStateOf("") }
    var invDueDate by remember { mutableStateOf("") }
    var invNotes by remember { mutableStateOf("") }
    var invFormError by remember { mutableStateOf<String?>(null) }

    var lineItemId by remember { mutableStateOf("") }
    var lineWarehouseId by remember { mutableStateOf("") }
    var lineDescription by remember { mutableStateOf("") }
    var lineQty by remember { mutableStateOf("") }
    var lineManualUnitScale by remember { mutableStateOf("") }
    var lineUnitPrice by remember { mutableStateOf("") }
    var lineTaxPercent by remember { mutableStateOf("") }
    var lineError by remember { mutableStateOf<String?>(null) }
    var nextLineLocalId by remember { mutableIntStateOf(1) }
    val draftLines = remember { mutableStateListOf<O2cDraftLineEntry>() }

    // --- Tab 3: Sales Returns (M12) form state ---
    var showReturnForm by remember { mutableStateOf(false) }
    var retInvoiceId by remember { mutableStateOf("") }
    var retLineId by remember { mutableStateOf("") }
    var retPeriodId by remember { mutableStateOf("") }
    var retWarehouseId by remember { mutableStateOf("") }
    var retDate by remember { mutableStateOf("") }
    var retQtyInput by remember { mutableStateOf("") }
    var retReason by remember { mutableStateOf("") }
    var retFormError by remember { mutableStateOf<String?>(null) }
    var confirmPostReturnTarget by remember { mutableStateOf<O2cCloudSalesReturnSummary?>(null) }

    // --- Tab 4: Cash Receipts (M28) form state ---
    var showReceiptForm by remember { mutableStateOf(false) }
    var rcptCustomerId by remember { mutableStateOf("") }
    var rcptPeriodId by remember { mutableStateOf("") }
    var rcptDate by remember { mutableStateOf("") }
    var rcptAmountMinor by remember { mutableStateOf("") }
    var rcptAccountType by remember { mutableStateOf("cash") } // "cash" | "bank"
    var rcptAccountId by remember { mutableStateOf("") }
    var rcptReference by remember { mutableStateOf("") }
    var rcptNotes by remember { mutableStateOf("") }
    var rcptFormError by remember { mutableStateOf<String?>(null) }
    var confirmPostReceiptTarget by remember { mutableStateOf<O2cCloudCashReceiptSummary?>(null) }

    // --- Tab 5: Allocations (M30) form state ---
    var allocReceiptId by remember { mutableStateOf("") }
    val allocInputs = remember { mutableStateMapOf<String, String>() }
    var allocFormError by remember { mutableStateOf<String?>(null) }

    // Reset form selections when switching cloud entities, Firebase UID, or launch eligibility
    LaunchedEffect(effectiveEntityId, userUid, isCloudEligible) {
        selectedCustomerId = ""
        selectedPeriodId = ""
        invIssueDate = ""
        invDueDate = ""
        invNotes = ""
        invFormError = null
        lineItemId = ""
        lineWarehouseId = ""
        lineDescription = ""
        lineQty = ""
        lineManualUnitScale = ""
        lineUnitPrice = ""
        lineTaxPercent = ""
        lineError = null
        draftLines.clear()
        custFormError = null
        whFormError = null
        // Reset B2 state cleanly on UID / entity switch
        showReturnForm = false
        retInvoiceId = ""
        retLineId = ""
        retPeriodId = ""
        retWarehouseId = ""
        retDate = ""
        retQtyInput = ""
        retReason = ""
        retFormError = null
        confirmPostReturnTarget = null
        showReceiptForm = false
        rcptCustomerId = ""
        rcptPeriodId = ""
        rcptDate = ""
        rcptAmountMinor = ""
        rcptAccountType = "cash"
        rcptAccountId = ""
        rcptReference = ""
        rcptNotes = ""
        rcptFormError = null
        confirmPostReceiptTarget = null
        allocReceiptId = ""
        allocInputs.clear()
        allocFormError = null
    }

    // Clear stale return/receipt period selections when open periods change
    LaunchedEffect(state.openFiscalPeriods) {
        if (retPeriodId.isNotBlank() && state.openFiscalPeriods.none { it.id == retPeriodId }) {
            retPeriodId = ""
        }
        if (rcptPeriodId.isNotBlank() && state.openFiscalPeriods.none { it.id == rcptPeriodId }) {
            rcptPeriodId = ""
        }
    }

    // Clear stale receipt selection or load invoice lines on demand when selecting a source invoice for Sales Return
    LaunchedEffect(retInvoiceId, isCloudEligible, effectiveEntityId, userUid) {
        if (!isCloudEligible || retInvoiceId.isBlank()) return@LaunchedEffect
        val existingLines = state.invoiceLinesById[retInvoiceId]
            ?: state.salesInvoices.firstOrNull { it.id == retInvoiceId }?.lines.orEmpty()
        if (existingLines.isEmpty()) {
            o2cCloudViewModel.loadSalesInvoiceDetailOnline(
                company = activeCompany,
                accountingEntityId = effectiveEntityId,
                invoiceId = retInvoiceId,
                uid = userUid,
                launchMode = launchMode,
                activeCloudEntity = activeCloudEntity
            )
        }
    }

    // Require explicit user selection; only clear if the previously chosen period is no longer open
    LaunchedEffect(state.openFiscalPeriods) {
        if (selectedPeriodId.isNotBlank() && state.openFiscalPeriods.none { it.id == selectedPeriodId }) {
            selectedPeriodId = ""
        }
    }

    LaunchedEffect(state.customers) {
        if (state.customers.none { it.id == selectedCustomerId }) {
            selectedCustomerId = state.customers.firstOrNull()?.id.orEmpty()
        }
    }

    val entityDisplayName = state.entityContext?.accountingEntityName?.takeIf { it.isNotBlank() }
        ?: activeCloudEntity?.entityName?.takeIf { it.isNotBlank() }
        ?: pick("منشأة سحابية", "Cloud Entity")

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 12.dp, vertical = 10.dp)
            .testTag("o2c_cloud_screen")
    ) {
        // --- Cloud Status Bar ---
        Card(
            shape = RoundedCornerShape(14.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f)),
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
            modifier = Modifier
                .fillMaxWidth()
                .testTag("o2c_cloud_status_bar")
        ) {
            Column(
                modifier = Modifier.padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        modifier = Modifier.weight(1f),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Default.CloudDone,
                            contentDescription = null,
                            tint = if (isCloudEligible) semantic.positive else MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(20.dp)
                        )
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = entityDisplayName,
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = "${pick("معرّف الكيان المحاسبي", "Accounting Entity ID")}: ${effectiveEntityId.ifBlank { "—" }}",
                                style = MizanMonoNumericStyle.copy(fontSize = 11.sp),
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.testTag("o2c_cloud_entity_id")
                            )
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (isCloudEligible) {
                            OutlinedButton(
                                onClick = { refreshAll() },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("o2c_cloud_refresh_btn")
                            ) {
                                Icon(
                                    imageVector = Icons.Default.Refresh,
                                    contentDescription = pick("تحديث", "Refresh"),
                                    modifier = Modifier.size(16.dp)
                                )
                                Spacer(Modifier.width(4.dp))
                                Text(pick("تحديث", "Refresh"), maxLines = 1)
                            }
                        }
                        if (onClose != null) {
                            OutlinedButton(onClick = onClose) {
                                Text(pick("إغلاق", "Close"), maxLines = 1)
                            }
                        }
                    }
                }
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    MizanStatusBadge(
                        label = if (hasValidBaseCurrency) {
                            "${pick("العملة الأساسية", "Base Currency")}: $baseCurrencyCode (${pick("مقياس", "scale")} $baseCurrencyScale)"
                        } else {
                            pick("العملة الأساسية غير محددة", "Base Currency Unset")
                        },
                        containerColor = if (hasValidBaseCurrency) MaterialTheme.colorScheme.primaryContainer else semantic.warningContainer,
                        contentColor = if (hasValidBaseCurrency) MaterialTheme.colorScheme.onPrimaryContainer else semantic.warning,
                        modifier = Modifier.testTag("o2c_cloud_base_currency_badge")
                    )
                    state.entityContext?.actorRoleCode?.takeIf { it.isNotBlank() }?.let { role ->
                        MizanStatusBadge(
                            label = role.uppercase(),
                            containerColor = MaterialTheme.colorScheme.secondaryContainer,
                            contentColor = MaterialTheme.colorScheme.onSecondaryContainer
                        )
                    }
                    MizanStatusBadge(
                        label = "PostgreSQL REST",
                        containerColor = semantic.positiveContainer,
                        contentColor = semantic.positive
                    )
                }
            }
        }

        Spacer(modifier = Modifier.height(8.dp))

        if (!isCloudEligible) {
            Card(
                colors = CardDefaults.cardColors(containerColor = semantic.warningContainer),
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("o2c_cloud_isolated_banner")
            ) {
                Column(
                    modifier = Modifier.padding(14.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    Text(
                        text = pick(
                            "الوضع السحابي غير مهيّأ أو معزول",
                            "Cloud Mode Unavailable or Isolated"
                        ),
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.Bold,
                        color = semantic.warning
                    )
                    Text(
                        text = pick(
                            "يلزم تسجيل الدخول بـ Firebase وتحديد كيان محاسبي سحابي نشط يطابق المستخدم الحالي للوصول إلى المبيعات عبر PostgreSQL.",
                            "Sign in with Firebase and select an active Cloud Accounting Entity owned by the current user to access PostgreSQL O2C."
                        ),
                        style = MaterialTheme.typography.bodySmall
                    )
                }
            }
            return
        }

        // --- Loading indicator ---
        if (isBusy) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 8.dp)
                    .testTag("o2c_cloud_loading"),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically
            ) {
                CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
                Spacer(Modifier.width(8.dp))
                Text(
                    text = if (state.isSubmitting) {
                        pick("جارٍ تنفيذ العملية السحابية...", "Submitting cloud command...")
                    } else {
                        pick("جارٍ مزامنة البيانات من PostgreSQL...", "Loading from PostgreSQL...")
                    },
                    style = MaterialTheme.typography.bodySmall
                )
            }
        }

        // --- Last server outcome banner ---
        state.lastOutcome?.let { outcome ->
            Card(
                colors = CardDefaults.cardColors(containerColor = semantic.positiveContainer),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 6.dp)
                    .testTag("o2c_cloud_outcome_banner")
            ) {
                Row(
                    modifier = Modifier.padding(10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Icon(
                        imageVector = Icons.Default.CheckCircle,
                        contentDescription = null,
                        tint = semantic.positive,
                        modifier = Modifier.size(18.dp)
                    )
                    Text(
                        text = "${outcome.operationState}: ${outcome.documentNumber.ifBlank { outcome.resourceId }} (HTTP ${outcome.httpStatus})",
                        style = MaterialTheme.typography.bodySmall,
                        color = semantic.positive,
                        modifier = Modifier.weight(1f)
                    )
                }
            }
        }

        // --- Error banner (real errorCode, never fake success) ---
        state.errorMessage?.let { errMsg ->
            Card(
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 6.dp)
                    .testTag("o2c_cloud_error_banner")
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(
                        modifier = Modifier.weight(1f),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Default.ErrorOutline,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.error,
                            modifier = Modifier.size(18.dp)
                        )
                        Text(
                            text = "${state.errorCode ?: "ERROR"}: $errMsg",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onErrorContainer
                        )
                    }
                    OutlinedButton(
                        onClick = { refreshAll() },
                        enabled = !isBusy,
                        modifier = Modifier.testTag("o2c_cloud_retry_btn")
                    ) {
                        Text(pick("إعادة المحاولة", "Retry"), maxLines = 1)
                    }
                }
            }
        }

        // --- Refresh warning banner (mutation succeeded, follow-up GET failed) ---
        state.refreshWarning?.let { warning ->
            Card(
                colors = CardDefaults.cardColors(containerColor = semantic.warningContainer),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 6.dp)
                    .testTag("o2c_cloud_refresh_warning_banner")
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = warning,
                        style = MaterialTheme.typography.bodySmall,
                        color = semantic.warning,
                        modifier = Modifier.weight(1f)
                    )
                    Spacer(Modifier.width(8.dp))
                    OutlinedButton(
                        onClick = { refreshAll() },
                        enabled = !isBusy,
                        modifier = Modifier.testTag("o2c_cloud_refresh_warning_btn")
                    ) {
                        Text(pick("تحديث", "Refresh"), maxLines = 1)
                    }
                }
            }
        }

        // --- 6 Tabs: Batch B1 (0..2) + Batch B2 (3..5) ---
        ScrollableTabRow(selectedTabIndex = selectedTab, edgePadding = 4.dp) {
            Tab(
                selected = selectedTab == 0,
                onClick = { selectedTab = 0 },
                text = { Text("${pick("العملاء", "Customers")} (${state.customers.size})", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                modifier = Modifier.testTag("o2c_cloud_tab_customers")
            )
            Tab(
                selected = selectedTab == 1,
                onClick = { selectedTab = 1 },
                text = { Text("${pick("الأصناف والمستودعات", "Catalog")} (${state.items.size}/${state.warehouses.size})", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                modifier = Modifier.testTag("o2c_cloud_tab_catalog")
            )
            Tab(
                selected = selectedTab == 2,
                onClick = { selectedTab = 2 },
                text = { Text("${pick("فواتير المبيعات", "Invoices")} (${state.salesInvoices.size})", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                modifier = Modifier.testTag("o2c_cloud_tab_invoices")
            )
            Tab(
                selected = selectedTab == 3,
                onClick = { selectedTab = 3 },
                text = { Text("${pick("مرتجعات المبيعات", "Returns")} (${state.salesReturns.size})", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                modifier = Modifier.testTag("o2c_cloud_tab_returns")
            )
            Tab(
                selected = selectedTab == 4,
                onClick = { selectedTab = 4 },
                text = { Text("${pick("سندات القبض", "Receipts")} (${state.cashReceipts.size})", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                modifier = Modifier.testTag("o2c_cloud_tab_receipts")
            )
            Tab(
                selected = selectedTab == 5,
                onClick = { selectedTab = 5 },
                text = { Text("${pick("تخصيص المقبوضات", "Allocations")} (${state.allocations.size})", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                modifier = Modifier.testTag("o2c_cloud_tab_allocations")
            )
            Tab(
                selected = selectedTab == 6,
                onClick = { selectedTab = 6 },
                text = { Text(pick("المستحقات والتقارير", "Receivables & Reports"), maxLines = 1, overflow = TextOverflow.Ellipsis) },
                modifier = Modifier.testTag("o2c_cloud_tab_receivables")
            )
        }

        Spacer(modifier = Modifier.height(8.dp))

        when (selectedTab) {
            // =========================================================================
            // TAB 0: CUSTOMERS
            // =========================================================================
            0 -> LazyColumn(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .testTag("o2c_cloud_customers_list"),
                contentPadding = PaddingValues(bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                if (canCreateCustomer) {
                    item {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            FilledTonalButton(
                                onClick = {
                                    custFormError = null
                                    showCustomerForm = !showCustomerForm
                                },
                                enabled = !isBusy,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("o2c_cloud_toggle_new_customer")
                            ) {
                                Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text(
                                    if (showCustomerForm) pick("إخفاء نموذج العميل", "Hide Customer Form")
                                    else pick("عميل جديد سحابياً", "New Cloud Customer")
                                )
                            }
                            if (showCustomerForm) {
                                Card(
                                    shape = RoundedCornerShape(14.dp),
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .testTag("o2c_cloud_customer_form")
                                ) {
                                    Column(
                                        modifier = Modifier.padding(12.dp),
                                        verticalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        OutlinedTextField(
                                            value = custCode,
                                            onValueChange = { custCode = it; custFormError = null },
                                            label = { Text(pick("رمز العميل *", "Customer Code *")) },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_cust_code_input")
                                        )
                                        OutlinedTextField(
                                            value = custName,
                                            onValueChange = { custName = it; custFormError = null },
                                            label = { Text(pick("اسم العميل *", "Display Name *")) },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_cust_name_input")
                                        )
                                        OutlinedTextField(
                                            value = custPhone,
                                            onValueChange = { custPhone = it },
                                            label = { Text(pick("الهاتف (اختياري)", "Phone (optional)")) },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth()
                                        )
                                        OutlinedTextField(
                                            value = custEmail,
                                            onValueChange = { custEmail = it; custFormError = null },
                                            label = { Text(pick("البريد الإلكتروني (اختياري)", "Email (optional)")) },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth()
                                        )
                                        OutlinedTextField(
                                            value = custTax,
                                            onValueChange = { custTax = it },
                                            label = { Text(pick("الرقم الضريبي (اختياري)", "Tax Number (optional)")) },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth()
                                        )
                                        OutlinedTextField(
                                            value = custCreditLimit,
                                            onValueChange = { custCreditLimit = it; custFormError = null },
                                            label = {
                                                Text(
                                                    if (hasValidBaseCurrency) {
                                                        pick("الحد الائتماني ($baseCurrencyCode، اختياري)", "Credit Limit ($baseCurrencyCode, optional)")
                                                    } else {
                                                        pick("الحد الائتماني (يتطلب العملة الأساسية)", "Credit Limit (requires base currency)")
                                                    }
                                                )
                                            },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth()
                                        )
                                        OutlinedTextField(
                                            value = custTermsDays,
                                            onValueChange = { custTermsDays = it; custFormError = null },
                                            label = { Text(pick("أيام السداد (اختياري)", "Payment Terms Days (optional)")) },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth()
                                        )
                                        custFormError?.let { msg ->
                                            Text(
                                                text = msg,
                                                style = MaterialTheme.typography.bodySmall,
                                                color = MaterialTheme.colorScheme.error,
                                                modifier = Modifier.testTag("o2c_cloud_cust_form_error")
                                            )
                                        }
                                        Button(
                                            onClick = {
                                                val cleanCode = custCode.trim()
                                                val cleanName = custName.trim()
                                                if (cleanCode.isBlank() || cleanName.isBlank()) {
                                                    custFormError = pick("رمز العميل واسمه مطلوبان.", "Customer code and name are required.")
                                                    return@Button
                                                }
                                                val creditMinorStr = if (custCreditLimit.trim().isBlank()) {
                                                    "0"
                                                } else {
                                                    if (!hasValidBaseCurrency || baseCurrencyScale == null) {
                                                        custFormError = pick(
                                                            "لا يمكن تحويل الحد الائتماني قبل تحديد العملة الأساسية ومقياسها من الخادم.",
                                                            "Cannot parse credit limit until base currency and minor unit scale are available."
                                                        )
                                                        return@Button
                                                    }
                                                    val parsed = runCatching {
                                                        MoneyEngine.parseMajorToMinor(custCreditLimit.trim(), baseCurrencyScale)
                                                    }.getOrNull()
                                                    if (parsed == null || parsed < 0L) {
                                                        custFormError = pick(
                                                            "الحد الائتماني غير صالح أو يتجاوز دقة العملة ($baseCurrencyScale منازل).",
                                                            "Invalid credit limit or exceeds currency precision ($baseCurrencyScale decimals)."
                                                        )
                                                        return@Button
                                                    }
                                                    parsed.toString()
                                                }
                                                val termsDays = if (custTermsDays.trim().isBlank()) {
                                                    0
                                                } else {
                                                    val parsedTerms = custTermsDays.trim().toIntOrNull()
                                                    if (parsedTerms == null || parsedTerms !in 0..3650) {
                                                        custFormError = pick(
                                                            "أيام السداد يجب أن تكون عدداً صحيحاً بين 0 و 3650.",
                                                            "Payment terms days must be an integer between 0 and 3650."
                                                        )
                                                        return@Button
                                                    }
                                                    parsedTerms
                                                }
                                                custFormError = null
                                                scope.launch {
                                                    val res = o2cCloudViewModel.createCustomerOnline(
                                                        company = activeCompany,
                                                        accountingEntityId = effectiveEntityId,
                                                        payload = RestCreateCustomerPayload(
                                                            code = cleanCode,
                                                            display_name = cleanName,
                                                            tax_number = custTax.trim().ifBlank { null },
                                                            phone = custPhone.trim().ifBlank { null },
                                                            email = custEmail.trim().ifBlank { null },
                                                            credit_limit_minor = creditMinorStr,
                                                            payment_terms_days = termsDays
                                                        ),
                                                        launchMode = launchMode,
                                                        activeCloudEntity = activeCloudEntity
                                                    )
                                                    if (res.isSuccess) {
                                                        custCode = ""
                                                        custName = ""
                                                        custTax = ""
                                                        custPhone = ""
                                                        custEmail = ""
                                                        custCreditLimit = ""
                                                        custTermsDays = ""
                                                        showCustomerForm = false
                                                    }
                                                }
                                            },
                                            enabled = !isBusy && custCode.isNotBlank() && custName.isNotBlank(),
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .testTag("o2c_cloud_create_customer_btn")
                                        ) {
                                            Text(pick("حفظ العميل في PostgreSQL", "Save Cloud Customer"))
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                if (state.customers.isEmpty()) {
                    item {
                        MizanEmptyState(
                            icon = Icons.Default.People,
                            title = pick("لا يوجد عملاء سحابيون", "No cloud customers yet"),
                            subtitle = pick(
                                "أضف عميلاً جديداً لإدارة الفواتير والمبيعات السحابية.",
                                "Add a customer to manage cloud sales invoices."
                            ),
                            modifier = Modifier.testTag("o2c_cloud_customers_empty")
                        )
                    }
                } else {
                    items(state.customers, key = { it.id }) { cust ->
                        Card(
                            shape = RoundedCornerShape(14.dp),
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("o2c_cloud_customer_card_${cust.code ?: cust.id}")
                        ) {
                            Column(
                                modifier = Modifier.padding(12.dp),
                                verticalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(
                                        text = "${cust.code?.let { "$it — " } ?: ""}${cust.displayName}",
                                        style = MaterialTheme.typography.titleSmall,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.weight(1f)
                                    )
                                    MizanStatusBadge(
                                        label = if (cust.isActive) pick("نشط", "ACTIVE") else pick("غير نشط", "INACTIVE"),
                                        containerColor = if (cust.isActive) semantic.positiveContainer else MaterialTheme.colorScheme.surfaceVariant,
                                        contentColor = if (cust.isActive) semantic.positive else MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                Text(
                                    text = listOfNotNull(
                                        cust.phone,
                                        cust.email,
                                        cust.taxNumber?.let { "${pick("ضريبي", "Tax")}: $it" }
                                    ).joinToString(" • ").ifBlank { pick("لا توجد بيانات تواصل إضافية", "No extra contact details") },
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                                val creditDisplay = formatMinorSafe(cust.creditLimitMinor, baseCurrencyScale, baseCurrencyCode)
                                Text(
                                    text = "${pick("الحد الائتماني", "Credit Limit")}: $creditDisplay • ${pick("مهلة السداد", "Terms")}: ${cust.paymentTermsDays} ${pick("يوم", "days")}",
                                    style = MizanMonoNumericStyle.copy(fontSize = 11.sp),
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )

                                if (canUpdateCustomer) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.End
                                    ) {
                                        if (cust.isActive) {
                                            OutlinedButton(
                                                onClick = {
                                                    scope.launch {
                                                        o2cCloudViewModel.archiveCustomerOnline(
                                                            company = activeCompany,
                                                            accountingEntityId = effectiveEntityId,
                                                            customerId = cust.id,
                                                            expectedVersion = cust.version,
                                                            launchMode = launchMode,
                                                            activeCloudEntity = activeCloudEntity
                                                        )
                                                    }
                                                },
                                                enabled = !isBusy,
                                                modifier = Modifier.testTag("o2c_cloud_customer_archive_btn_${cust.code ?: cust.id}")
                                            ) {
                                                Text(pick("أرشفة", "Archive"), style = MaterialTheme.typography.labelSmall)
                                            }
                                        } else {
                                            FilledTonalButton(
                                                onClick = {
                                                    scope.launch {
                                                        o2cCloudViewModel.activateCustomerOnline(
                                                            company = activeCompany,
                                                            accountingEntityId = effectiveEntityId,
                                                            customerId = cust.id,
                                                            expectedVersion = cust.version,
                                                            launchMode = launchMode,
                                                            activeCloudEntity = activeCloudEntity
                                                        )
                                                    }
                                                },
                                                enabled = !isBusy,
                                                modifier = Modifier.testTag("o2c_cloud_customer_activate_btn_${cust.code ?: cust.id}")
                                            ) {
                                                Text(pick("تنشيط", "Activate"), style = MaterialTheme.typography.labelSmall)
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // =========================================================================
            // TAB 1: CATALOG (ITEMS READ-ONLY + WAREHOUSES CREATE)
            // =========================================================================
            1 -> LazyColumn(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .testTag("o2c_cloud_catalog_list"),
                contentPadding = PaddingValues(bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                item {
                    if (canCreateItem && !canSubmitNewItemPrereqs) {
                        Card(
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer.copy(alpha = 0.7f)),
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("o2c_cloud_create_item_prereq_banner")
                        ) {
                            Text(
                                text = pick(
                                    "إنشاء الأصناف متوقف مؤقتاً (Fail-Closed): يلزم توفر وحدات قياس حقيقية بمقياس صحيح (0..6) وحساب إيرادات نشط قابل للترحيل من الخادم.",
                                    "Item creation is locked (Fail-Closed): requires real server UOMs (unit_scale 0..6) and at least one active postable revenue account."
                                ),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSecondaryContainer,
                                modifier = Modifier.padding(12.dp)
                            )
                        }
                    }
                }

                // --- Warehouses Section ---
                item {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "${pick("المستودعات", "Warehouses")} (${state.warehouses.size})",
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold
                        )
                        if (canCreateWarehouse) {
                            FilledTonalButton(
                                onClick = {
                                    whFormError = null
                                    showWarehouseForm = !showWarehouseForm
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("o2c_cloud_toggle_new_warehouse")
                            ) {
                                Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(4.dp))
                                Text(
                                    if (showWarehouseForm) pick("إخفاء", "Hide")
                                    else pick("مستودع جديد", "New Warehouse"),
                                    maxLines = 1
                                )
                            }
                        }
                    }
                }

                if (canCreateWarehouse && showWarehouseForm) {
                    item {
                        Card(
                            shape = RoundedCornerShape(14.dp),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("o2c_cloud_warehouse_form")
                        ) {
                            Column(
                                modifier = Modifier.padding(12.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                OutlinedTextField(
                                    value = whCode,
                                    onValueChange = { whCode = it; whFormError = null },
                                    label = { Text(pick("رمز المستودع *", "Warehouse Code *")) },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_wh_code_input")
                                )
                                OutlinedTextField(
                                    value = whName,
                                    onValueChange = { whName = it; whFormError = null },
                                    label = { Text(pick("اسم المستودع *", "Warehouse Name *")) },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_wh_name_input")
                                )
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Checkbox(
                                        checked = whAllowNegative,
                                        onCheckedChange = { whAllowNegative = it },
                                        modifier = Modifier.testTag("o2c_cloud_wh_allow_neg_checkbox")
                                    )
                                    Text(
                                        text = pick("السماح بالمخزون السالب", "Allow negative stock"),
                                        style = MaterialTheme.typography.bodySmall
                                    )
                                }
                                whFormError?.let { msg ->
                                    Text(
                                        text = msg,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.error,
                                        modifier = Modifier.testTag("o2c_cloud_wh_form_error")
                                    )
                                }
                                Button(
                                    onClick = {
                                        val code = whCode.trim()
                                        val name = whName.trim()
                                        if (code.isBlank() || name.isBlank()) {
                                            whFormError = pick("رمز المستودع واسمه مطلوبان.", "Warehouse code and name are required.")
                                            return@Button
                                        }
                                        whFormError = null
                                        scope.launch {
                                            val res = o2cCloudViewModel.createWarehouseOnline(
                                                company = activeCompany,
                                                accountingEntityId = effectiveEntityId,
                                                payload = RestCreateWarehousePayload(
                                                    code = code,
                                                    name = name,
                                                    allow_negative_stock = whAllowNegative
                                                ),
                                                launchMode = launchMode,
                                                activeCloudEntity = activeCloudEntity
                                            )
                                            if (res.isSuccess) {
                                                whCode = ""
                                                whName = ""
                                                whAllowNegative = false
                                                showWarehouseForm = false
                                            }
                                        }
                                    },
                                    enabled = !isBusy && whCode.isNotBlank() && whName.isNotBlank(),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .testTag("o2c_cloud_create_warehouse_btn")
                                ) {
                                    Text(pick("حفظ المستودع في PostgreSQL", "Save Cloud Warehouse"))
                                }
                            }
                        }
                    }
                }

                if (state.warehouses.isEmpty()) {
                    item {
                        MizanEmptyState(
                            icon = Icons.Default.Warehouse,
                            title = pick("لا توجد مستودعات", "No warehouses yet"),
                            subtitle = pick("أنشئ مستودعاً لربط حركات فواتير المبيعات.", "Create a warehouse to track sales inventory movements."),
                            modifier = Modifier.testTag("o2c_cloud_warehouses_empty")
                        )
                    }
                } else {
                    items(state.warehouses, key = { "wh_${it.id}" }) { wh ->
                        Card(
                            shape = RoundedCornerShape(14.dp),
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("o2c_cloud_warehouse_card_${wh.code}")
                        ) {
                            Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text("${wh.code} — ${wh.name}", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                                        Text(
                                            text = if (wh.allowNegativeStock) {
                                                pick("يسمح بالمخزون السالب", "Allows negative stock")
                                            } else {
                                                pick("منع المخزون السالب", "Negative stock blocked")
                                            },
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                    MizanStatusBadge(
                                        label = wh.status.uppercase(),
                                        containerColor = if (wh.status == "active") semantic.positiveContainer else MaterialTheme.colorScheme.surfaceVariant,
                                        contentColor = if (wh.status == "active") semantic.positive else MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }

                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.End,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    if (wh.status.equals("active", ignoreCase = true)) {
                                        if (canSuspendWarehouse) {
                                            OutlinedButton(
                                                onClick = {
                                                    scope.launch {
                                                        o2cCloudViewModel.transitionWarehouseLifecycleOnline(
                                                            company = activeCompany,
                                                            accountingEntityId = effectiveEntityId,
                                                            warehouseId = wh.id,
                                                            targetStatus = "suspended",
                                                            expectedVersion = wh.version,
                                                            launchMode = launchMode,
                                                            activeCloudEntity = activeCloudEntity
                                                        )
                                                    }
                                                },
                                                enabled = !isBusy,
                                                modifier = Modifier.testTag("o2c_cloud_warehouse_suspend_btn_${wh.code}")
                                            ) {
                                                Text(pick("تعليق", "Suspend"), style = MaterialTheme.typography.labelSmall)
                                            }
                                            Spacer(Modifier.width(6.dp))
                                        }
                                        if (canCloseWarehouse) {
                                            OutlinedButton(
                                                onClick = {
                                                    scope.launch {
                                                        o2cCloudViewModel.transitionWarehouseLifecycleOnline(
                                                            company = activeCompany,
                                                            accountingEntityId = effectiveEntityId,
                                                            warehouseId = wh.id,
                                                            targetStatus = "closed",
                                                            expectedVersion = wh.version,
                                                            launchMode = launchMode,
                                                            activeCloudEntity = activeCloudEntity
                                                        )
                                                    }
                                                },
                                                enabled = !isBusy,
                                                modifier = Modifier.testTag("o2c_cloud_warehouse_close_btn_${wh.code}")
                                            ) {
                                                Text(pick("إغلاق", "Close"), style = MaterialTheme.typography.labelSmall)
                                            }
                                        }
                                    } else if (wh.status.equals("suspended", ignoreCase = true)) {
                                        if (canActivateWarehouse) {
                                            FilledTonalButton(
                                                onClick = {
                                                    scope.launch {
                                                        o2cCloudViewModel.transitionWarehouseLifecycleOnline(
                                                            company = activeCompany,
                                                            accountingEntityId = effectiveEntityId,
                                                            warehouseId = wh.id,
                                                            targetStatus = "active",
                                                            expectedVersion = wh.version,
                                                            launchMode = launchMode,
                                                            activeCloudEntity = activeCloudEntity
                                                        )
                                                    }
                                                },
                                                enabled = !isBusy,
                                                modifier = Modifier.testTag("o2c_cloud_warehouse_activate_btn_${wh.code}")
                                            ) {
                                                Text(pick("تنشيط", "Activate"), style = MaterialTheme.typography.labelSmall)
                                            }
                                            Spacer(Modifier.width(6.dp))
                                        }
                                        if (canCloseWarehouse) {
                                            OutlinedButton(
                                                onClick = {
                                                    scope.launch {
                                                        o2cCloudViewModel.transitionWarehouseLifecycleOnline(
                                                            company = activeCompany,
                                                            accountingEntityId = effectiveEntityId,
                                                            warehouseId = wh.id,
                                                            targetStatus = "closed",
                                                            expectedVersion = wh.version,
                                                            launchMode = launchMode,
                                                            activeCloudEntity = activeCloudEntity
                                                        )
                                                    }
                                                },
                                                enabled = !isBusy,
                                                modifier = Modifier.testTag("o2c_cloud_warehouse_close_btn_${wh.code}")
                                            ) {
                                                Text(pick("إغلاق", "Close"), style = MaterialTheme.typography.labelSmall)
                                            }
                                        }
                                    } else if (wh.status.equals("closed", ignoreCase = true)) {
                                        if (canActivateWarehouse) {
                                            FilledTonalButton(
                                                onClick = {
                                                    scope.launch {
                                                        o2cCloudViewModel.transitionWarehouseLifecycleOnline(
                                                            company = activeCompany,
                                                            accountingEntityId = effectiveEntityId,
                                                            warehouseId = wh.id,
                                                            targetStatus = "active",
                                                            expectedVersion = wh.version,
                                                            launchMode = launchMode,
                                                            activeCloudEntity = activeCloudEntity
                                                        )
                                                    }
                                                },
                                                enabled = !isBusy,
                                                modifier = Modifier.testTag("o2c_cloud_warehouse_activate_btn_${wh.code}")
                                            ) {
                                                Text(pick("إعادة تنشيط", "Reactivate"), style = MaterialTheme.typography.labelSmall)
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                // --- Items Section ---
                item {
                    Spacer(modifier = Modifier.height(6.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "${pick("الأصناف", "Items")} (${state.items.size})",
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold
                        )
                        if (canCreateItem && canSubmitNewItemPrereqs) {
                            FilledTonalButton(
                                onClick = {
                                    itemFormError = null
                                    showItemForm = !showItemForm
                                },
                                enabled = !isBusy,
                                modifier = Modifier.testTag("o2c_cloud_toggle_new_item")
                            ) {
                                Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(4.dp))
                                Text(
                                    if (showItemForm) pick("إخفاء", "Hide")
                                    else pick("صنف جديد", "New Item"),
                                    maxLines = 1
                                )
                            }
                        }
                    }
                }

                if (canCreateItem && canSubmitNewItemPrereqs && showItemForm) {
                    item {
                        Card(
                            shape = RoundedCornerShape(14.dp),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("o2c_cloud_item_form")
                        ) {
                            Column(
                                modifier = Modifier.padding(12.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                OutlinedTextField(
                                    value = newItemSku,
                                    onValueChange = { newItemSku = it; itemFormError = null },
                                    label = { Text(pick("رمز الصنف (SKU) *", "Item SKU *")) },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_item_sku_input")
                                )
                                OutlinedTextField(
                                    value = newItemName,
                                    onValueChange = { newItemName = it; itemFormError = null },
                                    label = { Text(pick("اسم الصنف *", "Item Name *")) },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_item_name_input")
                                )
                                MizanDropdownField(
                                    label = pick("نوع الصنف *", "Item Type *"),
                                    selectedLabel = newItemType.ifBlank { pick("اختر النوع", "Select type") },
                                    options = listOf("stock" to pick("مخزني (stock)", "Stock"), "service" to pick("خدمي (service)", "Service")),
                                    onSelect = { newItemType = it; itemFormError = null },
                                    modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_item_type_picker")
                                )
                                MizanDropdownField(
                                    label = pick("وحدة القياس *", "Unit of Measure *"),
                                    selectedLabel = validUomOptions.firstOrNull { it.first == newItemUomId }?.second
                                        ?: pick("اختر وحدة من الخادم", "Select server UOM"),
                                    options = validUomOptions,
                                    onSelect = { newItemUomId = it; itemFormError = null },
                                    modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_item_uom_picker")
                                )
                                MizanDropdownField(
                                    label = pick("طريقة التقييم *", "Valuation Method *"),
                                    selectedLabel = newItemValuation.ifBlank { pick("اختر الطريقة", "Select method") },
                                    options = listOf("fifo" to "FIFO", "wavg" to "WAVG"),
                                    onSelect = { newItemValuation = it; itemFormError = null },
                                    modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_item_valuation_picker")
                                )
                                OutlinedTextField(
                                    value = newItemPriceMinor,
                                    onValueChange = { newItemPriceMinor = it; itemFormError = null },
                                    label = { Text(pick("السعر الافتراضي بالوحدات الصغرى (عدد صحيح) *", "Default Price Minor (integer) *")) },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_item_price_input")
                                )
                                MizanDropdownField(
                                    label = pick("حساب الإيرادات *", "Revenue Account *"),
                                    selectedLabel = revenueAccountOptions.firstOrNull { it.first == newItemRevenueAccId }?.second
                                        ?: pick("اختر حساب الإيرادات", "Select revenue account"),
                                    options = revenueAccountOptions,
                                    onSelect = { newItemRevenueAccId = it; itemFormError = null },
                                    modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_item_rev_acc_picker")
                                )
                                MizanDropdownField(
                                    label = pick("حساب المخزون (اختياري)", "Inventory Account (optional)"),
                                    selectedLabel = postableAccountOptions.firstOrNull { it.first == newItemInventoryAccId }?.second
                                        ?: pick("بدون تحديد", "None"),
                                    options = listOf("" to pick("بدون تحديد", "None")) + postableAccountOptions,
                                    onSelect = { newItemInventoryAccId = it },
                                    modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_item_inv_acc_picker")
                                )
                                MizanDropdownField(
                                    label = pick("حساب تكلفة المبيعات COGS (اختياري)", "COGS Account (optional)"),
                                    selectedLabel = postableAccountOptions.firstOrNull { it.first == newItemCogsAccId }?.second
                                        ?: pick("بدون تحديد", "None"),
                                    options = listOf("" to pick("بدون تحديد", "None")) + postableAccountOptions,
                                    onSelect = { newItemCogsAccId = it },
                                    modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_item_cogs_acc_picker")
                                )
                                itemFormError?.let { msg ->
                                    Text(
                                        text = msg,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.error,
                                        modifier = Modifier.testTag("o2c_cloud_item_form_error")
                                    )
                                }
                                Button(
                                    onClick = {
                                        val priceText = newItemPriceMinor.trim()
                                        if (!Regex("^\\d+$").matches(priceText)) {
                                            itemFormError = pick("السعر يجب أن يكون عدداً صحيحاً غير سالب.", "Price must be a non-negative integer string.")
                                            return@Button
                                        }
                                        scope.launch {
                                            val res = o2cCloudViewModel.createItemOnline(
                                                company = activeCompany,
                                                accountingEntityId = effectiveEntityId,
                                                payload = RestCreateItemPayload(
                                                    sku = newItemSku.trim(),
                                                    name = newItemName.trim(),
                                                    item_type = newItemType,
                                                    uom_id = newItemUomId,
                                                    valuation_method = newItemValuation,
                                                    default_unit_price_minor = priceText,
                                                    inventory_account_id = newItemInventoryAccId.ifBlank { null },
                                                    cogs_account_id = newItemCogsAccId.ifBlank { null },
                                                    revenue_account_id = newItemRevenueAccId
                                                ),
                                                launchMode = launchMode,
                                                activeCloudEntity = activeCloudEntity
                                            )
                                            if (res.isSuccess) {
                                                newItemSku = ""
                                                newItemName = ""
                                                newItemType = ""
                                                newItemUomId = ""
                                                newItemValuation = ""
                                                newItemPriceMinor = ""
                                                newItemRevenueAccId = ""
                                                newItemInventoryAccId = ""
                                                newItemCogsAccId = ""
                                                showItemForm = false
                                                itemFormError = null
                                            } else {
                                                itemFormError = res.exceptionOrNull()?.message
                                            }
                                        }
                                    },
                                    enabled = !isBusy &&
                                        newItemSku.isNotBlank() &&
                                        newItemName.isNotBlank() &&
                                        newItemType.isNotBlank() &&
                                        newItemUomId.isNotBlank() &&
                                        newItemValuation.isNotBlank() &&
                                        newItemPriceMinor.isNotBlank() &&
                                        newItemRevenueAccId.isNotBlank(),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .testTag("o2c_cloud_create_item_btn")
                                ) {
                                    Text(pick("حفظ الصنف في PostgreSQL", "Save Cloud Item"))
                                }
                            }
                        }
                    }
                }

                if (state.items.isEmpty()) {
                    item {
                        MizanEmptyState(
                            icon = Icons.Default.Inventory2,
                            title = pick("لا توجد أصناف سحابية", "No cloud items found"),
                            subtitle = pick(
                                "عند إضافة أصناف من واجهة الويب ستظهر هنا مباشرة مع وحداتها ومقياس الكمية.",
                                "Items created on the server will appear here with their UOM and unit scale."
                            ),
                            modifier = Modifier.testTag("o2c_cloud_items_empty")
                        )
                    }
                } else {
                    items(state.items, key = { "item_${it.id}" }) { item ->
                        Card(
                            shape = RoundedCornerShape(14.dp),
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("o2c_cloud_item_card_${item.sku}")
                        ) {
                            Column(
                                modifier = Modifier.padding(12.dp),
                                verticalArrangement = Arrangement.spacedBy(4.dp)
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(
                                        text = "${item.sku} — ${item.name}",
                                        style = MaterialTheme.typography.titleSmall,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.weight(1f)
                                    )
                                    MizanStatusBadge(
                                        label = item.itemType.uppercase(),
                                        containerColor = MaterialTheme.colorScheme.secondaryContainer,
                                        contentColor = MaterialTheme.colorScheme.onSecondaryContainer
                                    )
                                }
                                val scaleText = item.unitScale?.let { "${pick("مقياس الوحدة", "unit_scale")}: $it" }
                                    ?: pick("مقياس الوحدة غير متوفر (معطّل للفوترة)", "unit_scale missing (disabled for invoicing)")
                                val priceText = formatMinorSafe(item.defaultUnitPriceMinor, baseCurrencyScale, baseCurrencyCode)
                                Text(
                                    text = "${pick("الوحدة", "UOM")}: ${item.uomCode.ifBlank { "—" }} • $scaleText • ${pick("التقييم", "Valuation")}: ${item.valuationMethod.uppercase().ifBlank { "—" }}",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = if (item.unitScale == null) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant
                                )
                                Text(
                                    text = "${pick("السعر الافتراضي", "Default Price")}: $priceText",
                                    style = MizanMonoNumericStyle.copy(fontSize = 11.sp),
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                    }
                }
            }

            // =========================================================================
            // TAB 2: SALES INVOICES (DRAFT + EXPLICIT POST)
            // =========================================================================
            2 -> LazyColumn(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .testTag("o2c_cloud_invoices_list"),
                contentPadding = PaddingValues(bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                item {
                    Card(
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer.copy(alpha = 0.65f)),
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("o2c_cloud_b2_notice")
                    ) {
                        Text(
                            text = pick(
                                "دورة المبيعات السحابية الكاملة متاحة عبر PostgreSQL: العملاء، الأصناف/المستودعات، الفواتير، المرتجعات (M12)، سندات القبض (M28)، والتخصيصات (M30) — بلا أي رجوع إلى Room.",
                                "Full Cloud O2C cycle is live via PostgreSQL: Customers, Catalog/Warehouses, Invoices, Sales Returns (M12), Cash Receipts (M28), and Allocations (M30) — zero Room fallback."
                            ),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSecondaryContainer,
                            modifier = Modifier.padding(12.dp)
                        )
                    }
                }

                if (!hasValidBaseCurrency) {
                    item {
                        Card(
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer),
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("o2c_cloud_missing_currency_warning")
                        ) {
                            Text(
                                text = pick(
                                    "لا يمكن إنشاء فاتورة مبيعات لأن العملة الأساسية أو مقياسها غير متوفرين من الخادم (/context). لا يتم فرض أي عملة افتراضية (CON-13).",
                                    "Sales invoice creation is disabled because the entity base currency or its minor unit scale is missing from /context (CON-13)."
                                ),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onErrorContainer,
                                modifier = Modifier.padding(12.dp)
                            )
                        }
                    }
                }

                if (state.openFiscalPeriods.isEmpty()) {
                    item {
                        Card(
                            colors = CardDefaults.cardColors(containerColor = semantic.warningContainer),
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("o2c_cloud_no_open_period_warning")
                        ) {
                            Text(
                                text = pick(
                                    "لا توجد فترة مالية مفتوحة متاحة من الخادم. تم تعطيل إنشاء فواتير المبيعات.",
                                    "No open fiscal period is available from the server. Sales invoice creation is disabled."
                                ),
                                style = MaterialTheme.typography.bodySmall,
                                color = semantic.warning,
                                modifier = Modifier.padding(12.dp)
                            )
                        }
                    }
                }

                if (canCreateInvoice) {
                    item {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            FilledTonalButton(
                                onClick = {
                                    invFormError = null
                                    lineError = null
                                    showInvoiceForm = !showInvoiceForm
                                },
                                enabled = !isBusy,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("o2c_cloud_toggle_new_invoice")
                            ) {
                                Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text(
                                    if (showInvoiceForm) pick("إخفاء نموذج الفاتورة", "Hide Invoice Form")
                                    else pick("إنشاء مسودة فاتورة مبيعات", "New Sales Invoice Draft")
                                )
                            }

                            if (showInvoiceForm) {
                                val selectedItem = state.items.firstOrNull { it.id == lineItemId }
                                val isStockItem = selectedItem != null &&
                                    !selectedItem.itemType.equals("service", ignoreCase = true)
                                val selectedItemScaleMissing = selectedItem != null &&
                                    (selectedItem.unitScale == null || selectedItem.unitScale !in 0..6)
                                val activeWarehouses = state.warehouses.filter {
                                    it.status.equals("active", ignoreCase = true)
                                }
                                val activeWarehouseIds = activeWarehouses.map { it.id }.toSet()
                                val stockWarehouseMissing = isStockItem &&
                                    (lineWarehouseId.isBlank() || lineWarehouseId !in activeWarehouseIds)
                                val hasInvalidStockLine = draftLines.any { line ->
                                    val lineItem = line.itemId?.let { id -> state.items.firstOrNull { it.id == id } }
                                    lineItem != null &&
                                        !lineItem.itemType.equals("service", ignoreCase = true) &&
                                        (line.warehouseId.isNullOrBlank() || line.warehouseId !in activeWarehouseIds)
                                }

                                val customerOptions = state.customers.filter { it.isActive }.map { c ->
                                    c.id to "${c.code?.let { "$it — " } ?: ""}${c.displayName}"
                                }
                                val periodOptions = state.openFiscalPeriods.map { p ->
                                    p.id to "${p.periodCode} (${p.startDate} → ${p.endDate})"
                                }
                                val itemOptions = listOf("" to pick("بدون صنف (بند خدمي/يدوي)", "No item (manual/service line)")) +
                                    state.items.map { i ->
                                        val s = i.unitScale?.toString() ?: pick("مقياس مفقود", "missing scale")
                                        i.id to "${i.sku} — ${i.name} ($s)"
                                    }
                                val warehouseOptions = if (isStockItem) {
                                    activeWarehouses.map { w -> w.id to "${w.code} — ${w.name}" }
                                } else {
                                    listOf("" to pick("بدون مستودع", "No warehouse")) +
                                        activeWarehouses.map { w -> w.id to "${w.code} — ${w.name}" }
                                }

                                Card(
                                    shape = RoundedCornerShape(14.dp),
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .testTag("o2c_cloud_invoice_form")
                                ) {
                                    Column(
                                        modifier = Modifier.padding(12.dp),
                                        verticalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        Text(
                                            text = "${pick("العملة المعتمدة", "Invoice Currency")}: ${if (hasValidBaseCurrency) "$baseCurrencyCode (${pick("مقياس", "scale")} $baseCurrencyScale)" else "—"}",
                                            style = MaterialTheme.typography.labelLarge,
                                            color = MaterialTheme.colorScheme.primary
                                        )

                                        MizanDropdownField(
                                            label = pick("العميل *", "Customer *"),
                                            selectedLabel = customerOptions.firstOrNull { it.first == selectedCustomerId }?.second
                                                ?: pick("اختر عميلاً", "Select customer"),
                                            options = customerOptions,
                                            onSelect = { selectedCustomerId = it; invFormError = null },
                                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_inv_customer_picker")
                                        )

                                        MizanDropdownField(
                                            label = pick("الفترة المالية المفتوحة *", "Open Fiscal Period *"),
                                            selectedLabel = periodOptions.firstOrNull { it.first == selectedPeriodId }?.second
                                                ?: pick("اختر فترة مفتوحة", "Select open period"),
                                            options = periodOptions,
                                            onSelect = { pid ->
                                                selectedPeriodId = pid
                                                invFormError = null
                                                state.openFiscalPeriods.firstOrNull { it.id == pid }?.let { p ->
                                                    val d = clampTodayToPeriod(p.startDate, p.endDate)
                                                    invIssueDate = d
                                                    invDueDate = d
                                                }
                                            },
                                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_inv_period_picker")
                                        )

                                        if (state.openFiscalPeriods.isNotEmpty() && selectedPeriodId.isBlank()) {
                                            Text(
                                                text = pick(
                                                    "اختر فترة مالية مفتوحة صراحةً قبل حفظ مسودة الفاتورة.",
                                                    "Explicitly select an open fiscal period before saving the invoice draft."
                                                ),
                                                style = MaterialTheme.typography.bodySmall,
                                                color = semantic.warning,
                                                modifier = Modifier.testTag("o2c_cloud_select_period_hint")
                                            )
                                        }

                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                                        ) {
                                            OutlinedTextField(
                                                value = invIssueDate,
                                                onValueChange = { invIssueDate = it; invFormError = null },
                                                label = { Text(pick("تاريخ الإصدار *", "Issue Date *")) },
                                                placeholder = { Text("YYYY-MM-DD") },
                                                singleLine = true,
                                                modifier = Modifier.weight(1f).testTag("o2c_cloud_inv_issue_date")
                                            )
                                            OutlinedTextField(
                                                value = invDueDate,
                                                onValueChange = { invDueDate = it; invFormError = null },
                                                label = { Text(pick("تاريخ الاستحقاق *", "Due Date *")) },
                                                placeholder = { Text("YYYY-MM-DD") },
                                                singleLine = true,
                                                modifier = Modifier.weight(1f).testTag("o2c_cloud_inv_due_date")
                                            )
                                        }

                                        OutlinedTextField(
                                            value = invNotes,
                                            onValueChange = { invNotes = it },
                                            label = { Text(pick("ملاحظات (اختياري)", "Notes (optional)")) },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth()
                                        )

                                        HorizontalDivider()
                                        Text(
                                            text = pick("إضافة سطر للفاتورة", "Add Invoice Line"),
                                            style = MaterialTheme.typography.titleSmall,
                                            fontWeight = FontWeight.Bold
                                        )

                                        MizanDropdownField(
                                            label = pick("الصنف", "Item"),
                                            selectedLabel = itemOptions.firstOrNull { it.first == lineItemId }?.second
                                                ?: pick("بدون صنف", "No item"),
                                            options = itemOptions,
                                            onSelect = { newId ->
                                                lineItemId = newId
                                                lineError = null
                                                val chosen = state.items.firstOrNull { it.id == newId }
                                                if (chosen != null) {
                                                    if (!chosen.itemType.equals("service", ignoreCase = true) &&
                                                        lineWarehouseId !in activeWarehouseIds
                                                    ) {
                                                        lineWarehouseId = ""
                                                    }
                                                    if (lineDescription.isBlank()) {
                                                        lineDescription = chosen.name
                                                    }
                                                    val defMinor = chosen.defaultUnitPriceMinor.toLongOrNull() ?: 0L
                                                    if (defMinor > 0L && hasValidBaseCurrency && baseCurrencyScale != null && lineUnitPrice.isBlank()) {
                                                        lineUnitPrice = MoneyEngine.formatMinor(
                                                            amountMinor = defMinor,
                                                            minorUnitScale = baseCurrencyScale,
                                                            displayScale = baseCurrencyScale,
                                                            currencyCode = null
                                                        ).replace(",", "")
                                                    }
                                                }
                                            },
                                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_line_item_picker")
                                        )

                                        if (selectedItemScaleMissing) {
                                            Text(
                                                text = pick(
                                                    "لا يمكن إضافة هذا الصنف لأن مقياس الوحدة (unit_scale) غير موجود في بيانات الخادم. لن يتم افتراض مقياس ثابت.",
                                                    "Cannot add this item because its unit_scale is missing from server data. No fixed scale is assumed."
                                                ),
                                                style = MaterialTheme.typography.bodySmall,
                                                color = MaterialTheme.colorScheme.error,
                                                modifier = Modifier.testTag("o2c_cloud_item_scale_missing_error")
                                            )
                                        }

                                        if (selectedItem == null) {
                                            OutlinedTextField(
                                                value = lineManualUnitScale,
                                                onValueChange = { lineManualUnitScale = it; lineError = null },
                                                label = { Text(pick("مقياس الكمية (0–6، إلزامي للبند اليدوي) *", "Quantity Unit Scale (0–6, required) *")) },
                                                singleLine = true,
                                                modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_line_manual_scale")
                                            )
                                        } else {
                                            Text(
                                                text = "${pick("مقياس الوحدة الفعلي للصنف", "Item unit_scale")}: ${selectedItem.unitScale ?: "—"}",
                                                style = MaterialTheme.typography.bodySmall,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant
                                            )
                                        }

                                        MizanDropdownField(
                                            label = if (isStockItem) {
                                                pick("المستودع الفعّال (إلزامي للصنف المخزني) *", "Active Warehouse (required for stock item) *")
                                            } else {
                                                pick("المستودع (اختياري للبند الخدمي/اليدوي)", "Warehouse (optional for service/manual line)")
                                            },
                                            selectedLabel = warehouseOptions.firstOrNull { it.first == lineWarehouseId }?.second
                                                ?: if (isStockItem) {
                                                    pick("اختر مستودعاً فعّالاً", "Select active warehouse")
                                                } else {
                                                    pick("بدون مستودع", "No warehouse")
                                                },
                                            options = warehouseOptions,
                                            onSelect = { lineWarehouseId = it; lineError = null },
                                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_line_warehouse_picker")
                                        )

                                        if (stockWarehouseMissing) {
                                            Text(
                                                text = if (activeWarehouses.isEmpty()) {
                                                    pick(
                                                        "لا يوجد مستودع فعّال متاح. أنشئ مستودعاً فعّالاً قبل إضافة صنف مخزني.",
                                                        "No active warehouse is available. Create an active warehouse before adding a stock item."
                                                    )
                                                } else {
                                                    pick(
                                                        "اختر مستودعاً فعّالاً لهذا الصنف المخزني.",
                                                        "Select an active warehouse for this stock item."
                                                    )
                                                },
                                                style = MaterialTheme.typography.bodySmall,
                                                color = MaterialTheme.colorScheme.error,
                                                modifier = Modifier.testTag("o2c_cloud_stock_warehouse_required")
                                            )
                                        }

                                        OutlinedTextField(
                                            value = lineDescription,
                                            onValueChange = { lineDescription = it; lineError = null },
                                            label = { Text(pick("وصف السطر *", "Line Description *")) },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_line_desc_input")
                                        )

                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                                        ) {
                                            OutlinedTextField(
                                                value = lineQty,
                                                onValueChange = { lineQty = it; lineError = null },
                                                label = { Text(pick("الكمية *", "Quantity *")) },
                                                singleLine = true,
                                                modifier = Modifier.weight(1f).testTag("o2c_cloud_line_qty_input")
                                            )
                                            OutlinedTextField(
                                                value = lineUnitPrice,
                                                onValueChange = { lineUnitPrice = it; lineError = null },
                                                label = {
                                                    Text(
                                                        if (hasValidBaseCurrency) pick("سعر الوحدة ($baseCurrencyCode) *", "Unit Price ($baseCurrencyCode) *")
                                                        else pick("سعر الوحدة *", "Unit Price *")
                                                    )
                                                },
                                                singleLine = true,
                                                modifier = Modifier.weight(1f).testTag("o2c_cloud_line_price_input")
                                            )
                                        }

                                        OutlinedTextField(
                                            value = lineTaxPercent,
                                            onValueChange = { lineTaxPercent = it; lineError = null },
                                            label = { Text(pick("نسبة الضريبة % (إلزامي، أدخل 0 للمعفى) *", "Tax Rate % (required, enter 0 if exempt) *")) },
                                            placeholder = { Text(pick("مثال: 0 أو 15", "e.g. 0 or 15")) },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_line_tax_input")
                                        )

                                        lineError?.let { err ->
                                            Text(
                                                text = err,
                                                style = MaterialTheme.typography.bodySmall,
                                                color = MaterialTheme.colorScheme.error,
                                                modifier = Modifier.testTag("o2c_cloud_line_error")
                                            )
                                        }

                                        OutlinedButton(
                                            onClick = {
                                                if (!hasValidBaseCurrency || baseCurrencyScale == null) {
                                                    lineError = pick("العملة الأساسية ومقياسها مطلوبان أولاً.", "Base currency and scale are required first.")
                                                    return@OutlinedButton
                                                }
                                                val chosenItem = state.items.firstOrNull { it.id == lineItemId }
                                                val isChosenStock = chosenItem != null &&
                                                    !chosenItem.itemType.equals("service", ignoreCase = true)
                                                if (isChosenStock && (lineWarehouseId.isBlank() || lineWarehouseId !in activeWarehouseIds)) {
                                                    lineError = pick(
                                                        "المستودع الفعّال إلزامي للأصناف المخزنية.",
                                                        "An active warehouse is required for stock items."
                                                    )
                                                    return@OutlinedButton
                                                }
                                                val resolvedUnitScale = if (chosenItem != null) {
                                                    chosenItem.unitScale?.takeIf { it in 0..6 }
                                                } else {
                                                    lineManualUnitScale.trim().toIntOrNull()?.takeIf { it in 0..6 }
                                                }
                                                if (resolvedUnitScale == null) {
                                                    lineError = if (chosenItem != null) {
                                                        pick("مقياس الوحدة غير متوفر للصنف.", "Item unit_scale is missing.")
                                                    } else {
                                                        pick("أدخل مقياس الكمية صراحةً (0–6).", "Enter quantity unit_scale explicitly (0–6).")
                                                    }
                                                    return@OutlinedButton
                                                }
                                                val desc = lineDescription.trim()
                                                if (desc.isBlank()) {
                                                    lineError = pick("وصف السطر مطلوب.", "Line description is required.")
                                                    return@OutlinedButton
                                                }
                                                val qtyScaledLong = runCatching {
                                                    MoneyEngine.parseMajorToMinor(lineQty.trim(), resolvedUnitScale)
                                                }.getOrNull()
                                                if (qtyScaledLong == null || qtyScaledLong <= 0L) {
                                                    lineError = pick(
                                                        "الكمية يجب أن تكون موجبة وضمن دقة ($resolvedUnitScale منازل).",
                                                        "Quantity must be positive within $resolvedUnitScale decimal places."
                                                    )
                                                    return@OutlinedButton
                                                }
                                                val priceMinorLong = runCatching {
                                                    MoneyEngine.parseMajorToMinor(lineUnitPrice.trim(), baseCurrencyScale)
                                                }.getOrNull()
                                                if (priceMinorLong == null || priceMinorLong <= 0L) {
                                                    lineError = pick(
                                                        "سعر الوحدة يجب أن يكون موجباً وضمن دقة العملة ($baseCurrencyScale منازل).",
                                                        "Unit price must be positive within currency precision ($baseCurrencyScale decimals)."
                                                    )
                                                    return@OutlinedButton
                                                }
                                                if (lineTaxPercent.trim().isBlank()) {
                                                    lineError = pick(
                                                        "أدخل نسبة الضريبة صراحةً (أدخل 0 إن كان البند معفى — CON-13).",
                                                        "Enter tax rate % explicitly (enter 0 if exempt — CON-13)."
                                                    )
                                                    return@OutlinedButton
                                                }
                                                val taxBpsLong = runCatching {
                                                    MoneyEngine.parseMajorToMinor(lineTaxPercent.trim(), 2)
                                                }.getOrNull()
                                                if (taxBpsLong == null || taxBpsLong !in 0L..100_000L) {
                                                    lineError = pick(
                                                        "نسبة الضريبة غير صالحة (0 إلى 1000.00%).",
                                                        "Invalid tax rate % (0 to 1000.00%)."
                                                    )
                                                    return@OutlinedButton
                                                }
                                                val lineGross = computeExactLineGrossMinor(
                                                    qtyScaled = qtyScaledLong,
                                                    unitPriceMinor = priceMinorLong,
                                                    unitScale = resolvedUnitScale
                                                )
                                                val lineTax = MoneyEngine.computeTaxMinor(lineGross, taxBpsLong.toInt())
                                                draftLines += O2cDraftLineEntry(
                                                    localId = nextLineLocalId++,
                                                    itemId = chosenItem?.id,
                                                    warehouseId = lineWarehouseId.ifBlank { null },
                                                    itemLabel = chosenItem?.sku ?: pick("يدوي", "Manual"),
                                                    description = desc,
                                                    quantityScaled = qtyScaledLong.toString(),
                                                    unitScale = resolvedUnitScale,
                                                    unitPriceMinor = priceMinorLong.toString(),
                                                    taxRateBps = taxBpsLong.toInt(),
                                                    lineGrossMinor = lineGross,
                                                    lineTaxMinor = lineTax
                                                )
                                                lineDescription = ""
                                                lineQty = ""
                                                lineUnitPrice = ""
                                                lineTaxPercent = ""
                                                lineManualUnitScale = ""
                                                lineError = null
                                            },
                                            enabled = !isBusy && hasValidBaseCurrency && !selectedItemScaleMissing && !stockWarehouseMissing && lineTaxPercent.isNotBlank(),
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .testTag("o2c_cloud_add_line_btn")
                                        ) {
                                            Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                                            Spacer(Modifier.width(4.dp))
                                            Text(pick("إضافة السطر", "Add Line"))
                                        }

                                        if (draftLines.isNotEmpty()) {
                                            HorizontalDivider()
                                            Text(
                                                text = "${pick("الأسطر المضافة", "Draft Lines")} (${draftLines.size})",
                                                style = MaterialTheme.typography.labelLarge
                                            )
                                            var subTotalAcc = 0L
                                            var taxTotalAcc = 0L
                                            draftLines.forEach { entry ->
                                                subTotalAcc = MoneyEngine.safeAdd(subTotalAcc, entry.lineGrossMinor)
                                                taxTotalAcc = MoneyEngine.safeAdd(taxTotalAcc, entry.lineTaxMinor)
                                                Surface(
                                                    shape = RoundedCornerShape(10.dp),
                                                    color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f),
                                                    modifier = Modifier.fillMaxWidth()
                                                ) {
                                                    Row(
                                                        modifier = Modifier
                                                            .fillMaxWidth()
                                                            .padding(horizontal = 10.dp, vertical = 6.dp),
                                                        horizontalArrangement = Arrangement.SpaceBetween,
                                                        verticalAlignment = Alignment.CenterVertically
                                                    ) {
                                                        Column(modifier = Modifier.weight(1f)) {
                                                            Text("${entry.itemLabel}: ${entry.description}", style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.SemiBold)
                                                            val grossStr = formatMinorSafe(entry.lineGrossMinor.toString(), baseCurrencyScale, baseCurrencyCode)
                                                            val taxStr = formatMinorSafe(entry.lineTaxMinor.toString(), baseCurrencyScale, baseCurrencyCode)
                                                            Text(
                                                                text = "qty=${entry.quantityScaled} (10^-${entry.unitScale}) • tax=${MoneyEngine.formatBps(entry.taxRateBps)} • $grossStr + $taxStr",
                                                                style = MizanMonoNumericStyle.copy(fontSize = 11.sp),
                                                                color = MaterialTheme.colorScheme.onSurfaceVariant
                                                            )
                                                        }
                                                        IconButton(
                                                            onClick = { draftLines.removeAll { it.localId == entry.localId } },
                                                            enabled = !isBusy
                                                        ) {
                                                            Icon(
                                                                imageVector = Icons.Default.DeleteOutline,
                                                                contentDescription = pick("حذف السطر", "Remove line"),
                                                                tint = MaterialTheme.colorScheme.error
                                                            )
                                                        }
                                                    }
                                                }
                                            }
                                            val grandTotalAcc = MoneyEngine.safeAdd(subTotalAcc, taxTotalAcc)
                                            Text(
                                                text = "${pick("الإجمالي التقديري قبل التحقق الخادمي", "Estimated Total")}: ${formatMinorSafe(grandTotalAcc.toString(), baseCurrencyScale, baseCurrencyCode)}",
                                                style = MizanMonoNumericStyle.copy(fontSize = 12.sp, fontWeight = FontWeight.Bold),
                                                color = MaterialTheme.colorScheme.primary
                                            )
                                        }

                                        invFormError?.let { msg ->
                                            Text(
                                                text = msg,
                                                style = MaterialTheme.typography.bodySmall,
                                                color = MaterialTheme.colorScheme.error,
                                                modifier = Modifier.testTag("o2c_cloud_inv_form_error")
                                            )
                                        }

                                        Button(
                                            onClick = {
                                                if (!hasValidBaseCurrency || baseCurrencyCode.isBlank()) {
                                                    invFormError = pick("العملة الأساسية غير متوفرة من الخادم.", "Base currency is missing from server.")
                                                    return@Button
                                                }
                                                if (selectedCustomerId.isBlank()) {
                                                    invFormError = pick("اختر عميلاً.", "Select a customer.")
                                                    return@Button
                                                }
                                                if (selectedPeriodId.isBlank() || state.openFiscalPeriods.none { it.id == selectedPeriodId }) {
                                                    invFormError = pick("اختر فترة مالية مفتوحة.", "Select an open fiscal period.")
                                                    return@Button
                                                }
                                                val issue = parseIsoDateOrNull(invIssueDate.trim())
                                                val due = parseIsoDateOrNull(invDueDate.trim())
                                                if (issue == null || due == null) {
                                                    invFormError = pick("صيغة التاريخ يجب أن تكون YYYY-MM-DD.", "Dates must match YYYY-MM-DD.")
                                                    return@Button
                                                }
                                                if (due.isBefore(issue)) {
                                                    invFormError = pick("تاريخ الاستحقاق لا يمكن أن يسبق تاريخ الإصدار.", "Due date cannot precede issue date.")
                                                    return@Button
                                                }
                                                if (draftLines.isEmpty()) {
                                                    invFormError = pick("أضف سطراً واحداً على الأقل للفاتورة.", "Add at least one invoice line.")
                                                    return@Button
                                                }
                                                if (hasInvalidStockLine) {
                                                    invFormError = pick(
                                                        "يوجد سطر لصنف مخزني بدون مستودع فعّال. احذفه أو أعد إضافته مع مستودع فعّال.",
                                                        "A stock item line is missing an active warehouse. Remove and re-add it with an active warehouse."
                                                    )
                                                    return@Button
                                                }
                                                invFormError = null
                                                val linesPayload = draftLines.map { it.toPayload() }
                                                scope.launch {
                                                    val res = o2cCloudViewModel.createSalesInvoiceDraftOnline(
                                                        company = activeCompany,
                                                        accountingEntityId = effectiveEntityId,
                                                        payload = RestCreateSalesInvoicePayload(
                                                            party_id = selectedCustomerId,
                                                            fiscal_period_id = selectedPeriodId,
                                                            issue_date = invIssueDate.trim(),
                                                            due_date = invDueDate.trim(),
                                                            currency_code = baseCurrencyCode,
                                                            exchange_rate = "1.000000",
                                                            notes = invNotes.trim().ifBlank { null },
                                                            lines = linesPayload
                                                        ),
                                                        launchMode = launchMode,
                                                        activeCloudEntity = activeCloudEntity
                                                    )
                                                    if (res.isSuccess) {
                                                        draftLines.clear()
                                                        invNotes = ""
                                                        showInvoiceForm = false
                                                    }
                                                }
                                            },
                                            enabled = !isBusy &&
                                                hasValidBaseCurrency &&
                                                state.openFiscalPeriods.isNotEmpty() &&
                                                selectedCustomerId.isNotBlank() &&
                                                selectedPeriodId.isNotBlank() &&
                                                draftLines.isNotEmpty() &&
                                                !hasInvalidStockLine,
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .testTag("o2c_cloud_create_invoice_btn")
                                        ) {
                                            Text(pick("حفظ مسودة الفاتورة سحابياً", "Save Cloud Invoice Draft"))
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                if (state.salesInvoices.isEmpty()) {
                    item {
                        MizanEmptyState(
                            icon = Icons.AutoMirrored.Filled.ReceiptLong,
                            title = pick("لا توجد فواتير مبيعات سحابية", "No cloud sales invoices yet"),
                            subtitle = pick(
                                "أنشئ مسودة فاتورة مبيعات ثم رحّلها صراحةً إلى PostgreSQL.",
                                "Create a draft sales invoice, then explicitly post it to PostgreSQL."
                            ),
                            modifier = Modifier.testTag("o2c_cloud_invoices_empty")
                        )
                    }
                } else {
                    items(state.salesInvoices, key = { it.id }) { inv ->
                        val normalizedStatus = inv.status.trim().lowercase()
                        val isDraft = normalizedStatus == "draft"
                        val isPosted = normalizedStatus == "posted"
                        val isReversed = normalizedStatus == "reversed"
                        val (statusLabel, statusBg, statusFg) = when (normalizedStatus) {
                            "draft" -> Triple(
                                pick("مسودة", "DRAFT"),
                                MaterialTheme.colorScheme.surfaceVariant,
                                MaterialTheme.colorScheme.onSurfaceVariant
                            )
                            "posted" -> Triple(
                                pick("مرحّلة", "POSTED"),
                                semantic.positiveContainer,
                                semantic.positive
                            )
                            "reversed" -> Triple(
                                pick("معكوسة", "REVERSED"),
                                MaterialTheme.colorScheme.errorContainer,
                                MaterialTheme.colorScheme.error
                            )
                            else -> Triple(
                                inv.status.trim().uppercase().ifBlank { pick("غير معروفة", "UNKNOWN") },
                                semantic.warningContainer,
                                semantic.warning
                            )
                        }
                        val invScale = resolveCurrencyScale(state.entityContext?.currencies, inv.currencyCode)
                            ?: if (inv.currencyCode.equals(baseCurrencyCode, ignoreCase = true)) baseCurrencyScale else null
                        Card(
                            shape = RoundedCornerShape(14.dp),
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("o2c_cloud_invoice_card_${inv.id}")
                        ) {
                            Column(
                                modifier = Modifier.padding(12.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(
                                        text = inv.documentNumber,
                                        style = MizanMonoNumericStyle.copy(fontSize = 14.sp, fontWeight = FontWeight.Bold),
                                        color = MaterialTheme.colorScheme.primary
                                    )
                                    MizanStatusBadge(
                                        label = statusLabel,
                                        containerColor = statusBg,
                                        contentColor = statusFg,
                                        modifier = Modifier.testTag("o2c_cloud_invoice_status_${inv.id}")
                                    )
                                }
                                Text(
                                    text = inv.customerName ?: inv.partyId.take(8),
                                    style = MaterialTheme.typography.titleSmall,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    text = "${inv.issueDate} → ${inv.dueDate} • ${pick("الأسطر", "Lines")}: ${inv.lineCount}",
                                    style = MizanMonoNumericStyle.copy(fontSize = 11.sp),
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text(
                                        text = "${pick("الضريبة", "Tax")}: ${formatMinorSafe(inv.taxTotalMinor, invScale, inv.currencyCode)}",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                    Text(
                                        text = formatMinorSafe(inv.grandTotalMinor, invScale, inv.currencyCode),
                                        style = MizanMonoNumericStyle.copy(fontSize = 14.sp, fontWeight = FontWeight.Bold),
                                        color = MaterialTheme.colorScheme.onSurface
                                    )
                                }
                                when {
                                    isPosted -> {
                                        Text(
                                            text = "${pick("المتبقي للتحصيل", "Outstanding")}: ${formatMinorSafe(inv.outstandingMinor, invScale, inv.currencyCode)}",
                                            style = MizanMonoNumericStyle.copy(fontSize = 11.sp),
                                            color = semantic.info
                                        )
                                    }
                                    isReversed -> {
                                        Text(
                                            text = pick("تم عكس هذه الفاتورة — للقراءة فقط.", "This invoice has been reversed — read-only."),
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.error,
                                            modifier = Modifier.testTag("o2c_cloud_invoice_reversed_note_${inv.id}")
                                        )
                                    }
                                    isDraft && canPostInvoice -> {
                                        Button(
                                            onClick = {
                                                scope.launch {
                                                    o2cCloudViewModel.postSalesInvoiceOnline(
                                                        company = activeCompany,
                                                        accountingEntityId = effectiveEntityId,
                                                        invoiceId = inv.id,
                                                        isExplicitOnlineAction = true,
                                                        launchMode = launchMode,
                                                        activeCloudEntity = activeCloudEntity
                                                    )
                                                }
                                            },
                                            enabled = !isBusy,
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .testTag("o2c_cloud_post_invoice_${inv.id}")
                                        ) {
                                            Text(pick("ترحيل الفاتورة صراحةً (Post)", "Post Invoice"))
                                        }
                                    }
                                    !isDraft -> {
                                        Text(
                                            text = pick("حالة الفاتورة للقراءة فقط.", "Read-only invoice status."),
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // =========================================================================
            // TAB 3: SALES RETURNS (M12 — DRAFT + EXPLICIT POST)
            // =========================================================================
            3 -> {
                val postedInvoices = state.salesInvoices.filter { it.status.equals("posted", ignoreCase = true) }
                val selectedInvoice = postedInvoices.firstOrNull { it.id == retInvoiceId }
                val availableLines = selectedInvoice?.let { inv ->
                    state.invoiceLinesById[inv.id] ?: inv.lines
                }.orEmpty()
                val selectedLine = availableLines.firstOrNull { it.id == retLineId }
                val activeWarehouses = state.warehouses.filter { it.status.equals("active", ignoreCase = true) }
                val activeWarehouseIds = activeWarehouses.map { it.id }.toSet()
                val lineRequiresWarehouse = selectedLine?.itemId != null

                LazyColumn(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxWidth()
                        .testTag("o2c_cloud_returns_list"),
                    contentPadding = PaddingValues(bottom = 24.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    if (!canCreateReturn) {
                        item {
                            Card(
                                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("o2c_cloud_return_permission_notice")
                            ) {
                                Text(
                                    text = pick(
                                        "ليس لديك صلاحية إنشاء مرتجعات المبيعات (sales_return.create). العرض للقراءة فقط.",
                                        "You do not have permission to create sales returns (sales_return.create). View is read-only."
                                    ),
                                    style = MaterialTheme.typography.bodySmall,
                                    modifier = Modifier.padding(12.dp)
                                )
                            }
                        }
                    } else {
                        item {
                            FilledTonalButton(
                                onClick = {
                                    retFormError = null
                                    showReturnForm = !showReturnForm
                                },
                                enabled = !isBusy,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("o2c_cloud_toggle_new_return")
                            ) {
                                Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text(
                                    if (showReturnForm) pick("إخفاء نموذج المرتجع", "Hide Return Form")
                                    else pick("إنشاء مسودة مرتجع مبيعات", "New Sales Return Draft")
                                )
                            }
                        }
                        if (showReturnForm) {
                            item {
                                Card(
                                    shape = RoundedCornerShape(14.dp),
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .testTag("o2c_cloud_return_form")
                                ) {
                                    Column(
                                        modifier = Modifier.padding(12.dp),
                                        verticalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        if (postedInvoices.isEmpty()) {
                                            Text(
                                                text = pick(
                                                    "لا توجد فواتير مبيعات مرحّلة مؤهلة لإنشاء مرتجع.",
                                                    "No posted sales invoices are eligible for a return."
                                                ),
                                                style = MaterialTheme.typography.bodySmall,
                                                color = semantic.warning,
                                                modifier = Modifier.testTag("o2c_cloud_ret_no_invoices")
                                            )
                                        }
                                        val invoiceOptions = postedInvoices.map { inv ->
                                            val scale = resolveCurrencyScale(state.entityContext?.currencies, inv.currencyCode)
                                                ?: if (inv.currencyCode.equals(baseCurrencyCode, ignoreCase = true)) baseCurrencyScale else null
                                            inv.id to "${inv.documentNumber} — ${inv.customerName ?: inv.partyId.take(8)} (${formatMinorSafeBigInt(inv.grandTotalMinor, scale, inv.currencyCode)})"
                                        }
                                        MizanDropdownField(
                                            label = pick("فاتورة المبيعات المرحّلة *", "Posted Sales Invoice *"),
                                            selectedLabel = invoiceOptions.firstOrNull { it.first == retInvoiceId }?.second
                                                ?: pick("اختر فاتورة مرحّلة", "Select posted invoice"),
                                            options = invoiceOptions,
                                            onSelect = { chosenId ->
                                                retInvoiceId = chosenId
                                                retLineId = ""
                                                retWarehouseId = ""
                                                retQtyInput = ""
                                                retFormError = null
                                            },
                                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_ret_invoice_picker")
                                        )

                                        if (state.isLoadingInvoiceDetail) {
                                            Text(
                                                text = pick("جارٍ تحميل أسطر الفاتورة من الخادم...", "Loading invoice lines from server..."),
                                                style = MaterialTheme.typography.bodySmall,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant
                                            )
                                        }
                                        state.invoiceDetailError?.let { detailErr ->
                                            Text(
                                                text = detailErr,
                                                style = MaterialTheme.typography.bodySmall,
                                                color = MaterialTheme.colorScheme.error,
                                                modifier = Modifier.testTag("o2c_cloud_ret_invoice_detail_error")
                                            )
                                        }

                                        val lineOptions = availableLines.map { line ->
                                            val scaleLabel = line.unitScale?.let { "scale=$it" } ?: pick("مقياس مفقود", "scale missing")
                                            val remQty = computeRemainingReturnQtyScaled(line.quantityScaled, line.returnedQuantityScaled)
                                            line.id to "${line.description.ifBlank { line.id.take(8) }} (rem=$remQty, $scaleLabel)"
                                        }
                                        MizanDropdownField(
                                            label = pick("سطر الفاتورة *", "Invoice Line *"),
                                            selectedLabel = lineOptions.firstOrNull { it.first == retLineId }?.second
                                                ?: pick("اختر سطراً فعلياً", "Select invoice line"),
                                            options = lineOptions,
                                            onSelect = { chosenLineId ->
                                                retLineId = chosenLineId
                                                retFormError = null
                                                val lineObj = availableLines.firstOrNull { it.id == chosenLineId }
                                                if (lineObj?.warehouseId != null && lineObj.warehouseId in activeWarehouseIds) {
                                                    retWarehouseId = lineObj.warehouseId
                                                } else {
                                                    retWarehouseId = ""
                                                }
                                            },
                                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_ret_line_picker")
                                        )
                                    }
                                }
                            }

                            item {
                                Card(
                                    shape = RoundedCornerShape(14.dp),
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Column(
                                        modifier = Modifier.padding(12.dp),
                                        verticalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        val periodOptions = state.openFiscalPeriods.map { p ->
                                            p.id to "${p.periodCode} (${p.startDate} → ${p.endDate})"
                                        }
                                        MizanDropdownField(
                                            label = pick("الفترة المالية المفتوحة *", "Open Fiscal Period *"),
                                            selectedLabel = periodOptions.firstOrNull { it.first == retPeriodId }?.second
                                                ?: pick("اختر فترة مفتوحة", "Select open period"),
                                            options = periodOptions,
                                            onSelect = { pid ->
                                                retPeriodId = pid
                                                retFormError = null
                                                state.openFiscalPeriods.firstOrNull { it.id == pid }?.let { p ->
                                                    retDate = clampTodayToPeriod(p.startDate, p.endDate)
                                                }
                                            },
                                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_ret_period_picker")
                                        )

                                        val warehouseOptions = if (lineRequiresWarehouse) {
                                            activeWarehouses.map { w -> w.id to "${w.code} — ${w.name}" }
                                        } else {
                                            listOf("" to pick("بدون مستودع", "No warehouse")) +
                                                activeWarehouses.map { w -> w.id to "${w.code} — ${w.name}" }
                                        }
                                        MizanDropdownField(
                                            label = if (lineRequiresWarehouse) {
                                                pick("المستودع الفعّال (إلزامي للبند المخزني) *", "Active Warehouse (required) *")
                                            } else {
                                                pick("المستودع (اختياري)", "Warehouse (optional)")
                                            },
                                            selectedLabel = warehouseOptions.firstOrNull { it.first == retWarehouseId }?.second
                                                ?: if (lineRequiresWarehouse) pick("اختر مستودعاً فعّالاً", "Select active warehouse")
                                                else pick("بدون مستودع", "No warehouse"),
                                            options = warehouseOptions,
                                            onSelect = { retWarehouseId = it; retFormError = null },
                                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_ret_warehouse_picker")
                                        )

                                        OutlinedTextField(
                                            value = retQtyInput,
                                            onValueChange = { retQtyInput = it; retFormError = null },
                                            label = {
                                                Text(
                                                    selectedLine?.unitScale?.let { sc ->
                                                        pick("الكمية المرتجعة (بدقة $sc منازل) *", "Return Quantity (scale $sc) *")
                                                    } ?: pick("الكمية المرتجعة (عدد صحيح مقيس) *", "Return Quantity (scaled integer) *")
                                                )
                                            },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_ret_qty_input")
                                        )
                                    }
                                }
                            }

                            item {
                                Card(
                                    shape = RoundedCornerShape(14.dp),
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Column(
                                        modifier = Modifier.padding(12.dp),
                                        verticalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        OutlinedTextField(
                                            value = retDate,
                                            onValueChange = { retDate = it; retFormError = null },
                                            label = { Text(pick("تاريخ المرتجع (YYYY-MM-DD) *", "Return Date (YYYY-MM-DD) *")) },
                                            placeholder = { Text("YYYY-MM-DD") },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_ret_date_input")
                                        )
                                        OutlinedTextField(
                                            value = retReason,
                                            onValueChange = { retReason = it; retFormError = null },
                                            label = { Text(pick("سبب المرتجع *", "Return Reason *")) },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_ret_reason_input")
                                        )
                                    }
                                }
                            }

                            item {
                                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    retFormError?.let { msg ->
                                        Text(
                                            text = msg,
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.error,
                                            modifier = Modifier.testTag("o2c_cloud_ret_form_error")
                                        )
                                    }
                                    Button(
                                        onClick = {
                                            if (selectedInvoice == null) {
                                                retFormError = pick("اختر فاتورة مبيعات مرحّلة.", "Select a posted sales invoice.")
                                                return@Button
                                            }
                                            if (selectedLine == null) {
                                                retFormError = pick("اختر سطر فاتورة صالحاً.", "Select a valid invoice line.")
                                                return@Button
                                            }
                                            if (retPeriodId.isBlank() || state.openFiscalPeriods.none { it.id == retPeriodId }) {
                                                retFormError = pick("اختر فترة مالية مفتوحة.", "Select an open fiscal period.")
                                                return@Button
                                            }
                                            if (parseIsoDateOrNull(retDate.trim()) == null) {
                                                retFormError = pick("صيغة التاريخ يجب أن تكون YYYY-MM-DD.", "Date must match YYYY-MM-DD.")
                                                return@Button
                                            }
                                            if (lineRequiresWarehouse && (retWarehouseId.isBlank() || retWarehouseId !in activeWarehouseIds)) {
                                                retFormError = pick("المستودع الفعّال إلزامي لإرجاع صنف مخزني.", "An active warehouse is required for stocked item returns.")
                                                return@Button
                                            }
                                            val cleanReason = retReason.trim()
                                            if (cleanReason.isBlank()) {
                                                retFormError = pick("سبب المرتجع مطلوب.", "Return reason is required.")
                                                return@Button
                                            }
                                            val scaledQty = parseScaledQuantityBigInt(retQtyInput.trim(), selectedLine.unitScale)
                                            if (scaledQty == null || scaledQty <= BigInteger.ZERO) {
                                                retFormError = pick(
                                                    "الكمية المرتجعة غير صالحة أو تتجاوز مقياس الوحدة.",
                                                    "Return quantity is invalid or exceeds line unit scale."
                                                )
                                                return@Button
                                            }
                                            val remainingQty = computeRemainingReturnQtyScaled(
                                                selectedLine.quantityScaled,
                                                selectedLine.returnedQuantityScaled
                                            )
                                            if (remainingQty <= BigInteger.ZERO) {
                                                retFormError = pick(
                                                    "لا توجد كمية متبقية قابلة للإرجاع في سطر الفاتورة.",
                                                    "No remaining returnable quantity on this invoice line."
                                                )
                                                return@Button
                                            }
                                            if (scaledQty > remainingQty) {
                                                retFormError = pick(
                                                    "الكمية المرتجعة تتجاوز المتبقي من سطر الفاتورة ($remainingQty).",
                                                    "Return quantity exceeds remaining line quantity ($remainingQty)."
                                                )
                                                return@Button
                                            }
                                            retFormError = null
                                            scope.launch {
                                                val res = o2cCloudViewModel.createSalesReturnDraftOnline(
                                                    company = activeCompany,
                                                    accountingEntityId = effectiveEntityId,
                                                    payload = RestCreateSalesReturnPayload(
                                                        sales_invoice_id = selectedInvoice.id,
                                                        fiscal_period_id = retPeriodId,
                                                        return_date = retDate.trim(),
                                                        reason = cleanReason,
                                                        lines = listOf(
                                                            RestSalesReturnLineInput(
                                                                sales_invoice_line_id = selectedLine.id,
                                                                quantity_scaled = scaledQty.toString(),
                                                                warehouse_id = retWarehouseId.ifBlank { null }
                                                            )
                                                        )
                                                    ),
                                                    launchMode = launchMode,
                                                    activeCloudEntity = activeCloudEntity
                                                )
                                                if (res.isSuccess) {
                                                    retQtyInput = ""
                                                    retReason = ""
                                                    retLineId = ""
                                                    showReturnForm = false
                                                }
                                            }
                                        },
                                        enabled = !isBusy &&
                                            selectedInvoice != null &&
                                            selectedLine != null &&
                                            retPeriodId.isNotBlank() &&
                                            retReason.isNotBlank() &&
                                            retQtyInput.isNotBlank(),
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .testTag("o2c_cloud_create_return_btn")
                                    ) {
                                        Text(pick("حفظ مسودة المرتجع سحابياً", "Save Return Draft"))
                                    }
                                }
                            }
                        }
                    }

                    if (state.salesReturns.isEmpty()) {
                        item {
                            MizanEmptyState(
                                icon = Icons.Default.AssignmentReturn,
                                title = pick("لا توجد مرتجعات مبيعات سحابية", "No cloud sales returns yet"),
                                subtitle = pick(
                                    "أنشئ مسودة مرتجع من فاتورة مرحّلة ثم راجعها ورحّلها صراحةً.",
                                    "Create a sales return draft from a posted invoice, review it, then explicitly post it."
                                ),
                                modifier = Modifier.testTag("o2c_cloud_returns_empty")
                            )
                        }
                    } else {
                        state.salesReturns.forEach { ret ->
                            val normalized = ret.status.trim().lowercase()
                            val isDraft = normalized == "draft"
                            item(key = "ret_${ret.id}") {
                                val (label, bg, fg) = when (normalized) {
                                    "draft" -> Triple(pick("مسودة", "DRAFT"), MaterialTheme.colorScheme.surfaceVariant, MaterialTheme.colorScheme.onSurfaceVariant)
                                    "posted" -> Triple(pick("مرحّل", "POSTED"), semantic.positiveContainer, semantic.positive)
                                    "reversed" -> Triple(pick("معكوس", "REVERSED"), MaterialTheme.colorScheme.errorContainer, MaterialTheme.colorScheme.error)
                                    else -> Triple(ret.status.trim().uppercase().ifBlank { pick("غير معروفة", "UNKNOWN") }, semantic.warningContainer, semantic.warning)
                                }
                                val retScale = resolveCurrencyScale(state.entityContext?.currencies, ret.currencyCode)
                                    ?: if (ret.currencyCode.equals(baseCurrencyCode, ignoreCase = true)) baseCurrencyScale else null
                                Card(
                                    shape = RoundedCornerShape(14.dp),
                                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .testTag("o2c_cloud_return_card_${ret.id}")
                                ) {
                                    Column(
                                        modifier = Modifier.padding(12.dp),
                                        verticalArrangement = Arrangement.spacedBy(6.dp)
                                    ) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Text(
                                                text = ret.documentNumber,
                                                style = MizanMonoNumericStyle.copy(fontSize = 14.sp, fontWeight = FontWeight.Bold),
                                                color = MaterialTheme.colorScheme.primary
                                            )
                                            MizanStatusBadge(
                                                label = label,
                                                containerColor = bg,
                                                contentColor = fg,
                                                modifier = Modifier.testTag("o2c_cloud_return_status_${ret.id}")
                                            )
                                        }
                                        Text(
                                            text = "${pick("الفاتورة المصدر", "Source Invoice")}: ${ret.invoiceDocumentNumber ?: ret.salesInvoiceId.take(8)} • ${ret.returnDate}",
                                            style = MizanMonoNumericStyle.copy(fontSize = 11.sp),
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                        if (ret.reason.isNotBlank()) {
                                            Text(
                                                text = "${pick("السبب", "Reason")}: ${ret.reason}",
                                                style = MaterialTheme.typography.bodySmall
                                            )
                                        }
                                        if (ret.grandTotalMinor != null) {
                                            Text(
                                                text = "${pick("الإجمالي", "Total")}: ${formatMinorSafeBigInt(ret.grandTotalMinor, retScale, ret.currencyCode)}",
                                                style = MizanMonoNumericStyle.copy(fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                            )
                                        }
                                    }
                                }
                            }
                            if (isDraft) {
                                item(key = "ret_action_${ret.id}") {
                                    if (canPostReturn) {
                                        Button(
                                            onClick = { confirmPostReturnTarget = ret },
                                            enabled = !isBusy,
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .testTag("o2c_cloud_review_post_return_${ret.id}")
                                        ) {
                                            Text(pick("مراجعة وترحيل المرتجع", "Review & Post Return"))
                                        }
                                    } else {
                                        Text(
                                            text = pick(
                                                "يلزم صلاحية sales_return.post لترحيل هذا المرتجع.",
                                                "Permission sales_return.post is required to post this return."
                                            ),
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.error,
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .padding(horizontal = 4.dp)
                                                .testTag("o2c_cloud_return_post_forbidden_${ret.id}")
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // =========================================================================
            // TAB 4: CASH RECEIPTS (M28 — DRAFT + EXPLICIT POST)
            // =========================================================================
            4 -> {
                val activeCashAccounts = state.cashAccounts.filter {
                    it.status.equals("active", ignoreCase = true) &&
                        hasValidBaseCurrency &&
                        it.currencyCode.equals(baseCurrencyCode, ignoreCase = true)
                }
                val activeBankAccounts = state.bankAccounts.filter {
                    it.status.equals("active", ignoreCase = true) &&
                        hasValidBaseCurrency &&
                        it.currencyCode.equals(baseCurrencyCode, ignoreCase = true)
                }
                val matchingAccounts = if (rcptAccountType == "bank") activeBankAccounts else activeCashAccounts

                LazyColumn(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxWidth()
                        .testTag("o2c_cloud_receipts_list"),
                    contentPadding = PaddingValues(bottom = 24.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    state.treasuryAccountsError?.let { tErr ->
                        item {
                            Card(
                                colors = CardDefaults.cardColors(containerColor = semantic.warningContainer),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("o2c_cloud_treasury_error_banner")
                            ) {
                                Text(
                                    text = "${pick("تعذّر تحميل حسابات النقدية/البنوك من الخادم (لا يتم تخمين المعرّفات)", "Could not load treasury accounts from server (no IDs guessed)")}: $tErr",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = semantic.warning,
                                    modifier = Modifier.padding(12.dp)
                                )
                            }
                        }
                    }

                    if (!hasValidBaseCurrency) {
                        item {
                            Card(
                                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("o2c_cloud_rcpt_missing_currency_warning")
                            ) {
                                Text(
                                    text = pick(
                                        "العملة الأساسية ومقياسها غير متوفرين من /context. تم تعطيل إنشاء سندات القبض (CON-13).",
                                        "Base currency or scale is missing from /context. Cash receipt creation is disabled (CON-13)."
                                    ),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onErrorContainer,
                                    modifier = Modifier.padding(12.dp)
                                )
                            }
                        }
                    }

                    if (!canCreateReceipt) {
                        item {
                            Card(
                                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("o2c_cloud_receipt_permission_notice")
                            ) {
                                Text(
                                    text = pick(
                                        "ليس لديك صلاحية إنشاء سندات القبض (cash_receipt.create). العرض للقراءة فقط.",
                                        "You do not have permission to create cash receipts (cash_receipt.create). View is read-only."
                                    ),
                                    style = MaterialTheme.typography.bodySmall,
                                    modifier = Modifier.padding(12.dp)
                                )
                            }
                        }
                    } else {
                        item {
                            FilledTonalButton(
                                onClick = {
                                    rcptFormError = null
                                    showReceiptForm = !showReceiptForm
                                },
                                enabled = !isBusy,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("o2c_cloud_toggle_new_receipt")
                            ) {
                                Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text(
                                    if (showReceiptForm) pick("إخفاء نموذج سند القبض", "Hide Receipt Form")
                                    else pick("إنشاء مسودة سند قبض", "New Cash Receipt Draft")
                                )
                            }
                        }
                        if (showReceiptForm) {
                            item {
                                Card(
                                    shape = RoundedCornerShape(14.dp),
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .testTag("o2c_cloud_receipt_form")
                                ) {
                                    Column(
                                        modifier = Modifier.padding(12.dp),
                                        verticalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        Text(
                                            text = "${pick("عملة السند المعتمدة", "Receipt Currency")}: ${if (hasValidBaseCurrency) "$baseCurrencyCode (scale $baseCurrencyScale)" else "—"}",
                                            style = MaterialTheme.typography.labelLarge,
                                            color = MaterialTheme.colorScheme.primary
                                        )
                                        val customerOptions = state.customers.filter { it.isActive }.map { c ->
                                            c.id to "${c.code?.let { "$it — " } ?: ""}${c.displayName}"
                                        }
                                        MizanDropdownField(
                                            label = pick("العميل *", "Customer *"),
                                            selectedLabel = customerOptions.firstOrNull { it.first == rcptCustomerId }?.second
                                                ?: pick("اختر عميلاً", "Select customer"),
                                            options = customerOptions,
                                            onSelect = { rcptCustomerId = it; rcptFormError = null },
                                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_rcpt_customer_picker")
                                        )

                                        val periodOptions = state.openFiscalPeriods.map { p ->
                                            p.id to "${p.periodCode} (${p.startDate} → ${p.endDate})"
                                        }
                                        MizanDropdownField(
                                            label = pick("الفترة المالية المفتوحة *", "Open Fiscal Period *"),
                                            selectedLabel = periodOptions.firstOrNull { it.first == rcptPeriodId }?.second
                                                ?: pick("اختر فترة مفتوحة", "Select open period"),
                                            options = periodOptions,
                                            onSelect = { pid ->
                                                rcptPeriodId = pid
                                                rcptFormError = null
                                                state.openFiscalPeriods.firstOrNull { it.id == pid }?.let { p ->
                                                    rcptDate = clampTodayToPeriod(p.startDate, p.endDate)
                                                }
                                            },
                                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_rcpt_period_picker")
                                        )
                                    }
                                }
                            }

                            item {
                                Card(
                                    shape = RoundedCornerShape(14.dp),
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Column(
                                        modifier = Modifier.padding(12.dp),
                                        verticalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                                        ) {
                                            OutlinedButton(
                                                onClick = {
                                                    rcptAccountType = "cash"
                                                    rcptAccountId = ""
                                                    rcptFormError = null
                                                },
                                                border = BorderStroke(
                                                    width = if (rcptAccountType == "cash") 2.dp else 1.dp,
                                                    color = if (rcptAccountType == "cash") MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline
                                                ),
                                                modifier = Modifier.weight(1f).testTag("o2c_cloud_rcpt_type_cash")
                                            ) {
                                                Text(pick("صندوق نقدي", "Cash Account"), maxLines = 1)
                                            }
                                            OutlinedButton(
                                                onClick = {
                                                    rcptAccountType = "bank"
                                                    rcptAccountId = ""
                                                    rcptFormError = null
                                                },
                                                border = BorderStroke(
                                                    width = if (rcptAccountType == "bank") 2.dp else 1.dp,
                                                    color = if (rcptAccountType == "bank") MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline
                                                ),
                                                modifier = Modifier.weight(1f).testTag("o2c_cloud_rcpt_type_bank")
                                            ) {
                                                Text(pick("حساب بنكي", "Bank Account"), maxLines = 1)
                                            }
                                        }

                                        val accountOptions = matchingAccounts.map { acc ->
                                            acc.id to "${acc.code} — ${acc.name} (${acc.currencyCode})"
                                        }
                                        MizanDropdownField(
                                            label = if (rcptAccountType == "bank") {
                                                pick("الحساب البنكي *", "Bank Account *")
                                            } else {
                                                pick("الصندوق النقدي *", "Cash Account *")
                                            },
                                            selectedLabel = accountOptions.firstOrNull { it.first == rcptAccountId }?.second
                                                ?: pick("اختر حساباً فعّالاً بنفس العملة", "Select active matching-currency account"),
                                            options = accountOptions,
                                            onSelect = { rcptAccountId = it; rcptFormError = null },
                                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_rcpt_account_picker")
                                        )
                                        if (matchingAccounts.isEmpty()) {
                                            Text(
                                                text = pick(
                                                    "لا يوجد حساب فعّال مطابق للعملة الأساسية متاح حالياً.",
                                                    "No active treasury account matching the base currency is available."
                                                ),
                                                style = MaterialTheme.typography.bodySmall,
                                                color = semantic.warning,
                                                modifier = Modifier.testTag("o2c_cloud_rcpt_no_accounts")
                                            )
                                        }
                                    }
                                }
                            }

                            item {
                                Card(
                                    shape = RoundedCornerShape(14.dp),
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Column(
                                        modifier = Modifier.padding(12.dp),
                                        verticalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        OutlinedTextField(
                                            value = rcptAmountMinor,
                                            onValueChange = { rcptAmountMinor = it; rcptFormError = null },
                                            label = { Text(pick("المبلغ بأصغر وحدة نقدية (عدد صحيح) *", "Amount in Minor Units (integer) *")) },
                                            placeholder = { Text(pick("مثال: 23000", "e.g. 23000")) },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_rcpt_amount_minor_input")
                                        )
                                        val parsedRcptPreview = parseStrictNonNegativeMinor(rcptAmountMinor.trim())
                                        if (parsedRcptPreview != null && parsedRcptPreview > BigInteger.ZERO && hasValidBaseCurrency) {
                                            Text(
                                                text = "${pick("القيمة المعروضة", "Preview")}: ${formatMinorSafeBigInt(parsedRcptPreview.toString(), baseCurrencyScale, baseCurrencyCode)}",
                                                style = MizanMonoNumericStyle.copy(fontSize = 11.sp),
                                                color = MaterialTheme.colorScheme.primary
                                            )
                                        }

                                        OutlinedTextField(
                                            value = rcptDate,
                                            onValueChange = { rcptDate = it; rcptFormError = null },
                                            label = { Text(pick("تاريخ السند (YYYY-MM-DD) *", "Receipt Date (YYYY-MM-DD) *")) },
                                            placeholder = { Text("YYYY-MM-DD") },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_rcpt_date_input")
                                        )
                                    }
                                }
                            }

                            item {
                                Card(
                                    shape = RoundedCornerShape(14.dp),
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Column(
                                        modifier = Modifier.padding(12.dp),
                                        verticalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        OutlinedTextField(
                                            value = rcptReference,
                                            onValueChange = { rcptReference = it },
                                            label = { Text(pick("المرجع (اختياري)", "Reference (optional)")) },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_rcpt_reference_input")
                                        )
                                        OutlinedTextField(
                                            value = rcptNotes,
                                            onValueChange = { rcptNotes = it },
                                            label = { Text(pick("ملاحظات (اختياري)", "Notes (optional)")) },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_rcpt_notes_input")
                                        )
                                    }
                                }
                            }

                            item {
                                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    rcptFormError?.let { msg ->
                                        Text(
                                            text = msg,
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.error,
                                            modifier = Modifier.testTag("o2c_cloud_rcpt_form_error")
                                        )
                                    }
                                    Button(
                                        onClick = {
                                            if (!hasValidBaseCurrency || baseCurrencyCode.isBlank()) {
                                                rcptFormError = pick("العملة الأساسية غير متوفرة من /context.", "Base currency missing from /context.")
                                                return@Button
                                            }
                                            if (rcptCustomerId.isBlank()) {
                                                rcptFormError = pick("اختر عميلاً.", "Select a customer.")
                                                return@Button
                                            }
                                            if (rcptPeriodId.isBlank() || state.openFiscalPeriods.none { it.id == rcptPeriodId }) {
                                                rcptFormError = pick("اختر فترة مالية مفتوحة.", "Select an open fiscal period.")
                                                return@Button
                                            }
                                            if (parseIsoDateOrNull(rcptDate.trim()) == null) {
                                                rcptFormError = pick("صيغة التاريخ يجب أن تكون YYYY-MM-DD.", "Date must match YYYY-MM-DD.")
                                                return@Button
                                            }
                                            val parsedMinor = parseStrictNonNegativeMinor(rcptAmountMinor.trim())
                                            if (parsedMinor == null || parsedMinor <= BigInteger.ZERO) {
                                                rcptFormError = pick(
                                                    "المبلغ يجب أن يكون عدداً صحيحاً موجباً بأصغر وحدة نقدية (بلا فواصل عائمة).",
                                                    "Amount must be a positive integer string in minor units (no decimals)."
                                                )
                                                return@Button
                                            }
                                            if (rcptAccountId.isBlank() || matchingAccounts.none { it.id == rcptAccountId }) {
                                                rcptFormError = pick(
                                                    "اختر حساباً نقدياً أو بنكياً فعّالاً بنفس العملة.",
                                                    "Select an active cash or bank account matching the currency."
                                                )
                                                return@Button
                                            }
                                            rcptFormError = null
                                            scope.launch {
                                                val res = o2cCloudViewModel.createCashReceiptDraftOnline(
                                                    company = activeCompany,
                                                    accountingEntityId = effectiveEntityId,
                                                    payload = RestCreateCashReceiptPayload(
                                                        party_id = rcptCustomerId,
                                                        fiscal_period_id = rcptPeriodId,
                                                        receipt_date = rcptDate.trim(),
                                                        currency_code = baseCurrencyCode,
                                                        exchange_rate = "1.000000",
                                                        amount_minor = parsedMinor.toString(),
                                                        cash_account_id = if (rcptAccountType == "cash") rcptAccountId else null,
                                                        bank_account_id = if (rcptAccountType == "bank") rcptAccountId else null,
                                                        reference = rcptReference.trim().ifBlank { null },
                                                        notes = rcptNotes.trim().ifBlank { null }
                                                    ),
                                                    launchMode = launchMode,
                                                    activeCloudEntity = activeCloudEntity
                                                )
                                                if (res.isSuccess) {
                                                    rcptAmountMinor = ""
                                                    rcptReference = ""
                                                    rcptNotes = ""
                                                    showReceiptForm = false
                                                }
                                            }
                                        },
                                        enabled = !isBusy &&
                                            hasValidBaseCurrency &&
                                            rcptCustomerId.isNotBlank() &&
                                            rcptPeriodId.isNotBlank() &&
                                            rcptAccountId.isNotBlank() &&
                                            rcptAmountMinor.isNotBlank(),
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .testTag("o2c_cloud_create_receipt_btn")
                                    ) {
                                        Text(pick("حفظ مسودة سند القبض", "Save Cash Receipt Draft"))
                                    }
                                }
                            }
                        }
                    }

                    if (state.cashReceipts.isEmpty()) {
                        item {
                            MizanEmptyState(
                                icon = Icons.Default.AccountBalanceWallet,
                                title = pick("لا توجد سندات قبض سحابية", "No cloud cash receipts yet"),
                                subtitle = pick(
                                    "أنشئ مسودة سند قبض ثم راجعها ورحّلها بتأكيد صريح.",
                                    "Create a cash receipt draft, review it, then explicitly post it."
                                ),
                                modifier = Modifier.testTag("o2c_cloud_receipts_empty")
                            )
                        }
                    } else {
                        state.cashReceipts.forEach { rcpt ->
                            val normalized = rcpt.status.trim().lowercase()
                            val isDraft = normalized == "draft"
                            item(key = "rcpt_${rcpt.id}") {
                                val (label, bg, fg) = when (normalized) {
                                    "draft" -> Triple(pick("مسودة", "DRAFT"), MaterialTheme.colorScheme.surfaceVariant, MaterialTheme.colorScheme.onSurfaceVariant)
                                    "posted" -> Triple(pick("مرحّل", "POSTED"), semantic.positiveContainer, semantic.positive)
                                    "reversed" -> Triple(pick("معكوس", "REVERSED"), MaterialTheme.colorScheme.errorContainer, MaterialTheme.colorScheme.error)
                                    else -> Triple(rcpt.status.trim().uppercase().ifBlank { pick("غير معروفة", "UNKNOWN") }, semantic.warningContainer, semantic.warning)
                                }
                                val rcptScale = resolveCurrencyScale(state.entityContext?.currencies, rcpt.currencyCode)
                                    ?: if (rcpt.currencyCode.equals(baseCurrencyCode, ignoreCase = true)) baseCurrencyScale else null
                                val remaining = computeReceiptRemainingMinor(rcpt, state.allocations)
                                val accountLabel = when {
                                    !rcpt.cashAccountId.isNullOrBlank() -> state.cashAccounts.firstOrNull { it.id == rcpt.cashAccountId }
                                        ?.let { "${it.code} — ${it.name}" } ?: rcpt.cashAccountId.take(8)
                                    !rcpt.bankAccountId.isNullOrBlank() -> state.bankAccounts.firstOrNull { it.id == rcpt.bankAccountId }
                                        ?.let { "${it.code} — ${it.name}" } ?: rcpt.bankAccountId.take(8)
                                    else -> "—"
                                }
                                Card(
                                    shape = RoundedCornerShape(14.dp),
                                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .testTag("o2c_cloud_receipt_card_${rcpt.id}")
                                ) {
                                    Column(
                                        modifier = Modifier.padding(12.dp),
                                        verticalArrangement = Arrangement.spacedBy(6.dp)
                                    ) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Text(
                                                text = rcpt.documentNumber,
                                                style = MizanMonoNumericStyle.copy(fontSize = 14.sp, fontWeight = FontWeight.Bold),
                                                color = MaterialTheme.colorScheme.primary
                                            )
                                            MizanStatusBadge(
                                                label = label,
                                                containerColor = bg,
                                                contentColor = fg,
                                                modifier = Modifier.testTag("o2c_cloud_receipt_status_${rcpt.id}")
                                            )
                                        }
                                        Text(
                                            text = "${rcpt.customerName ?: rcpt.partyId.take(8)} • ${rcpt.receiptDate}",
                                            style = MaterialTheme.typography.bodySmall
                                        )
                                        Text(
                                            text = "${pick("الحساب", "Account")}: $accountLabel${rcpt.reference?.let { " • ${pick("مرجع", "Ref")}: $it" } ?: ""}",
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween
                                        ) {
                                            Text(
                                                text = "${pick("المبلغ", "Amount")}: ${formatMinorSafeBigInt(rcpt.amountMinor, rcptScale, rcpt.currencyCode)}",
                                                style = MizanMonoNumericStyle.copy(fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                            )
                                            Text(
                                                text = "${pick("غير مخصّص", "Unallocated")}: ${formatMinorSafeBigInt(remaining.toString(), rcptScale, rcpt.currencyCode)}",
                                                style = MizanMonoNumericStyle.copy(fontSize = 11.sp),
                                                color = semantic.info
                                            )
                                        }
                                    }
                                }
                            }
                            if (isDraft) {
                                item(key = "rcpt_action_${rcpt.id}") {
                                    if (canPostReceipt) {
                                        Button(
                                            onClick = { confirmPostReceiptTarget = rcpt },
                                            enabled = !isBusy,
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .testTag("o2c_cloud_review_post_receipt_${rcpt.id}")
                                        ) {
                                            Text(pick("مراجعة وترحيل السند", "Review & Post Receipt"))
                                        }
                                    } else {
                                        Text(
                                            text = pick(
                                                "يلزم صلاحية cash_receipt.post لترحيل هذا السند.",
                                                "Permission cash_receipt.post is required to post this receipt."
                                            ),
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.error,
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .padding(horizontal = 4.dp)
                                                .testTag("o2c_cloud_receipt_post_forbidden_${rcpt.id}")
                                        )
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // =========================================================================
            // TAB 5: RECEIPT ALLOCATIONS (M30)
            // =========================================================================
            5 -> {
                val eligibleReceipts = state.cashReceipts.filter { rcpt ->
                    rcpt.status.equals("posted", ignoreCase = true) &&
                        computeReceiptRemainingMinor(rcpt, state.allocations) > BigInteger.ZERO
                }
                val selectedReceipt = eligibleReceipts.firstOrNull { it.id == allocReceiptId }
                val selectedReceiptRemaining = selectedReceipt?.let {
                    computeReceiptRemainingMinor(it, state.allocations)
                } ?: BigInteger.ZERO
                val selectedReceiptScale = selectedReceipt?.let { rcpt ->
                    resolveCurrencyScale(state.entityContext?.currencies, rcpt.currencyCode)
                        ?: if (rcpt.currencyCode.equals(baseCurrencyCode, ignoreCase = true)) baseCurrencyScale else null
                }
                val eligibleInvoices = if (selectedReceipt == null) {
                    emptyList()
                } else {
                    val receiptPartyId = selectedReceipt.partyId.trim()
                    val receiptCurrency = selectedReceipt.currencyCode.trim()
                    state.salesInvoices.filter { inv ->
                        val invPartyId = inv.partyId.trim()
                        val invCurrency = inv.currencyCode.trim()
                        val outMinor = parseStrictNonNegativeMinor(inv.outstandingMinor) ?: BigInteger.ZERO
                        val sameCustomer = receiptPartyId.isNotBlank() &&
                            invPartyId.isNotBlank() &&
                            invPartyId == receiptPartyId
                        val sameCurrency = receiptCurrency.isNotBlank() &&
                            invCurrency.isNotBlank() &&
                            invCurrency.equals(receiptCurrency, ignoreCase = true)
                        inv.status.equals("posted", ignoreCase = true) &&
                            outMinor > BigInteger.ZERO &&
                            sameCustomer &&
                            sameCurrency
                    }
                }

                // Pure BigInteger sum validation for draft allocation entries
                var totalDraftAllocated = BigInteger.ZERO
                var hasInvalidAllocInput = false
                var exceedsInvoiceBalance = false
                val validAllocItems = mutableListOf<RestAllocationItemInput>()
                eligibleInvoices.forEach { inv ->
                    val raw = allocInputs[inv.id]?.trim().orEmpty()
                    if (raw.isNotEmpty()) {
                        val parsed = parseStrictNonNegativeMinor(raw)
                        val invOut = parseStrictNonNegativeMinor(inv.outstandingMinor) ?: BigInteger.ZERO
                        if (parsed == null || parsed <= BigInteger.ZERO) {
                            hasInvalidAllocInput = true
                        } else {
                            if (parsed > invOut) {
                                exceedsInvoiceBalance = true
                            }
                            totalDraftAllocated = totalDraftAllocated.add(parsed)
                            validAllocItems += RestAllocationItemInput(
                                sales_invoice_id = inv.id,
                                allocated_minor = parsed.toString()
                            )
                        }
                    }
                }
                val exceedsReceiptRemaining = selectedReceipt != null && totalDraftAllocated > selectedReceiptRemaining
                val remainingAfterDraft = if (selectedReceipt != null) {
                    selectedReceiptRemaining.subtract(totalDraftAllocated)
                } else BigInteger.ZERO

                LazyColumn(
                    modifier = Modifier
                        .weight(1f)
                        .fillMaxWidth()
                        .testTag("o2c_cloud_allocations_list"),
                    contentPadding = PaddingValues(bottom = 24.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    if (!canApplyAllocation) {
                        item {
                            Card(
                                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("o2c_cloud_allocation_permission_notice")
                            ) {
                                Text(
                                    text = pick(
                                        "ليس لديك صلاحية تخصيص المقبوضات. العرض للقراءة فقط.",
                                        "You do not have permission to apply receipt allocations. View is read-only."
                                    ),
                                    style = MaterialTheme.typography.bodySmall,
                                    modifier = Modifier.padding(12.dp)
                                )
                            }
                        }
                    } else {
                        item {
                            Card(
                                shape = RoundedCornerShape(14.dp),
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("o2c_cloud_allocation_form")
                            ) {
                                Column(
                                    modifier = Modifier.padding(12.dp),
                                    verticalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Text(
                                        text = pick("تخصيص سند قبض مرحّل على فواتير مبيعات", "Allocate Posted Receipt to Sales Invoices"),
                                        style = MaterialTheme.typography.titleSmall,
                                        fontWeight = FontWeight.Bold
                                    )
                                    val receiptOptions = eligibleReceipts.map { rcpt ->
                                        val rem = computeReceiptRemainingMinor(rcpt, state.allocations)
                                        val sc = resolveCurrencyScale(state.entityContext?.currencies, rcpt.currencyCode)
                                            ?: if (rcpt.currencyCode.equals(baseCurrencyCode, ignoreCase = true)) baseCurrencyScale else null
                                        rcpt.id to "${rcpt.documentNumber} — ${rcpt.customerName ?: rcpt.partyId.take(8)} (${formatMinorSafeBigInt(rem.toString(), sc, rcpt.currencyCode)})"
                                    }
                                    MizanDropdownField(
                                        label = pick("سند القبض المؤهّل *", "Eligible Cash Receipt *"),
                                        selectedLabel = receiptOptions.firstOrNull { it.first == allocReceiptId }?.second
                                            ?: pick("اختر سند قبض مرحّلاً برصيد متبقٍ", "Select posted receipt with remaining balance"),
                                        options = receiptOptions,
                                        onSelect = { newId ->
                                            allocReceiptId = newId
                                            allocInputs.clear()
                                            allocFormError = null
                                        },
                                        modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_alloc_receipt_picker")
                                    )
                                    if (eligibleReceipts.isEmpty()) {
                                        Text(
                                            text = pick(
                                                "لا توجد سندات قبض مرحّلة ذات رصيد غير مخصّص.",
                                                "No posted cash receipts with unallocated balance."
                                            ),
                                            style = MaterialTheme.typography.bodySmall,
                                            color = semantic.warning,
                                            modifier = Modifier.testTag("o2c_cloud_alloc_no_receipts")
                                        )
                                    }
                                    if (selectedReceipt != null) {
                                        Text(
                                            text = "${pick("الرصيد المتاح للتخصيص", "Available Balance")}: ${formatMinorSafeBigInt(selectedReceiptRemaining.toString(), selectedReceiptScale, selectedReceipt.currencyCode)}",
                                            style = MizanMonoNumericStyle.copy(fontSize = 12.sp, fontWeight = FontWeight.Bold),
                                            color = MaterialTheme.colorScheme.primary,
                                            modifier = Modifier.testTag("o2c_cloud_alloc_available_balance")
                                        )
                                        if (eligibleInvoices.isEmpty()) {
                                            Text(
                                                text = pick(
                                                    "لا توجد فواتير مبيعات مرحّلة مستحقة مطابقة لنفس العميل والعملة.",
                                                    "No posted sales invoices with outstanding balance match this customer and currency."
                                                ),
                                                style = MaterialTheme.typography.bodySmall,
                                                color = semantic.warning,
                                                modifier = Modifier.testTag("o2c_cloud_alloc_no_invoices")
                                            )
                                        }
                                    }
                                }
                            }
                        }

                        if (selectedReceipt != null && eligibleInvoices.isNotEmpty()) {
                            items(items = eligibleInvoices, key = { it.id }) { inv ->
                                val invScale = resolveCurrencyScale(state.entityContext?.currencies, inv.currencyCode)
                                    ?: selectedReceiptScale
                                Surface(
                                    shape = RoundedCornerShape(10.dp),
                                    color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Column(
                                        modifier = Modifier.padding(10.dp),
                                        verticalArrangement = Arrangement.spacedBy(4.dp)
                                    ) {
                                        Text(
                                            text = "${inv.documentNumber} — ${pick("المتبقي", "Outstanding")}: ${formatMinorSafeBigInt(inv.outstandingMinor, invScale, inv.currencyCode)}",
                                            style = MizanMonoNumericStyle.copy(fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                        )
                                        OutlinedTextField(
                                            value = allocInputs[inv.id].orEmpty(),
                                            onValueChange = { v ->
                                                allocInputs[inv.id] = v
                                                allocFormError = null
                                            },
                                            label = {
                                                Text(pick("المبلغ المخصّص (أصغر وحدة صحيحة)", "Allocate (minor unit integer)"))
                                            },
                                            singleLine = true,
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .testTag("o2c_cloud_alloc_amount_${inv.id}")
                                        )
                                    }
                                }
                            }

                            item {
                                Text(
                                    text = "${pick("إجمالي التخصيص المختار", "Selected Total")}: ${formatMinorSafeBigInt(totalDraftAllocated.toString(), selectedReceiptScale, selectedReceipt.currencyCode)} • ${pick("المتبقي بعد التخصيص", "Remaining After")}: ${formatMinorSafeBigInt(remainingAfterDraft.toString(), selectedReceiptScale, selectedReceipt.currencyCode)}",
                                    style = MizanMonoNumericStyle.copy(fontSize = 11.sp),
                                    color = if (exceedsReceiptRemaining || exceedsInvoiceBalance) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.testTag("o2c_cloud_alloc_summary")
                                )
                            }
                        }

                        item {
                            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                when {
                                    hasInvalidAllocInput -> Text(
                                        text = pick("أدخل أعداداً صحيحة موجبة فقط بأصغر وحدة نقدية.", "Enter positive integer minor units only."),
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.error,
                                        modifier = Modifier.testTag("o2c_cloud_alloc_form_error")
                                    )
                                    exceedsInvoiceBalance -> Text(
                                        text = pick("لا يمكن تجاوز الرصيد المتبقي لإحدى الفواتير.", "Cannot exceed an invoice's outstanding balance."),
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.error,
                                        modifier = Modifier.testTag("o2c_cloud_alloc_form_error")
                                    )
                                    exceedsReceiptRemaining -> Text(
                                        text = pick("مجموع التخصيص يتجاوز الرصيد المتاح في سند القبض.", "Total allocation exceeds the cash receipt remaining balance."),
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.error,
                                        modifier = Modifier.testTag("o2c_cloud_alloc_form_error")
                                    )
                                    allocFormError != null -> Text(
                                        text = allocFormError.orEmpty(),
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.error,
                                        modifier = Modifier.testTag("o2c_cloud_alloc_form_error")
                                    )
                                }

                                Button(
                                    onClick = {
                                        if (selectedReceipt == null || validAllocItems.isEmpty()) {
                                            allocFormError = pick("اختر سند قبض وأدخل مبلغاً لفاتورة واحدة على الأقل.", "Select a receipt and enter at least one invoice allocation.")
                                            return@Button
                                        }
                                        if (hasInvalidAllocInput || exceedsInvoiceBalance || exceedsReceiptRemaining) {
                                            return@Button
                                        }
                                        allocFormError = null
                                        scope.launch {
                                            val res = o2cCloudViewModel.applyAllocationsOnline(
                                                company = activeCompany,
                                                accountingEntityId = effectiveEntityId,
                                                payload = RestApplyAllocationsPayload(
                                                    cash_receipt_id = selectedReceipt.id,
                                                    allocations = validAllocItems.toList()
                                                ),
                                                launchMode = launchMode,
                                                activeCloudEntity = activeCloudEntity
                                            )
                                            if (res.isSuccess) {
                                                allocInputs.clear()
                                            }
                                        }
                                    },
                                    enabled = !isBusy &&
                                        selectedReceipt != null &&
                                        validAllocItems.isNotEmpty() &&
                                        !hasInvalidAllocInput &&
                                        !exceedsInvoiceBalance &&
                                        !exceedsReceiptRemaining,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .testTag("o2c_cloud_apply_allocations_btn")
                                ) {
                                    Text(pick("تنفيذ التخصيص عبر PostgreSQL", "Apply Allocations"))
                                }
                            }
                        }
                    }

                    item {
                        Text(
                            text = "${pick("سجل التخصيصات السحابية", "Existing Cloud Allocations")} (${state.allocations.size})",
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold
                        )
                    }

                    if (state.allocations.isEmpty()) {
                        item {
                            MizanEmptyState(
                                icon = Icons.Default.CompareArrows,
                                title = pick("لا توجد تخصيصات بعد", "No allocations recorded yet"),
                                subtitle = pick(
                                    "اختر سند قبض مرحّلاً ووزّع رصيده على الفواتير المستحقة.",
                                    "Select a posted cash receipt and allocate its balance to outstanding invoices."
                                ),
                                modifier = Modifier.testTag("o2c_cloud_allocations_empty")
                            )
                        }
                    } else {
                        items(state.allocations, key = { "alloc_${it.id}" }) { alloc ->
                            val allocCurrency = alloc.currencyCode.orEmpty().ifBlank {
                                state.salesInvoices.firstOrNull { it.id == alloc.salesInvoiceId }?.currencyCode.orEmpty()
                            }
                            val allocScale = resolveCurrencyScale(state.entityContext?.currencies, allocCurrency)
                                ?: if (allocCurrency.equals(baseCurrencyCode, ignoreCase = true)) baseCurrencyScale else null
                            Card(
                                shape = RoundedCornerShape(14.dp),
                                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("o2c_cloud_allocation_card_${alloc.id}")
                            ) {
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(12.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                        Text(
                                            text = "${pick("السند", "Receipt")}: ${alloc.receiptDocumentNumber ?: alloc.cashReceiptId.take(8)} → ${pick("الفاتورة", "Invoice")}: ${alloc.invoiceDocumentNumber ?: alloc.salesInvoiceId.take(8)}",
                                            style = MizanMonoNumericStyle.copy(fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                        )
                                        alloc.createdAt?.let { ts ->
                                            Text(text = ts, style = MizanMonoNumericStyle.copy(fontSize = 10.sp), color = MaterialTheme.colorScheme.onSurfaceVariant)
                                        }
                                    }
                                    Text(
                                        text = formatMinorSafeBigInt(alloc.allocatedMinor, allocScale, allocCurrency),
                                        style = MizanMonoNumericStyle.copy(fontSize = 13.sp, fontWeight = FontWeight.Bold),
                                        color = semantic.positive
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // =========================================================================
            // TAB 6: RECEIVABLES, STATEMENT, AGING & IDEMPOTENCY RECOVERY
            // =========================================================================
            6 -> O2cReceivablesAndReportsSection(
                state = state,
                o2cCloudViewModel = o2cCloudViewModel,
                activeCompany = activeCompany,
                effectiveEntityId = effectiveEntityId,
                launchMode = launchMode,
                activeCloudEntity = activeCloudEntity,
                scope = scope,
                isArabic = isArabic,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
            )
            else -> Unit
        }
    }

    // --- Explicit Confirmation Dialog: Post Sales Return ---
    confirmPostReturnTarget?.let { target ->
        AlertDialog(
            onDismissRequest = { if (!isBusy) confirmPostReturnTarget = null },
            title = { Text(pick("تأكيد ترحيل مرتجع المبيعات", "Confirm Sales Return Post")) },
            text = {
                Text(
                    pick(
                        "هل تؤكد ترحيل المرتجع ${target.documentNumber} نهائياً إلى PostgreSQL؟ لا يمكن تعديل المرتجع بعد الترحيل.",
                        "Confirm posting sales return ${target.documentNumber} to PostgreSQL? Posted returns are append-only."
                    )
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        val id = target.id
                        confirmPostReturnTarget = null
                        scope.launch {
                            o2cCloudViewModel.postSalesReturnOnline(
                                company = activeCompany,
                                accountingEntityId = effectiveEntityId,
                                returnId = id,
                                isExplicitOnlineAction = true,
                                launchMode = launchMode,
                                activeCloudEntity = activeCloudEntity
                            )
                        }
                    },
                    enabled = !isBusy,
                    modifier = Modifier.testTag("o2c_cloud_confirm_post_return_btn")
                ) {
                    Text(pick("تأكيد الترحيل", "Confirm Post"))
                }
            },
            dismissButton = {
                OutlinedButton(
                    onClick = { confirmPostReturnTarget = null },
                    enabled = !isBusy,
                    modifier = Modifier.testTag("o2c_cloud_cancel_post_return_btn")
                ) {
                    Text(pick("إلغاء", "Cancel"))
                }
            },
            modifier = Modifier.testTag("o2c_cloud_confirm_post_return_dialog")
        )
    }

    // --- Explicit Confirmation Dialog: Post Cash Receipt ---
    confirmPostReceiptTarget?.let { target ->
        val rcptScale = resolveCurrencyScale(state.entityContext?.currencies, target.currencyCode)
            ?: if (target.currencyCode.equals(baseCurrencyCode, ignoreCase = true)) baseCurrencyScale else null
        AlertDialog(
            onDismissRequest = { if (!isBusy) confirmPostReceiptTarget = null },
            title = { Text(pick("تأكيد ترحيل سند القبض", "Confirm Cash Receipt Post")) },
            text = {
                Text(
                    pick(
                        "هل تؤكد ترحيل سند القبض ${target.documentNumber} بمبلغ ${formatMinorSafeBigInt(target.amountMinor, rcptScale, target.currencyCode)} إلى PostgreSQL؟",
                        "Confirm posting cash receipt ${target.documentNumber} for ${formatMinorSafeBigInt(target.amountMinor, rcptScale, target.currencyCode)} to PostgreSQL?"
                    )
                )
            },
            confirmButton = {
                Button(
                    onClick = {
                        val id = target.id
                        confirmPostReceiptTarget = null
                        scope.launch {
                            o2cCloudViewModel.postCashReceiptOnline(
                                company = activeCompany,
                                accountingEntityId = effectiveEntityId,
                                draftId = id,
                                isExplicitOnlineAction = true,
                                launchMode = launchMode,
                                activeCloudEntity = activeCloudEntity
                            )
                        }
                    },
                    enabled = !isBusy,
                    modifier = Modifier.testTag("o2c_cloud_confirm_post_receipt_btn")
                ) {
                    Text(pick("تأكيد الترحيل", "Confirm Post"))
                }
            },
            dismissButton = {
                OutlinedButton(
                    onClick = { confirmPostReceiptTarget = null },
                    enabled = !isBusy,
                    modifier = Modifier.testTag("o2c_cloud_cancel_post_receipt_btn")
                ) {
                    Text(pick("إلغاء", "Cancel"))
                }
            },
            modifier = Modifier.testTag("o2c_cloud_confirm_post_receipt_dialog")
        )
    }
}

private fun computeExactLineGrossMinor(
    qtyScaled: Long,
    unitPriceMinor: Long,
    unitScale: Int
): Long {
    val numerator = BigInteger.valueOf(qtyScaled).multiply(BigInteger.valueOf(unitPriceMinor))
    val denominator = BigInteger.TEN.pow(unitScale.coerceIn(0, 6))
    return MoneyEngine.assertLongRange(MoneyEngine.divideRoundHalfAwayFromZero(numerator, denominator))
}

private fun resolveCurrencyScale(
    currencies: List<com.example.data.cloud.RestCurrencyInfo>?,
    code: String
): Int? {
    if (currencies.isNullOrEmpty() || code.isBlank()) return null
    return currencies.firstOrNull { it.code.equals(code, ignoreCase = true) }?.minorUnitScale
        ?.takeIf { it in 0..6 }
}

private fun formatMinorSafe(minorStr: String, scale: Int?, currencyCode: String): String {
    val minorLong = minorStr.toLongOrNull()
    return if (minorLong != null && scale != null && scale in 0..6) {
        MoneyEngine.formatMinor(
            amountMinor = minorLong,
            minorUnitScale = scale,
            displayScale = scale,
            currencyCode = currencyCode.ifBlank { null }
        )
    } else {
        if (currencyCode.isBlank()) "$minorStr (minor)" else "$minorStr $currencyCode (minor)"
    }
}

private fun formatMinorSafeBigInt(minorStr: String?, scale: Int?, currencyCode: String): String {
    if (minorStr.isNullOrBlank()) return "—"
    val bi = minorStr.trim().toBigIntegerOrNull() ?: return minorStr
    if (scale == null || scale !in 0..6) {
        return if (currencyCode.isBlank()) "$minorStr (minor)" else "$minorStr $currencyCode (minor)"
    }
    val neg = bi < BigInteger.ZERO
    val absStr = bi.abs().toString()
    val formatted = if (scale == 0) {
        absStr
    } else {
        val padded = absStr.padStart(scale + 1, '0')
        val split = padded.length - scale
        "${padded.substring(0, split)}.${padded.substring(split)}"
    }
    val signed = if (neg) "-$formatted" else formatted
    return if (currencyCode.isBlank()) signed else "$signed $currencyCode"
}

private fun parseStrictNonNegativeMinor(raw: String): BigInteger? {
    if (raw.isBlank() || !Regex("^\\d+$").matches(raw)) return null
    return raw.toBigIntegerOrNull()
}

private fun parseScaledQuantityBigInt(raw: String, unitScale: Int?): BigInteger? {
    if (raw.isBlank()) return null
    if (unitScale == null) {
        return parseStrictNonNegativeMinor(raw)
    }
    if (unitScale !in 0..6) return null
    if (!Regex("^\\d+(\\.\\d+)?$").matches(raw)) return null
    val parts = raw.split('.')
    val whole = parts[0]
    val frac = if (parts.size == 2) parts[1] else ""
    if (frac.length > unitScale) return null
    val paddedFrac = frac.padEnd(unitScale, '0')
    return (whole + paddedFrac).toBigIntegerOrNull()
}

private fun computeRemainingReturnQtyScaled(quantityScaled: String, returnedQuantityScaled: String?): BigInteger {
    val total = quantityScaled.trim().toBigIntegerOrNull() ?: BigInteger.ZERO
    val returned = returnedQuantityScaled?.trim()?.toBigIntegerOrNull() ?: BigInteger.ZERO
    val diff = total.subtract(returned)
    return if (diff > BigInteger.ZERO) diff else BigInteger.ZERO
}

private fun computeReceiptRemainingMinor(
    receipt: O2cCloudCashReceiptSummary,
    allocations: List<O2cCloudAllocationSummary>
): BigInteger {
    receipt.unallocatedMinor?.trim()?.toBigIntegerOrNull()?.let { return it }
    val total = receipt.amountMinor.trim().toBigIntegerOrNull() ?: BigInteger.ZERO
    val allocated = receipt.allocatedMinor?.trim()?.toBigIntegerOrNull()
        ?: allocations
            .filter { it.cashReceiptId == receipt.id }
            .fold(BigInteger.ZERO) { acc, item ->
                acc.add(item.allocatedMinor.trim().toBigIntegerOrNull() ?: BigInteger.ZERO)
            }
    return total.subtract(allocated)
}

private fun parseIsoDateOrNull(raw: String): LocalDate? {
    if (!Regex("^\\d{4}-\\d{2}-\\d{2}$").matches(raw)) return null
    return runCatching { LocalDate.parse(raw) }.getOrNull()
}

private fun clampTodayToPeriod(startIso: String, endIso: String): String {
    val today = LocalDate.now()
    val start = parseIsoDateOrNull(startIso)
    val end = parseIsoDateOrNull(endIso)
    return when {
        start != null && today.isBefore(start) -> start.toString()
        end != null && today.isAfter(end) -> end.toString()
        else -> today.toString()
    }
}
