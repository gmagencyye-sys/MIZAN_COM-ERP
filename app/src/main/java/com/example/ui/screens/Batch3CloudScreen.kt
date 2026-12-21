package com.example.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.ScrollableTabRow
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.data.cloud.RestBatch3PeriodSummary
import com.example.data.cloud.RestCommandOutcome
import com.example.data.local.entity.CompanyEntity
import com.example.data.prefs.ActiveCloudEntityState
import com.example.data.prefs.AppLaunchMode
import com.example.ui.theme.MizanMonoNumericStyle
import com.example.ui.viewmodel.Batch3CloudUiState
import com.example.ui.viewmodel.Batch3CloudViewModel
import kotlinx.coroutines.launch
import java.math.BigDecimal
import java.math.BigInteger

private val BATCH3_POS_INT_REGEX = Regex("^[1-9]\\d*$")
private val BATCH3_NON_NEG_INT_REGEX = Regex("^(0|[1-9]\\d*)$")
private val BATCH3_SIGNED_NON_ZERO_INT_REGEX = Regex("^-?[1-9]\\d*$")
private val BATCH3_SIGNED_INT_REGEX = Regex("^(0|-?[1-9]\\d*)$")
private val BATCH3_FX_RATE_REGEX = Regex("^(0|[1-9]\\d*)(\\.\\d{1,6})?$")
private val BATCH3_ISO_DATE_REGEX = Regex("^\\d{4}-\\d{2}-\\d{2}$")
private val BATCH3_UUID_REGEX = Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")

internal fun isBatch3PositiveMinor(raw: String): Boolean {
    val clean = raw.trim()
    if (!BATCH3_POS_INT_REGEX.matches(clean)) return false
    return runCatching { BigInteger(clean) > BigInteger.ZERO }.getOrDefault(false)
}

internal fun isBatch3NonNegMinor(raw: String): Boolean {
    val clean = raw.trim()
    if (!BATCH3_NON_NEG_INT_REGEX.matches(clean)) return false
    return runCatching { BigInteger(clean) >= BigInteger.ZERO }.getOrDefault(false)
}

internal fun isBatch3SignedNonZeroMinor(raw: String): Boolean {
    val clean = raw.trim()
    if (!BATCH3_SIGNED_NON_ZERO_INT_REGEX.matches(clean)) return false
    return runCatching { BigInteger(clean) != BigInteger.ZERO }.getOrDefault(false)
}

internal fun isBatch3SignedMinor(raw: String): Boolean {
    val clean = raw.trim()
    if (!BATCH3_SIGNED_INT_REGEX.matches(clean)) return false
    return runCatching { BigInteger(clean); true }.getOrDefault(false)
}

internal fun isBatch3FxRate(raw: String): Boolean {
    val clean = raw.trim()
    if (!BATCH3_FX_RATE_REGEX.matches(clean)) return false
    return runCatching { BigDecimal(clean) > BigDecimal.ZERO }.getOrDefault(false)
}

internal fun isBatch3IsoDate(raw: String): Boolean = BATCH3_ISO_DATE_REGEX.matches(raw.trim())

internal fun isBatch3Uuid(raw: String): Boolean = BATCH3_UUID_REGEX.matches(raw.trim())

internal fun batch3Periods(state: Batch3CloudUiState): List<RestBatch3PeriodSummary> =
    state.fiscalPeriods.ifEmpty {
        state.entityContext?.fiscalPeriods?.map {
            RestBatch3PeriodSummary(
                id = it.id,
                periodCode = it.periodCode,
                startDate = it.startDate,
                endDate = it.endDate,
                status = it.status,
                closeVersion = 0
            )
        }.orEmpty()
    }

internal fun batch3CurrencyOptions(state: Batch3CloudUiState): List<Pair<String, String>> {
    val ctx = state.entityContext ?: return emptyList()
    val list = buildList {
        ctx.baseCurrency?.let { if (it.code.isNotBlank()) add(it.code to "${it.code} (${it.name})") }
        ctx.currencies.forEach { c ->
            if (c.code.isNotBlank() && none { it.first == c.code }) {
                add(c.code to "${c.code} (${c.name})")
            }
        }
    }
    return list
}

@Composable
internal fun Batch3LtrMonoText(
    text: String,
    modifier: Modifier = Modifier
) {
    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
        Text(
            text = text,
            style = MizanMonoNumericStyle.copy(fontFeatureSettings = "tnum"),
            modifier = modifier
        )
    }
}

/**
 * Operational Jetpack Compose workspace for Batch 3 Final V1.0 (Online PostgreSQL Only).
 *
 * Covers:
 * - Treasury & Bank Reconciliation
 * - Operating Expenses
 * - Fixed Assets & Depreciation
 * - FX Governance & Monetary Revaluation
 * - Fiscal Period Close, Annual Close & Lock
 * - Core Financial Reports & Audited CSV Export
 */
@Composable
fun Batch3CloudScreen(
    company: CompanyEntity?,
    accountingEntityId: String,
    userUid: String,
    isArabic: Boolean,
    viewModel: Batch3CloudViewModel,
    initialTab: Int = 0,
    launchMode: AppLaunchMode = AppLaunchMode.UNCONFIGURED,
    activeCloudEntity: ActiveCloudEntityState? = null,
    onClose: (() -> Unit)? = null
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    var selectedTab by rememberSaveable { mutableIntStateOf(initialTab.coerceIn(0, 5)) }
    var validationMessage by remember { mutableStateOf<String?>(null) }

    val cleanUid = userUid.trim()
    val activeCompany = company?.takeIf { !it.isDemo && !it.cloudWorkspaceId.isNullOrBlank() }
    val effectiveEntityId = accountingEntityId.trim().ifBlank {
        if (launchMode == AppLaunchMode.CLOUD) activeCloudEntity?.accountingEntityId?.trim().orEmpty() else ""
    }
    val isCloudEligible = when (launchMode) {
        AppLaunchMode.CLOUD ->
            activeCloudEntity?.isValid == true &&
                effectiveEntityId.isNotBlank() &&
                cleanUid.isNotBlank() &&
                activeCloudEntity.ownerUid.trim() == cleanUid &&
                activeCloudEntity.accountingEntityId.trim() == effectiveEntityId
        AppLaunchMode.LOCAL, AppLaunchMode.DEMO -> false
        AppLaunchMode.UNCONFIGURED ->
            activeCompany != null &&
                effectiveEntityId.isNotBlank() &&
                cleanUid.isNotBlank()
    }

    val refreshWorkspace: () -> Unit = {
        viewModel.setCloudContext(launchMode, activeCloudEntity)
        if (isCloudEligible) {
            viewModel.launchRefresh(activeCompany, effectiveEntityId, cleanUid, launchMode, activeCloudEntity)
        } else {
            viewModel.clearOnEntitySwitchOrSignOut()
        }
    }

    val executeCommandAndRefresh: (suspend () -> Result<RestCommandOutcome>) -> Unit = { action ->
        validationMessage = null
        scope.launch {
            val res = action()
            if (res.isSuccess) {
                refreshWorkspace()
            }
        }
    }

    LaunchedEffect(
        activeCompany?.id,
        launchMode,
        activeCloudEntity?.accountingEntityId,
        activeCloudEntity?.ownerUid,
        effectiveEntityId,
        cleanUid
    ) {
        validationMessage = null
        viewModel.setCloudContext(launchMode, activeCloudEntity)
        if (isCloudEligible) {
            viewModel.launchRefresh(activeCompany, effectiveEntityId, cleanUid, launchMode, activeCloudEntity)
        } else {
            viewModel.clearOnEntitySwitchOrSignOut()
        }
    }

    val tabs = if (isArabic) {
        listOf("الخزينة والبنك", "المصروفات", "الأصول والإهلاك", "الصرف الأجنبي", "إغلاق الفترات", "التقارير المالية")
    } else {
        listOf("Treasury & Bank", "Expenses", "Fixed Assets", "FX Reval", "Period Close", "Reports")
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(12.dp)
            .testTag("batch3_cloud_screen")
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = if (isArabic) "السحابة الموحدة — الخزينة والأصول والتقارير" else "Cloud — Treasury, Expenses, Assets & Reports",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold
                )
                val ctx = state.entityContext
                Text(
                    text = if (ctx != null) {
                        "${ctx.accountingEntityName} • ${ctx.baseCurrency?.code.orEmpty()} (${ctx.actorRoleCode})"
                    } else {
                        activeCloudEntity?.entityName?.takeIf { it.isNotBlank() } ?: effectiveEntityId
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                if (isCloudEligible) {
                    OutlinedButton(
                        onClick = {
                            validationMessage = null
                            refreshWorkspace()
                        },
                        enabled = !state.isLoading && !state.isSubmitting,
                        modifier = Modifier
                            .defaultMinSize(minHeight = 44.dp)
                            .testTag("batch3_sync_btn")
                    ) {
                        Text(if (isArabic) "تحديث" else "Sync")
                    }
                }
                if (onClose != null) {
                    TextButton(
                        onClick = onClose,
                        modifier = Modifier
                            .defaultMinSize(minHeight = 44.dp)
                            .testTag("batch3_close_btn")
                    ) {
                        Text(if (isArabic) "إغلاق" else "Close")
                    }
                }
            }
        }

        if (!isCloudEligible || effectiveEntityId.isBlank()) {
            Spacer(Modifier.height(16.dp))
            Card(
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("batch3_isolated_banner")
            ) {
                Text(
                    text = if (isArabic) {
                        "هذه الشاشة متاحة فقط للشركات المرتبطة بالسحابة بعد تسجيل الدخول والتحقق من المنشأة النشطة."
                    } else {
                        "Cloud Treasury, Expenses, Assets & Reports are available exclusively for verified Cloud-linked companies."
                    },
                    modifier = Modifier.padding(16.dp),
                    style = MaterialTheme.typography.bodyMedium
                )
            }
            return
        }

        if (state.isLoading) {
            Spacer(Modifier.height(8.dp))
            CircularProgressIndicator(
                modifier = Modifier
                    .align(Alignment.CenterHorizontally)
                    .testTag("batch3_loading_indicator")
            )
        }

        if (state.isSubmitting) {
            Spacer(Modifier.height(6.dp))
            LinearProgressIndicator(
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("batch3_submitting_indicator")
            )
        }

        validationMessage?.let { vMsg ->
            Spacer(Modifier.height(8.dp))
            Card(
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer),
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("batch3_validation_banner")
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(10.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = vMsg,
                        color = MaterialTheme.colorScheme.onErrorContainer,
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.weight(1f)
                    )
                    TextButton(
                        onClick = { validationMessage = null },
                        modifier = Modifier.defaultMinSize(minHeight = 44.dp)
                    ) {
                        Text(if (isArabic) "إخفاء" else "Dismiss")
                    }
                }
            }
        }

        state.errorMessage?.let { err ->
            Spacer(Modifier.height(8.dp))
            Card(
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer),
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("batch3_error_banner")
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(10.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = "${state.errorCode ?: "ERR"}: $err",
                        color = MaterialTheme.colorScheme.onErrorContainer,
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.weight(1f)
                    )
                    TextButton(
                        onClick = { viewModel.clearError() },
                        modifier = Modifier
                            .defaultMinSize(minHeight = 44.dp)
                            .testTag("batch3_clear_error_btn")
                    ) {
                        Text(if (isArabic) "مسح" else "Clear")
                    }
                }
            }
        }

        state.lastOutcome?.let { out ->
            Spacer(Modifier.height(6.dp))
            Card(
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer),
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("batch3_outcome_banner")
            ) {
                Batch3LtrMonoText(
                    text = "HTTP ${out.httpStatus} · ${out.operationState} · ${out.documentNumber.ifBlank { out.resourceId }}",
                    modifier = Modifier.padding(8.dp)
                )
            }
        }

        Spacer(Modifier.height(8.dp))
        ScrollableTabRow(selectedTabIndex = selectedTab) {
            tabs.forEachIndexed { idx, title ->
                Tab(
                    selected = selectedTab == idx,
                    onClick = {
                        validationMessage = null
                        selectedTab = idx
                    },
                    text = { Text(title, maxLines = 1) },
                    modifier = Modifier.testTag("batch3_tab_$idx")
                )
            }
        }

        Spacer(Modifier.height(10.dp))

        key(effectiveEntityId, cleanUid) {
            when (selectedTab) {
                0 -> Batch3TreasuryBankSection(
                    state = state,
                    isArabic = isArabic,
                    company = activeCompany,
                    accountingEntityId = effectiveEntityId,
                    viewModel = viewModel,
                    onExecuteCommand = executeCommandAndRefresh,
                    onLoadDetail = { sessionId ->
                        validationMessage = null
                        scope.launch {
                            viewModel.loadBankReconciliationDetailOnline(
                                company = activeCompany,
                                accountingEntityId = effectiveEntityId,
                                sessionId = sessionId,
                                launchMode = launchMode,
                                activeCloudEntity = activeCloudEntity
                            )
                        }
                    },
                    onValidationError = { validationMessage = it }
                )

                1 -> Batch3ExpensesSection(
                    state = state,
                    isArabic = isArabic,
                    company = activeCompany,
                    accountingEntityId = effectiveEntityId,
                    viewModel = viewModel,
                    onExecuteCommand = executeCommandAndRefresh,
                    onValidationError = { validationMessage = it }
                )

                2 -> Batch3FixedAssetsSection(
                    state = state,
                    isArabic = isArabic,
                    company = activeCompany,
                    accountingEntityId = effectiveEntityId,
                    viewModel = viewModel,
                    onExecuteCommand = executeCommandAndRefresh,
                    onValidationError = { validationMessage = it }
                )

                3 -> Batch3FxSection(
                    state = state,
                    isArabic = isArabic,
                    company = activeCompany,
                    accountingEntityId = effectiveEntityId,
                    viewModel = viewModel,
                    onExecuteCommand = executeCommandAndRefresh,
                    onValidationError = { validationMessage = it }
                )

                4 -> Batch3FiscalPeriodsSection(
                    state = state,
                    isArabic = isArabic,
                    company = activeCompany,
                    accountingEntityId = effectiveEntityId,
                    viewModel = viewModel,
                    onExecuteCommand = executeCommandAndRefresh,
                    onPreviewClose = { periodId ->
                        validationMessage = null
                        scope.launch {
                            viewModel.previewFiscalPeriodCloseOnline(
                                company = activeCompany,
                                accountingEntityId = effectiveEntityId,
                                periodId = periodId,
                                launchMode = launchMode,
                                activeCloudEntity = activeCloudEntity
                            )
                        }
                    },
                    onValidationError = { validationMessage = it }
                )

                5 -> Batch3ReportsSection(
                    state = state,
                    isArabic = isArabic,
                    company = activeCompany,
                    accountingEntityId = effectiveEntityId,
                    viewModel = viewModel,
                    onLoadReport = { reportType, periodId, asOfDate, accountId ->
                        validationMessage = null
                        scope.launch {
                            viewModel.loadFinancialReportSummaryOnline(
                                company = activeCompany,
                                accountingEntityId = effectiveEntityId,
                                reportType = reportType,
                                fiscalPeriodId = periodId,
                                asOfDate = asOfDate,
                                accountId = accountId,
                                launchMode = launchMode,
                                activeCloudEntity = activeCloudEntity
                            )
                        }
                    },
                    onExportCsv = { payload ->
                        validationMessage = null
                        scope.launch {
                            viewModel.exportFinancialReportCsvOnline(
                                company = activeCompany,
                                accountingEntityId = effectiveEntityId,
                                payload = payload,
                                launchMode = launchMode,
                                activeCloudEntity = activeCloudEntity
                            )
                        }
                    },
                    onValidationError = { validationMessage = it }
                )
            }
        }
    }
}
