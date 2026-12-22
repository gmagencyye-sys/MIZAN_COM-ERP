package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.local.entity.CompanyEntity
import com.example.data.prefs.ActiveCloudEntityState
import com.example.data.prefs.AppLaunchMode
import com.example.ui.components.MizanDropdownField
import com.example.ui.components.MizanEmptyState
import com.example.ui.components.MizanStatusBadge
import com.example.ui.theme.MizanMonoNumericStyle
import com.example.ui.theme.LocalMizanSemanticColors
import com.example.ui.viewmodel.*
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import java.math.BigInteger

/**
 * Batch C2 Part 2: Receivables, Customer Statement, Unified AR Aging & Idempotency Recovery Components.
 *
 * Invariants:
 * 1. Zero Float/Double math — pure BigInt integer strings formatted with explicit scale.
 * 2. Multi-currency per-currency separation — zero currency mixing.
 * 3. Fail-closed error handling: real error messages, zero fake success.
 * 4. All Composable calls inside LazyColumn strictly contained within item {} or items {}.
 */

private fun formatMinorBigInt(minorStr: String?, scale: Int?, currencyCode: String): String {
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

@Composable
fun O2cReceivablesAndReportsSection(
    state: O2cCloudUiState,
    o2cCloudViewModel: O2cCloudViewModel,
    activeCompany: CompanyEntity?,
    effectiveEntityId: String,
    launchMode: AppLaunchMode,
    activeCloudEntity: ActiveCloudEntityState?,
    scope: CoroutineScope,
    isArabic: Boolean,
    modifier: Modifier = Modifier
) {
    val semantic = LocalMizanSemanticColors.current
    fun pick(ar: String, en: String): String = if (isArabic) ar else en

    var subTab by remember { mutableIntStateOf(0) }
    val baseScale = state.entityContext?.baseCurrency?.minorUnitScale ?: 2

    // Permissions check
    val canReadReceivables = state.hasPermission("sales_invoice.read")
    val canReadStatement = state.hasPermission("party_link.statement.read")
    val canReadAging = state.hasPermission("report.aging.read")
    val canReadEntity = state.hasPermission("entity.read")

    Column(
        modifier = modifier
            .fillMaxSize()
            .testTag("o2c_cloud_receivables_and_reports_section")
    ) {
        // Sub-tabs row
        TabRow(selectedTabIndex = subTab) {
            Tab(
                selected = subTab == 0,
                onClick = { subTab = 0 },
                text = { Text(pick("المستحقات", "Receivables"), maxLines = 1, overflow = TextOverflow.Ellipsis) },
                modifier = Modifier.testTag("o2c_cloud_subtab_receivables")
            )
            Tab(
                selected = subTab == 1,
                onClick = { subTab = 1 },
                text = { Text(pick("كشف الحساب", "Statement"), maxLines = 1, overflow = TextOverflow.Ellipsis) },
                modifier = Modifier.testTag("o2c_cloud_subtab_statement")
            )
            Tab(
                selected = subTab == 2,
                onClick = { subTab = 2 },
                text = { Text(pick("أعمار الديون", "AR Aging"), maxLines = 1, overflow = TextOverflow.Ellipsis) },
                modifier = Modifier.testTag("o2c_cloud_subtab_aging")
            )
            Tab(
                selected = subTab == 3,
                onClick = { subTab = 3 },
                text = { Text(pick("استرداد العمليات", "Recovery"), maxLines = 1, overflow = TextOverflow.Ellipsis) },
                modifier = Modifier.testTag("o2c_cloud_subtab_idempotency")
            )
        }

        Spacer(Modifier.height(8.dp))

        when (subTab) {
            0 -> O2cReceivablesSubSection(
                state = state,
                o2cCloudViewModel = o2cCloudViewModel,
                activeCompany = activeCompany,
                effectiveEntityId = effectiveEntityId,
                launchMode = launchMode,
                activeCloudEntity = activeCloudEntity,
                canRead = canReadReceivables,
                baseScale = baseScale,
                scope = scope,
                pick = ::pick
            )
            1 -> O2cCustomerStatementSubSection(
                state = state,
                o2cCloudViewModel = o2cCloudViewModel,
                activeCompany = activeCompany,
                effectiveEntityId = effectiveEntityId,
                launchMode = launchMode,
                activeCloudEntity = activeCloudEntity,
                canRead = canReadStatement,
                baseScale = baseScale,
                scope = scope,
                pick = ::pick
            )
            2 -> O2cArAgingSubSection(
                state = state,
                o2cCloudViewModel = o2cCloudViewModel,
                activeCompany = activeCompany,
                effectiveEntityId = effectiveEntityId,
                launchMode = launchMode,
                activeCloudEntity = activeCloudEntity,
                canRead = canReadAging,
                baseScale = baseScale,
                scope = scope,
                pick = ::pick
            )
            3 -> O2cIdempotencySubSection(
                state = state,
                o2cCloudViewModel = o2cCloudViewModel,
                activeCompany = activeCompany,
                effectiveEntityId = effectiveEntityId,
                launchMode = launchMode,
                activeCloudEntity = activeCloudEntity,
                canRead = canReadEntity,
                scope = scope,
                pick = ::pick
            )
        }
    }
}

// =============================================================================
// SUBSECTION 0: OPEN RECEIVABLES
// =============================================================================

@Composable
private fun O2cReceivablesSubSection(
    state: O2cCloudUiState,
    o2cCloudViewModel: O2cCloudViewModel,
    activeCompany: CompanyEntity?,
    effectiveEntityId: String,
    launchMode: AppLaunchMode,
    activeCloudEntity: ActiveCloudEntityState?,
    canRead: Boolean,
    baseScale: Int,
    scope: CoroutineScope,
    pick: (String, String) -> String
) {
    val semantic = LocalMizanSemanticColors.current
    var asOfDate by remember { mutableStateOf("") }
    var selectedPartyId by remember { mutableStateOf("") }

    val partyOptions = remember(state.customers) {
        listOf("" to pick("كل العملاء", "All Customers")) +
            state.customers.filter { it.isActive }.map { it.id to "${it.code?.let { c -> "$c — " } ?: ""}${it.displayName}" }
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .testTag("o2c_cloud_receivables_section"),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        contentPadding = PaddingValues(bottom = 24.dp)
    ) {
        if (!canRead) {
            item {
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer),
                    modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_receivables_permission_error")
                ) {
                    Text(
                        text = pick("ليس لديك صلاحية قراءة فواتير المبيعات والمستحقات (sales_invoice.read).", "Permission sales_invoice.read required to view receivables."),
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.padding(12.dp)
                    )
                }
            }
        } else {
            item {
                Card(
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_receivables_filter_card")
                ) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(
                                value = asOfDate,
                                onValueChange = { asOfDate = it },
                                label = { Text(pick("حتى تاريخ (YYYY-MM-DD)", "As-Of Date (YYYY-MM-DD)")) },
                                singleLine = true,
                                modifier = Modifier.weight(1f).testTag("o2c_cloud_receivables_as_of_input")
                            )
                        }
                        MizanDropdownField(
                            label = pick("العميل (اختياري)", "Customer (optional)"),
                            selectedLabel = partyOptions.firstOrNull { it.first == selectedPartyId }?.second ?: pick("كل العملاء", "All Customers"),
                            options = partyOptions,
                            onSelect = { selectedPartyId = it },
                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_receivables_party_picker")
                        )
                        Button(
                            onClick = {
                                scope.launch {
                                    o2cCloudViewModel.loadReceivablesOnline(
                                        company = activeCompany,
                                        accountingEntityId = effectiveEntityId,
                                        asOfDate = asOfDate.trim().ifBlank { null },
                                        partyLinkId = selectedPartyId.trim().ifBlank { null },
                                        launchMode = launchMode,
                                        activeCloudEntity = activeCloudEntity
                                    )
                                }
                            },
                            enabled = !state.isReceivablesLoading,
                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_load_receivables_btn")
                        ) {
                            if (state.isReceivablesLoading) {
                                CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                                Spacer(Modifier.width(8.dp))
                            }
                            Text(pick("تحميل المستحقات من الخادم", "Load Receivables"))
                        }
                    }
                }
            }

            state.receivablesError?.let { err ->
                item {
                    Text(
                        text = err,
                        color = MaterialTheme.colorScheme.error,
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.testTag("o2c_cloud_receivables_error")
                    )
                }
            }

            val report = state.receivablesReport
            if (report == null) {
                item {
                    Text(
                        text = pick("اضغط 'تحميل المستحقات' لعرض الفواتير المستحقة.", "Click 'Load Receivables' to view open invoices."),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            } else if (report.items.isEmpty()) {
                item {
                    MizanEmptyState(
                        icon = Icons.Default.Receipt,
                        title = pick("لا توجد مستحقات مفتوحة", "No open receivables"),
                        subtitle = pick("جميع فواتير المبيعات مسددة بالكامل أو لا توجد فواتير مطابقة.", "All sales invoices are settled or none matched."),
                        modifier = Modifier.testTag("o2c_cloud_receivables_empty")
                    )
                }
            } else {
                items(report.items, key = { it.salesInvoiceId }) { item ->
                    Card(
                        shape = RoundedCornerShape(12.dp),
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_receivable_card_${item.documentNumber}")
                    ) {
                        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = item.documentNumber,
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.Bold
                                )
                                MizanStatusBadge(
                                    label = item.status.uppercase(),
                                    containerColor = if (item.status == "open") semantic.warningContainer else semantic.positiveContainer,
                                    contentColor = if (item.status == "open") semantic.warning else semantic.positive
                                )
                            }
                            Text(
                                text = "${pick("العميل", "Customer")}: ${item.customerCode?.let { "$it — " } ?: ""}${item.customerName}",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                            Text(
                                text = "${pick("تاريخ الإصدار", "Issue")}: ${item.issueDate} • ${pick("الاستحقاق", "Due")}: ${item.dueDate}",
                                style = MizanMonoNumericStyle.copy(fontSize = 11.sp),
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                            Divider(modifier = Modifier.padding(vertical = 4.dp))
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text(
                                    text = "${pick("المفوتر", "Invoiced")}: ${formatMinorBigInt(item.invoicedMinor, baseScale, item.currencyCode)}",
                                    style = MizanMonoNumericStyle.copy(fontSize = 11.sp)
                                )
                                Text(
                                    text = "${pick("المتبقي", "Outstanding")}: ${formatMinorBigInt(item.outstandingMinor, baseScale, item.currencyCode)}",
                                    style = MizanMonoNumericStyle.copy(fontSize = 11.sp, fontWeight = FontWeight.Bold),
                                    color = MaterialTheme.colorScheme.primary
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

// =============================================================================
// SUBSECTION 1: CUSTOMER STATEMENT (MULTI-CURRENCY SECTIONS)
// =============================================================================

@Composable
private fun O2cCustomerStatementSubSection(
    state: O2cCloudUiState,
    o2cCloudViewModel: O2cCloudViewModel,
    activeCompany: CompanyEntity?,
    effectiveEntityId: String,
    launchMode: AppLaunchMode,
    activeCloudEntity: ActiveCloudEntityState?,
    canRead: Boolean,
    baseScale: Int,
    scope: CoroutineScope,
    pick: (String, String) -> String
) {
    var selectedCustomerId by remember { mutableStateOf("") }
    var fromDate by remember { mutableStateOf("") }
    var toDate by remember { mutableStateOf("") }

    val customerOptions = remember(state.customers) {
        state.customers.filter { it.isActive }.map { it.id to "${it.code?.let { c -> "$c — " } ?: ""}${it.displayName}" }
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .testTag("o2c_cloud_customer_statement_section"),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        contentPadding = PaddingValues(bottom = 24.dp)
    ) {
        if (!canRead) {
            item {
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer),
                    modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_statement_permission_error")
                ) {
                    Text(
                        text = pick("ليس لديك صلاحية قراءة كشف حساب العميل (party_link.statement.read).", "Permission party_link.statement.read required to view customer statement."),
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.padding(12.dp)
                    )
                }
            }
        } else {
            item {
                Card(
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_statement_filter_card")
                ) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        MizanDropdownField(
                            label = pick("العميل *", "Customer *"),
                            selectedLabel = customerOptions.firstOrNull { it.first == selectedCustomerId }?.second ?: pick("اختر عميلاً", "Select customer"),
                            options = customerOptions,
                            onSelect = { selectedCustomerId = it },
                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_statement_customer_picker")
                        )
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(
                                value = fromDate,
                                onValueChange = { fromDate = it },
                                label = { Text(pick("من تاريخ", "From Date")) },
                                singleLine = true,
                                modifier = Modifier.weight(1f).testTag("o2c_cloud_statement_from_input")
                            )
                            OutlinedTextField(
                                value = toDate,
                                onValueChange = { toDate = it },
                                label = { Text(pick("إلى تاريخ", "To Date")) },
                                singleLine = true,
                                modifier = Modifier.weight(1f).testTag("o2c_cloud_statement_to_input")
                            )
                        }
                        Button(
                            onClick = {
                                if (selectedCustomerId.isNotBlank()) {
                                    scope.launch {
                                        o2cCloudViewModel.loadCustomerStatementOnline(
                                            company = activeCompany,
                                            accountingEntityId = effectiveEntityId,
                                            customerId = selectedCustomerId,
                                            fromDate = fromDate.trim().ifBlank { null },
                                            toDate = toDate.trim().ifBlank { null },
                                            launchMode = launchMode,
                                            activeCloudEntity = activeCloudEntity
                                        )
                                    }
                                }
                            },
                            enabled = selectedCustomerId.isNotBlank() && !state.isStatementLoading,
                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_load_statement_btn")
                        ) {
                            if (state.isStatementLoading) {
                                CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                                Spacer(Modifier.width(8.dp))
                            }
                            Text(pick("عرض كشف الحساب", "Load Customer Statement"))
                        }
                    }
                }
            }

            state.statementError?.let { err ->
                item {
                    Text(
                        text = err,
                        color = MaterialTheme.colorScheme.error,
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.testTag("o2c_cloud_statement_error")
                    )
                }
            }

            val stmt = state.customerStatementReport
            if (stmt != null) {
                item {
                    Column(
                        modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_customer_statement"),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Text(
                            text = "${pick("كشف حساب", "Statement for")}: ${stmt.customerName} (${stmt.fromDate} → ${stmt.toDate})",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }

                if (stmt.currencies.isEmpty()) {
                    item {
                        MizanEmptyState(
                            icon = Icons.Default.Description,
                            title = pick("لا توجد حركات في الفترة", "No movements in period"),
                            subtitle = pick("لا توجد فواتير أو سندات مقيدة لهذا العميل في النطاق المحدد.", "No invoices or receipts recorded for this customer in range."),
                            modifier = Modifier.testTag("o2c_cloud_statement_empty")
                        )
                    }
                } else {
                    items(stmt.currencies, key = { it.currencyCode }) { sec ->
                        Card(
                            shape = RoundedCornerShape(12.dp),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_statement_currency_${sec.currencyCode}")
                        ) {
                            Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(
                                        text = "${pick("العملة", "Currency")}: ${sec.currencyCode}",
                                        style = MaterialTheme.typography.titleSmall,
                                        fontWeight = FontWeight.Bold
                                    )
                                    Text(
                                        text = "${pick("الرصيد الختامي", "Closing")}: ${formatMinorBigInt(sec.closingBalanceMinor, baseScale, sec.currencyCode)}",
                                        style = MizanMonoNumericStyle.copy(fontWeight = FontWeight.Bold),
                                        color = MaterialTheme.colorScheme.primary
                                    )
                                }
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween
                                ) {
                                    Text(
                                        text = "${pick("افتتاحي", "Opening")}: ${formatMinorBigInt(sec.openingBalanceMinor, baseScale, sec.currencyCode)}",
                                        style = MizanMonoNumericStyle.copy(fontSize = 11.sp)
                                    )
                                    Text(
                                        text = "${pick("مدين", "Debit")}: ${formatMinorBigInt(sec.totalDebitMinor, baseScale, sec.currencyCode)}",
                                        style = MizanMonoNumericStyle.copy(fontSize = 11.sp)
                                    )
                                    Text(
                                        text = "${pick("دائن", "Credit")}: ${formatMinorBigInt(sec.totalCreditMinor, baseScale, sec.currencyCode)}",
                                        style = MizanMonoNumericStyle.copy(fontSize = 11.sp)
                                    )
                                }

                                Divider(modifier = Modifier.padding(vertical = 4.dp))

                                sec.lines.forEach { line ->
                                    Card(
                                        shape = RoundedCornerShape(8.dp),
                                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.4f)),
                                        modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_statement_line_${line.documentNumber}")
                                    ) {
                                        Column(modifier = Modifier.padding(8.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                                Text(
                                                    text = "${line.date} • ${line.documentNumber}",
                                                    style = MaterialTheme.typography.labelMedium,
                                                    fontWeight = FontWeight.Bold
                                                )
                                                MizanStatusBadge(
                                                    label = line.documentType.uppercase(),
                                                    containerColor = MaterialTheme.colorScheme.secondaryContainer,
                                                    contentColor = MaterialTheme.colorScheme.onSecondaryContainer
                                                )
                                            }
                                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                                Text(
                                                    text = "${pick("مدين", "Dr")}: ${formatMinorBigInt(line.debitMinor, baseScale, sec.currencyCode)} • ${pick("دائن", "Cr")}: ${formatMinorBigInt(line.creditMinor, baseScale, sec.currencyCode)}",
                                                    style = MizanMonoNumericStyle.copy(fontSize = 10.sp)
                                                )
                                                Text(
                                                    text = "${pick("رصيد", "Bal")}: ${formatMinorBigInt(line.runningBalanceMinor, baseScale, sec.currencyCode)}",
                                                    style = MizanMonoNumericStyle.copy(fontSize = 10.sp, fontWeight = FontWeight.Bold)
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
    }
}

// =============================================================================
// SUBSECTION 2: UNIFIED AR AGING REPORT
// =============================================================================

@Composable
private fun O2cArAgingSubSection(
    state: O2cCloudUiState,
    o2cCloudViewModel: O2cCloudViewModel,
    activeCompany: CompanyEntity?,
    effectiveEntityId: String,
    launchMode: AppLaunchMode,
    activeCloudEntity: ActiveCloudEntityState?,
    canRead: Boolean,
    baseScale: Int,
    scope: CoroutineScope,
    pick: (String, String) -> String
) {
    val semantic = LocalMizanSemanticColors.current
    var asOfDate by remember { mutableStateOf("") }
    var selectedPartyId by remember { mutableStateOf("") }

    val partyOptions = remember(state.customers) {
        listOf("" to pick("كل العملاء", "All Customers")) +
            state.customers.filter { it.isActive }.map { it.id to "${it.code?.let { c -> "$c — " } ?: ""}${it.displayName}" }
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .testTag("o2c_cloud_ar_aging_section"),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        contentPadding = PaddingValues(bottom = 24.dp)
    ) {
        if (!canRead) {
            item {
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer),
                    modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_aging_permission_error")
                ) {
                    Text(
                        text = pick("ليس لديك صلاحية قراءة تقارير أعمار الديون (report.aging.read).", "Permission report.aging.read required to view AR aging."),
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.padding(12.dp)
                    )
                }
            }
        } else {
            item {
                Card(
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_ar_aging_filter_card")
                ) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(
                                value = asOfDate,
                                onValueChange = { asOfDate = it },
                                label = { Text(pick("حتى تاريخ (YYYY-MM-DD)", "As-Of Date (YYYY-MM-DD)")) },
                                singleLine = true,
                                modifier = Modifier.weight(1f).testTag("o2c_cloud_aging_as_of_input")
                            )
                        }
                        MizanDropdownField(
                            label = pick("العميل (اختياري)", "Customer (optional)"),
                            selectedLabel = partyOptions.firstOrNull { it.first == selectedPartyId }?.second ?: pick("كل العملاء", "All Customers"),
                            options = partyOptions,
                            onSelect = { selectedPartyId = it },
                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_aging_party_picker")
                        )
                        Button(
                            onClick = {
                                scope.launch {
                                    o2cCloudViewModel.loadArAgingOnline(
                                        company = activeCompany,
                                        accountingEntityId = effectiveEntityId,
                                        asOfDate = asOfDate.trim().ifBlank { null },
                                        partyLinkId = selectedPartyId.trim().ifBlank { null },
                                        launchMode = launchMode,
                                        activeCloudEntity = activeCloudEntity
                                    )
                                }
                            },
                            enabled = !state.isArAgingLoading,
                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_load_ar_aging_btn")
                        ) {
                            if (state.isArAgingLoading) {
                                CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                                Spacer(Modifier.width(8.dp))
                            }
                            Text(pick("تحميل تقرير أعمار الديون", "Load AR Aging Report"))
                        }
                    }
                }
            }

            state.arAgingError?.let { err ->
                item {
                    Text(
                        text = err,
                        color = MaterialTheme.colorScheme.error,
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.testTag("o2c_cloud_aging_error")
                    )
                }
            }

            val aging = state.arAgingReport
            if (aging != null) {
                item {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "${pick("تقرير أعمار الديون (AR)", "AR Aging Report")} (${aging.asOfDate})",
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold
                        )
                        MizanStatusBadge(
                            label = aging.reconciliationStatus,
                            containerColor = if (aging.reconciliationStatus == "RECONCILED") semantic.positiveContainer else semantic.warningContainer,
                            contentColor = if (aging.reconciliationStatus == "RECONCILED") semantic.positive else semantic.warning,
                            modifier = Modifier.testTag("o2c_cloud_ar_aging_recon_status")
                        )
                    }
                }

                // Currency reconciliation & buckets
                items(aging.byCurrency, key = { it.currencyCode }) { curRecon ->
                    Card(
                        shape = RoundedCornerShape(12.dp),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_ar_aging_buckets_${curRecon.currencyCode}")
                    ) {
                        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text(
                                    text = "${pick("العملة", "Currency")}: ${curRecon.currencyCode}",
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.Bold
                                )
                                MizanStatusBadge(
                                    label = curRecon.status,
                                    containerColor = if (curRecon.status == "RECONCILED") semantic.positiveContainer else MaterialTheme.colorScheme.surfaceVariant,
                                    contentColor = if (curRecon.status == "RECONCILED") semantic.positive else MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                            Text(
                                text = "${pick("رصيد الأستاذ المساعد", "Subledger Balance")}: ${formatMinorBigInt(curRecon.subledgerBalanceMinor, baseScale, curRecon.currencyCode)}",
                                style = MizanMonoNumericStyle.copy(fontSize = 11.sp)
                            )
                            curRecon.glControlBalanceMinor?.let { glBal ->
                                Text(
                                    text = "${pick("رصيد حساب المراقبة GL", "GL Control")}: ${formatMinorBigInt(glBal, baseScale, curRecon.currencyCode)} • ${pick("الفارق", "Variance")}: ${formatMinorBigInt(curRecon.varianceMinor, baseScale, curRecon.currencyCode)}",
                                    style = MizanMonoNumericStyle.copy(fontSize = 11.sp)
                                )
                            }

                            Divider(modifier = Modifier.padding(vertical = 4.dp))
                            Text(text = pick("فئات الأعمار الزمانية:", "Aging Buckets:"), style = MaterialTheme.typography.labelSmall)
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Column {
                                    Text(pick("جاري", "Current"), style = MaterialTheme.typography.labelSmall)
                                    Text(formatMinorBigInt(curRecon.buckets.current, baseScale, curRecon.currencyCode), style = MizanMonoNumericStyle.copy(fontSize = 10.sp))
                                }
                                Column {
                                    Text("1–30d", style = MaterialTheme.typography.labelSmall)
                                    Text(formatMinorBigInt(curRecon.buckets.days1To30, baseScale, curRecon.currencyCode), style = MizanMonoNumericStyle.copy(fontSize = 10.sp))
                                }
                                Column {
                                    Text("31–60d", style = MaterialTheme.typography.labelSmall)
                                    Text(formatMinorBigInt(curRecon.buckets.days31To60, baseScale, curRecon.currencyCode), style = MizanMonoNumericStyle.copy(fontSize = 10.sp))
                                }
                                Column {
                                    Text("61–90d", style = MaterialTheme.typography.labelSmall)
                                    Text(formatMinorBigInt(curRecon.buckets.days61To90, baseScale, curRecon.currencyCode), style = MizanMonoNumericStyle.copy(fontSize = 10.sp))
                                }
                                Column {
                                    Text("91d+", style = MaterialTheme.typography.labelSmall)
                                    Text(formatMinorBigInt(curRecon.buckets.days91Plus, baseScale, curRecon.currencyCode), style = MizanMonoNumericStyle.copy(fontSize = 10.sp, fontWeight = FontWeight.Bold))
                                }
                            }
                        }
                    }
                }

                if (aging.items.isNotEmpty()) {
                    item {
                        Text(
                            text = "${pick("الفواتير المعمرة", "Aged Invoices")} (${aging.items.size})",
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(top = 8.dp)
                        )
                    }
                    items(aging.items, key = { it.documentId }) { item ->
                        Card(
                            shape = RoundedCornerShape(8.dp),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_aging_item_${item.documentNumber}")
                        ) {
                            Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                    Text(item.documentNumber, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.labelLarge)
                                    MizanStatusBadge(
                                        label = "${item.daysPastDue}d (${item.agingBucket})",
                                        containerColor = if (item.daysPastDue > 60) MaterialTheme.colorScheme.errorContainer else MaterialTheme.colorScheme.surfaceVariant,
                                        contentColor = if (item.daysPastDue > 60) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                Text(
                                    text = "${item.partyCode?.let { "$it — " } ?: ""}${item.partyName}",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                    Text(
                                        text = "${pick("استحقاق", "Due")}: ${item.dueDate}",
                                        style = MizanMonoNumericStyle.copy(fontSize = 10.sp)
                                    )
                                    Text(
                                        text = "${pick("متبقي", "Outstanding")}: ${formatMinorBigInt(item.outstandingMinor, baseScale, item.currencyCode)}",
                                        style = MizanMonoNumericStyle.copy(fontSize = 11.sp, fontWeight = FontWeight.Bold),
                                        color = MaterialTheme.colorScheme.primary
                                    )
                                }
                            }
                        }
                    }
                }

                item {
                    Card(
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f)),
                        modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_aging_csv_gap_notice")
                    ) {
                        Text(
                            text = pick(
                                "ملاحظة: تصدير CSV متوفر للتقارير المالية الأساسية عبر مسار export-csv القائم؛ تصدير أعمار الديون إلى CSV هو فجوة P1 معلنة للتوسعة القادمة.",
                                "Note: CSV export is supported for general ledger reports via export-csv; AR aging CSV export is a declared P1 extension gap."
                            ),
                            style = MaterialTheme.typography.bodySmall,
                            modifier = Modifier.padding(10.dp)
                        )
                    }
                }
            }
        }
    }
}

// =============================================================================
// SUBSECTION 3: IDEMPOTENCY RECOVERY
// =============================================================================

@Composable
private fun O2cIdempotencySubSection(
    state: O2cCloudUiState,
    o2cCloudViewModel: O2cCloudViewModel,
    activeCompany: CompanyEntity?,
    effectiveEntityId: String,
    launchMode: AppLaunchMode,
    activeCloudEntity: ActiveCloudEntityState?,
    canRead: Boolean,
    scope: CoroutineScope,
    pick: (String, String) -> String
) {
    val semantic = LocalMizanSemanticColors.current
    var idempotencyKeyInput by remember { mutableStateOf("") }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .testTag("o2c_cloud_idempotency_section"),
        verticalArrangement = Arrangement.spacedBy(8.dp),
        contentPadding = PaddingValues(bottom = 24.dp)
    ) {
        if (!canRead) {
            item {
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer),
                    modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_idempotency_permission_error")
                ) {
                    Text(
                        text = pick("يلزم توفر صلاحية entity.read لاسترداد سجلات العمليات السحابية.", "Permission entity.read required for idempotency recovery."),
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.padding(12.dp)
                    )
                }
            }
        } else {
            item {
                Card(
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_idempotency_input_card")
                ) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(
                            text = pick("استرداد نتيجة عملية عبر مفتاح عدم التكرار (Idempotency-Key)", "Lookup Operation Status by Idempotency-Key"),
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold
                        )
                        OutlinedTextField(
                            value = idempotencyKeyInput,
                            onValueChange = { idempotencyKeyInput = it },
                            label = { Text(pick("مفتاح عدم التكرار (Idempotency-Key) *", "Idempotency-Key *")) },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_idempotency_key_input")
                        )
                        Button(
                            onClick = {
                                if (idempotencyKeyInput.isNotBlank()) {
                                    scope.launch {
                                        o2cCloudViewModel.lookupIdempotencyOnline(
                                            company = activeCompany,
                                            accountingEntityId = effectiveEntityId,
                                            idempotencyKey = idempotencyKeyInput.trim(),
                                            launchMode = launchMode,
                                            activeCloudEntity = activeCloudEntity
                                        )
                                    }
                                }
                            },
                            enabled = idempotencyKeyInput.isNotBlank() && !state.isIdempotencyLoading,
                            modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_lookup_idempotency_btn")
                        ) {
                            if (state.isIdempotencyLoading) {
                                CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                                Spacer(Modifier.width(8.dp))
                            }
                            Text(pick("فحص حالة العملية سحابياً", "Lookup Idempotency Status"))
                        }
                    }
                }
            }

            state.idempotencyLookupError?.let { err ->
                item {
                    Text(
                        text = err,
                        color = MaterialTheme.colorScheme.error,
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.testTag("o2c_cloud_idempotency_error")
                    )
                }
            }

            state.idempotencyLookup?.let { res ->
                item {
                    Card(
                        shape = RoundedCornerShape(12.dp),
                        colors = CardDefaults.cardColors(containerColor = if (res.isSuccess) semantic.positiveContainer else MaterialTheme.colorScheme.errorContainer),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier.fillMaxWidth().testTag("o2c_cloud_idempotency_result")
                    ) {
                        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = "${pick("الحالة", "Status")}: HTTP ${res.statusCode}",
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.testTag("o2c_cloud_idempotency_status")
                                )
                                MizanStatusBadge(
                                    label = if (res.isSuccess) "MATCHED" else "ERROR",
                                    containerColor = if (res.isSuccess) semantic.positive else MaterialTheme.colorScheme.error,
                                    contentColor = MaterialTheme.colorScheme.surface
                                )
                            }
                            Text(
                                text = "Key: ${res.idempotencyKey}",
                                style = MizanMonoNumericStyle.copy(fontSize = 11.sp),
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                            res.documentNumber?.let { docNum ->
                                Text(
                                    text = "${pick("رقم المستند", "Document Number")}: $docNum",
                                    style = MaterialTheme.typography.bodyMedium,
                                    fontWeight = FontWeight.Bold,
                                    modifier = Modifier.testTag("o2c_cloud_idempotency_doc_num")
                                )
                            }
                            res.resourceId?.let { rId ->
                                Text(
                                    text = "${pick("معرف السجل", "Resource ID")}: $rId",
                                    style = MizanMonoNumericStyle.copy(fontSize = 11.sp)
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
