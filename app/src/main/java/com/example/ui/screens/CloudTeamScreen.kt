package com.example.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.ErrorOutline
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.Mail
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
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
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.data.cloud.CLOUD_MEMBER_STATUSES
import com.example.data.cloud.CLOUD_ROLE_CODES
import com.example.data.cloud.CloudEntityProfileMode
import com.example.data.cloud.CloudMemberRecord
import com.example.ui.theme.LocalMizanSemanticColors
import com.example.ui.viewmodel.CloudOnboardingTeamViewModel
import kotlinx.coroutines.launch
import java.util.UUID

/**
 * Wave 2B-2 Cloud Team, Members, Invitations & Entity Profile Mode Screen (AR/EN).
 *
 * - Enforces one-time display & memory wipe of `invite_token` upon dialog dismissal.
 * - Clearly surfaces `409 LAST_ACTIVE_OWNER_PROTECTED`.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CloudTeamScreen(
    viewModel: CloudOnboardingTeamViewModel,
    userUid: String,
    accountingEntityId: String?,
    isArabic: Boolean
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val semantic = LocalMizanSemanticColors.current
    val scope = rememberCoroutineScope()
    @Suppress("DEPRECATION")
    val clipboardManager = LocalClipboardManager.current
    fun pick(ar: String, en: String): String = if (isArabic) ar else en

    val activeAeId = accountingEntityId?.takeIf { it.isNotBlank() } ?: uiState.selectedEntityId

    var inviteEmail by remember { mutableStateOf("") }
    var inviteRole by remember { mutableStateOf("accountant") }
    var inviteHoursText by remember { mutableStateOf("72") }
    var inviteIdemKey by remember { mutableStateOf("inv-${UUID.randomUUID()}") }
    var copiedToken by remember { mutableStateOf(false) }

    var editingMember by remember { mutableStateOf<CloudMemberRecord?>(null) }
    var editRole by remember { mutableStateOf("viewer") }
    var editStatus by remember { mutableStateOf("active") }

    LaunchedEffect(userUid, activeAeId) {
        if (userUid.isNotBlank() && !activeAeId.isNullOrBlank()) {
            viewModel.loadTeam(userUid, activeAeId)
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp)
            .testTag("cloud_team_screen"),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Icon(Icons.Default.Groups, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                Text(
                    text = pick("الفريق والدعوات السحابية", "Cloud Team & Invitations"),
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.Bold
                )
            }
            IconButton(
                onClick = {
                    if (!activeAeId.isNullOrBlank()) {
                        scope.launch { viewModel.loadTeam(userUid, activeAeId) }
                    }
                },
                enabled = !uiState.isLoading && !activeAeId.isNullOrBlank() && userUid.isNotBlank()
            ) {
                Icon(Icons.Default.Refresh, contentDescription = pick("تحديث", "Refresh"))
            }
        }

        if (userUid.isBlank() || activeAeId.isNullOrBlank()) {
            Surface(color = semantic.warningContainer, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
                Text(
                    text = pick(
                        "اختر منشأة سحابية نشطة وسجّل دخولك أولاً لإدارة الفريق والدعوات.",
                        "Sign in and select an active cloud entity first to manage team & invitations."
                    ),
                    style = MaterialTheme.typography.bodySmall,
                    color = semantic.warning,
                    modifier = Modifier.padding(12.dp)
                )
            }
            return@Column
        }

        uiState.errorMessage?.let { msg ->
            val highlight = if (uiState.errorDetailCode == "LAST_ACTIVE_OWNER_PROTECTED") {
                pick("حماية آخر مالك نشط: ", "Last Active Owner Protected: ")
            } else ""
            Surface(
                color = semantic.negativeContainer,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth().testTag("cloud_team_error_banner")
            ) {
                Row(modifier = Modifier.padding(12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.ErrorOutline, contentDescription = null, tint = semantic.negative)
                    Text(
                        text = "$highlight${uiState.errorDetailCode ?: uiState.errorCode.orEmpty()}: $msg",
                        style = MaterialTheme.typography.bodySmall,
                        color = semantic.negative
                    )
                }
            }
        }

        uiState.infoMessage?.let { msg ->
            Surface(color = semantic.positiveContainer, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
                Row(modifier = Modifier.padding(12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Default.CheckCircle, contentDescription = null, tint = semantic.positive)
                    Text(text = msg, style = MaterialTheme.typography.bodySmall, color = semantic.positive)
                }
            }
        }

        // Entity Profile Mode Card
        uiState.selectedEntity?.let { ae ->
            Card(shape = RoundedCornerShape(16.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        text = pick("وضع تشغيل المنشأة (${ae.displayName})", "Entity Profile Mode (${ae.displayName})"),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold
                    )
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        CloudEntityProfileMode.entries.forEach { mode ->
                            FilterChip(
                                selected = ae.entityProfileMode == mode,
                                onClick = {
                                    if (ae.entityProfileMode != mode && !uiState.isSubmitting) {
                                        scope.launch { viewModel.changeProfileMode(userUid, activeAeId, mode) }
                                    }
                                },
                                label = { Text(if (isArabic) mode.labelAr else mode.labelEn) }
                            )
                        }
                    }
                }
            }
        }

        // Members Card
        Card(shape = RoundedCornerShape(16.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = pick("الأعضاء الحاليون (${uiState.members.size})", "Active & Past Members (${uiState.members.size})"),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold
                )
                if (uiState.isLoading) {
                    CircularProgressIndicator(modifier = Modifier.size(22.dp), strokeWidth = 2.dp)
                } else if (uiState.members.isEmpty()) {
                    Text(pick("لا يوجد أعضاء محمّلون حالياً.", "No members loaded."), style = MaterialTheme.typography.bodySmall)
                } else {
                    uiState.members.forEach { m ->
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(12.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(m.displayName.ifBlank { m.username }, fontWeight = FontWeight.Bold)
                                    Text(m.email, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    Text(
                                        text = "${m.roleCode} • ${m.status}",
                                        style = MaterialTheme.typography.labelMedium,
                                        color = if (m.status == "active") semantic.positive else semantic.warning
                                    )
                                }
                                IconButton(
                                    onClick = {
                                        editingMember = m
                                        editRole = m.roleCode
                                        editStatus = m.status
                                    }
                                ) {
                                    Icon(Icons.Default.Edit, contentDescription = pick("تعديل العضو", "Edit Member"))
                                }
                            }
                        }
                    }
                }
            }
        }

        // Create Invitation Card
        Card(shape = RoundedCornerShape(16.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(Icons.Default.Mail, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                    Text(
                        text = pick("إنشاء دعوة عضو جديد", "Create Team Invitation"),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold
                    )
                }
                OutlinedTextField(
                    value = inviteEmail,
                    onValueChange = { inviteEmail = it },
                    label = { Text(pick("البريد الإلكتروني للمدعو *", "Invited Email *")) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth().testTag("team_invite_email_input")
                )
                Text(pick("الدور الوظيفي:", "Role:"), style = MaterialTheme.typography.labelLarge)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    CLOUD_ROLE_CODES.forEach { r ->
                        FilterChip(
                            selected = inviteRole == r,
                            onClick = { inviteRole = r },
                            label = { Text(r) }
                        )
                    }
                }
                OutlinedTextField(
                    value = inviteHoursText,
                    onValueChange = { inviteHoursText = it.filter(Char::isDigit).take(3) },
                    label = { Text(pick("مدة الصلاحية بالساعات (1-720)", "Expiry Hours (1-720)")) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Button(
                    onClick = {
                        scope.launch {
                            val hrs = inviteHoursText.toIntOrNull()?.coerceIn(1, 720) ?: 72
                            val res = viewModel.inviteMember(
                                uid = userUid,
                                accountingEntityId = activeAeId,
                                invitedEmail = inviteEmail.trim(),
                                roleCode = inviteRole,
                                expiresInHours = hrs,
                                idempotencyKey = inviteIdemKey
                            )
                            if (res.isSuccess) {
                                inviteIdemKey = "inv-${UUID.randomUUID()}"
                                inviteEmail = ""
                                copiedToken = false
                            }
                        }
                    },
                    enabled = inviteEmail.contains("@") && !uiState.isSubmitting,
                    modifier = Modifier.fillMaxWidth().testTag("team_create_invite_button")
                ) {
                    if (uiState.isSubmitting) {
                        CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
                        Spacer(modifier = Modifier.width(8.dp))
                    }
                    Text(pick("إصدار الدعوة (عرض الرمز مرة واحدة)", "Issue Invitation (One-Time Token)"))
                }
            }
        }

        // Invitations List Card
        Card(shape = RoundedCornerShape(16.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = pick("سجل الدعوات (${uiState.invitations.size})", "Invitations Log (${uiState.invitations.size})"),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold
                )
                if (uiState.invitations.isEmpty()) {
                    Text(pick("لا توجد دعوات.", "No invitations found."), style = MaterialTheme.typography.bodySmall)
                } else {
                    uiState.invitations.forEach { inv ->
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.45f),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(12.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(inv.invitedEmail, fontWeight = FontWeight.Bold)
                                    Text(
                                        text = "${inv.roleCode} • ${inv.status} • ${inv.expiresAt.take(10)}",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                if (inv.status == "PENDING") {
                                    IconButton(
                                        onClick = {
                                            scope.launch { viewModel.revokeTeamInvitation(userUid, activeAeId, inv.id) }
                                        },
                                        enabled = !uiState.isSubmitting
                                    ) {
                                        Icon(Icons.Default.Delete, contentDescription = pick("إلغاء الدعوة", "Revoke"), tint = semantic.negative)
                                    }
                                }
                            }
                        }
                        HorizontalDivider()
                    }
                }
            }
        }
        Spacer(modifier = Modifier.height(24.dp))
    }

    // One-Time Invite Token Dialog (STRICTLY ephemeral; wiped from memory on dismiss)
    uiState.createdInviteToken?.let { token ->
        AlertDialog(
            onDismissRequest = {
                copiedToken = false
                viewModel.dismissCreatedInviteToken()
            },
            title = { Text(pick("رمز الدعوة (يُعرض مرة واحدة فقط)", "One-Time Invitation Token")) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        text = pick(
                            "انسخ هذا الرمز وأرسله لـ ${uiState.createdInviteEmail.orEmpty()}. لن يتم تخزينه أو عرضه مجدداً بعد الإغلاق.",
                            "Copy this token and share it with ${uiState.createdInviteEmail.orEmpty()}. It is never stored or shown again after closing."
                        ),
                        style = MaterialTheme.typography.bodySmall,
                        color = semantic.warning
                    )
                    Surface(
                        color = MaterialTheme.colorScheme.surfaceVariant,
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = token,
                            fontFamily = FontFamily.Monospace,
                            style = MaterialTheme.typography.bodySmall,
                            modifier = Modifier.padding(10.dp).testTag("one_time_invite_token_text")
                        )
                    }
                    OutlinedButton(
                        onClick = {
                            clipboardManager.setText(AnnotatedString(token))
                            copiedToken = true
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(Icons.Default.ContentCopy, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(if (copiedToken) pick("تم النسخ!", "Copied!") else pick("نسخ الرمز", "Copy Token"))
                    }
                }
            },
            confirmButton = {
                Button(onClick = {
                    copiedToken = false
                    viewModel.dismissCreatedInviteToken()
                }) {
                    Text(pick("إغلاق ومسح من الذاكرة", "Close & Clear from Memory"))
                }
            }
        )
    }

    // Edit Member Role / Status Dialog
    editingMember?.let { member ->
        AlertDialog(
            onDismissRequest = { editingMember = null },
            title = { Text(pick("تعديل صلاحيات العضو", "Edit Member")) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("${member.displayName} (${member.email})", style = MaterialTheme.typography.bodySmall)
                    Text(pick("الدور:", "Role:"), style = MaterialTheme.typography.labelLarge)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        CLOUD_ROLE_CODES.forEach { r ->
                            FilterChip(selected = editRole == r, onClick = { editRole = r }, label = { Text(r) })
                        }
                    }
                    Text(pick("الحالة:", "Status:"), style = MaterialTheme.typography.labelLarge)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        CLOUD_MEMBER_STATUSES.forEach { st ->
                            FilterChip(selected = editStatus == st, onClick = { editStatus = st }, label = { Text(st) })
                        }
                    }
                }
            },
            dismissButton = {
                TextButton(onClick = { editingMember = null }) { Text(pick("إلغاء", "Cancel")) }
            },
            confirmButton = {
                Button(
                    onClick = {
                        scope.launch {
                            val aeId = activeAeId ?: return@launch
                            viewModel.updateTeamMember(
                                uid = userUid,
                                accountingEntityId = aeId,
                                membershipId = member.membershipId,
                                roleCode = editRole,
                                status = editStatus
                            )
                            editingMember = null
                        }
                    },
                    enabled = !uiState.isSubmitting
                ) {
                    Text(pick("حفظ", "Save"))
                }
            }
        )
    }
}
