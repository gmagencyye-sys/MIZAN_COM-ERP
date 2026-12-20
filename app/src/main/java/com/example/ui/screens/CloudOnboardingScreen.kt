package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Business
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.ErrorOutline
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.Mail
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Storefront
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.data.cloud.CloudEntityProfileMode
import com.example.data.cloud.CloudOnboardingBootstrapRequest
import com.example.data.cloud.MizanIsoCurrencies
import com.example.ui.theme.LocalMizanSemanticColors
import com.example.ui.viewmodel.CloudOnboardingTeamViewModel
import kotlinx.coroutines.launch
import java.util.UUID

/**
 * Wave 2B-2 Cloud Workspaces, 3-Mode Onboarding Wizard & Invite Join Screen (AR/EN).
 *
 * - Zero default currency (CON-13): user MUST explicitly pick from ISO-4217 catalog.
 * - Supports PERSONAL, SMALL_BUSINESS, and ENTERPRISE modes cleanly.
 * - Supports joining via invitation token (email_verified checked by backend).
 * - Advanced Connection Settings (backendBaseUrl / manual aeId) collapsed by default.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CloudOnboardingScreen(
    viewModel: CloudOnboardingTeamViewModel,
    userUid: String,
    isArabic: Boolean,
    emailVerified: Boolean,
    currentBackendBaseUrl: String,
    onSaveBackendBaseUrl: suspend (String) -> Unit,
    onEntitySelected: (workspaceId: String, accountingEntityId: String) -> Unit,
    onOpenTeamScreen: () -> Unit,
    onOpenBatchesScreen: () -> Unit,
    onOpenNotificationsScreen: () -> Unit
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val semantic = LocalMizanSemanticColors.current
    val scope = rememberCoroutineScope()
    fun pick(ar: String, en: String): String = if (isArabic) ar else en

    var selectedMode by remember { mutableStateOf(CloudEntityProfileMode.PERSONAL) }
    var useExistingWorkspace by remember { mutableStateOf(false) }
    var workspaceName by remember { mutableStateOf("") }
    var entityName by remember { mutableStateOf("") }
    // CON-13: Strictly NO default currency preselected!
    var selectedCurrencyCode by remember { mutableStateOf("") }
    var entityTimezone by remember { mutableStateOf("UTC") }
    var legalName by remember { mutableStateOf("") }
    var taxNumber by remember { mutableStateOf("") }
    var countryCode by remember { mutableStateOf("") }
    var bootstrapIdemKey by remember { mutableStateOf("onb-${UUID.randomUUID()}") }
    var showCurrencyPicker by remember { mutableStateOf(false) }
    var currencySearchQuery by remember { mutableStateOf("") }

    var inviteTokenInput by remember { mutableStateOf("") }
    var inviteDisplayName by remember { mutableStateOf("") }

    var showAdvancedSettings by remember { mutableStateOf(false) }
    var backendUrlDraft by remember(currentBackendBaseUrl) { mutableStateOf(currentBackendBaseUrl) }
    var manualAeIdDraft by remember { mutableStateOf("") }
    var urlSavedNotice by remember { mutableStateOf(false) }

    LaunchedEffect(userUid, currentBackendBaseUrl) {
        if (userUid.isNotBlank() && currentBackendBaseUrl.isNotBlank()) {
            viewModel.loadWorkspaces(userUid)
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp)
            .testTag("cloud_onboarding_screen"),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        // Header Row
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = pick("مساحات العمل السحابية والإعداد", "Cloud Workspaces & Onboarding"),
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    text = pick(
                        "اختر منشأة نشطة أو أنشئ مساحة عمل جديدة دون عملة افتراضية مفروضة.",
                        "Select an active entity or create a new workspace with an explicit currency."
                    ),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            IconButton(
                onClick = { scope.launch { viewModel.loadWorkspaces(userUid) } },
                enabled = !uiState.isLoading && userUid.isNotBlank()
            ) {
                Icon(Icons.Default.Refresh, contentDescription = pick("تحديث", "Refresh"))
            }
        }

        if (userUid.isBlank()) {
            Surface(
                color = semantic.warningContainer,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Icon(Icons.Default.Warning, contentDescription = null, tint = semantic.warning)
                    Text(
                        text = pick(
                            "يرجى تسجيل الدخول بحساب Firebase أولاً للوصول إلى المساحات السحابية. بياناتك المحلية تبقى محفوظة ومعزولة.",
                            "Please sign in with Firebase Auth first to access cloud workspaces. Your local ledger stays safe and isolated."
                        ),
                        style = MaterialTheme.typography.bodySmall,
                        color = semantic.warning
                    )
                }
            }
        }

        // Error & Info Banners
        uiState.errorMessage?.let { msg ->
            Surface(
                color = semantic.negativeContainer,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth().testTag("cloud_onboarding_error_banner")
            ) {
                Row(
                    modifier = Modifier.padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Icon(Icons.Default.ErrorOutline, contentDescription = null, tint = semantic.negative)
                    Text(
                        text = "${uiState.errorDetailCode ?: uiState.errorCode.orEmpty()}: $msg",
                        style = MaterialTheme.typography.bodySmall,
                        color = semantic.negative,
                        modifier = Modifier.weight(1f)
                    )
                }
            }
        }

        uiState.infoMessage?.let { msg ->
            Surface(
                color = semantic.positiveContainer,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Icon(Icons.Default.CheckCircle, contentDescription = null, tint = semantic.positive)
                    Text(text = msg, style = MaterialTheme.typography.bodySmall, color = semantic.positive)
                }
            }
        }

        if (uiState.isLoading) {
            Row(
                modifier = Modifier.fillMaxWidth().padding(12.dp),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically
            ) {
                CircularProgressIndicator(modifier = Modifier.size(22.dp), strokeWidth = 2.dp)
                Spacer(modifier = Modifier.width(8.dp))
                Text(pick("جارٍ التحميل...", "Loading..."))
            }
        }

        // Existing Workspaces & Entities Switcher
        if (uiState.workspaces.isNotEmpty()) {
            Card(
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        text = pick("مساحاتك ومنشآتك السحابية", "Your Cloud Workspaces & Entities"),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold
                    )
                    uiState.workspaces.forEach { ws ->
                        Text(
                            text = "${ws.displayName} (${ws.roleCode})",
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.primary
                        )
                        ws.accountingEntities.forEach { ae ->
                            val isSelected = ae.id == uiState.selectedEntityId
                            Surface(
                                onClick = {
                                    viewModel.selectActiveCloudEntity(ws.id, ae.id)
                                    onEntitySelected(ws.id, ae.id)
                                },
                                shape = RoundedCornerShape(12.dp),
                                color = if (isSelected) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f),
                                border = if (isSelected) BorderStroke(1.dp, MaterialTheme.colorScheme.primary) else null,
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Row(
                                    modifier = Modifier.padding(12.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = ae.displayName,
                                            style = MaterialTheme.typography.bodyMedium,
                                            fontWeight = FontWeight.Bold,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                        Text(
                                            text = "${if (isArabic) ae.entityProfileMode.labelAr else ae.entityProfileMode.labelEn} • ${ae.baseCurrencyCode} • ${ae.roleCode}",
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                    if (isSelected) {
                                        Icon(Icons.Default.CheckCircle, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                                    }
                                }
                            }
                        }
                    }

                    // Quick shortcuts when an entity is active
                    if (!uiState.selectedEntityId.isNullOrBlank()) {
                        HorizontalDivider()
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            OutlinedButton(onClick = onOpenTeamScreen) {
                                Text(pick("الفريق والدعوات", "Team & Invites"))
                            }
                            OutlinedButton(onClick = onOpenBatchesScreen) {
                                Text(pick("الباركود والدفعات", "Barcodes & Batches"))
                            }
                            OutlinedButton(onClick = onOpenNotificationsScreen) {
                                Text(pick("الإشعارات", "Notifications"))
                            }
                        }
                    }
                }
            }
        }

        // 3-Mode Onboarding Wizard
        Card(
            shape = RoundedCornerShape(16.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = pick("إنشاء منشأة أو مساحة عمل جديدة", "Create New Workspace / Entity"),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold
                )

                Text(
                    text = pick("1. اختر وضع التشغيل", "1. Select Operating Mode"),
                    style = MaterialTheme.typography.labelLarge
                )
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    CloudEntityProfileMode.entries.forEach { mode ->
                        val icon = when (mode) {
                            CloudEntityProfileMode.PERSONAL -> Icons.Default.Person
                            CloudEntityProfileMode.SMALL_BUSINESS -> Icons.Default.Storefront
                            CloudEntityProfileMode.ENTERPRISE -> Icons.Default.Business
                        }
                        FilterChip(
                            selected = selectedMode == mode,
                            onClick = { selectedMode = mode },
                            leadingIcon = { Icon(icon, contentDescription = null, modifier = Modifier.size(18.dp)) },
                            label = { Text(if (isArabic) mode.labelAr else mode.labelEn) },
                            modifier = Modifier.testTag("onboarding_mode_${mode.wireValue}")
                        )
                    }
                }

                if (uiState.workspaces.isNotEmpty()) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(
                            selected = !useExistingWorkspace,
                            onClick = { useExistingWorkspace = false },
                            label = { Text(pick("مساحة عمل جديدة", "New Workspace")) }
                        )
                        FilterChip(
                            selected = useExistingWorkspace,
                            onClick = { useExistingWorkspace = true },
                            label = { Text(pick("داخل المساحة الحالية", "Inside Current Workspace")) }
                        )
                    }
                }

                if (!useExistingWorkspace) {
                    OutlinedTextField(
                        value = workspaceName,
                        onValueChange = { workspaceName = it },
                        label = { Text(pick("اسم مساحة العمل (اختياري)", "Workspace Name (optional)")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }

                OutlinedTextField(
                    value = entityName,
                    onValueChange = { entityName = it },
                    label = {
                        Text(
                            if (selectedMode == CloudEntityProfileMode.PERSONAL) {
                                pick("اسم الدفتر الشخصي *", "Personal Ledger Name *")
                            } else {
                                pick("اسم المنشأة / الدفتر *", "Entity / Ledger Name *")
                            }
                        )
                    },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth().testTag("onboarding_entity_name_input")
                )

                // Explicit ISO-4217 Currency Selector (NO default currency)
                OutlinedButton(
                    onClick = { showCurrencyPicker = true },
                    modifier = Modifier.fillMaxWidth().testTag("onboarding_currency_picker_button")
                ) {
                    Icon(Icons.Default.Search, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(8.dp))
                    val spec = MizanIsoCurrencies.find(selectedCurrencyCode)
                    Text(
                        text = if (spec != null) {
                            "${spec.code} — ${spec.name} (${spec.symbol}, ${spec.minorUnitScale} dec)"
                        } else {
                            pick("اختر العملة الأساسية (ISO-4217) *", "Select Base Currency (ISO-4217) *")
                        }
                    )
                }

                OutlinedTextField(
                    value = entityTimezone,
                    onValueChange = { entityTimezone = it },
                    label = { Text(pick("المنطقة الزمنية", "Timezone")) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                if (selectedMode == CloudEntityProfileMode.ENTERPRISE || selectedMode == CloudEntityProfileMode.SMALL_BUSINESS) {
                    OutlinedTextField(
                        value = legalName,
                        onValueChange = { legalName = it },
                        label = { Text(pick("الاسم القانوني (اختياري)", "Legal Name (optional)")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
                if (selectedMode == CloudEntityProfileMode.ENTERPRISE) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        OutlinedTextField(
                            value = taxNumber,
                            onValueChange = { taxNumber = it },
                            label = { Text(pick("الرقم الضريبي (اختياري)", "Tax Number (optional)")) },
                            singleLine = true,
                            modifier = Modifier.weight(1f)
                        )
                        OutlinedTextField(
                            value = countryCode,
                            onValueChange = { countryCode = it.uppercase().take(2) },
                            label = { Text(pick("الدولة ISO-2", "Country ISO-2")) },
                            singleLine = true,
                            modifier = Modifier.weight(0.6f)
                        )
                    }
                    if ((taxNumber.isNotBlank() || countryCode.isNotBlank()) && legalName.isBlank()) {
                        Text(
                            text = pick(
                                "عند إدخال الرقم الضريبي أو رمز الدولة يجب إدخال الاسم القانوني.",
                                "Legal name is required when providing tax number or country code."
                            ),
                            style = MaterialTheme.typography.labelSmall,
                            color = semantic.warning
                        )
                    }
                }

                val canSubmit = userUid.isNotBlank() &&
                    !uiState.isSubmitting &&
                    entityName.trim().length >= 2 &&
                    MizanIsoCurrencies.find(selectedCurrencyCode) != null &&
                    !((taxNumber.isNotBlank() || countryCode.isNotBlank()) && legalName.isBlank())

                Button(
                    onClick = {
                        scope.launch {
                            val req = CloudOnboardingBootstrapRequest(
                                workspaceId = if (useExistingWorkspace) uiState.selectedWorkspaceId else null,
                                workspaceName = if (!useExistingWorkspace) workspaceName.trim().takeIf { it.isNotEmpty() } else null,
                                entityName = entityName.trim(),
                                entityProfileMode = selectedMode,
                                baseCurrencyCode = selectedCurrencyCode.trim().uppercase(),
                                entityTimezone = entityTimezone.trim().ifBlank { "UTC" },
                                legalName = legalName.trim().takeIf { it.isNotEmpty() },
                                taxNumber = taxNumber.trim().takeIf { it.isNotEmpty() },
                                countryCode = countryCode.trim().uppercase().takeIf { it.length == 2 }
                            )
                            val result = viewModel.bootstrapEntity(userUid, req, bootstrapIdemKey)
                            if (result.isSuccess) {
                                bootstrapIdemKey = "onb-${UUID.randomUUID()}"
                                val created = result.getOrNull()
                                if (created != null) {
                                    onEntitySelected(created.workspaceId, created.accountingEntityId)
                                }
                                entityName = ""
                                workspaceName = ""
                                viewModel.loadWorkspaces(userUid)
                            }
                        }
                    },
                    enabled = canSubmit,
                    modifier = Modifier.fillMaxWidth().testTag("onboarding_create_entity_button")
                ) {
                    if (uiState.isSubmitting) {
                        CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
                        Spacer(modifier = Modifier.width(8.dp))
                    } else {
                        Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(8.dp))
                    }
                    Text(pick("إنشاء وتهيئة المنشأة", "Create & Initialize Entity"))
                }
            }
        }

        // Join via Invitation Card
        Card(
            shape = RoundedCornerShape(16.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(Icons.Default.Mail, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                    Text(
                        text = pick("الانضمام عبر دعوة فريق", "Join Team via Invitation"),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold
                    )
                }

                if (!emailVerified && userUid.isNotBlank()) {
                    Text(
                        text = pick(
                            "تنبيه: يجب توثيق بريدك الإلكتروني (email_verified) قبل قبول أي دعوة.",
                            "Notice: Your email must be verified (email_verified) before accepting invitations."
                        ),
                        style = MaterialTheme.typography.bodySmall,
                        color = semantic.warning
                    )
                }

                if (uiState.pendingInvitations.isNotEmpty()) {
                    Text(
                        text = pick("دعوات معلّقة لبريدك الإلكتروني:", "Pending invitations for your email:"),
                        style = MaterialTheme.typography.labelLarge
                    )
                    uiState.pendingInvitations.forEach { inv ->
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(10.dp)) {
                                Text(inv.entityName, fontWeight = FontWeight.Bold)
                                Text(
                                    text = "${inv.workspaceName} • ${inv.roleCode} • ${inv.expiresAt.take(10)}",
                                    style = MaterialTheme.typography.bodySmall
                                )
                            }
                        }
                    }
                }

                OutlinedTextField(
                    value = inviteTokenInput,
                    onValueChange = { inviteTokenInput = it },
                    label = { Text(pick("رمز الدعوة", "Invitation Token")) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth().testTag("onboarding_invite_token_input")
                )
                OutlinedTextField(
                    value = inviteDisplayName,
                    onValueChange = { inviteDisplayName = it },
                    label = { Text(pick("الاسم الظاهر (اختياري)", "Display Name (optional)")) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Button(
                    onClick = {
                        scope.launch {
                            val res = viewModel.acceptTeamInvitation(
                                uid = userUid,
                                inviteToken = inviteTokenInput,
                                displayName = inviteDisplayName.trim().takeIf { it.isNotEmpty() }
                            )
                            if (res.isSuccess) {
                                inviteTokenInput = ""
                                val accepted = res.getOrNull()
                                if (accepted != null) {
                                    onEntitySelected(accepted.workspaceId, accepted.accountingEntityId)
                                }
                                viewModel.loadWorkspaces(userUid)
                            }
                        }
                    },
                    enabled = userUid.isNotBlank() && inviteTokenInput.trim().length >= 16 && !uiState.isSubmitting,
                    modifier = Modifier.fillMaxWidth().testTag("onboarding_accept_invite_button")
                ) {
                    Text(pick("قبول الدعوة والانضمام", "Accept Invitation & Join"))
                }
            }
        }

        // Collapsible Advanced Connection Settings
        Card(
            shape = RoundedCornerShape(16.dp),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
        ) {
            Column(modifier = Modifier.padding(14.dp)) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { showAdvancedSettings = !showAdvancedSettings }
                        .padding(vertical = 4.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(Icons.Default.Settings, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(
                            text = pick("إعدادات الاتصال المتقدمة", "Advanced Connection Settings"),
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Medium
                        )
                    }
                    Icon(
                        imageVector = if (showAdvancedSettings) Icons.Default.ExpandLess else Icons.Default.ExpandMore,
                        contentDescription = null
                    )
                }

                if (showAdvancedSettings) {
                    Spacer(modifier = Modifier.height(8.dp))
                    OutlinedTextField(
                        value = backendUrlDraft,
                        onValueChange = { backendUrlDraft = it; urlSavedNotice = false },
                        label = { Text(pick("رابط الخادم (HTTPS أو localhost)", "Backend Base URL (HTTPS or localhost)")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Spacer(modifier = Modifier.height(8.dp))
                    OutlinedButton(
                        onClick = {
                            scope.launch {
                                onSaveBackendBaseUrl(backendUrlDraft.trim())
                                urlSavedNotice = true
                            }
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(pick("حفظ رابط الخادم", "Save Backend URL"))
                    }
                    if (urlSavedNotice) {
                        Text(
                            text = pick("تم الحفظ محلياً (بدون حفظ أي رموز سرية).", "Saved locally (no secret tokens stored)."),
                            style = MaterialTheme.typography.labelSmall,
                            color = semantic.positive
                        )
                    }
                    Spacer(modifier = Modifier.height(8.dp))
                    OutlinedTextField(
                        value = manualAeIdDraft,
                        onValueChange = { manualAeIdDraft = it },
                        label = { Text(pick("معرّف المنشأة يدوياً UUID (اختياري)", "Manual Entity UUID (optional)")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Spacer(modifier = Modifier.height(6.dp))
                    TextButton(
                        onClick = {
                            val clean = manualAeIdDraft.trim()
                            val wsId = uiState.selectedWorkspaceId?.trim().orEmpty()
                            if (clean.isNotEmpty() && wsId.isNotEmpty()) {
                                viewModel.selectActiveCloudEntity(wsId, clean)
                                onEntitySelected(wsId, clean)
                            }
                        },
                        enabled = manualAeIdDraft.trim().length >= 32 && !uiState.selectedWorkspaceId.isNullOrBlank()
                    ) {
                        Text(pick("تطبيق معرّف المنشأة اليدوي", "Apply Manual Entity UUID"))
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(24.dp))
    }

    // Searchable ISO-4217 Currency Picker Dialog
    if (showCurrencyPicker) {
        val q = currencySearchQuery.trim().lowercase()
        val filtered = MizanIsoCurrencies.SUPPORTED.filter {
            q.isEmpty() || it.code.lowercase().contains(q) || it.name.lowercase().contains(q) || it.symbol.lowercase().contains(q)
        }
        AlertDialog(
            onDismissRequest = { showCurrencyPicker = false },
            title = { Text(pick("اختر العملة الأساسية (ISO-4217)", "Select Base Currency (ISO-4217)")) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = currencySearchQuery,
                        onValueChange = { currencySearchQuery = it },
                        placeholder = { Text(pick("ابحث برمز أو اسم العملة...", "Search code or name...")) },
                        leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    LazyColumn(modifier = Modifier.fillMaxWidth().heightIn(max = 320.dp)) {
                        items(filtered, key = { it.code }) { spec ->
                            ListItem(
                                headlineContent = { Text("${spec.code} — ${spec.name}") },
                                supportingContent = {
                                    Text("${spec.symbol} • ${pick("خانات عشرية:", "Minor unit scale:")} ${spec.minorUnitScale}")
                                },
                                modifier = Modifier.clickable {
                                    selectedCurrencyCode = spec.code
                                    showCurrencyPicker = false
                                    currencySearchQuery = ""
                                }
                            )
                            HorizontalDivider()
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { showCurrencyPicker = false }) {
                    Text(pick("إغلاق", "Close"))
                }
            }
        )
    }
}
