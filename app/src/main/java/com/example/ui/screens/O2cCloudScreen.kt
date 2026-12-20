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
import androidx.compose.material.icons.filled.People
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Warehouse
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
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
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
import com.example.data.cloud.RestCreateCustomerPayload
import com.example.data.cloud.RestCreateSalesInvoicePayload
import com.example.data.cloud.RestCreateWarehousePayload
import com.example.data.cloud.RestSalesInvoiceLineInput
import com.example.data.local.entity.CompanyEntity
import com.example.data.prefs.ActiveCloudEntityState
import com.example.data.prefs.AppLaunchMode
import com.example.domain.money.MoneyEngine
import com.example.ui.components.MizanDropdownField
import com.example.ui.components.MizanEmptyState
import com.example.ui.components.MizanStatusBadge
import com.example.ui.theme.LocalMizanSemanticColors
import com.example.ui.theme.MizanMonoNumericStyle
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
 * Native Android O2C Cloud Workspace — Batch B1 (Part 1: Customers, Catalog & Sales Invoices).
 *
 * Strictly executes all reads and writes via O2cCloudViewModel -> MizanBackendRestClient -> REST /api/v1 -> PostgreSQL.
 * Zero Room database reads or writes. Zero hardcoded currency, country, tax rate, or unit scale (CON-13).
 * Sales returns, cash receipts, and allocations are intentionally deferred to Batch B2.
 * Item creation is intentionally deferred until cloud UOM and Chart of Accounts lists are wired.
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
    val canCreateWarehouse = state.hasPermission("warehouse.create")
    val canCreateInvoice = state.hasPermission("sales_invoice.create")
    val canPostInvoice = state.hasPermission("sales_invoice.post")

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

    // Reset form selections when switching cloud entities
    LaunchedEffect(effectiveEntityId, userUid) {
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

        // --- 3 Tabs for Batch B1 ---
        TabRow(selectedTabIndex = selectedTab) {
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
                    Card(
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer.copy(alpha = 0.7f)),
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("o2c_cloud_create_item_deferred_note")
                    ) {
                        Text(
                            text = pick(
                                "ملاحظة: استعراض الأصناف متاح حالياً للقراءة فقط. سيتم تفعيل إنشاء الأصناف الجديدة بعد ربط قوائم وحدات القياس (UOM) ودليل الحسابات السحابية من الخادم.",
                                "Note: Items are currently read-only. Creating new items will be enabled once cloud UOM and Chart of Accounts lists are wired from the server."
                            ),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSecondaryContainer,
                            modifier = Modifier.padding(12.dp)
                        )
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
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(12.dp),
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
                        }
                    }
                }

                // --- Items Section (Read-Only) ---
                item {
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        text = "${pick("الأصناف (قراءة فقط)", "Items (Read-Only)")} (${state.items.size})",
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.Bold
                    )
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
            else -> LazyColumn(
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
                                "الدفعة B1 تشمل العملاء والأصناف/المستودعات وفواتير المبيعات. مرتجعات المبيعات وسندات القبض والتخصيص ستُفعّل في الدفعة B2 دون أي رجوع إلى Room.",
                                "Batch B1 covers Customers, Catalog/Warehouses, and Sales Invoices. Sales Returns, Cash Receipts, and Allocations will be enabled in Batch B2 with zero Room fallback."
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

                                val customerOptions = state.customers.map { c ->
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
        }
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
