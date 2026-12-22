package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ErrorOutline
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Security
import androidx.compose.material.icons.filled.VerifiedUser
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.local.entity.ApprovalRequestEntity
import com.example.data.prefs.AppLaunchMode
import com.example.ui.components.CloudModeReadOnlyBanner
import com.example.ui.components.MizanAmountText
import com.example.ui.components.MizanDropdownField
import com.example.ui.components.MizanEmptyState
import com.example.ui.components.MizanStatusBadge
import com.example.ui.i18n.MizanStrings
import com.example.ui.theme.LocalMizanSemanticColors
import com.example.ui.theme.MizanMonoNumericStyle
import com.example.ui.viewmodel.APPROVAL_DOCUMENT_TYPE_FILTERS
import com.example.ui.viewmodel.APPROVAL_STATUS_FILTERS
import com.example.ui.viewmodel.CloudApprovalItem
import com.example.ui.viewmodel.GovernanceCloudViewModel
import com.example.ui.viewmodel.MizanUiState
import kotlinx.coroutines.launch
import java.math.BigInteger

@Composable
fun ApprovalsScreen(
    state: MizanUiState,
    strings: MizanStrings,
    onDecideApproval: (String, Boolean, String) -> Unit,
    governanceCloudViewModel: GovernanceCloudViewModel? = null,
    userUid: String = ""
) {
    val isCloudMode = state.launchMode == AppLaunchMode.CLOUD
    if (isCloudMode && governanceCloudViewModel != null) {
        CloudApprovalsInboxScreen(
            state = state,
            strings = strings,
            viewModel = governanceCloudViewModel,
            userUid = userUid
        )
        return
    }

    val semantic = LocalMizanSemanticColors.current
    var selectedTab by remember { mutableIntStateOf(0) }
    var pendingDecision by remember { mutableStateOf<Pair<ApprovalRequestEntity, Boolean>?>(null) }

    val userById = remember(state.enterprise.localUsers) { state.enterprise.localUsers.associateBy { it.id } }
    val baseCur = state.baseCurrency
    val baseScale = baseCur?.minorUnitScale ?: 2
    val baseDisplay = baseCur?.displayScale ?: 2

    val pendingList = if (isCloudMode) emptyList() else state.enterprise.approvalRequests.filter { it.status == "pending" }
    val historyList = if (isCloudMode) emptyList() else state.enterprise.approvalRequests.filter { it.status != "pending" }
    val shown = if (selectedTab == 0) pendingList else historyList

    Column(
        modifier = Modifier
            .fillMaxSize()
            .testTag("approvals_screen")
    ) {
        TabRow(selectedTabIndex = selectedTab) {
            Tab(selected = selectedTab == 0, onClick = { selectedTab = 0 }, text = { Text("${strings.pendingTab} (${pendingList.size})") })
            Tab(selected = selectedTab == 1, onClick = { selectedTab = 1 }, text = { Text("${strings.historyTab} (${historyList.size})") })
        }

        if (isCloudMode) {
            CloudModeReadOnlyBanner(
                isArabic = state.isArabic,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
                customMessageAr = "صندوق الاعتمادات السحابي غير متاح مؤقتاً؛ تم تعطيل القراءة والقرارات المحلية في الوضع السحابي لحماية مصدر الحقيقة.",
                customMessageEn = "Cloud Approvals inbox is unavailable; local Room approvals are hidden and disabled in Cloud mode."
            )
        }

        LazyColumn(
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            item {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.55f),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary.copy(alpha = 0.25f))
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(12.dp),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(Icons.Default.VerifiedUser, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                        Text(
                            text = if (state.makerCheckerEnabled) {
                                strings.pick(
                                    "قاعدة الصانع والمدقق (Maker-Checker) مفعّلة: لا يمكن لمنشئ الطلب اعتماد طلبه نفسه.",
                                    "Maker-Checker active: requesters cannot self-approve. Switch user in Security to approve."
                                )
                            } else {
                                strings.pick("الاعتماد المباشر مفعّل (Maker-Checker متوقف).", "Direct approval enabled (Maker-Checker off).")
                            },
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onPrimaryContainer
                        )
                    }
                }
            }

            if (shown.isEmpty()) {
                item {
                    MizanEmptyState(
                        icon = Icons.Default.VerifiedUser,
                        title = strings.pick("لا توجد طلبات في هذا القسم", "No requests here"),
                        subtitle = strings.pick("ستظهر طلبات الرواتب والمصروفات والإشعارات وإعادة فتح الفترات هنا.", "Payroll, expense claims, credit notes, and period reopens appear here.")
                    )
                }
            } else {
                items(shown, key = { it.id }) { req ->
                    val requester = userById[req.requestedBy]
                    val isSelfRequest = state.makerCheckerEnabled && state.activeUser?.id == req.requestedBy
                    val (bg, fg) = when (req.status) {
                        "approved" -> semantic.positiveContainer to semantic.positive
                        "rejected" -> semantic.negativeContainer to semantic.negative
                        else -> semantic.warningContainer to semantic.warning
                    }
                    Card(
                        shape = RoundedCornerShape(16.dp),
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                    ) {
                        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                MizanStatusBadge(req.requestType.uppercase(), MaterialTheme.colorScheme.secondaryContainer, MaterialTheme.colorScheme.onSecondaryContainer)
                                MizanStatusBadge(req.status.uppercase(), bg, fg)
                            }
                            Text(
                                text = if (state.isArabic) req.titleAr else req.titleEn,
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.SemiBold
                            )
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text(
                                    text = "${strings.pick("مقدم الطلب", "Maker")}: ${requester?.let { if (state.isArabic) it.displayNameAr else it.displayNameEn } ?: req.requestedBy}",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                                if (req.amountMinor > 0L) {
                                    MizanAmountText(req.amountMinor, req.currencyCode, baseScale, baseDisplay, 14.sp)
                                }
                            }
                            Text(
                                text = "SHA256: ${req.payloadHash.take(18)}...",
                                style = MizanMonoNumericStyle.copy(fontSize = 10.sp),
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                            if (req.decisionNote.isNotBlank()) {
                                Text(
                                    text = "${strings.pick("ملاحظة", "Note")}: ${req.decisionNote}",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                            if (req.status == "pending") {
                                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                                if (isSelfRequest) {
                                    Text(
                                        text = strings.pick(
                                            "تنبيه Maker-Checker: بدّل المستخدم إلى مدير/مالك آخر من شاشة الأمان لاعتماد هذا الطلب.",
                                            "Maker-Checker notice: switch to another authorized approver in Security to approve."
                                        ),
                                        style = MaterialTheme.typography.labelSmall,
                                        color = semantic.warning
                                    )
                                }
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedButton(
                                        onClick = { pendingDecision = req to false },
                                        enabled = !isCloudMode,
                                        modifier = Modifier.weight(1f).testTag("btn_reject_${req.id}")
                                    ) {
                                        Icon(Icons.Default.Close, contentDescription = null, modifier = Modifier.size(16.dp))
                                        Spacer(Modifier.width(4.dp))
                                        Text(strings.rejectAction)
                                    }
                                    Button(
                                        onClick = { pendingDecision = req to true },
                                        enabled = !isCloudMode,
                                        modifier = Modifier.weight(1f).testTag("btn_approve_${req.id}")
                                    ) {
                                        Icon(Icons.Default.CheckCircle, contentDescription = null, modifier = Modifier.size(16.dp))
                                        Spacer(Modifier.width(4.dp))
                                        Text(strings.approveAction)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    pendingDecision?.let { (req, approve) ->
        var note by remember(req.id, approve) { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { pendingDecision = null },
            title = { Text(if (approve) strings.approveAction else strings.rejectAction) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(if (state.isArabic) req.titleAr else req.titleEn, style = MaterialTheme.typography.bodyMedium)
                    OutlinedTextField(
                        value = note,
                        onValueChange = { note = it },
                        label = { Text(strings.pick("ملاحظة القرار (اختياري)", "Decision Note (optional)")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(onClick = {
                    onDecideApproval(req.id, approve, note)
                    pendingDecision = null
                }) { Text(strings.confirm) }
            },
            dismissButton = { TextButton(onClick = { pendingDecision = null }) { Text(strings.cancel) } }
        )
    }
}

@Composable
private fun CloudApprovalsInboxScreen(
    state: MizanUiState,
    strings: MizanStrings,
    viewModel: GovernanceCloudViewModel,
    userUid: String
) {
    val semantic = LocalMizanSemanticColors.current
    val cloudState by viewModel.uiState.collectAsState()
    val scope = rememberCoroutineScope()
    val activeEntityId = state.activeCloudEntity.accountingEntityId

    var statusFilter by remember(activeEntityId, userUid) { mutableStateOf("pending") }
    var docTypeFilter by remember(activeEntityId, userUid) { mutableStateOf("all") }
    var mineOnly by remember(activeEntityId, userUid) { mutableStateOf(false) }
    var pendingDecision by remember(activeEntityId, userUid) { mutableStateOf<Pair<CloudApprovalItem, Boolean>?>(null) }
    var detailApprovalId by remember(activeEntityId, userUid) { mutableStateOf<String?>(null) }

    LaunchedEffect(activeEntityId, userUid) {
        viewModel.launchRefreshApprovals(
            company = state.activeCompany,
            accountingEntityId = activeEntityId,
            uid = userUid,
            launchMode = state.launchMode,
            activeCloudEntity = state.activeCloudEntity,
            status = statusFilter,
            documentType = docTypeFilter,
            mine = mineOnly,
            limit = cloudState.approvalsLimit,
            offset = 0,
            refreshContextAndRbac = true
        )
    }

    val canRead = !cloudState.hasLoadedPermissions() || cloudState.hasPermission("approval.read")
    val canApprove = cloudState.hasLoadedPermissions() && cloudState.hasPermission("approval.approve")
    val canReject = cloudState.hasLoadedPermissions() && cloudState.hasPermission("approval.reject")
    val isForbidden = (cloudState.hasLoadedPermissions() && !canRead) || cloudState.approvalsErrorCode == "FORBIDDEN"

    fun reloadWith(
        newStatus: String = statusFilter,
        newDocType: String = docTypeFilter,
        newMine: Boolean = mineOnly,
        newOffset: Int = 0
    ) {
        statusFilter = newStatus
        docTypeFilter = newDocType
        mineOnly = newMine
        viewModel.launchRefreshApprovals(
            company = state.activeCompany,
            accountingEntityId = activeEntityId,
            uid = userUid,
            launchMode = state.launchMode,
            activeCloudEntity = state.activeCloudEntity,
            status = newStatus,
            documentType = newDocType,
            mine = newMine,
            limit = cloudState.approvalsLimit,
            offset = newOffset,
            refreshContextAndRbac = false
        )
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .testTag("approvals_screen")
    ) {
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .testTag("cloud_approvals_list"),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            // Header + RBAC summary + Refresh
            item {
                Card(
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.45f)),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary.copy(alpha = 0.28f)),
                    modifier = Modifier.testTag("cloud_approvals_header")
                ) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                modifier = Modifier.weight(1f)
                            ) {
                                Icon(Icons.Default.VerifiedUser, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                                Column {
                                    Text(
                                        text = strings.pick("صندوق الاعتمادات السحابي (Maker-Checker)", "Cloud Approvals Inbox (Maker-Checker)"),
                                        style = MaterialTheme.typography.titleSmall,
                                        fontWeight = FontWeight.SemiBold
                                    )
                                    Text(
                                        text = state.activeCloudEntity.entityName.ifBlank { activeEntityId.ifBlank { "—" } },
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                            }
                            OutlinedButton(
                                onClick = {
                                    viewModel.launchRefreshApprovals(
                                        company = state.activeCompany,
                                        accountingEntityId = activeEntityId,
                                        uid = userUid,
                                        launchMode = state.launchMode,
                                        activeCloudEntity = state.activeCloudEntity,
                                        status = statusFilter,
                                        documentType = docTypeFilter,
                                        mine = mineOnly,
                                        limit = cloudState.approvalsLimit,
                                        offset = cloudState.approvalsOffset,
                                        refreshContextAndRbac = true
                                    )
                                },
                                enabled = !cloudState.isLoadingApprovals,
                                modifier = Modifier
                                    .heightIn(min = 44.dp)
                                    .testTag("cloud_approvals_refresh_btn")
                            ) {
                                Icon(Icons.Default.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(4.dp))
                                Text(strings.pick("تحديث", "Refresh"))
                            }
                        }

                        if (cloudState.hasLoadedPermissions()) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(Icons.Default.Security, contentDescription = null, modifier = Modifier.size(14.dp), tint = MaterialTheme.colorScheme.primary)
                                val roleLabel = cloudState.effectiveRoleCode ?: "—"
                                val catalogInfo = cloudState.rbacCatalog?.let {
                                    " • ${it.actorPermissions.size}/${it.canonicalCount}"
                                }.orEmpty()
                                Text(
                                    text = "${strings.pick("الدور الفعلي", "Role")}: $roleLabel$catalogInfo",
                                    style = MizanMonoNumericStyle.copy(fontSize = 11.sp),
                                    color = MaterialTheme.colorScheme.onPrimaryContainer,
                                    modifier = Modifier.testTag("cloud_approvals_rbac_summary")
                                )
                            }
                        }
                        Text(
                            text = strings.pick(
                                "المصدر الوحيد للحقيقة هو خادم PostgreSQL. لا يُسمح لمنشئ الطلب باعتماد أو رفض طلبه نفسه.",
                                "PostgreSQL is the sole source of truth. Makers cannot approve or reject their own requests."
                            ),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onPrimaryContainer
                        )
                    }
                }
            }

            // Guard error banner
            if (!cloudState.guardErrorMessage.isNullOrBlank()) {
                item {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = semantic.negativeContainer,
                        border = BorderStroke(1.dp, semantic.negative.copy(alpha = 0.4f)),
                        modifier = Modifier.fillMaxWidth().testTag("cloud_approvals_guard_error")
                    ) {
                        Row(
                            modifier = Modifier.padding(12.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Default.ErrorOutline, contentDescription = null, tint = semantic.negative)
                            Text(
                                text = "${cloudState.guardErrorCode ?: "GUARD"}: ${cloudState.guardErrorMessage}",
                                style = MaterialTheme.typography.bodySmall,
                                color = semantic.negative
                            )
                        }
                    }
                }
            }

            // Filters
            item {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        APPROVAL_STATUS_FILTERS.forEach { statusOpt ->
                            FilterChip(
                                selected = statusFilter == statusOpt,
                                onClick = { reloadWith(newStatus = statusOpt, newOffset = 0) },
                                label = { Text(approvalStatusLabel(statusOpt, strings)) },
                                modifier = Modifier
                                    .heightIn(min = 44.dp)
                                    .testTag("cloud_approvals_status_$statusOpt")
                            )
                        }
                    }

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        MizanDropdownField(
                            label = strings.pick("نوع المستند", "Document Type"),
                            selectedLabel = approvalDocTypeLabel(docTypeFilter, strings),
                            options = APPROVAL_DOCUMENT_TYPE_FILTERS.map { it to approvalDocTypeLabel(it, strings) },
                            onSelect = { reloadWith(newDocType = it, newOffset = 0) },
                            modifier = Modifier
                                .weight(1f)
                                .testTag("cloud_approvals_doc_type_filter")
                        )
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.heightIn(min = 44.dp)
                        ) {
                            Text(
                                text = strings.pick("طلباتي", "Mine"),
                                style = MaterialTheme.typography.bodySmall
                            )
                            Spacer(Modifier.width(6.dp))
                            Switch(
                                checked = mineOnly,
                                onCheckedChange = { reloadWith(newMine = it, newOffset = 0) },
                                modifier = Modifier.testTag("cloud_approvals_mine_switch")
                            )
                        }
                    }
                }
            }

            // Decision / Submit / Refresh Feedback Banners
            if (!cloudState.lastDecisionSuccessMessage.isNullOrBlank() || !cloudState.lastSubmitSuccessMessage.isNullOrBlank()) {
                item {
                    val msg = cloudState.lastDecisionSuccessMessage ?: cloudState.lastSubmitSuccessMessage.orEmpty()
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = semantic.positiveContainer,
                        border = BorderStroke(1.dp, semantic.positive.copy(alpha = 0.4f)),
                        modifier = Modifier.fillMaxWidth().testTag("cloud_approvals_success_banner")
                    ) {
                        Row(
                            modifier = Modifier.padding(12.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Default.CheckCircle, contentDescription = null, tint = semantic.positive)
                            Text(msg, style = MaterialTheme.typography.bodySmall, color = semantic.positive)
                        }
                    }
                }
            }

            if (!cloudState.decisionErrorMessage.isNullOrBlank()) {
                item {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = semantic.negativeContainer,
                        border = BorderStroke(1.dp, semantic.negative.copy(alpha = 0.4f)),
                        modifier = Modifier.fillMaxWidth().testTag("cloud_approvals_decision_error")
                    ) {
                        Row(
                            modifier = Modifier.padding(12.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Default.ErrorOutline, contentDescription = null, tint = semantic.negative)
                            Text(
                                text = "${cloudState.decisionErrorCode ?: "ERROR"}: ${cloudState.decisionErrorMessage}",
                                style = MaterialTheme.typography.bodySmall,
                                color = semantic.negative
                            )
                        }
                    }
                }
            }

            if (!cloudState.refreshWarning.isNullOrBlank()) {
                item {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = semantic.warningContainer,
                        modifier = Modifier.fillMaxWidth().testTag("cloud_approvals_refresh_warning")
                    ) {
                        Row(
                            modifier = Modifier.padding(12.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Default.Warning, contentDescription = null, tint = semantic.warning)
                            Text(cloudState.refreshWarning.orEmpty(), style = MaterialTheme.typography.bodySmall, color = semantic.warning)
                        }
                    }
                }
            }

            // Loading / Forbidden / List Error / Empty / Cards
            if (cloudState.isLoadingApprovals) {
                item {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 24.dp)
                            .testTag("cloud_approvals_loading"),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        CircularProgressIndicator(modifier = Modifier.size(24.dp), strokeWidth = 2.dp)
                        Spacer(Modifier.width(10.dp))
                        Text(strings.pick("جارٍ تحميل طلبات الاعتماد من الخادم...", "Loading approvals from server..."))
                    }
                }
            } else if (isForbidden) {
                item {
                    Card(
                        shape = RoundedCornerShape(16.dp),
                        colors = CardDefaults.cardColors(containerColor = semantic.warningContainer.copy(alpha = 0.65f)),
                        border = BorderStroke(1.dp, semantic.warning.copy(alpha = 0.4f)),
                        modifier = Modifier.fillMaxWidth().testTag("cloud_approvals_forbidden")
                    ) {
                        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Icon(Icons.Default.Lock, contentDescription = null, tint = semantic.warning)
                                Text(
                                    text = strings.pick("صلاحية غير كافية", "Insufficient Permission"),
                                    style = MaterialTheme.typography.titleSmall,
                                    color = semantic.warning
                                )
                            }
                            Text(
                                text = strings.pick(
                                    "دورك الحالي لا يملك صلاحية approval.read لعرض صندوق الاعتمادات السحابي.",
                                    "Your current role lacks approval.read permission to view the Cloud Approvals inbox."
                                ),
                                style = MaterialTheme.typography.bodySmall
                            )
                        }
                    }
                }
            } else if (!cloudState.approvalsErrorMessage.isNullOrBlank()) {
                item {
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = semantic.negativeContainer,
                        border = BorderStroke(1.dp, semantic.negative.copy(alpha = 0.4f)),
                        modifier = Modifier.fillMaxWidth().testTag("cloud_approvals_error")
                    ) {
                        Row(
                            modifier = Modifier.padding(12.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Icon(Icons.Default.ErrorOutline, contentDescription = null, tint = semantic.negative)
                            Text(
                                text = "${cloudState.approvalsErrorCode ?: "ERROR"}: ${cloudState.approvalsErrorMessage}",
                                style = MaterialTheme.typography.bodySmall,
                                color = semantic.negative
                            )
                        }
                    }
                }
            } else if (cloudState.approvals.isEmpty()) {
                item {
                    MizanEmptyState(
                        icon = Icons.Default.VerifiedUser,
                        title = strings.pick("لا توجد طلبات اعتماد مطابقة", "No matching approval requests"),
                        subtitle = strings.pick("جرّب تغيير حالة التصفية أو نوع المستند.", "Try changing the status or document type filter."),
                        modifier = Modifier.testTag("cloud_approvals_empty")
                    )
                }
            } else {
                items(cloudState.approvals, key = { it.id }) { item ->
                    val (bg, fg) = when (item.status) {
                        "approved" -> semantic.positiveContainer to semantic.positive
                        "rejected" -> semantic.negativeContainer to semantic.negative
                        "expired" -> MaterialTheme.colorScheme.surfaceVariant to MaterialTheme.colorScheme.onSurfaceVariant
                        else -> semantic.warningContainer to semantic.warning
                    }
                    val scale = cloudState.currencyScaleFor(item.currencyCode)
                    val formattedAmount = formatApprovalMinorBigInt(item.amountMinor, scale, item.currencyCode.orEmpty())
                    val isPending = item.status == "pending"

                    Card(
                        shape = RoundedCornerShape(16.dp),
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier.fillMaxWidth().testTag("cloud_approval_card_${item.id}")
                    ) {
                        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                MizanStatusBadge(
                                    label = approvalDocTypeLabel(item.documentType, strings),
                                    containerColor = MaterialTheme.colorScheme.secondaryContainer,
                                    contentColor = MaterialTheme.colorScheme.onSecondaryContainer
                                )
                                MizanStatusBadge(
                                    label = approvalStatusLabel(item.status, strings),
                                    containerColor = bg,
                                    contentColor = fg
                                )
                            }

                            Text(
                                text = item.documentNumber,
                                style = MizanMonoNumericStyle.copy(fontSize = 13.sp, fontWeight = FontWeight.SemiBold),
                                color = MaterialTheme.colorScheme.primary
                            )
                            Text(
                                text = item.summary,
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.SemiBold
                            )
                            if (item.expectedImpact.isNotBlank()) {
                                Text(
                                    text = item.expectedImpact,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }

                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = "${strings.pick("المنشئ", "Maker")}: ${item.makerName.ifBlank { item.makerUserId.take(8) }}",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                                if (!item.amountMinor.isNullOrBlank()) {
                                    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                                        Text(
                                            text = formattedAmount,
                                            style = MizanMonoNumericStyle.copy(fontSize = 14.sp, fontWeight = FontWeight.SemiBold),
                                            color = MaterialTheme.colorScheme.onSurface
                                        )
                                    }
                                }
                            }

                            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                                Text(
                                    text = item.createdAtUtc.take(19).replace('T', ' '),
                                    style = MizanMonoNumericStyle.copy(fontSize = 11.sp),
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }

                            if (!item.decisionNote.isNullOrBlank()) {
                                Text(
                                    text = "${strings.pick("ملاحظة القرار", "Decision Note")}: ${item.decisionNote}",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }

                            if (isPending && !item.canCurrentActorDecide) {
                                Text(
                                    text = strings.pick(
                                        "حماية Maker-Checker: لا يمكنك اتخاذ قرار على هذا الطلب (منشئ الطلب أو صلاحية غير متاحة).",
                                        "Maker-Checker: you cannot decide this request (maker restriction or missing approval permission)."
                                    ),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = semantic.warning,
                                    modifier = Modifier.testTag("cloud_approval_maker_checker_notice_${item.id}")
                                )
                            }

                            if (isPending && !item.supportsReject && !item.rejectBlockReason.isNullOrBlank()) {
                                Text(
                                    text = item.rejectBlockReason,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }

                            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)

                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                TextButton(
                                    onClick = {
                                        detailApprovalId = item.id
                                        viewModel.launchLoadApprovalDetail(
                                            company = state.activeCompany,
                                            accountingEntityId = activeEntityId,
                                            uid = userUid,
                                            launchMode = state.launchMode,
                                            activeCloudEntity = state.activeCloudEntity,
                                            approvalId = item.id
                                        )
                                    },
                                    modifier = Modifier
                                        .heightIn(min = 44.dp)
                                        .testTag("cloud_approval_detail_btn_${item.id}")
                                ) {
                                    Text(strings.pick("التفاصيل", "Details"))
                                }

                                if (isPending) {
                                    OutlinedButton(
                                        onClick = { pendingDecision = item to false },
                                        enabled = !cloudState.isSubmittingDecision && canReject && item.canCurrentActorDecide && item.supportsReject,
                                        colors = ButtonDefaults.outlinedButtonColors(contentColor = semantic.negative),
                                        modifier = Modifier
                                            .weight(1f)
                                            .heightIn(min = 44.dp)
                                            .testTag("cloud_approval_reject_btn_${item.id}")
                                    ) {
                                        Icon(Icons.Default.Close, contentDescription = null, modifier = Modifier.size(16.dp))
                                        Spacer(Modifier.width(4.dp))
                                        Text(strings.rejectAction)
                                    }
                                    Button(
                                        onClick = { pendingDecision = item to true },
                                        enabled = !cloudState.isSubmittingDecision && canApprove && item.canCurrentActorDecide,
                                        modifier = Modifier
                                            .weight(1f)
                                            .heightIn(min = 44.dp)
                                            .testTag("cloud_approval_approve_btn_${item.id}")
                                    ) {
                                        Icon(Icons.Default.CheckCircle, contentDescription = null, modifier = Modifier.size(16.dp))
                                        Spacer(Modifier.width(4.dp))
                                        Text(strings.approveAction)
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // Pagination Bar
            if (!isForbidden && (cloudState.approvalsTotalCount > cloudState.approvalsLimit || cloudState.approvalsOffset > 0)) {
                item {
                    val hasPrev = cloudState.approvalsOffset > 0
                    val hasNext = cloudState.approvalsOffset + cloudState.approvals.size < cloudState.approvalsTotalCount
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(top = 4.dp, bottom = 16.dp)
                            .testTag("cloud_approvals_pagination"),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        OutlinedButton(
                            onClick = {
                                reloadWith(newOffset = (cloudState.approvalsOffset - cloudState.approvalsLimit).coerceAtLeast(0))
                            },
                            enabled = hasPrev && !cloudState.isLoadingApprovals,
                            modifier = Modifier.heightIn(min = 44.dp).testTag("cloud_approvals_prev_btn")
                        ) {
                            Text(strings.pick("السابق", "Previous"))
                        }
                        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                            val from = if (cloudState.approvals.isEmpty()) 0 else cloudState.approvalsOffset + 1
                            val to = cloudState.approvalsOffset + cloudState.approvals.size
                            Text(
                                text = "$from–$to / ${cloudState.approvalsTotalCount}",
                                style = MizanMonoNumericStyle.copy(fontSize = 12.sp)
                            )
                        }
                        OutlinedButton(
                            onClick = {
                                reloadWith(newOffset = cloudState.approvalsOffset + cloudState.approvalsLimit)
                            },
                            enabled = hasNext && !cloudState.isLoadingApprovals,
                            modifier = Modifier.heightIn(min = 44.dp).testTag("cloud_approvals_next_btn")
                        ) {
                            Text(strings.pick("التالي", "Next"))
                        }
                    }
                }
            }
        }
    }

    // Approval Detail Dialog
    detailApprovalId?.let { id ->
        val detail = cloudState.approvalDetailsById[id]
            ?: cloudState.approvals.firstOrNull { it.id == id }
        val detailErr = cloudState.approvalDetailErrorsById[id]
        val isLoadingThis = cloudState.isLoadingApprovalDetail && cloudState.loadingDetailId == id
        AlertDialog(
            onDismissRequest = { detailApprovalId = null },
            title = { Text(strings.pick("تفاصيل طلب الاعتماد", "Approval Request Details")) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.testTag("cloud_approval_detail_dialog")) {
                    if (isLoadingThis) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                            CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                            Text(strings.pick("جارٍ جلب التفاصيل...", "Loading details..."), style = MaterialTheme.typography.bodySmall)
                        }
                    }
                    if (!detailErr.isNullOrBlank()) {
                        Text(detailErr, style = MaterialTheme.typography.bodySmall, color = semantic.negative)
                    }
                    detail?.let { item ->
                        DetailKvLine(strings.pick("المرجع", "Document"), item.documentNumber)
                        DetailKvLine(strings.pick("النوع", "Type"), approvalDocTypeLabel(item.documentType, strings))
                        DetailKvLine(strings.pick("الحالة", "Status"), "${item.status} (${item.workflowStatus})")
                        DetailKvLine(strings.pick("المصدر", "Source"), "${item.source} / ${item.entityTable}")
                        item.version?.let { DetailKvLine(strings.pick("الإصدار", "Version"), "v$it") }
                        if (item.expectedImpact.isNotBlank()) {
                            DetailKvLine(strings.pick("الأثر المتوقع", "Expected Impact"), item.expectedImpact)
                        }
                        DetailKvLine(strings.pick("المنشئ", "Maker"), item.makerName.ifBlank { item.makerUserId })
                        item.checkerName?.let { DetailKvLine(strings.pick("المعتمد", "Checker"), it) }
                        item.decidedAtUtc?.let { DetailKvLine(strings.pick("تاريخ القرار", "Decided At"), it.take(19).replace('T', ' ')) }
                        item.decisionNote?.let { DetailKvLine(strings.pick("ملاحظة", "Note"), it) }
                    }
                }
            },
            confirmButton = {
                TextButton(
                    onClick = { detailApprovalId = null },
                    modifier = Modifier.heightIn(min = 44.dp)
                ) {
                    Text(strings.pick("إغلاق", "Close"))
                }
            }
        )
    }

    // Decision Confirmation Dialog (Approve / Reject)
    pendingDecision?.let { (item, isApprove) ->
        var note by remember(item.id, isApprove) { mutableStateOf("") }
        val noteTrimmed = note.trim()
        val isRejectNoteInvalid = !isApprove && noteTrimmed.length < 3
        AlertDialog(
            onDismissRequest = { pendingDecision = null },
            title = {
                Text(
                    if (isApprove) strings.pick("اعتماد الطلب السحابي", "Approve Cloud Request")
                    else strings.pick("رفض الطلب السحابي", "Reject Cloud Request")
                )
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.testTag("cloud_approval_decision_dialog")) {
                    Text(item.documentNumber, style = MizanMonoNumericStyle.copy(fontWeight = FontWeight.SemiBold))
                    Text(item.summary, style = MaterialTheme.typography.bodyMedium)
                    OutlinedTextField(
                        value = note,
                        onValueChange = { note = it },
                        label = {
                            Text(
                                if (isApprove) strings.pick("ملاحظة القرار (اختياري)", "Decision Note (optional)")
                                else strings.pick("سبب الرفض (3 أحرف على الأقل)", "Rejection reason (min 3 chars)")
                            )
                        },
                        isError = isRejectNoteInvalid && note.isNotEmpty(),
                        supportingText = {
                            if (!isApprove) {
                                Text(strings.pick("مطلوب 3 أحرف على الأقل للرفض.", "Minimum 3 characters required for rejection."))
                            }
                        },
                        modifier = Modifier.fillMaxWidth().testTag("cloud_approval_decision_note_input")
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        val decision = if (isApprove) "approve" else "reject"
                        pendingDecision = null
                        scope.launch {
                            viewModel.decideApprovalOnline(
                                company = state.activeCompany,
                                accountingEntityId = activeEntityId,
                                uid = userUid,
                                launchMode = state.launchMode,
                                activeCloudEntity = state.activeCloudEntity,
                                approvalId = item.id,
                                decision = decision,
                                note = noteTrimmed.ifBlank { null },
                                expectedVersion = item.version
                            )
                        }
                    },
                    enabled = !isRejectNoteInvalid && !cloudState.isSubmittingDecision,
                    modifier = Modifier.heightIn(min = 44.dp).testTag("cloud_approval_decision_confirm_btn")
                ) {
                    Text(strings.confirm)
                }
            },
            dismissButton = {
                TextButton(
                    onClick = { pendingDecision = null },
                    modifier = Modifier.heightIn(min = 44.dp)
                ) {
                    Text(strings.cancel)
                }
            }
        )
    }
}

@Composable
private fun DetailKvLine(label: String, value: String) {
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(label, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.bodySmall)
    }
}

private fun approvalStatusLabel(status: String, strings: MizanStrings): String = when (status) {
    "pending" -> strings.pick("قيد الانتظار", "Pending")
    "approved" -> strings.pick("معتمد", "Approved")
    "rejected" -> strings.pick("مرفوض", "Rejected")
    "expired" -> strings.pick("منتهي", "Expired")
    else -> strings.pick("الكل", "All")
}

private fun approvalDocTypeLabel(docType: String, strings: MizanStrings): String = when (docType) {
    "supplier_invoice" -> strings.pick("فاتورة مورد", "Supplier Invoice")
    "supplier_payment" -> strings.pick("دفعة مورد", "Supplier Payment")
    "stock_transfer" -> strings.pick("تحويل مخزني", "Stock Transfer")
    "expense_claim" -> strings.pick("مطالبة مصروف", "Expense Claim")
    "depreciation_run" -> strings.pick("إهلاك أصول", "Depreciation Run")
    "fx_revaluation" -> strings.pick("إعادة تقييم عملات", "FX Revaluation")
    "remittance_change_request" -> strings.pick("تغيير حوالة", "Remittance Change")
    "exchange_rate_proposal" -> strings.pick("مقترح سعر صرف", "FX Rate Proposal")
    else -> strings.pick("الكل", "All")
}

private fun formatApprovalMinorBigInt(minorStr: String?, scale: Int?, currencyCode: String): String {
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
