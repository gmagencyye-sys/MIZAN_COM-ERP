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
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.DoneAll
import androidx.compose.material.icons.filled.ErrorOutline
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Security
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.data.cloud.CloudUpdateNotificationPreferencesRequest
import com.example.data.cloud.Wave2bNotificationCatalog
import com.example.ui.theme.LocalMizanSemanticColors
import com.example.ui.viewmodel.CloudBatchesNotificationsViewModel
import kotlinx.coroutines.launch

/**
 * Wave 2B-2 Cloud Notifications Inbox & Preferences Screen (AR/EN).
 *
 * - Inbox tab: evaluate-alerts, read, dismiss, mark-all-read, severity badges, Fail-Closed channel summary.
 * - Preferences tab: global_enabled with explicit notice that SECURITY_ALERT stays locked on in_app,
 *   12 canonical categories, expiry_lead_days, reminder_time_local, timezone, quiet hours, 4 channels.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CloudNotificationsScreen(
    viewModel: CloudBatchesNotificationsViewModel,
    userUid: String,
    accountingEntityId: String?,
    isArabic: Boolean
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val semantic = LocalMizanSemanticColors.current
    val scope = rememberCoroutineScope()
    fun pick(ar: String, en: String): String = if (isArabic) ar else en

    var selectedTab by remember { mutableIntStateOf(0) }
    val activeAeId = accountingEntityId?.takeIf { it.isNotBlank() }

    // Preferences draft state synced whenever server preferences load
    var globalEnabled by remember { mutableStateOf(true) }
    var expiryAlertsEnabled by remember { mutableStateOf(true) }
    var leadDaysText by remember { mutableStateOf("30, 15, 7, 1") }
    var reminderTime by remember { mutableStateOf("09:00") }
    var timezone by remember { mutableStateOf("UTC") }
    var quietStart by remember { mutableStateOf("") }
    var quietEnd by remember { mutableStateOf("") }
    var categoryDraft by remember { mutableStateOf<Map<String, Boolean>>(emptyMap()) }
    var channelDraft by remember { mutableStateOf<Map<String, Boolean>>(emptyMap()) }

    LaunchedEffect(uiState.preferences?.updatedAtUtc) {
        uiState.preferences?.let { p ->
            globalEnabled = p.globalEnabled
            expiryAlertsEnabled = p.expiryAlertsEnabled
            leadDaysText = p.expiryLeadDays.joinToString(", ")
            reminderTime = p.reminderTimeLocal
            timezone = p.timezone
            quietStart = p.quietHoursStart.orEmpty()
            quietEnd = p.quietHoursEnd.orEmpty()
            categoryDraft = p.categories + (Wave2bNotificationCatalog.LOCKED_CATEGORY to true)
            channelDraft = p.channels + (Wave2bNotificationCatalog.LOCKED_CHANNEL to true)
        }
    }

    LaunchedEffect(userUid, activeAeId) {
        if (userUid.isNotBlank()) {
            viewModel.loadNotificationsAndPrefs(userUid, activeAeId)
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .testTag("cloud_notifications_screen")
    ) {
        // Header + Tabs
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Icon(Icons.Default.Notifications, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                Text(
                    text = pick("مركز الإشعارات (${uiState.unreadCount})", "Notifications (${uiState.unreadCount})"),
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.Bold
                )
            }
            IconButton(
                onClick = { scope.launch { viewModel.loadNotificationsAndPrefs(userUid, activeAeId) } },
                enabled = !uiState.isLoading && userUid.isNotBlank()
            ) {
                Icon(Icons.Default.Refresh, contentDescription = pick("تحديث", "Refresh"))
            }
        }

        TabRow(selectedTabIndex = selectedTab) {
            Tab(
                selected = selectedTab == 0,
                onClick = { selectedTab = 0 },
                text = { Text(pick("صندوق الوارد", "Inbox")) },
                icon = { Icon(Icons.Default.Notifications, contentDescription = null, modifier = Modifier.size(18.dp)) }
            )
            Tab(
                selected = selectedTab == 1,
                onClick = { selectedTab = 1 },
                text = { Text(pick("التفضيلات", "Preferences")) },
                icon = { Icon(Icons.Default.Tune, contentDescription = null, modifier = Modifier.size(18.dp)) }
            )
        }

        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            if (userUid.isBlank()) {
                Surface(color = semantic.warningContainer, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
                    Text(
                        text = pick("سجّل الدخول بحساب Firebase أولاً لعرض الإشعارات السحابية.", "Sign in with Firebase Auth first to view cloud notifications."),
                        style = MaterialTheme.typography.bodySmall,
                        color = semantic.warning,
                        modifier = Modifier.padding(12.dp)
                    )
                }
                return@Column
            }

            uiState.errorMessage?.let { msg ->
                Surface(color = semantic.negativeContainer, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
                    Row(modifier = Modifier.padding(12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.ErrorOutline, contentDescription = null, tint = semantic.negative)
                        Text("${uiState.errorCode.orEmpty()}: $msg", style = MaterialTheme.typography.bodySmall, color = semantic.negative)
                    }
                }
            }

            uiState.infoMessage?.let { msg ->
                Surface(color = semantic.positiveContainer, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
                    Row(modifier = Modifier.padding(12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.CheckCircle, contentDescription = null, tint = semantic.positive)
                        Text(msg, style = MaterialTheme.typography.bodySmall, color = semantic.positive)
                    }
                }
            }

            if (selectedTab == 0) {
                // Inbox Tab
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (!activeAeId.isNullOrBlank()) {
                        Button(
                            onClick = { scope.launch { viewModel.evaluateAlerts(userUid, activeAeId) } },
                            enabled = !uiState.isSubmitting,
                            modifier = Modifier.testTag("notif_evaluate_alerts_button")
                        ) {
                            Icon(Icons.Default.PlayArrow, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(pick("فحص وتوليد التنبيهات", "Evaluate Alerts"))
                        }
                    }
                    OutlinedButton(
                        onClick = { scope.launch { viewModel.markAllRead(userUid) } },
                        enabled = uiState.unreadCount > 0 && !uiState.isSubmitting
                    ) {
                        Icon(Icons.Default.DoneAll, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(pick("تحديد الكل كمقروء", "Mark All Read"))
                    }
                }

                // Channel dispatch honesty summary after evaluation
                uiState.lastAlertEvaluation?.let { ev ->
                    Surface(
                        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.65f),
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                text = pick("نتائج قنوات التوصيل (${ev.alertsGeneratedCount} تنبيه جديد):", "Channel Dispatch (${ev.alertsGeneratedCount} generated):"),
                                style = MaterialTheme.typography.labelLarge
                            )
                            ev.channelResults.forEach { (ch, res) ->
                                Text(
                                    text = "$ch → ${res.status}${res.reason?.let { " ($it)" }.orEmpty()}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                    }
                }

                if (uiState.isLoading) {
                    CircularProgressIndicator(modifier = Modifier.size(24.dp), strokeWidth = 2.dp)
                } else if (uiState.notifications.isEmpty()) {
                    Text(pick("لا توجد إشعارات حالياً.", "No notifications right now."), style = MaterialTheme.typography.bodyMedium)
                } else {
                    uiState.notifications.forEach { n ->
                        val sevColor = when (n.severity) {
                            "CRITICAL" -> semantic.negative
                            "WARNING" -> semantic.warning
                            else -> semantic.info
                        }
                        Card(
                            shape = RoundedCornerShape(14.dp),
                            colors = CardDefaults.cardColors(
                                containerColor = if (n.status == "unread") MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.28f)
                                else MaterialTheme.colorScheme.surface
                            ),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(
                                        text = "${n.severity} • ${Wave2bNotificationCatalog.categoryLabel(n.category, isArabic)}",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = sevColor,
                                        fontWeight = FontWeight.Bold
                                    )
                                    Text(
                                        text = n.status,
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                Text(n.title, fontWeight = FontWeight.Bold)
                                Text(n.body, style = MaterialTheme.typography.bodySmall)
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    if (n.status == "unread") {
                                        TextButton(onClick = { scope.launch { viewModel.markRead(userUid, n.id) } }) {
                                            Icon(Icons.Default.Check, contentDescription = null, modifier = Modifier.size(16.dp))
                                            Spacer(modifier = Modifier.width(4.dp))
                                            Text(pick("مقروء", "Mark Read"))
                                        }
                                    }
                                    if (n.status != "dismissed") {
                                        TextButton(onClick = { scope.launch { viewModel.dismiss(userUid, n.id) } }) {
                                            Icon(Icons.Default.Close, contentDescription = null, modifier = Modifier.size(16.dp))
                                            Spacer(modifier = Modifier.width(4.dp))
                                            Text(pick("تجاهل", "Dismiss"))
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            } else {
                // Preferences Tab
                Card(shape = RoundedCornerShape(16.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(pick("تفعيل الإشعارات التشغيلية", "Enable Operational Notifications"), fontWeight = FontWeight.SemiBold)
                                Text(
                                    text = pick(
                                        "عند الإيقاف، تتوقف التنبيهات التشغيلية فقط وتبقى SECURITY_ALERT مفعّلة إلزامياً داخل التطبيق (in_app).",
                                        "When off, only operational alerts stop. SECURITY_ALERT stays mandatory on in_app."
                                    ),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = semantic.warning
                                )
                            }
                            Switch(
                                checked = globalEnabled,
                                onCheckedChange = { globalEnabled = it },
                                modifier = Modifier.testTag("notif_global_enabled_switch")
                            )
                        }

                        HorizontalDivider()

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(pick("تنبيهات انتهاء الصلاحية", "Expiry Alerts"), fontWeight = FontWeight.Medium)
                            Switch(checked = expiryAlertsEnabled, onCheckedChange = { expiryAlertsEnabled = it })
                        }

                        OutlinedTextField(
                            value = leadDaysText,
                            onValueChange = { leadDaysText = it },
                            label = { Text(pick("أيام التنبيه قبل الانتهاء (مثال: 30, 15, 7, 1)", "Lead Days (e.g. 30, 15, 7, 1)")) },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(
                                value = reminderTime,
                                onValueChange = { reminderTime = it },
                                label = { Text(pick("وقت التذكير HH:MM", "Reminder HH:MM")) },
                                singleLine = true,
                                modifier = Modifier.weight(1f)
                            )
                            OutlinedTextField(
                                value = timezone,
                                onValueChange = { timezone = it },
                                label = { Text(pick("المنطقة الزمنية", "Timezone")) },
                                singleLine = true,
                                modifier = Modifier.weight(1f)
                            )
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(
                                value = quietStart,
                                onValueChange = { quietStart = it },
                                label = { Text(pick("بدء الهدوء HH:MM", "Quiet Start")) },
                                singleLine = true,
                                modifier = Modifier.weight(1f)
                            )
                            OutlinedTextField(
                                value = quietEnd,
                                onValueChange = { quietEnd = it },
                                label = { Text(pick("نهاية الهدوء HH:MM", "Quiet End")) },
                                singleLine = true,
                                modifier = Modifier.weight(1f)
                            )
                        }
                    }
                }

                // 12 Categories Card
                Card(shape = RoundedCornerShape(16.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Icon(Icons.Default.Security, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                            Text(pick("فئات الإشعارات (12 فئة)", "Categories (12)"), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                        }
                        Wave2bNotificationCatalog.CATEGORIES.forEach { cat ->
                            val isLocked = cat == Wave2bNotificationCatalog.LOCKED_CATEGORY
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.weight(1f)) {
                                    if (isLocked) Icon(Icons.Default.Lock, contentDescription = null, tint = semantic.warning, modifier = Modifier.size(16.dp))
                                    Text(Wave2bNotificationCatalog.categoryLabel(cat, isArabic), style = MaterialTheme.typography.bodyMedium)
                                }
                                Switch(
                                    checked = if (isLocked) true else (categoryDraft[cat] ?: true),
                                    onCheckedChange = { checked ->
                                        if (!isLocked) categoryDraft = categoryDraft + (cat to checked)
                                    },
                                    enabled = !isLocked
                                )
                            }
                        }
                    }
                }

                // 4 Channels Card (Fail-Closed honesty)
                Card(shape = RoundedCornerShape(16.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(pick("قنوات التوصيل (4 قنوات)", "Delivery Channels (4)"), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                        Text(
                            text = pick(
                                "القنوات الخارجية (email/sms/browser_push) تعمل بوضع Fail-Closed حتى تهيئة المزوّد خادمياً.",
                                "External channels (email/sms/browser_push) fail closed until server providers are configured."
                            ),
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        Wave2bNotificationCatalog.CHANNELS.forEach { ch ->
                            val isLocked = ch == Wave2bNotificationCatalog.LOCKED_CHANNEL
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.weight(1f)) {
                                    if (isLocked) Icon(Icons.Default.Lock, contentDescription = null, tint = semantic.warning, modifier = Modifier.size(16.dp))
                                    Text(Wave2bNotificationCatalog.channelLabel(ch, isArabic), style = MaterialTheme.typography.bodyMedium)
                                }
                                Switch(
                                    checked = if (isLocked) true else (channelDraft[ch] ?: false),
                                    onCheckedChange = { checked ->
                                        if (!isLocked) channelDraft = channelDraft + (ch to checked)
                                    },
                                    enabled = !isLocked
                                )
                            }
                        }
                    }
                }

                Button(
                    onClick = {
                        scope.launch {
                            val parsedDays = leadDaysText.split(',', ' ', ';')
                                .mapNotNull { it.trim().toIntOrNull() }
                                .filter { it in 0..365 }
                                .distinct()
                                .sortedDescending()
                                .ifEmpty { listOf(30, 15, 7, 1) }
                            viewModel.savePreferences(
                                uid = userUid,
                                accountingEntityId = activeAeId,
                                request = CloudUpdateNotificationPreferencesRequest(
                                    accountingEntityId = activeAeId,
                                    globalEnabled = globalEnabled,
                                    expiryAlertsEnabled = expiryAlertsEnabled,
                                    expiryLeadDays = parsedDays,
                                    reminderTimeLocal = reminderTime.trim().ifBlank { "09:00" },
                                    timezone = timezone.trim().ifBlank { "UTC" },
                                    quietHoursStart = quietStart.trim().takeIf { it.isNotEmpty() },
                                    clearQuietHoursStart = quietStart.isBlank(),
                                    quietHoursEnd = quietEnd.trim().takeIf { it.isNotEmpty() },
                                    clearQuietHoursEnd = quietEnd.isBlank(),
                                    categories = categoryDraft + (Wave2bNotificationCatalog.LOCKED_CATEGORY to true),
                                    channels = channelDraft + (Wave2bNotificationCatalog.LOCKED_CHANNEL to true)
                                )
                            )
                        }
                    },
                    enabled = !uiState.isSubmitting,
                    modifier = Modifier.fillMaxWidth().testTag("notif_save_preferences_button")
                ) {
                    if (uiState.isSubmitting) {
                        CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp, color = MaterialTheme.colorScheme.onPrimary)
                        Spacer(modifier = Modifier.width(8.dp))
                    }
                    Text(pick("حفظ التفضيلات", "Save Preferences"))
                }
            }
            Spacer(modifier = Modifier.height(24.dp))
        }
    }
}
