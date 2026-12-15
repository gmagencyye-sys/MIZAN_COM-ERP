package com.example.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.ScrollableTabRow
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.data.cloud.RestP2pDocumentSummary
import com.example.data.local.entity.CompanyEntity
import com.example.ui.viewmodel.P2pInventoryCloudViewModel
import kotlinx.coroutines.launch

/**
 * Operational Jetpack Compose workspace for Batch 2 P2P & Inventory (Online PostgreSQL Only).
 *
 * - Strictly honors STANDALONE_LOCAL vs CLOUD_LINKED_ONLINE_CENTRAL isolation (CON-11).
 * - Displays authoritative server statuses, masked IBANs, valuation & reconciliation (zero local accounting math).
 * - Gates mutating actions strictly by canonical RBAC permissions from `/context`.
 */
@Composable
fun P2pInventoryCloudScreen(
    company: CompanyEntity?,
    accountingEntityId: String,
    isArabic: Boolean,
    viewModel: P2pInventoryCloudViewModel,
    onClose: (() -> Unit)? = null
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    var selectedTab by rememberSaveable { mutableIntStateOf(0) }

    val isCloudLinked = company != null && !company.isDemo && !company.cloudWorkspaceId.isNullOrBlank()

    LaunchedEffect(company?.id, accountingEntityId, isCloudLinked) {
        if (company != null && isCloudLinked && accountingEntityId.isNotBlank()) {
            viewModel.loadWorkspace(company, accountingEntityId)
        }
    }

    val tabs = if (isArabic) {
        listOf("الموردون", "الاستلامات", "فواتير الموردين", "المرتجعات", "المدفوعات", "التحويلات", "الجرد", "التقييم")
    } else {
        listOf("Suppliers", "Receipts", "Invoices", "Returns", "Payments", "Transfers", "Counts", "Valuation")
    }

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
                    text = if (isArabic) "المشتريات والمخزون السحابي (P2P)" else "Cloud P2P & Inventory",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    text = state.entityContext?.let {
                        "${it.accountingEntityName} • ${it.baseCurrency?.code ?: "—"} • ${it.actorRoleCode}"
                    } ?: (if (isArabic) "وضع سحابي مباشر عبر PostgreSQL" else "Online PostgreSQL Authoritative Ledger"),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (company != null && isCloudLinked && accountingEntityId.isNotBlank()) {
                    OutlinedButton(
                        onClick = { viewModel.launchRefresh(company, accountingEntityId) },
                        enabled = !state.isLoading
                    ) {
                        Text(if (isArabic) "تحديث" else "Refresh")
                    }
                }
                if (onClose != null) {
                    OutlinedButton(onClick = onClose) {
                        Text(if (isArabic) "إغلاق" else "Close")
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(8.dp))

        if (!isCloudLinked) {
            Card(
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer),
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("p2p_standalone_isolated_banner")
            ) {
                Column(modifier = Modifier.padding(14.dp)) {
                    Text(
                        text = if (isArabic) "الوضع المحلي المستقل (معزول عن السحابة)" else "Standalone Local Mode (Cloud Isolated)",
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.Bold
                    )
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = if (isArabic) {
                            "هذه المنشأة محلية مستقلة ولا ترتبط بدفتر PostgreSQL السحابي (CON-11). اربط منشأة سحابية لإدارة المشتريات والمخزون السحابي."
                        } else {
                            "This company is strictly isolated in Standalone Local mode (CON-11). Switch to a Cloud-Linked entity to access P2P & Inventory."
                        },
                        style = MaterialTheme.typography.bodySmall
                    )
                }
            }
            return
        }

        state.errorMessage?.let { errMsg ->
            Card(
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 8.dp)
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
                    if (company != null && accountingEntityId.isNotBlank()) {
                        OutlinedButton(onClick = { viewModel.launchRefresh(company, accountingEntityId) }) {
                            Text(if (isArabic) "إعادة المحاولة" else "Retry")
                        }
                    }
                }
            }
        }

        if (state.isLoading) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 12.dp),
                horizontalArrangement = Arrangement.Center
            ) {
                CircularProgressIndicator()
            }
        }

        ScrollableTabRow(selectedTabIndex = selectedTab) {
            tabs.forEachIndexed { idx, title ->
                Tab(
                    selected = selectedTab == idx,
                    onClick = { selectedTab = idx },
                    text = { Text(title, maxLines = 1) }
                )
            }
        }

        Spacer(modifier = Modifier.height(8.dp))

        when (selectedTab) {
            0 -> LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (state.suppliers.isEmpty()) {
                    item { EmptyP2pNotice(isArabic) }
                } else {
                    items(state.suppliers, key = { it.id }) { sup ->
                        Card(modifier = Modifier.fillMaxWidth()) {
                            Column(modifier = Modifier.padding(12.dp)) {
                                Text("${sup.code} — ${sup.displayName}", fontWeight = FontWeight.Bold)
                                Text(
                                    text = "${sup.partyKind.uppercase()} • ${sup.supplierStatus.uppercase()} • Open AP: ${sup.openPayableMinor} ${sup.currencyCode}",
                                    style = MaterialTheme.typography.bodySmall
                                )
                                sup.remittanceIbanMasked?.let { iban ->
                                    Text(
                                        text = "IBAN: $iban",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.primary
                                    )
                                }
                                if (sup.duplicateTaxReviewFlag) {
                                    Text(
                                        text = if (isArabic) "تنبيه: رقم ضريبي مكرر للمراجعة" else "Flag: Duplicate Tax Review",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.error
                                    )
                                }
                            }
                        }
                    }
                }
            }

            1 -> P2pDocumentList(
                docs = state.goodsReceipts,
                isArabic = isArabic,
                actionLabel = if (state.hasPermission("stock_adjustment.post")) (if (isArabic) "ترحيل GRNI" else "Post GRNI") else null,
                canAction = { it.status == "draft" },
                onAction = { doc ->
                    if (company != null) {
                        scope.launch {
                            viewModel.postGoodsReceiptOnline(company, accountingEntityId, doc.id)
                            viewModel.loadWorkspace(company, accountingEntityId)
                        }
                    }
                }
            )

            2 -> P2pDocumentList(
                docs = state.supplierInvoices,
                isArabic = isArabic,
                actionLabel = if (state.hasPermission("supplier_invoice.post")) (if (isArabic) "ترحيل الفاتورة" else "Post Invoice") else null,
                canAction = { it.status == "draft" && (it.extraBadge == "matched" || it.extraBadge == "override_approved") },
                onAction = { doc ->
                    if (company != null) {
                        scope.launch {
                            viewModel.postSupplierInvoiceOnline(company, accountingEntityId, doc.id)
                            viewModel.loadWorkspace(company, accountingEntityId)
                        }
                    }
                }
            )

            3 -> P2pDocumentList(
                docs = state.purchaseReturns,
                isArabic = isArabic,
                actionLabel = if (state.hasPermission("purchase_return.post")) (if (isArabic) "ترحيل المرتجع" else "Post Return") else null,
                canAction = { it.status == "draft" && it.workflowStatus == "received" },
                onAction = { doc ->
                    if (company != null) {
                        scope.launch {
                            viewModel.postPurchaseReturnOnline(company, accountingEntityId, doc.id)
                            viewModel.loadWorkspace(company, accountingEntityId)
                        }
                    }
                }
            )

            4 -> Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Card(modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(12.dp)) {
                        Text(
                            text = if (isArabic) "إجمالي الذمم الدائنة المفتوحة" else "Total Open Payables",
                            style = MaterialTheme.typography.labelMedium
                        )
                        Text(
                            text = "${state.openPayablesMinor} ${state.entityContext?.baseCurrency?.code ?: "minor"}",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
                P2pDocumentList(
                    docs = state.payments,
                    isArabic = isArabic,
                    actionLabel = if (state.hasPermission("payment.post")) (if (isArabic) "ترحيل الدفعة" else "Post Payment") else null,
                    canAction = { it.status == "draft" && it.workflowStatus == "approved" },
                    onAction = { doc ->
                        if (company != null) {
                            scope.launch {
                                viewModel.postSupplierPaymentOnline(company, accountingEntityId, doc.id)
                                viewModel.loadWorkspace(company, accountingEntityId)
                            }
                        }
                    }
                )
            }

            5 -> P2pDocumentList(docs = state.transfers, isArabic = isArabic)
            6 -> P2pDocumentList(docs = state.counts, isArabic = isArabic)
            7 -> LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                item {
                    Card(modifier = Modifier.fillMaxWidth()) {
                        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                text = if (isArabic) "تقييم المخزون ومطابقة الأستاذ العام" else "Inventory Valuation & GL Reconciliation",
                                fontWeight = FontWeight.Bold
                            )
                            val v = state.valuation
                            if (v == null) {
                                Text(if (isArabic) "لا توجد بيانات تقييم بعد." else "No valuation data loaded.")
                            } else {
                                Text("Inventory Value (minor): ${v.totalInventoryValueMinor}")
                                Text("GL Inventory Balance (minor): ${v.glInventoryBalanceMinor}")
                                Text("Variance (minor): ${v.varianceMinor} • ${if (v.reconciled) "RECONCILED" else "UNRECONCILED"}")
                                Text("Valued Items: ${v.itemCount}")
                            }
                            state.reconciliation?.let { rec ->
                                Spacer(modifier = Modifier.height(6.dp))
                                Text(
                                    text = "Subledger-to-GL Status: ${rec.overallStatus}",
                                    fontWeight = FontWeight.SemiBold
                                )
                                rec.rows.forEach { row ->
                                    Text(
                                        text = "${row.subledgerCode}: sub=${row.subledgerMinor} | gl=${row.glMinor} | var=${row.varianceMinor}",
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
}

@Composable
private fun P2pDocumentList(
    docs: List<RestP2pDocumentSummary>,
    isArabic: Boolean,
    actionLabel: String? = null,
    canAction: (RestP2pDocumentSummary) -> Boolean = { false },
    onAction: ((RestP2pDocumentSummary) -> Unit)? = null
) {
    LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        if (docs.isEmpty()) {
            item { EmptyP2pNotice(isArabic) }
        } else {
            items(docs, key = { it.id }) { doc ->
                Card(modifier = Modifier.fillMaxWidth()) {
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
                        if (actionLabel != null && onAction != null && canAction(doc)) {
                            Spacer(modifier = Modifier.height(6.dp))
                            Button(onClick = { onAction(doc) }) {
                                Text(actionLabel)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun EmptyP2pNotice(isArabic: Boolean) {
    Card(modifier = Modifier.fillMaxWidth()) {
        Text(
            text = if (isArabic) "لا توجد سجلات سحابية حالياً." else "No cloud records found.",
            modifier = Modifier.padding(16.dp),
            style = MaterialTheme.typography.bodyMedium
        )
    }
}
