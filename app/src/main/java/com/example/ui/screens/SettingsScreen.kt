package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AddBusiness
import androidx.compose.material.icons.filled.CloudDone
import androidx.compose.material.icons.filled.CloudUpload
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.DirectionsCar
import androidx.compose.material.icons.filled.ErrorOutline
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Print
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Security
import androidx.compose.material.icons.filled.SupportAgent
import androidx.compose.material.icons.filled.WorkspacePremium
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.ScrollableTabRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Tab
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
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.example.data.prefs.AppLaunchMode
import com.example.data.repository.BusinessSizeProfile
import com.example.domain.model.AccountType
import com.example.domain.model.FiscalPeriodStatus
import com.example.domain.model.NormalBalance
import com.example.ui.components.CloudModeReadOnlyBanner
import com.example.ui.components.MizanDropdownField
import com.example.ui.components.MizanEmptyState
import com.example.ui.components.MizanSectionHeader
import com.example.ui.components.MizanStatusBadge
import com.example.ui.components.ProfileAndLogoCard
import com.example.ui.i18n.MizanStrings
import com.example.ui.theme.LocalMizanSemanticColors
import com.example.ui.theme.MizanMonoNumericStyle
import com.example.ui.viewmodel.DataImportViewModel
import com.example.ui.viewmodel.GovernanceCloudViewModel
import com.example.ui.viewmodel.MizanUiState
import com.example.ui.viewmodel.ThermalPrinterViewModel
import java.time.LocalDate

@Composable
fun SettingsScreen(
    state: MizanUiState,
    strings: MizanStrings,
    onSwitchCompany: (String) -> Unit,
    onOpenNewBlankCompanyWizard: () -> Unit,
    onUpdateBusinessProfile: (BusinessSizeProfile, String) -> Unit,
    onArchiveDemoCompanyWithPin: (String, String, () -> Unit) -> Unit,
    onToggleLanguage: () -> Unit,
    onToggleDarkTheme: () -> Unit,
    onCreateAccount: (String, String, String, AccountType, NormalBalance, String, () -> Unit) -> Unit,
    onToggleAccountActive: (String) -> Unit,
    onCreateCurrency: (String, String, String, String, Int, Int, () -> Unit) -> Unit,
    onUpdateDisplayScale: (String, Int) -> Unit,
    onAddExchangeRate: (String, String, String, String, () -> Unit) -> Unit,
    onUpdatePeriodStatus: (String, FiscalPeriodStatus) -> Unit,
    onOpenPlansScreen: () -> Unit = {},
    onOpenSupportScreen: () -> Unit = {},
    thermalPrinterViewModel: ThermalPrinterViewModel? = null,
    dataImportViewModel: DataImportViewModel? = null,
    onOpenCloudWorkspaces: () -> Unit = {},
    onCloudSignOut: () -> Unit = {},
    governanceCloudViewModel: GovernanceCloudViewModel? = null,
    userUid: String = ""
) {
    val semantic = LocalMizanSemanticColors.current
    val isCloudMode = state.launchMode == AppLaunchMode.CLOUD
    var selectedTab by remember { mutableIntStateOf(0) }
    var showNewAccount by remember { mutableStateOf(false) }
    var showNewCurrency by remember { mutableStateOf(false) }
    var showNewRate by remember { mutableStateOf(false) }
    var showPrinterSettings by remember { mutableStateOf(false) }
    var showDataImportWizard by remember { mutableStateOf(false) }
    var demoCompanyIdToArchive by remember { mutableStateOf<String?>(null) }

    val tabs = listOf(
        strings.pick("عام", "General"),
        strings.chartOfAccounts,
        strings.currenciesAndFx,
        strings.fiscalPeriods,
        strings.auditTrail
    )

    Column(
        modifier = Modifier
            .fillMaxSize()
            .testTag("settings_screen")
    ) {
        ScrollableTabRow(selectedTabIndex = selectedTab, edgePadding = 12.dp) {
            tabs.forEachIndexed { idx, label ->
                Tab(
                    selected = selectedTab == idx,
                    onClick = { selectedTab = idx },
                    text = { Text(label) },
                    modifier = Modifier
                        .heightIn(min = 44.dp)
                        .testTag("settings_tab_$idx")
                )
            }
        }

        when (selectedTab) {
            // 0: General (Company, Create Blank Company, Adaptive Size, Language, Theme)
            0 -> {
                LazyColumn(
                    contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 96.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    if (isCloudMode) {
                        item {
                            CloudModeReadOnlyBanner(
                                isArabic = state.isArabic,
                                customMessageAr = "التطبيق يعمل حالياً في الوضع السحابي (PostgreSQL REST). تم قفل تعديل الشركات المحلية والدليل والعملات والفترات داخل قاعدة الجهاز لمنع أي تضارب.",
                                customMessageEn = "App is in Cloud mode (PostgreSQL REST). Local Room company, chart-of-accounts, currency, and period edits are locked.",
                                actionLabel = strings.pick("إدارة المنشآت السحابية", "Manage Cloud Workspaces"),
                                onAction = onOpenCloudWorkspaces
                            )
                        }
                        item {
                            val cloudEntity = state.activeCloudEntity
                            Card(
                                shape = RoundedCornerShape(16.dp),
                                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.35f)),
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary.copy(alpha = 0.4f)),
                                modifier = Modifier.testTag("settings_active_cloud_entity_card")
                            ) {
                                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        Icon(Icons.Default.CloudDone, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                                        Text(
                                            text = strings.pick("المنشأة السحابية النشطة", "Active Cloud Entity"),
                                            style = MaterialTheme.typography.titleSmall
                                        )
                                    }
                                    Text(
                                        text = cloudEntity.entityName.ifBlank { cloudEntity.accountingEntityId },
                                        style = MaterialTheme.typography.titleMedium
                                    )
                                    Text(
                                        text = listOfNotNull(
                                            cloudEntity.baseCurrencyCode.takeIf { it.isNotBlank() },
                                            cloudEntity.entityProfileMode.takeIf { it.isNotBlank() },
                                            cloudEntity.roleCode.takeIf { it.isNotBlank() }
                                        ).joinToString(" • "),
                                        style = MizanMonoNumericStyle.copy(fontSize = 11.sp),
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        OutlinedButton(
                                            onClick = onOpenCloudWorkspaces,
                                            modifier = Modifier.weight(1f).testTag("settings_switch_cloud_entity_btn")
                                        ) {
                                            Text(strings.pick("تبديل المنشأة السحابية", "Switch Cloud Entity"), maxLines = 1)
                                        }
                                        TextButton(
                                            onClick = onCloudSignOut,
                                            modifier = Modifier.weight(1f).testTag("settings_cloud_signout_btn")
                                        ) {
                                            Text(strings.pick("تسجيل الخروج السحابي", "Cloud Sign Out"), maxLines = 1, color = semantic.negative)
                                        }
                                    }
                                }
                            }
                        }
                    }

                    item {
                        MizanSectionHeader(title = strings.activeCompany)
                        Spacer(Modifier.padding(4.dp))
                        Card(
                            shape = RoundedCornerShape(16.dp),
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                        ) {
                            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                Button(
                                    onClick = onOpenNewBlankCompanyWizard,
                                    enabled = !isCloudMode,
                                    modifier = Modifier.fillMaxWidth().testTag("btn_create_blank_company_from_settings")
                                ) {
                                    Icon(Icons.Default.AddBusiness, contentDescription = null)
                                    Spacer(Modifier.width(8.dp))
                                    Text(strings.pick("+ إنشاء منشأة جديدة فارغة من الصفر", "+ Create New Blank Company"))
                                }

                                state.companies.forEach { company ->
                                    val active = company.id == state.activeCompanyId
                                    Surface(
                                        onClick = { if (!isCloudMode) onSwitchCompany(company.id) },
                                        enabled = !isCloudMode,
                                        shape = RoundedCornerShape(12.dp),
                                        color = if (active) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.4f),
                                        border = BorderStroke(
                                            1.dp,
                                            if (active) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant
                                        ),
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .testTag("company_option_${company.baseCurrencyCode}")
                                    ) {
                                        Row(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .padding(12.dp),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Column(modifier = Modifier.weight(1f)) {
                                                Text(
                                                    text = if (state.isArabic) company.legalNameAr else company.legalNameEn,
                                                    style = MaterialTheme.typography.titleSmall
                                                )
                                                Text(
                                                    text = "${company.baseCurrencyCode} • ${if (company.isDemo) strings.pick("وضع تجريبي", "Demo") else strings.pick("منشأة حقيقية", "Real")}",
                                                    style = MizanMonoNumericStyle.copy(fontSize = 11.sp),
                                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                                )
                                            }
                                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                                if (company.isDemo) {
                                                    TextButton(
                                                        onClick = { demoCompanyIdToArchive = company.id },
                                                        enabled = !isCloudMode
                                                    ) {
                                                        Icon(Icons.Default.DeleteOutline, contentDescription = strings.pick("حذف التجريبية", "Archive Demo"), tint = semantic.negative)
                                                    }
                                                }
                                                if (active) {
                                                    MizanStatusBadge(
                                                        label = strings.pick("نشط", "Active"),
                                                        containerColor = MaterialTheme.colorScheme.primary,
                                                        contentColor = MaterialTheme.colorScheme.onPrimary
                                                    )
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    // User Profile Avatar & Active Company Logo (OD-2026-12-13-04)
                    item {
                        ProfileAndLogoCard(state = state, strings = strings)
                    }

                    // Adaptive Business Size & Module Profile Selector
                    item {
                        val currentProfile = BusinessSizeProfile.fromDbValue(state.activeCompany?.businessSize)
                        MizanSectionHeader(
                            title = strings.pick("حجم النشاط وتكيّف الوحدات", "Business Size & Adaptive Modules"),
                            subtitle = strings.pick("يمكنك التوسّع وتغيير حجم نشاطك وتفعيل كل الوحدات في أي وقت", "Expand or adjust active modules anytime")
                        )
                        Spacer(Modifier.padding(4.dp))
                        Card(
                            shape = RoundedCornerShape(16.dp),
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                        ) {
                            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                if (!isCloudMode) {
                                    MizanDropdownField(
                                        label = strings.pick("ملف النشاط الحالي", "Current Profile"),
                                        selectedText = if (state.isArabic) currentProfile.titleAr else currentProfile.titleEn,
                                        options = BusinessSizeProfile.entries,
                                        optionLabel = { if (state.isArabic) it.titleAr else it.titleEn },
                                        onSelect = { profile ->
                                            onUpdateBusinessProfile(profile, profile.defaultModulesCsv)
                                        }
                                    )
                                } else {
                                    OutlinedTextField(
                                        value = if (state.isArabic) currentProfile.titleAr else currentProfile.titleEn,
                                        onValueChange = {},
                                        readOnly = true,
                                        enabled = false,
                                        label = { Text(strings.pick("ملف النشاط المحلي (مقفل في السحابة)", "Local Profile (Locked in Cloud)")) },
                                        modifier = Modifier.fillMaxWidth()
                                    )
                                }
                                Text(
                                    text = currentProfile.subtitleAr,
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                                val activeMods = state.activeCompany?.enabledModulesCsv.orEmpty().split(",").map { it.trim() }.filter { it.isNotBlank() }.toSet()
                                val rentalsEnabled = activeMods.contains("rentals") || currentProfile == BusinessSizeProfile.RENTAL_FLEET || currentProfile == BusinessSizeProfile.ENTERPRISE
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.weight(1f)) {
                                        Icon(Icons.Default.DirectionsCar, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                                        Column {
                                            Text(strings.pick("تفعيل وحدة الإيجارات والتأجير التمليكي", "Enable Rentals & Lease-to-Own Module"), style = MaterialTheme.typography.titleSmall)
                                            Text(
                                                strings.pick("تأجير السيارات والعقارات والدراجات والمعدات والتمليك", "Vehicles, real estate, motorcycles, equipment & Lease-to-Own"),
                                                style = MaterialTheme.typography.bodySmall,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant
                                            )
                                        }
                                    }
                                    Switch(
                                        checked = rentalsEnabled,
                                        enabled = !isCloudMode,
                                        onCheckedChange = { enable ->
                                            if (!isCloudMode) {
                                                val next = if (enable) activeMods + "rentals" else activeMods - "rentals"
                                                onUpdateBusinessProfile(currentProfile, next.joinToString(","))
                                            }
                                        },
                                        modifier = Modifier.testTag("settings_toggle_rentals_module")
                                    )
                                }
                            }
                        }
                    }

                    // Commercial Subscriptions & Support Shortcuts
                    item {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            FilledTonalButton(
                                onClick = onOpenPlansScreen,
                                modifier = Modifier.weight(1f).testTag("settings_open_plans_btn")
                            ) {
                                Icon(Icons.Default.WorkspacePremium, contentDescription = null)
                                Spacer(Modifier.width(6.dp))
                                Text(strings.pick("الباقات والاشتراك", "Plans & Pro"))
                            }
                            OutlinedButton(
                                onClick = onOpenSupportScreen,
                                modifier = Modifier.weight(1f).testTag("settings_open_support_btn")
                            ) {
                                Icon(Icons.Default.SupportAgent, contentDescription = null)
                                Spacer(Modifier.width(6.dp))
                                Text(strings.pick("الدعم الفني", "Support"))
                            }
                        }
                    }

                    // Thermal Printers (BT / LAN 9100 / USB) & Excel/CSV Import Wizard
                    if (thermalPrinterViewModel != null || dataImportViewModel != null) {
                        item {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                if (thermalPrinterViewModel != null) {
                                    FilledTonalButton(
                                        onClick = { showPrinterSettings = true },
                                        modifier = Modifier.weight(1f).testTag("settings_open_printers_btn")
                                    ) {
                                        Icon(Icons.Default.Print, contentDescription = null)
                                        Spacer(Modifier.width(6.dp))
                                        Text(strings.pick("الطابعات الحرارية", "Thermal Printers"), maxLines = 1)
                                    }
                                }
                                if (dataImportViewModel != null) {
                                    OutlinedButton(
                                        onClick = { showDataImportWizard = true },
                                        enabled = !isCloudMode,
                                        modifier = Modifier.weight(1f).testTag("settings_open_import_btn")
                                    ) {
                                        Icon(Icons.Default.CloudUpload, contentDescription = null)
                                        Spacer(Modifier.width(6.dp))
                                        Text(strings.pick("استيراد Excel/CSV", "Import Excel/CSV"), maxLines = 1)
                                    }
                                }
                            }
                        }
                    }

                    item {
                        MizanSectionHeader(title = strings.appearanceAndLang)
                        Spacer(Modifier.padding(4.dp))
                        Card(
                            shape = RoundedCornerShape(16.dp),
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                        ) {
                            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column {
                                        Text(strings.pick("لغة الواجهة واتجاه النص", "App Language & Direction"), style = MaterialTheme.typography.titleSmall)
                                        Text(
                                            text = if (state.isArabic) "العربية (RTL)" else "English (LTR)",
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                    FilledTonalButton(
                                        onClick = onToggleLanguage,
                                        modifier = Modifier.testTag("settings_toggle_lang")
                                    ) {
                                        Text(if (state.isArabic) "Switch to EN" else "التحويل للعربية")
                                    }
                                }
                                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(strings.darkThemeLabel, style = MaterialTheme.typography.titleSmall)
                                    Switch(
                                        checked = state.isDarkTheme,
                                        onCheckedChange = { onToggleDarkTheme() },
                                        modifier = Modifier.testTag("settings_toggle_theme")
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // 1: Chart of Accounts
            1 -> {
                LazyColumn(
                    contentPadding = PaddingValues(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    if (isCloudMode) {
                        item { CloudModeReadOnlyBanner(isArabic = state.isArabic) }
                    }
                    item {
                        FilledTonalButton(
                            onClick = { showNewAccount = true },
                            enabled = !isCloudMode,
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("btn_new_account")
                        ) {
                            Icon(Icons.Default.Add, contentDescription = null)
                            Spacer(Modifier.width(6.dp))
                            Text(strings.newAccount)
                        }
                    }
                    items(state.core.accounts, key = { it.id }) { acc ->
                        Card(
                            shape = RoundedCornerShape(14.dp),
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(14.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                        Text(acc.code, style = MizanMonoNumericStyle.copy(fontSize = 13.sp), color = MaterialTheme.colorScheme.primary)
                                        MizanStatusBadge(
                                            label = strings.accountTypeLabel(acc.accountType),
                                            containerColor = MaterialTheme.colorScheme.secondaryContainer,
                                            contentColor = MaterialTheme.colorScheme.onSecondaryContainer
                                        )
                                        MizanStatusBadge(
                                            label = acc.currencyCode,
                                            containerColor = semantic.infoContainer,
                                            contentColor = semantic.info
                                        )
                                    }
                                    Text(if (state.isArabic) acc.nameAr else acc.nameEn, style = MaterialTheme.typography.bodyMedium)
                                }
                                Switch(
                                    checked = acc.isActive,
                                    enabled = !isCloudMode,
                                    onCheckedChange = { if (!isCloudMode) onToggleAccountActive(acc.id) }
                                )
                            }
                        }
                    }
                }
            }

            // 2: Currencies & Exchange Rates
            2 -> {
                LazyColumn(
                    contentPadding = PaddingValues(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    if (isCloudMode) {
                        item { CloudModeReadOnlyBanner(isArabic = state.isArabic) }
                    }
                    item {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            FilledTonalButton(onClick = { showNewCurrency = true }, enabled = !isCloudMode, modifier = Modifier.weight(1f)) {
                                Icon(Icons.Default.Add, contentDescription = null)
                                Spacer(Modifier.width(4.dp))
                                Text(strings.newCurrency)
                            }
                            FilledTonalButton(onClick = { showNewRate = true }, enabled = !isCloudMode, modifier = Modifier.weight(1f)) {
                                Icon(Icons.Default.Add, contentDescription = null)
                                Spacer(Modifier.width(4.dp))
                                Text(strings.updateRate)
                            }
                        }
                    }
                    items(state.core.currencies, key = { "${it.companyId}_${it.code}" }) { cur ->
                        Card(
                            shape = RoundedCornerShape(14.dp),
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(14.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                        Text("${cur.code} (${cur.symbol})", style = MizanMonoNumericStyle.copy(fontSize = 14.sp), color = MaterialTheme.colorScheme.primary)
                                        if (cur.isBase) {
                                            MizanStatusBadge(strings.pick("أساس", "BASE"), semantic.positiveContainer, semantic.positive)
                                        }
                                    }
                                    Text(if (state.isArabic) cur.nameAr else cur.nameEn, style = MaterialTheme.typography.bodySmall)
                                    Text(
                                        text = "storage=${cur.minorUnitScale} • display=${cur.displayScale}",
                                        style = MizanMonoNumericStyle.copy(fontSize = 11.sp),
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                OutlinedButton(
                                    enabled = !isCloudMode,
                                    onClick = {
                                        val nextDisp = if (cur.displayScale == cur.minorUnitScale) 0 else cur.minorUnitScale
                                        onUpdateDisplayScale(cur.code, nextDisp)
                                    }
                                ) {
                                    Text("Disp: ${cur.displayScale}")
                                }
                            }
                        }
                    }
                    item {
                        MizanSectionHeader(title = strings.pick("مراجعات أسعار الصرف (Direct Quote)", "Append-Only Exchange Rate Revisions"))
                    }
                    items(state.core.exchangeRates, key = { it.id }) { rate ->
                        Card(
                            shape = RoundedCornerShape(14.dp),
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                        ) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(14.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column {
                                    Text("${rate.fromCurrency} → ${rate.toCurrency} (rev #${rate.revision})", style = MizanMonoNumericStyle.copy(fontSize = 13.sp))
                                    Text("${rate.effectiveDate} • ${rate.source}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                Text(rate.rate, style = MizanMonoNumericStyle.copy(fontSize = 15.sp), color = MaterialTheme.colorScheme.primary)
                            }
                        }
                    }
                }
            }

            // 3: Fiscal Periods
            3 -> {
                LazyColumn(
                    contentPadding = PaddingValues(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    if (isCloudMode) {
                        item { CloudModeReadOnlyBanner(isArabic = state.isArabic) }
                    }
                    items(state.core.fiscalPeriods, key = { it.id }) { period ->
                        val (bg, fg) = when (period.status) {
                            "open" -> semantic.positiveContainer to semantic.positive
                            "closed" -> semantic.warningContainer to semantic.warning
                            else -> semantic.negativeContainer to semantic.negative
                        }
                        Card(
                            shape = RoundedCornerShape(16.dp),
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                        ) {
                            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                    Text("${period.code} — ${if (state.isArabic) period.nameAr else period.nameEn}", style = MaterialTheme.typography.titleSmall)
                                    MizanStatusBadge(strings.periodStatusLabel(period.status), bg, fg)
                                }
                                Text("${period.startDate} .. ${period.endDate}", style = MizanMonoNumericStyle.copy(fontSize = 12.sp), color = MaterialTheme.colorScheme.onSurfaceVariant)
                                if (period.status != "locked") {
                                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
                                        if (period.status == "open") {
                                            OutlinedButton(
                                                onClick = { onUpdatePeriodStatus(period.id, FiscalPeriodStatus.CLOSED) },
                                                enabled = !isCloudMode
                                            ) {
                                                Text(strings.pick("إغلاق الفترة", "Close"))
                                            }
                                        } else {
                                            OutlinedButton(
                                                onClick = { onUpdatePeriodStatus(period.id, FiscalPeriodStatus.OPEN) },
                                                enabled = !isCloudMode
                                            ) {
                                                Text(strings.pick("إعادة فتح", "Reopen"))
                                            }
                                        }
                                        Button(
                                            onClick = { onUpdatePeriodStatus(period.id, FiscalPeriodStatus.LOCKED) },
                                            enabled = !isCloudMode
                                        ) {
                                            Icon(Icons.Default.Lock, contentDescription = null)
                                            Spacer(Modifier.width(4.dp))
                                            Text(strings.pick("قفل نهائي", "Lock"))
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // 4: Immutable Audit Trail
            4 -> {
                if (isCloudMode && governanceCloudViewModel != null) {
                    CloudAuditEventsTab(
                        state = state,
                        strings = strings,
                        viewModel = governanceCloudViewModel,
                        userUid = userUid
                    )
                } else if (isCloudMode) {
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(16.dp)
                            .testTag("cloud_audit_unavailable")
                    ) {
                        CloudModeReadOnlyBanner(
                            isArabic = state.isArabic,
                            customMessageAr = "سجل التدقيق السحابي غير متاح مؤقتاً؛ تم إخفاء سجلات الجهاز المحلية في الوضع السحابي.",
                            customMessageEn = "Cloud Audit Events are unavailable; local Room logs are hidden in Cloud mode."
                        )
                    }
                } else {
                    LazyColumn(
                        contentPadding = PaddingValues(16.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                        modifier = Modifier.testTag("local_audit_list")
                    ) {
                        items(state.core.auditLogs, key = { it.id }) { log ->
                            Card(
                                shape = RoundedCornerShape(14.dp),
                                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                            ) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                        MizanStatusBadge(
                                            label = log.action.uppercase(),
                                            containerColor = MaterialTheme.colorScheme.primaryContainer,
                                            contentColor = MaterialTheme.colorScheme.onPrimaryContainer
                                        )
                                        Text(log.entityTable, style = MizanMonoNumericStyle.copy(fontSize = 11.sp), color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    }
                                    Text(log.summary, style = MaterialTheme.typography.bodySmall)
                                    Text(log.createdAt.take(19), style = MizanMonoNumericStyle.copy(fontSize = 10.sp), color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (showNewAccount) {
        var code by remember { mutableStateOf("") }
        var nameAr by remember { mutableStateOf("") }
        var nameEn by remember { mutableStateOf("") }
        var type by remember { mutableStateOf(AccountType.EXPENSE) }
        var currencyCode by remember { mutableStateOf(state.baseCurrency?.code.orEmpty()) }

        Dialog(onDismissRequest = { showNewAccount = false }) {
            Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface) {
                Column(
                    modifier = Modifier
                        .verticalScroll(rememberScrollState())
                        .padding(18.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Text(strings.newAccount, style = MaterialTheme.typography.titleLarge)
                    OutlinedTextField(code, { code = it }, label = { Text(strings.pick("رقم الحساب", "Account Code")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(nameAr, { nameAr = it }, label = { Text(strings.pick("الاسم بالعربية", "Arabic Name")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(nameEn, { nameEn = it }, label = { Text(strings.pick("الاسم بالإنجليزية", "English Name")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    MizanDropdownField(
                        label = strings.pick("نوع الحساب", "Account Type"),
                        selectedText = strings.accountTypeLabel(type.dbValue),
                        options = AccountType.entries,
                        optionLabel = { strings.accountTypeLabel(it.dbValue) },
                        onSelect = { type = it }
                    )
                    MizanDropdownField(
                        label = strings.pick("العملة", "Currency"),
                        selectedText = currencyCode,
                        options = state.core.currencies,
                        optionLabel = { "${it.code} — ${if (state.isArabic) it.nameAr else it.nameEn}" },
                        onSelect = { currencyCode = it.code }
                    )
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                        TextButton(onClick = { showNewAccount = false }) { Text(strings.cancel) }
                        Spacer(Modifier.width(8.dp))
                        Button(
                            onClick = {
                                val normal = when (type) {
                                    AccountType.ASSET, AccountType.EXPENSE, AccountType.FX_POSITION -> NormalBalance.DEBIT
                                    AccountType.LIABILITY, AccountType.EQUITY, AccountType.REVENUE -> NormalBalance.CREDIT
                                }
                                onCreateAccount(code, nameAr, nameEn, type, normal, currencyCode) { showNewAccount = false }
                            },
                            enabled = code.isNotBlank() && nameAr.isNotBlank()
                        ) { Text(strings.save) }
                    }
                }
            }
        }
    }

    if (showNewCurrency) {
        var code by remember { mutableStateOf("") }
        var nameAr by remember { mutableStateOf("") }
        var nameEn by remember { mutableStateOf("") }
        var symbol by remember { mutableStateOf("") }
        var minorScale by remember { mutableStateOf("2") }

        Dialog(onDismissRequest = { showNewCurrency = false }) {
            Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface) {
                Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(strings.newCurrency, style = MaterialTheme.typography.titleLarge)
                    OutlinedTextField(code, { code = it.uppercase() }, label = { Text("ISO Code (e.g. EUR, AED)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(nameAr, { nameAr = it }, label = { Text(strings.pick("الاسم بالعربية", "Arabic Name")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(nameEn, { nameEn = it }, label = { Text(strings.pick("الاسم بالإنجليزية", "English Name")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(symbol, { symbol = it }, label = { Text(strings.pick("الرمز", "Symbol")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(minorScale, { minorScale = it }, label = { Text("Minor Unit Scale (0..6)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                        TextButton(onClick = { showNewCurrency = false }) { Text(strings.cancel) }
                        Spacer(Modifier.width(8.dp))
                        Button(
                            onClick = {
                                val s = minorScale.toIntOrNull()?.coerceIn(0, 6) ?: 2
                                onCreateCurrency(code, nameAr, nameEn, symbol, s, s) { showNewCurrency = false }
                            },
                            enabled = code.length == 3
                        ) { Text(strings.save) }
                    }
                }
            }
        }
    }

    if (showNewRate) {
        val baseCode = state.baseCurrency?.code.orEmpty()
        val foreignCurrencies = state.core.currencies.filter { it.code != baseCode }
        var fromCode by remember { mutableStateOf(foreignCurrencies.firstOrNull()?.code ?: "USD") }
        var rateText by remember { mutableStateOf("1.000000") }
        var effectiveDate by remember { mutableStateOf(LocalDate.now().toString()) }

        Dialog(onDismissRequest = { showNewRate = false }) {
            Surface(shape = RoundedCornerShape(20.dp), color = MaterialTheme.colorScheme.surface) {
                Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(strings.updateRate, style = MaterialTheme.typography.titleLarge)
                    MizanDropdownField(
                        label = strings.pick("من العملة", "Foreign Currency"),
                        selectedText = fromCode,
                        options = foreignCurrencies,
                        optionLabel = { "${it.code} → $baseCode" },
                        onSelect = { fromCode = it.code }
                    )
                    OutlinedTextField(rateText, { rateText = it }, label = { Text("Direct Quote ($baseCode / $fromCode)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(effectiveDate, { effectiveDate = it }, label = { Text(strings.pick("تاريخ السريان", "Effective Date")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                        TextButton(onClick = { showNewRate = false }) { Text(strings.cancel) }
                        Spacer(Modifier.width(8.dp))
                        Button(
                            onClick = { onAddExchangeRate(fromCode, baseCode, effectiveDate, rateText) { showNewRate = false } },
                            enabled = rateText.isNotBlank() && fromCode != baseCode
                        ) { Text(strings.save) }
                    }
                }
            }
        }
    }

    demoCompanyIdToArchive?.let { targetId ->
        var pinInput by remember(targetId) { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { demoCompanyIdToArchive = null },
            title = { Text(strings.pick("تأكيد إزالة المنشأة التجريبية", "Confirm Demo Company Archive")) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        text = strings.pick(
                            "لحماية سجلات الأستاذ، أدخل رمز PIN الخاص بالمالك (الافتراضي في التجريبي 1111) لأرشفة وإخفاء هذه المنشأة التجريبية.",
                            "Enter Owner PIN (default demo PIN is 1111) to archive and hide this demo company."
                        ),
                        style = MaterialTheme.typography.bodySmall
                    )
                    OutlinedTextField(
                        value = pinInput,
                        onValueChange = { pinInput = it },
                        label = { Text(strings.pick("رمز PIN", "Owner PIN")) },
                        visualTransformation = PasswordVisualTransformation(),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        onArchiveDemoCompanyWithPin(targetId, pinInput) { demoCompanyIdToArchive = null }
                    },
                    enabled = pinInput.length >= 4
                ) { Text(strings.confirm) }
            },
            dismissButton = { TextButton(onClick = { demoCompanyIdToArchive = null }) { Text(strings.cancel) } }
        )
    }

    if (showPrinterSettings && thermalPrinterViewModel != null) {
        ThermalPrinterSettingsSheet(
            state = state,
            strings = strings,
            printerViewModel = thermalPrinterViewModel,
            onDismiss = { showPrinterSettings = false }
        )
    }

    if (showDataImportWizard && dataImportViewModel != null) {
        DataImportWizardSheet(
            state = state,
            strings = strings,
            importViewModel = dataImportViewModel,
            onDismiss = { showDataImportWizard = false }
        )
    }
}

@Composable
private fun CloudAuditEventsTab(
    state: MizanUiState,
    strings: MizanStrings,
    viewModel: GovernanceCloudViewModel,
    userUid: String
) {
    val semantic = LocalMizanSemanticColors.current
    val cloudState by viewModel.uiState.collectAsState()
    val activeEntityId = state.activeCloudEntity.accountingEntityId

    LaunchedEffect(activeEntityId, userUid) {
        viewModel.launchLoadAuditEvents(
            company = state.activeCompany,
            accountingEntityId = activeEntityId,
            uid = userUid,
            launchMode = state.launchMode,
            activeCloudEntity = state.activeCloudEntity,
            limit = cloudState.auditLimit,
            offset = 0,
            refreshContextAndRbac = true
        )
    }

    val canReadAudit = !cloudState.hasLoadedPermissions() || cloudState.hasPermission("audit_event.read")
    val isForbidden = (cloudState.hasLoadedPermissions() && !canReadAudit) || cloudState.auditErrorCode == "FORBIDDEN"

    LazyColumn(
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 96.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        modifier = Modifier
            .fillMaxSize()
            .testTag("cloud_audit_list")
    ) {
        item {
            Card(
                shape = RoundedCornerShape(16.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.45f)),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary.copy(alpha = 0.25f)),
                modifier = Modifier.fillMaxWidth().testTag("cloud_audit_header")
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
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
                            Icon(Icons.Default.Security, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                            Column {
                                Text(
                                    text = strings.pick("سجل التدقيق السحابي (للقراءة فقط)", "Cloud Audit Events (Read-Only)"),
                                    style = MaterialTheme.typography.titleSmall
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
                                viewModel.launchLoadAuditEvents(
                                    company = state.activeCompany,
                                    accountingEntityId = activeEntityId,
                                    uid = userUid,
                                    launchMode = state.launchMode,
                                    activeCloudEntity = state.activeCloudEntity,
                                    limit = cloudState.auditLimit,
                                    offset = cloudState.auditOffset,
                                    refreshContextAndRbac = true
                                )
                            },
                            enabled = !cloudState.isLoadingAudit,
                            modifier = Modifier
                                .heightIn(min = 44.dp)
                                .testTag("cloud_audit_refresh_btn")
                        ) {
                            Icon(Icons.Default.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text(strings.pick("تحديث", "Refresh"))
                        }
                    }
                    if (cloudState.hasLoadedPermissions()) {
                        val roleLabel = cloudState.effectiveRoleCode ?: "—"
                        val catalogInfo = cloudState.rbacCatalog?.let {
                            " • ${it.actorPermissions.size}/${it.canonicalCount}"
                        }.orEmpty()
                        Text(
                            text = "${strings.pick("الدور الفعلي", "Role")}: $roleLabel$catalogInfo",
                            style = MizanMonoNumericStyle.copy(fontSize = 11.sp),
                            color = MaterialTheme.colorScheme.onPrimaryContainer,
                            modifier = Modifier.testTag("cloud_audit_rbac_summary")
                        )
                    }
                }
            }
        }

        if (!cloudState.guardErrorMessage.isNullOrBlank()) {
            item {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = semantic.negativeContainer,
                    border = BorderStroke(1.dp, semantic.negative.copy(alpha = 0.4f)),
                    modifier = Modifier.fillMaxWidth().testTag("cloud_audit_guard_error")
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

        if (cloudState.isLoadingAudit) {
            item {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 24.dp)
                        .testTag("cloud_audit_loading"),
                    horizontalArrangement = Arrangement.Center,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    CircularProgressIndicator(modifier = Modifier.size(24.dp), strokeWidth = 2.dp)
                    Spacer(Modifier.width(10.dp))
                    Text(strings.pick("جارٍ تحميل سجل التدقيق من الخادم...", "Loading audit events from server..."))
                }
            }
        } else if (isForbidden) {
            item {
                Card(
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = semantic.warningContainer.copy(alpha = 0.65f)),
                    border = BorderStroke(1.dp, semantic.warning.copy(alpha = 0.4f)),
                    modifier = Modifier.fillMaxWidth().testTag("cloud_audit_forbidden")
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
                                "دورك الحالي لا يملك صلاحية audit_event.read لعرض سجل التدقيق السحابي.",
                                "Your current role lacks audit_event.read permission to view Cloud Audit Events."
                            ),
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                }
            }
        } else if (!cloudState.auditErrorMessage.isNullOrBlank()) {
            item {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = semantic.negativeContainer,
                    border = BorderStroke(1.dp, semantic.negative.copy(alpha = 0.4f)),
                    modifier = Modifier.fillMaxWidth().testTag("cloud_audit_error")
                ) {
                    Row(
                        modifier = Modifier.padding(12.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(Icons.Default.ErrorOutline, contentDescription = null, tint = semantic.negative)
                        Text(
                            text = "${cloudState.auditErrorCode ?: "ERROR"}: ${cloudState.auditErrorMessage}",
                            style = MaterialTheme.typography.bodySmall,
                            color = semantic.negative
                        )
                    }
                }
            }
        } else if (cloudState.auditEvents.isEmpty()) {
            item {
                MizanEmptyState(
                    icon = Icons.Default.Security,
                    title = strings.pick("لا توجد أحداث تدقيق", "No audit events"),
                    subtitle = strings.pick("لم تُسجّل أحداث تدقيق لهذه المنشأة السحابية بعد.", "No audit events recorded for this cloud entity yet."),
                    modifier = Modifier.testTag("cloud_audit_empty")
                )
            }
        } else {
            items(cloudState.auditEvents, key = { it.id }) { ev ->
                Card(
                    shape = RoundedCornerShape(14.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth().testTag("cloud_audit_event_${ev.id}")
                ) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            MizanStatusBadge(
                                label = ev.action.uppercase(),
                                containerColor = MaterialTheme.colorScheme.primaryContainer,
                                contentColor = MaterialTheme.colorScheme.onPrimaryContainer
                            )
                            Text(
                                text = ev.entityTable,
                                style = MizanMonoNumericStyle.copy(fontSize = 11.sp),
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        if (!ev.documentNumber.isNullOrBlank()) {
                            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                                Text(
                                    text = ev.documentNumber,
                                    style = MizanMonoNumericStyle.copy(fontSize = 12.sp),
                                    color = MaterialTheme.colorScheme.primary
                                )
                            }
                        }
                        Text(ev.summary, style = MaterialTheme.typography.bodySmall)
                        Text(
                            text = "${ev.actorName.ifBlank { ev.actorUserId.take(8) }} (${ev.actorRole})",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                                Text(
                                    text = ev.createdAtUtc.take(19).replace('T', ' '),
                                    style = MizanMonoNumericStyle.copy(fontSize = 10.sp),
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                            if (!ev.requestId.isNullOrBlank()) {
                                CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                                    Text(
                                        text = "req:${ev.requestId.take(12)}",
                                        style = MizanMonoNumericStyle.copy(fontSize = 10.sp),
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        if (!isForbidden && (cloudState.auditTotalCount > cloudState.auditLimit || cloudState.auditOffset > 0)) {
            item {
                val hasPrev = cloudState.auditOffset > 0
                val hasNext = cloudState.auditOffset + cloudState.auditEvents.size < cloudState.auditTotalCount
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 6.dp)
                        .testTag("cloud_audit_pagination"),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    OutlinedButton(
                        onClick = {
                            viewModel.launchLoadAuditEvents(
                                company = state.activeCompany,
                                accountingEntityId = activeEntityId,
                                uid = userUid,
                                launchMode = state.launchMode,
                                activeCloudEntity = state.activeCloudEntity,
                                limit = cloudState.auditLimit,
                                offset = (cloudState.auditOffset - cloudState.auditLimit).coerceAtLeast(0),
                                refreshContextAndRbac = false
                            )
                        },
                        enabled = hasPrev && !cloudState.isLoadingAudit,
                        modifier = Modifier.heightIn(min = 44.dp).testTag("cloud_audit_prev_btn")
                    ) {
                        Text(strings.pick("السابق", "Previous"))
                    }
                    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                        val from = if (cloudState.auditEvents.isEmpty()) 0 else cloudState.auditOffset + 1
                        val to = cloudState.auditOffset + cloudState.auditEvents.size
                        Text(
                            text = "$from–$to / ${cloudState.auditTotalCount}",
                            style = MizanMonoNumericStyle.copy(fontSize = 12.sp),
                            modifier = Modifier.testTag("cloud_audit_page_info")
                        )
                    }
                    OutlinedButton(
                        onClick = {
                            viewModel.launchLoadAuditEvents(
                                company = state.activeCompany,
                                accountingEntityId = activeEntityId,
                                uid = userUid,
                                launchMode = state.launchMode,
                                activeCloudEntity = state.activeCloudEntity,
                                limit = cloudState.auditLimit,
                                offset = cloudState.auditOffset + cloudState.auditLimit,
                                refreshContextAndRbac = false
                            )
                        },
                        enabled = hasNext && !cloudState.isLoadingAudit,
                        modifier = Modifier.heightIn(min = 44.dp).testTag("cloud_audit_next_btn")
                    ) {
                        Text(strings.pick("التالي", "Next"))
                    }
                }
            }
        }
    }
}

