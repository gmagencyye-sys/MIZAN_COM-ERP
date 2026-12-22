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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ReceiptLong
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material.icons.filled.AccountTree
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Book
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.CloudDone
import androidx.compose.material.icons.filled.CompareArrows
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.ErrorOutline
import androidx.compose.material.icons.filled.ExpandLess
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.Link
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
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
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.data.cloud.MizanBackendClientException
import com.example.data.cloud.RestCreateAccountPayload
import com.example.data.cloud.RestDeactivateAccountPayload
import com.example.data.cloud.RestPostDebitNotePayload
import com.example.data.cloud.RestReverseJournalPayload
import com.example.data.cloud.RestUpdateAccountPayload
import com.example.data.cloud.RestUpsertPostingMapPayload
import com.example.data.local.entity.CompanyEntity
import com.example.data.prefs.ActiveCloudEntityState
import com.example.data.prefs.AppLaunchMode
import com.example.domain.money.MoneyEngine
import com.example.ui.components.MizanDropdownField
import com.example.ui.components.MizanEmptyState
import com.example.ui.components.MizanStatusBadge
import com.example.ui.theme.LocalMizanSemanticColors
import com.example.ui.theme.MizanMonoNumericStyle
import com.example.ui.viewmodel.CANONICAL_POSTING_MAP_KEYS_30
import com.example.ui.viewmodel.LEDGER_ACCOUNT_CLASSES
import com.example.ui.viewmodel.LEDGER_NORMAL_SIDES
import com.example.ui.viewmodel.LedgerCloudAccountSummary
import com.example.ui.viewmodel.LedgerCloudJournalEntrySummary
import com.example.ui.viewmodel.LedgerCloudViewModel
import kotlinx.coroutines.launch

@Composable
fun LedgerCloudScreen(
    ledgerCloudViewModel: LedgerCloudViewModel,
    userUid: String,
    launchMode: AppLaunchMode,
    activeCloudEntity: ActiveCloudEntityState?,
    isArabic: Boolean,
    activeCompany: CompanyEntity? = null
) {
    val state by ledgerCloudViewModel.uiState.collectAsStateWithLifecycle()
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

    // Tab 0: Journal Register state
    var journalSearch by remember { mutableStateOf("") }
    var journalStatusFilter by remember { mutableStateOf("") }
    var expandedEntryId by remember { mutableStateOf<String?>(null) }
    var entryToReverse by remember { mutableStateOf<LedgerCloudJournalEntrySummary?>(null) }
    var revPeriodId by remember { mutableStateOf("") }
    var revDate by remember { mutableStateOf("") }
    var revReason by remember { mutableStateOf("") }
    var revError by remember { mutableStateOf<String?>(null) }

    // Tab 1: Accounts state
    var accountSearch by remember { mutableStateOf("") }
    var includeInactive by remember { mutableStateOf(true) }
    var showCreateAccountForm by remember { mutableStateOf(false) }
    var newAccCode by remember { mutableStateOf("") }
    var newAccName by remember { mutableStateOf("") }
    var newAccClass by remember { mutableStateOf("") }
    var newAccNormalSide by remember { mutableStateOf("") }
    var newAccCurrency by remember { mutableStateOf("") }
    var newAccParentId by remember { mutableStateOf("") }
    var newAccPostable by remember { mutableStateOf(true) }
    var newAccFxPosition by remember { mutableStateOf(false) }
    var accFormError by remember { mutableStateOf<String?>(null) }

    var accountToEdit by remember { mutableStateOf<LedgerCloudAccountSummary?>(null) }
    var editAccName by remember { mutableStateOf("") }
    var editAccPostable by remember { mutableStateOf(true) }
    var editAccFxPosition by remember { mutableStateOf(false) }
    var editAccError by remember { mutableStateOf<String?>(null) }

    var accountToDeactivate by remember { mutableStateOf<LedgerCloudAccountSummary?>(null) }
    var deactivateReason by remember { mutableStateOf("") }
    var deactivateError by remember { mutableStateOf<String?>(null) }

    // Tab 2: Posting maps state
    var selectedMapKey by remember { mutableStateOf("") }
    var selectedMapAccountId by remember { mutableStateOf("") }
    var mapIsActive by remember { mutableStateOf(true) }
    var mapError by remember { mutableStateOf<String?>(null) }

    // Tab 3: Pure financial debit note state (strictly NO item_id)
    var showDebitNoteForm by remember { mutableStateOf(false) }
    var dnSupplierId by remember { mutableStateOf("") }
    var dnPeriodId by remember { mutableStateOf("") }
    var dnCurrency by remember { mutableStateOf("") }
    var dnExchangeRate by remember { mutableStateOf("") }
    var dnIssueDate by remember { mutableStateOf("") }
    var dnAmountMinor by remember { mutableStateOf("") }
    var dnApAccountId by remember { mutableStateOf("") }
    var dnOffsetAccountId by remember { mutableStateOf("") }
    var dnReason by remember { mutableStateOf("") }
    var dnError by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(
        launchMode,
        activeCloudEntity?.workspaceId,
        activeCloudEntity?.accountingEntityId,
        activeCloudEntity?.ownerUid,
        userUid,
        activeCompany?.id
    ) {
        expandedEntryId = null
        entryToReverse = null
        revPeriodId = ""
        revDate = ""
        revReason = ""
        revError = null
        accountToEdit = null
        editAccError = null
        accountToDeactivate = null
        deactivateReason = ""
        deactivateError = null
        showCreateAccountForm = false
        accFormError = null
        mapError = null
        showDebitNoteForm = false
        dnError = null
        if (isCloudEligible) {
            ledgerCloudViewModel.launchRefresh(
                company = activeCompany,
                accountingEntityId = effectiveEntityId,
                uid = userUid,
                launchMode = launchMode,
                activeCloudEntity = activeCloudEntity,
                includeInactiveAccounts = includeInactive
            )
        } else {
            ledgerCloudViewModel.clearOnEntitySwitchOrSignOut()
        }
    }

    val refreshAll = {
        if (isCloudEligible) {
            ledgerCloudViewModel.launchRefresh(
                company = activeCompany,
                accountingEntityId = effectiveEntityId,
                uid = userUid,
                launchMode = launchMode,
                activeCloudEntity = activeCloudEntity,
                journalSearch = journalSearch.ifBlank { null },
                journalStatus = journalStatusFilter.ifBlank { null },
                includeInactiveAccounts = includeInactive
            )
        } else {
            ledgerCloudViewModel.clearOnEntitySwitchOrSignOut()
        }
    }

    val baseCurrency = state.entityContext?.baseCurrency
    val baseCurrencyCode = baseCurrency?.code?.trim().orEmpty()
    val baseCurrencyScale = baseCurrency?.minorUnitScale
    val currencyScaleMap = remember(state.entityContext?.currencies, baseCurrency) {
        buildMap<String, Int> {
            state.entityContext?.currencies?.forEach { c ->
                if (c.minorUnitScale in 0..6) put(c.code.uppercase(), c.minorUnitScale)
            }
            if (baseCurrency != null && baseCurrency.minorUnitScale in 0..6) {
                put(baseCurrency.code.uppercase(), baseCurrency.minorUnitScale)
            }
        }
    }

    val canReadJournal = state.hasPermission("journal_entry.read")
    val canReverseJournal = state.hasPermission("journal_entry.reverse")
    val canReadAccount = state.hasPermission("account.read")
    val canCreateAccount = state.hasPermission("account.create")
    val canUpdateAccount = state.hasPermission("account.update")
    val canDeactivateAccount = state.hasPermission("account.deactivate")
    val canManagePostingMaps = state.hasPermission("account.posting_map.manage")
    val canReadDebitNotes = state.hasPermission("purchase_return.read")
    val canPostDebitNote = state.hasPermission("purchase_return.post")
    val canReadRecon = state.hasPermission("report.financial.read")

    val filteredAccounts = remember(state.accounts, accountSearch, includeInactive) {
        val q = accountSearch.trim().lowercase()
        state.accounts.filter { acc ->
            (includeInactive || acc.isActive) &&
                (q.isEmpty() || acc.code.lowercase().contains(q) || acc.name.lowercase().contains(q) || acc.accountClass.lowercase().contains(q))
        }
    }
    val filteredJournalEntries = remember(state.journalEntries, journalSearch, journalStatusFilter) {
        val q = journalSearch.trim().lowercase()
        state.journalEntries.filter { je ->
            (journalStatusFilter.isBlank() || je.status == journalStatusFilter) &&
                (q.isEmpty() || je.documentNumber.lowercase().contains(q) || je.description.lowercase().contains(q) || je.entryNumber.lowercase().contains(q))
        }
    }
    val postableActiveAccountOptions = remember(state.accounts) {
        state.accounts
            .filter { it.isActive && it.isPostable }
            .map { it.id to "${it.code} — ${it.name} (${it.currencyCode})" }
    }
    val parentAccountOptions = remember(state.accounts) {
        listOf("" to pick("بدون حساب أب", "No parent")) +
            state.accounts.filter { it.isActive }.map { it.id to "${it.code} — ${it.name}" }
    }
    val openPeriodOptions = remember(state.openFiscalPeriods) {
        state.openFiscalPeriods.map { it.id to "${it.periodCode} (${it.startDate}..${it.endDate})" }
    }
    val currencyOptions = remember(state.entityContext?.currencies) {
        state.entityContext?.currencies.orEmpty().map { it.code to "${it.code} — ${it.name}" }
    }
    val supplierOptions = remember(state.suppliers) {
        state.suppliers.filter { it.isActive }.map { it.id to "${it.code} — ${it.displayName}" }
    }
    val postingMapByKey = remember(state.postingMaps) {
        state.postingMaps.associateBy { it.mappingKey }
    }
    val monoTnum = remember {
        MizanMonoNumericStyle.copy(fontSize = 12.sp, fontFeatureSettings = "tnum")
    }

    val dir = if (isArabic) LayoutDirection.Rtl else LayoutDirection.Ltr
    CompositionLocalProvider(LocalLayoutDirection provides dir) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 12.dp, vertical = 8.dp)
                .testTag("ledger_cloud_screen"),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            // --- Status Header ---
            Card(
                shape = RoundedCornerShape(14.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f)),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("ledger_cloud_status_bar")
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.weight(1f)
                    ) {
                        Icon(
                            imageVector = Icons.Default.CloudDone,
                            contentDescription = null,
                            tint = semantic.positive,
                            modifier = Modifier.size(18.dp)
                        )
                        Spacer(Modifier.width(8.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = pick("الأستاذ العام السحابي (PostgreSQL)", "Cloud Ledger (PostgreSQL)"),
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                                Text(
                                    text = "${effectiveEntityId.take(12)} • ${baseCurrencyCode.ifBlank { "—" }}",
                                    style = monoTnum.copy(fontSize = 11.sp),
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.testTag("ledger_cloud_entity_meta")
                                )
                            }
                        }
                    }
                    IconButton(
                        onClick = refreshAll,
                        enabled = !isBusy && isCloudEligible,
                        modifier = Modifier
                            .heightIn(min = 44.dp)
                            .testTag("ledger_cloud_refresh_btn")
                    ) {
                        Icon(Icons.Default.Refresh, contentDescription = pick("تحديث", "Refresh"))
                    }
                }
            }

            if (!isCloudEligible) {
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer),
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("ledger_cloud_isolated_banner")
                ) {
                    Text(
                        text = pick(
                            "الوضع السحابي غير مفعّل أو غير متطابق مع المستخدم النشط. تم إيقاف أي اتصال بالخادم (Fail-Closed).",
                            "Cloud mode is inactive or mismatched with the signed-in user. Server access is blocked (Fail-Closed)."
                        ),
                        color = MaterialTheme.colorScheme.onErrorContainer,
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.padding(12.dp)
                    )
                }
                return@Column
            }

            if (isBusy) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.testTag("ledger_cloud_loading")
                ) {
                    CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                    Text(
                        text = if (state.isSubmitting) pick("جارٍ تنفيذ الأمر...", "Submitting command...") else pick("جارٍ تحميل البيانات...", "Loading ledger data..."),
                        style = MaterialTheme.typography.bodySmall
                    )
                }
            }

            state.lastSuccessMessage?.let { msg ->
                Card(
                    colors = CardDefaults.cardColors(containerColor = semantic.positiveContainer),
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("ledger_cloud_success_banner")
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(Icons.Default.CheckCircle, contentDescription = null, tint = semantic.positive, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(msg, style = MaterialTheme.typography.bodySmall, color = semantic.positive, modifier = Modifier.weight(1f))
                    }
                }
            }

            state.errorMessage?.let { msg ->
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer),
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("ledger_cloud_error_banner")
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(Icons.Default.ErrorOutline, contentDescription = null, tint = MaterialTheme.colorScheme.error, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(
                            text = "${state.errorCode ?: "ERROR"}: $msg",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onErrorContainer,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            }

            state.refreshWarning?.let { warn ->
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer),
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("ledger_cloud_refresh_warning")
                ) {
                    Text(warn, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(10.dp))
                }
            }

            ScrollableTabRow(
                selectedTabIndex = selectedTab,
                edgePadding = 0.dp,
                modifier = Modifier.fillMaxWidth()
            ) {
                Tab(
                    selected = selectedTab == 0,
                    onClick = { selectedTab = 0 },
                    text = { Text("${pick("القيود", "Journal")} (${state.journalEntries.size})", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    modifier = Modifier.heightIn(min = 44.dp).testTag("ledger_cloud_tab_journal")
                )
                Tab(
                    selected = selectedTab == 1,
                    onClick = { selectedTab = 1 },
                    text = { Text("${pick("الحسابات", "Accounts")} (${state.accounts.size})", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    modifier = Modifier.heightIn(min = 44.dp).testTag("ledger_cloud_tab_accounts")
                )
                Tab(
                    selected = selectedTab == 2,
                    onClick = { selectedTab = 2 },
                    text = { Text("${pick("خرائط الترحيل", "Posting Maps")} (${state.postingMaps.size}/30)", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    modifier = Modifier.heightIn(min = 44.dp).testTag("ledger_cloud_tab_posting_maps")
                )
                Tab(
                    selected = selectedTab == 3,
                    onClick = { selectedTab = 3 },
                    text = { Text("${pick("إشعارات المدين", "Debit Notes")} (${state.supplierDebitNotes.size})", maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    modifier = Modifier.heightIn(min = 44.dp).testTag("ledger_cloud_tab_debit_notes")
                )
                Tab(
                    selected = selectedTab == 4,
                    onClick = { selectedTab = 4 },
                    text = { Text(pick("المطابقة", "Reconciliation"), maxLines = 1, overflow = TextOverflow.Ellipsis) },
                    modifier = Modifier.heightIn(min = 44.dp).testTag("ledger_cloud_tab_reconciliation")
                )
            }

            when (selectedTab) {
                0 -> LazyColumn(
                    modifier = Modifier.weight(1f).fillMaxWidth().testTag("ledger_cloud_journal_list"),
                    contentPadding = PaddingValues(bottom = 24.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    if (!canReadJournal) {
                        item {
                            MizanEmptyState(
                                icon = Icons.Default.Book,
                                title = pick("لا توجد صلاحية لعرض القيود", "Permission required"),
                                subtitle = pick("تحتاج صلاحية journal_entry.read.", "Requires journal_entry.read permission."),
                                modifier = Modifier.testTag("ledger_cloud_journal_forbidden")
                            )
                        }
                    } else {
                        item {
                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                OutlinedTextField(
                                    value = journalSearch,
                                    onValueChange = { journalSearch = it },
                                    label = { Text(pick("بحث برقم المستند أو الوصف", "Search document # or description")) },
                                    leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth().testTag("ledger_cloud_journal_search")
                                )
                                MizanDropdownField(
                                    label = pick("الحالة", "Status"),
                                    selectedLabel = when (journalStatusFilter) {
                                        "posted" -> pick("مرحّل", "Posted")
                                        "reversal" -> pick("قيد عكسي", "Reversal")
                                        "reversed" -> pick("معكوس", "Reversed")
                                        else -> pick("الكل", "All")
                                    },
                                    options = listOf(
                                        "" to pick("الكل", "All"),
                                        "posted" to pick("مرحّل", "Posted"),
                                        "reversal" to pick("قيد عكسي", "Reversal"),
                                        "reversed" to pick("معكوس", "Reversed")
                                    ),
                                    onSelect = { journalStatusFilter = it },
                                    modifier = Modifier.fillMaxWidth().testTag("ledger_cloud_journal_status_filter")
                                )
                                state.journalEntriesError?.let { err ->
                                    Text(err, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                                }
                            }
                        }
                        if (filteredJournalEntries.isEmpty()) {
                            item {
                                MizanEmptyState(
                                    icon = Icons.Default.Book,
                                    title = pick("لا توجد قيود يومية", "No journal entries"),
                                    subtitle = pick("لم تُعثر على قيود مطابقة للتصفية الحالية.", "No journal entries match the current filter."),
                                    modifier = Modifier.testTag("ledger_cloud_journal_empty")
                                )
                            }
                        } else {
                            items(filteredJournalEntries, key = { it.id }) { je ->
                                val isExpanded = expandedEntryId == je.id
                                val detailLines = state.entryLinesById[je.id].orEmpty()
                                Card(
                                    shape = RoundedCornerShape(14.dp),
                                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .testTag("ledger_cloud_journal_card_${je.id}")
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
                                            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                                                Text(
                                                    text = je.documentNumber,
                                                    style = monoTnum.copy(fontWeight = FontWeight.Bold, fontSize = 13.sp),
                                                    modifier = Modifier.weight(1f)
                                                )
                                            }
                                            MizanStatusBadge(
                                                label = je.status.uppercase(),
                                                containerColor = when (je.status) {
                                                    "posted" -> semantic.positiveContainer
                                                    "reversed" -> MaterialTheme.colorScheme.errorContainer
                                                    else -> MaterialTheme.colorScheme.secondaryContainer
                                                },
                                                contentColor = when (je.status) {
                                                    "posted" -> semantic.positive
                                                    "reversed" -> MaterialTheme.colorScheme.error
                                                    else -> MaterialTheme.colorScheme.onSecondaryContainer
                                                }
                                            )
                                        }
                                        Text(
                                            text = je.description,
                                            style = MaterialTheme.typography.bodyMedium,
                                            maxLines = 2,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                                            Text(
                                                text = "${je.entryDate} • Dr ${formatLedgerMinor(je.totalDebitBaseMinor, baseCurrencyScale, baseCurrencyCode)} • Cr ${formatLedgerMinor(je.totalCreditBaseMinor, baseCurrencyScale, baseCurrencyCode)}",
                                                style = monoTnum.copy(fontSize = 11.sp),
                                                color = if (je.isBalanced) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.error
                                            )
                                        }
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            OutlinedButton(
                                                onClick = {
                                                    if (isExpanded) {
                                                        expandedEntryId = null
                                                    } else {
                                                        expandedEntryId = je.id
                                                        if (detailLines.isEmpty()) {
                                                            ledgerCloudViewModel.launchLoadJournalEntryDetail(
                                                                company = activeCompany,
                                                                accountingEntityId = effectiveEntityId,
                                                                entryId = je.id,
                                                                uid = userUid,
                                                                launchMode = launchMode,
                                                                activeCloudEntity = activeCloudEntity
                                                            )
                                                        }
                                                    }
                                                },
                                                modifier = Modifier
                                                    .heightIn(min = 44.dp)
                                                    .testTag("ledger_cloud_journal_expand_${je.id}")
                                            ) {
                                                Icon(
                                                    if (isExpanded) Icons.Default.ExpandLess else Icons.Default.ExpandMore,
                                                    contentDescription = null,
                                                    modifier = Modifier.size(16.dp)
                                                )
                                                Spacer(Modifier.width(4.dp))
                                                Text(if (isExpanded) pick("إخفاء", "Hide") else pick("التفاصيل", "Details"))
                                            }
                                            if (canReverseJournal && je.status == "posted") {
                                                FilledTonalButton(
                                                    onClick = {
                                                        entryToReverse = je
                                                        revPeriodId = ""
                                                        revDate = je.entryDate
                                                        revReason = ""
                                                        revError = null
                                                    },
                                                    enabled = !isBusy,
                                                    modifier = Modifier
                                                        .heightIn(min = 44.dp)
                                                        .testTag("ledger_cloud_journal_reverse_btn_${je.id}")
                                                ) {
                                                    Icon(Icons.AutoMirrored.Filled.Undo, contentDescription = null, modifier = Modifier.size(16.dp))
                                                    Spacer(Modifier.width(4.dp))
                                                    Text(pick("عكس القيد", "Reverse"))
                                                }
                                            }
                                        }
                                        if (isExpanded) {
                                            val entryError = state.entryDetailErrorsById[je.id]
                                            val isEntryLoading = state.isLoadingEntryDetail && state.loadingEntryDetailId == je.id
                                            HorizontalDivider()
                                            Column(
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .testTag("ledger_cloud_journal_detail_${je.id}"),
                                                verticalArrangement = Arrangement.spacedBy(4.dp)
                                            ) {
                                                if (isEntryLoading && detailLines.isEmpty()) {
                                                    Text(
                                                        pick("جارٍ تحميل السطور...", "Loading lines..."),
                                                        style = MaterialTheme.typography.bodySmall,
                                                        modifier = Modifier.testTag("ledger_cloud_journal_detail_loading_${je.id}")
                                                    )
                                                } else if (detailLines.isEmpty()) {
                                                    Text(
                                                        entryError ?: pick("لا توجد سطور محمّلة.", "No detail lines loaded."),
                                                        style = MaterialTheme.typography.bodySmall,
                                                        color = if (entryError != null) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                                                        modifier = Modifier.testTag("ledger_cloud_journal_detail_error_${je.id}")
                                                    )
                                                } else {
                                                    detailLines.forEach { ln ->
                                                        val lnScale = currencyScaleMap[ln.currencyCode.uppercase()]
                                                        Row(
                                                            modifier = Modifier
                                                                .fillMaxWidth()
                                                                .testTag("ledger_cloud_journal_detail_line_${je.id}_${ln.lineNo}"),
                                                            horizontalArrangement = Arrangement.SpaceBetween
                                                        ) {
                                                            Text(
                                                                text = "${ln.accountCode} ${ln.accountName}",
                                                                style = MaterialTheme.typography.bodySmall,
                                                                maxLines = 1,
                                                                overflow = TextOverflow.Ellipsis,
                                                                modifier = Modifier.weight(1f)
                                                            )
                                                            CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                                                                Text(
                                                                    text = formatLedgerMinor(ln.amountMinor, lnScale, ln.currencyCode),
                                                                    style = monoTnum.copy(fontSize = 11.sp)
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

                1 -> LazyColumn(
                    modifier = Modifier.weight(1f).fillMaxWidth().testTag("ledger_cloud_accounts_list"),
                    contentPadding = PaddingValues(bottom = 24.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    if (!canReadAccount) {
                        item {
                            MizanEmptyState(
                                icon = Icons.Default.AccountTree,
                                title = pick("لا توجد صلاحية لشجرة الحسابات", "Permission required"),
                                subtitle = pick("تحتاج صلاحية account.read.", "Requires account.read permission."),
                                modifier = Modifier.testTag("ledger_cloud_accounts_forbidden")
                            )
                        }
                    } else {
                        item {
                            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                OutlinedTextField(
                                    value = accountSearch,
                                    onValueChange = { accountSearch = it },
                                    label = { Text(pick("بحث برمز الحساب أو اسمه", "Search account code or name")) },
                                    leadingIcon = { Icon(Icons.Default.Search, contentDescription = null) },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth().testTag("ledger_cloud_account_search")
                                )
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Checkbox(
                                            checked = includeInactive,
                                            onCheckedChange = { includeInactive = it },
                                            modifier = Modifier.testTag("ledger_cloud_account_include_inactive")
                                        )
                                        Text(pick("إظهار غير النشط", "Show inactive"), style = MaterialTheme.typography.bodySmall)
                                    }
                                    if (canCreateAccount) {
                                        FilledTonalButton(
                                            onClick = {
                                                accFormError = null
                                                showCreateAccountForm = !showCreateAccountForm
                                            },
                                            enabled = !isBusy,
                                            modifier = Modifier
                                                .heightIn(min = 44.dp)
                                                .testTag("ledger_cloud_toggle_new_account")
                                        ) {
                                            Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                                            Spacer(Modifier.width(4.dp))
                                            Text(if (showCreateAccountForm) pick("إخفاء", "Hide") else pick("حساب جديد", "New Account"))
                                        }
                                    }
                                }
                                state.accountsError?.let { err ->
                                    Text(err, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                                }
                            }
                        }

                        if (canCreateAccount && showCreateAccountForm) {
                            item {
                                Card(
                                    shape = RoundedCornerShape(14.dp),
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                    modifier = Modifier.fillMaxWidth().testTag("ledger_cloud_account_form")
                                ) {
                                    Column(
                                        modifier = Modifier.padding(12.dp),
                                        verticalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        OutlinedTextField(
                                            value = newAccCode,
                                            onValueChange = { newAccCode = it; accFormError = null },
                                            label = { Text(pick("رمز الحساب *", "Account Code *")) },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth().testTag("ledger_cloud_acc_code_input")
                                        )
                                        OutlinedTextField(
                                            value = newAccName,
                                            onValueChange = { newAccName = it; accFormError = null },
                                            label = { Text(pick("اسم الحساب *", "Account Name *")) },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth().testTag("ledger_cloud_acc_name_input")
                                        )
                                        MizanDropdownField(
                                            label = pick("تصنيف الحساب *", "Account Class *"),
                                            selectedLabel = newAccClass.ifBlank { pick("اختر التصنيف", "Select class") },
                                            options = LEDGER_ACCOUNT_CLASSES.map { it to it },
                                            onSelect = { newAccClass = it; accFormError = null },
                                            modifier = Modifier.fillMaxWidth().testTag("ledger_cloud_acc_class_picker")
                                        )
                                        MizanDropdownField(
                                            label = pick("الطبيعة المحاسبية *", "Normal Side *"),
                                            selectedLabel = newAccNormalSide.ifBlank { pick("اختر الطبيعة", "Select side") },
                                            options = LEDGER_NORMAL_SIDES.map { it to it },
                                            onSelect = { newAccNormalSide = it; accFormError = null },
                                            modifier = Modifier.fillMaxWidth().testTag("ledger_cloud_acc_side_picker")
                                        )
                                        MizanDropdownField(
                                            label = pick("العملة *", "Currency *"),
                                            selectedLabel = newAccCurrency.ifBlank { pick("اختر عملة المنشأة", "Select entity currency") },
                                            options = currencyOptions,
                                            onSelect = { newAccCurrency = it; accFormError = null },
                                            modifier = Modifier.fillMaxWidth().testTag("ledger_cloud_acc_currency_picker")
                                        )
                                        MizanDropdownField(
                                            label = pick("الحساب الأب (اختياري)", "Parent Account (optional)"),
                                            selectedLabel = parentAccountOptions.firstOrNull { it.first == newAccParentId }?.second
                                                ?: pick("بدون حساب أب", "No parent"),
                                            options = parentAccountOptions,
                                            onSelect = { newAccParentId = it },
                                            modifier = Modifier.fillMaxWidth().testTag("ledger_cloud_acc_parent_picker")
                                        )
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            Checkbox(checked = newAccPostable, onCheckedChange = { newAccPostable = it })
                                            Text(pick("قابل للترحيل", "Postable"), style = MaterialTheme.typography.bodySmall)
                                            Spacer(Modifier.width(12.dp))
                                            Checkbox(checked = newAccFxPosition, onCheckedChange = { newAccFxPosition = it })
                                            Text(pick("مركز عملات", "FX Position"), style = MaterialTheme.typography.bodySmall)
                                        }
                                        accFormError?.let { msg ->
                                            Text(msg, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                                        }
                                        Button(
                                            onClick = {
                                                scope.launch {
                                                    val res = ledgerCloudViewModel.createAccountOnline(
                                                        company = activeCompany,
                                                        accountingEntityId = effectiveEntityId,
                                                        payload = RestCreateAccountPayload(
                                                            code = newAccCode,
                                                            name = newAccName,
                                                            account_class = newAccClass,
                                                            normal_side = newAccNormalSide,
                                                            currency_code = newAccCurrency,
                                                            parent_id = newAccParentId.ifBlank { null },
                                                            is_postable = newAccPostable,
                                                            is_fx_position = newAccFxPosition
                                                        ),
                                                        uid = userUid,
                                                        launchMode = launchMode,
                                                        activeCloudEntity = activeCloudEntity
                                                    )
                                                    if (res.isSuccess) {
                                                        newAccCode = ""
                                                        newAccName = ""
                                                        newAccClass = ""
                                                        newAccNormalSide = ""
                                                        newAccCurrency = ""
                                                        newAccParentId = ""
                                                        showCreateAccountForm = false
                                                        accFormError = null
                                                    } else {
                                                        accFormError = res.exceptionOrNull()?.message
                                                    }
                                                }
                                            },
                                            enabled = !isBusy && newAccCode.isNotBlank() && newAccName.isNotBlank() && newAccClass.isNotBlank() && newAccNormalSide.isNotBlank() && newAccCurrency.isNotBlank(),
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .heightIn(min = 44.dp)
                                                .testTag("ledger_cloud_create_account_btn")
                                        ) {
                                            Text(pick("حفظ الحساب", "Save Account"))
                                        }
                                    }
                                }
                            }
                        }

                        if (filteredAccounts.isEmpty()) {
                            item {
                                MizanEmptyState(
                                    icon = Icons.Default.AccountTree,
                                    title = pick("لا توجد حسابات", "No accounts"),
                                    subtitle = pick("لم تُعثر على حسابات مطابقة.", "No matching accounts found."),
                                    modifier = Modifier.testTag("ledger_cloud_accounts_empty")
                                )
                            }
                        } else {
                            items(filteredAccounts, key = { it.id }) { acc ->
                                Card(
                                    shape = RoundedCornerShape(14.dp),
                                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .testTag("ledger_cloud_account_card_${acc.code}")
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
                                                text = "${acc.code} — ${acc.name}",
                                                style = MaterialTheme.typography.titleSmall,
                                                fontWeight = FontWeight.Bold,
                                                maxLines = 1,
                                                overflow = TextOverflow.Ellipsis,
                                                modifier = Modifier.weight(1f)
                                            )
                                            MizanStatusBadge(
                                                label = if (acc.isActive) acc.accountClass.uppercase() else pick("غير نشط", "INACTIVE"),
                                                containerColor = if (acc.isActive) MaterialTheme.colorScheme.secondaryContainer else MaterialTheme.colorScheme.errorContainer,
                                                contentColor = if (acc.isActive) MaterialTheme.colorScheme.onSecondaryContainer else MaterialTheme.colorScheme.error
                                            )
                                        }
                                        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                                            Text(
                                                text = "${acc.normalSide} • ${acc.currencyCode} • v${acc.version} • ${if (acc.isPostable) "postable" else "group"}",
                                                style = monoTnum.copy(fontSize = 11.sp),
                                                color = MaterialTheme.colorScheme.onSurfaceVariant
                                            )
                                        }
                                        if (acc.isActive && (canUpdateAccount || canDeactivateAccount)) {
                                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                                if (canUpdateAccount) {
                                                    OutlinedButton(
                                                        onClick = {
                                                            accountToEdit = acc
                                                            editAccName = acc.name
                                                            editAccPostable = acc.isPostable
                                                            editAccFxPosition = acc.isFxPosition
                                                            editAccError = null
                                                        },
                                                        enabled = !isBusy,
                                                        modifier = Modifier
                                                            .heightIn(min = 44.dp)
                                                            .testTag("ledger_cloud_acc_edit_${acc.code}")
                                                    ) {
                                                        Icon(Icons.Default.Edit, contentDescription = null, modifier = Modifier.size(16.dp))
                                                        Spacer(Modifier.width(4.dp))
                                                        Text(pick("تعديل", "Edit"))
                                                    }
                                                }
                                                if (canDeactivateAccount) {
                                                    OutlinedButton(
                                                        onClick = {
                                                            accountToDeactivate = acc
                                                            deactivateReason = ""
                                                            deactivateError = null
                                                        },
                                                        enabled = !isBusy,
                                                        modifier = Modifier
                                                            .heightIn(min = 44.dp)
                                                            .testTag("ledger_cloud_acc_deactivate_${acc.code}")
                                                    ) {
                                                        Icon(Icons.Default.DeleteOutline, contentDescription = null, modifier = Modifier.size(16.dp))
                                                        Spacer(Modifier.width(4.dp))
                                                        Text(pick("تعطيل", "Deactivate"))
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

                2 -> LazyColumn(
                    modifier = Modifier.weight(1f).fillMaxWidth().testTag("ledger_cloud_posting_maps_list"),
                    contentPadding = PaddingValues(bottom = 24.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    if (!canReadAccount) {
                        item {
                            MizanEmptyState(
                                icon = Icons.Default.Link,
                                title = pick("لا توجد صلاحية لخرائط الترحيل", "Permission required"),
                                subtitle = pick("تحتاج صلاحية account.read.", "Requires account.read permission."),
                                modifier = Modifier.testTag("ledger_cloud_posting_maps_forbidden")
                            )
                        }
                    } else {
                        if (canManagePostingMaps) {
                            item {
                                Card(
                                    shape = RoundedCornerShape(14.dp),
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                    modifier = Modifier.fillMaxWidth().testTag("ledger_cloud_posting_map_form")
                                ) {
                                    Column(
                                        modifier = Modifier.padding(12.dp),
                                        verticalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        Text(
                                            text = pick("تحديث خريطة ترحيل (بدون افتراضيات)", "Upsert Posting Map (No Defaults)"),
                                            style = MaterialTheme.typography.titleSmall,
                                            fontWeight = FontWeight.Bold
                                        )
                                        MizanDropdownField(
                                            label = pick("مفتاح الترحيل *", "Mapping Key *"),
                                            selectedLabel = selectedMapKey.ifBlank { pick("اختر المفتاح", "Select mapping key") },
                                            options = CANONICAL_POSTING_MAP_KEYS_30.map { it to it },
                                            onSelect = { selectedMapKey = it; mapError = null },
                                            modifier = Modifier.fillMaxWidth().testTag("ledger_cloud_pmap_key_picker")
                                        )
                                        MizanDropdownField(
                                            label = pick("الحساب القابل للترحيل *", "Postable Account *"),
                                            selectedLabel = postableActiveAccountOptions.firstOrNull { it.first == selectedMapAccountId }?.second
                                                ?: pick("اختر الحساب", "Select account"),
                                            options = postableActiveAccountOptions,
                                            onSelect = { selectedMapAccountId = it; mapError = null },
                                            modifier = Modifier.fillMaxWidth().testTag("ledger_cloud_pmap_account_picker")
                                        )
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            Checkbox(checked = mapIsActive, onCheckedChange = { mapIsActive = it })
                                            Text(pick("مفعّلة", "Active"), style = MaterialTheme.typography.bodySmall)
                                        }
                                        mapError?.let { msg ->
                                            Text(msg, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                                        }
                                        Button(
                                            onClick = {
                                                scope.launch {
                                                    val res = ledgerCloudViewModel.upsertPostingMapOnline(
                                                        company = activeCompany,
                                                        accountingEntityId = effectiveEntityId,
                                                        mappingKey = selectedMapKey,
                                                        payload = RestUpsertPostingMapPayload(
                                                            account_id = selectedMapAccountId,
                                                            is_active = mapIsActive
                                                        ),
                                                        uid = userUid,
                                                        launchMode = launchMode,
                                                        activeCloudEntity = activeCloudEntity
                                                    )
                                                    if (res.isSuccess) {
                                                        mapError = null
                                                    } else {
                                                        mapError = res.exceptionOrNull()?.message
                                                    }
                                                }
                                            },
                                            enabled = !isBusy && selectedMapKey.isNotBlank() && selectedMapAccountId.isNotBlank(),
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .heightIn(min = 44.dp)
                                                .testTag("ledger_cloud_pmap_save_btn")
                                        ) {
                                            Text(pick("حفظ الخريطة", "Save Mapping"))
                                        }
                                    }
                                }
                            }
                        }
                        state.postingMapsError?.let { err ->
                            item {
                                Text(err, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                            }
                        }
                        items(CANONICAL_POSTING_MAP_KEYS_30, key = { it }) { mapKey ->
                            val mapped = postingMapByKey[mapKey]
                            Card(
                                shape = RoundedCornerShape(12.dp),
                                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("ledger_cloud_pmap_card_$mapKey")
                            ) {
                                Row(
                                    modifier = Modifier.fillMaxWidth().padding(12.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                                            Text(mapKey, style = monoTnum.copy(fontWeight = FontWeight.Bold))
                                        }
                                        Text(
                                            text = if (mapped != null) "${mapped.accountCode} — ${mapped.accountName}" else pick("غير مربوط", "Unmapped"),
                                            style = MaterialTheme.typography.bodySmall,
                                            color = if (mapped != null) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.error
                                        )
                                    }
                                    MizanStatusBadge(
                                        label = if (mapped != null && mapped.isActive) pick("مربوط", "MAPPED") else pick("مفقود", "MISSING"),
                                        containerColor = if (mapped != null && mapped.isActive) semantic.positiveContainer else MaterialTheme.colorScheme.errorContainer,
                                        contentColor = if (mapped != null && mapped.isActive) semantic.positive else MaterialTheme.colorScheme.error
                                    )
                                }
                            }
                        }
                    }
                }

                3 -> LazyColumn(
                    modifier = Modifier.weight(1f).fillMaxWidth().testTag("ledger_cloud_debit_notes_list"),
                    contentPadding = PaddingValues(bottom = 24.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    item {
                        Card(
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer.copy(alpha = 0.7f)),
                            modifier = Modifier.fillMaxWidth().testTag("ledger_cloud_dn_gap_note")
                        ) {
                            Text(
                                text = pick(
                                    "ملاحظة: القائمة أدناه تعرض إشعارات مدين الموردين (GET /supplier-debit-notes). الخادم لا يوفّر مسار GET /debit-notes لعرض الإشعارات المالية الصرفة بعد، لذا يُعرض مرجع الإشعار المالي عند ترحيله ويظهر أثره في القيود اليومية.",
                                    "Note: The list below shows supplier debit notes (GET /supplier-debit-notes). The server does not yet expose GET /debit-notes for pure financial debit notes; posted financial debit notes appear via confirmation and in Journal Entries."
                                ),
                                style = MaterialTheme.typography.bodySmall,
                                modifier = Modifier.padding(10.dp)
                            )
                        }
                    }
                    if (canPostDebitNote) {
                        item {
                            FilledTonalButton(
                                onClick = {
                                    dnError = null
                                    showDebitNoteForm = !showDebitNoteForm
                                },
                                enabled = !isBusy,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .heightIn(min = 44.dp)
                                    .testTag("ledger_cloud_toggle_dn_form")
                            ) {
                                Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(4.dp))
                                Text(if (showDebitNoteForm) pick("إخفاء نموذج الإشعار المالي", "Hide Financial Debit Note Form") else pick("إشعار مدين مالي جديد", "New Financial Debit Note"))
                            }
                        }
                        if (showDebitNoteForm) {
                            item {
                                Card(
                                    shape = RoundedCornerShape(14.dp),
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                    modifier = Modifier.fillMaxWidth().testTag("ledger_cloud_dn_form")
                                ) {
                                    Column(
                                        modifier = Modifier.padding(12.dp),
                                        verticalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        if (supplierOptions.isEmpty() || openPeriodOptions.isEmpty() || currencyOptions.isEmpty() || postableActiveAccountOptions.isEmpty()) {
                                            Text(
                                                text = pick(
                                                    "يلزم توفر الموردين، فترة مالية مفتوحة، عملة المنشأة، وحسابات قابلة للترحيل من الخادم (Fail-Closed).",
                                                    "Requires server suppliers, open fiscal period, entity currency, and postable accounts (Fail-Closed)."
                                                ),
                                                color = MaterialTheme.colorScheme.error,
                                                style = MaterialTheme.typography.bodySmall
                                            )
                                        }
                                        MizanDropdownField(
                                            label = pick("المورد *", "Supplier *"),
                                            selectedLabel = supplierOptions.firstOrNull { it.first == dnSupplierId }?.second ?: pick("اختر المورد", "Select supplier"),
                                            options = supplierOptions,
                                            onSelect = { dnSupplierId = it; dnError = null },
                                            modifier = Modifier.fillMaxWidth()
                                        )
                                        MizanDropdownField(
                                            label = pick("الفترة المالية المفتوحة *", "Open Fiscal Period *"),
                                            selectedLabel = openPeriodOptions.firstOrNull { it.first == dnPeriodId }?.second ?: pick("اختر الفترة", "Select period"),
                                            options = openPeriodOptions,
                                            onSelect = { dnPeriodId = it; dnError = null },
                                            modifier = Modifier.fillMaxWidth()
                                        )
                                        MizanDropdownField(
                                            label = pick("العملة *", "Currency *"),
                                            selectedLabel = dnCurrency.ifBlank { pick("اختر العملة", "Select currency") },
                                            options = currencyOptions,
                                            onSelect = { dnCurrency = it; dnError = null },
                                            modifier = Modifier.fillMaxWidth()
                                        )
                                        OutlinedTextField(
                                            value = dnIssueDate,
                                            onValueChange = { dnIssueDate = it; dnError = null },
                                            label = { Text(pick("التاريخ (YYYY-MM-DD) *", "Issue Date (YYYY-MM-DD) *")) },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth()
                                        )
                                        OutlinedTextField(
                                            value = dnAmountMinor,
                                            onValueChange = { dnAmountMinor = it; dnError = null },
                                            label = { Text(pick("المبلغ بالوحدات الصغرى (عدد صحيح) *", "Amount Minor (integer) *")) },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth()
                                        )
                                        OutlinedTextField(
                                            value = dnExchangeRate,
                                            onValueChange = { dnExchangeRate = it; dnError = null },
                                            label = { Text(pick("سعر الصرف *", "Exchange Rate *")) },
                                            singleLine = true,
                                            modifier = Modifier.fillMaxWidth()
                                        )
                                        MizanDropdownField(
                                            label = pick("حساب الذمم الدائنة (AP) *", "AP Account *"),
                                            selectedLabel = postableActiveAccountOptions.firstOrNull { it.first == dnApAccountId }?.second ?: pick("اختر حساب AP", "Select AP account"),
                                            options = postableActiveAccountOptions,
                                            onSelect = { dnApAccountId = it; dnError = null },
                                            modifier = Modifier.fillMaxWidth()
                                        )
                                        MizanDropdownField(
                                            label = pick("الحساب المقابل *", "Offset Account *"),
                                            selectedLabel = postableActiveAccountOptions.firstOrNull { it.first == dnOffsetAccountId }?.second ?: pick("اختر الحساب المقابل", "Select offset account"),
                                            options = postableActiveAccountOptions,
                                            onSelect = { dnOffsetAccountId = it; dnError = null },
                                            modifier = Modifier.fillMaxWidth()
                                        )
                                        OutlinedTextField(
                                            value = dnReason,
                                            onValueChange = { dnReason = it; dnError = null },
                                            label = { Text(pick("السبب (3 أحرف على الأقل) *", "Reason (min 3 chars) *")) },
                                            singleLine = false,
                                            modifier = Modifier.fillMaxWidth()
                                        )
                                        dnError?.let { msg ->
                                            Text(msg, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                                        }
                                        Button(
                                            onClick = {
                                                scope.launch {
                                                    val res = ledgerCloudViewModel.postDebitNoteOnline(
                                                        company = activeCompany,
                                                        accountingEntityId = effectiveEntityId,
                                                        payload = RestPostDebitNotePayload(
                                                            party_link_id = dnSupplierId,
                                                            fiscal_period_id = dnPeriodId,
                                                            issue_date = dnIssueDate,
                                                            currency_code = dnCurrency,
                                                            exchange_rate = dnExchangeRate,
                                                            amount_minor = dnAmountMinor,
                                                            ap_account_id = dnApAccountId,
                                                            offset_account_id = dnOffsetAccountId,
                                                            reason = dnReason
                                                        ),
                                                        uid = userUid,
                                                        launchMode = launchMode,
                                                        activeCloudEntity = activeCloudEntity
                                                    )
                                                    if (res.isSuccess) {
                                                        dnAmountMinor = ""
                                                        dnReason = ""
                                                        showDebitNoteForm = false
                                                        dnError = null
                                                    } else {
                                                        dnError = res.exceptionOrNull()?.message
                                                    }
                                                }
                                            },
                                            enabled = !isBusy && dnSupplierId.isNotBlank() && dnPeriodId.isNotBlank() && dnCurrency.isNotBlank() && dnExchangeRate.isNotBlank() && dnIssueDate.isNotBlank() && dnAmountMinor.isNotBlank() && dnApAccountId.isNotBlank() && dnOffsetAccountId.isNotBlank() && dnReason.trim().length >= 3,
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .heightIn(min = 44.dp)
                                                .testTag("ledger_cloud_post_dn_btn")
                                        ) {
                                            Text(pick("ترحيل إشعار المدين المالي", "Post Financial Debit Note"))
                                        }
                                    }
                                }
                            }
                        }
                    }
                    if (!canReadDebitNotes) {
                        item {
                            MizanEmptyState(
                                icon = Icons.AutoMirrored.Filled.ReceiptLong,
                                title = pick("لا توجد صلاحية لعرض الإشعارات", "Permission required"),
                                subtitle = pick("تحتاج صلاحية purchase_return.read.", "Requires purchase_return.read permission.")
                            )
                        }
                    } else if (state.supplierDebitNotes.isEmpty()) {
                        item {
                            MizanEmptyState(
                                icon = Icons.AutoMirrored.Filled.ReceiptLong,
                                title = pick("لا توجد إشعارات موردين", "No supplier debit notes"),
                                subtitle = state.debitNotesError ?: pick("لم يتم تسجيل إشعارات موردين بعد.", "No supplier debit notes recorded yet."),
                                modifier = Modifier.testTag("ledger_cloud_dn_empty")
                            )
                        }
                    } else {
                        items(state.supplierDebitNotes, key = { it.id }) { dn ->
                            val dnScale = currencyScaleMap[dn.currencyCode.uppercase()]
                            Card(
                                shape = RoundedCornerShape(12.dp),
                                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                modifier = Modifier.fillMaxWidth().testTag("ledger_cloud_dn_card_${dn.id}")
                            ) {
                                Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                                            Text(dn.documentNumber, style = monoTnum.copy(fontWeight = FontWeight.Bold))
                                        }
                                        MizanStatusBadge(
                                            label = dn.status.uppercase(),
                                            containerColor = MaterialTheme.colorScheme.secondaryContainer,
                                            contentColor = MaterialTheme.colorScheme.onSecondaryContainer
                                        )
                                    }
                                    Text("${dn.supplierCode} — ${dn.supplierName}", style = MaterialTheme.typography.bodySmall)
                                    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                                        Text(
                                            "${dn.issueDate} • ${formatLedgerMinor(dn.amountMinor, dnScale, dn.currencyCode)}",
                                            style = monoTnum.copy(fontSize = 11.sp),
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                4 -> LazyColumn(
                    modifier = Modifier.weight(1f).fillMaxWidth().testTag("ledger_cloud_recon_list"),
                    contentPadding = PaddingValues(bottom = 24.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    if (!canReadRecon) {
                        item {
                            MizanEmptyState(
                                icon = Icons.Default.CompareArrows,
                                title = pick("لا توجد صلاحية للمطابقة", "Permission required"),
                                subtitle = pick("تحتاج صلاحية report.financial.read.", "Requires report.financial.read permission."),
                                modifier = Modifier.testTag("ledger_cloud_recon_forbidden")
                            )
                        }
                    } else {
                        item {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                OutlinedButton(
                                    onClick = {
                                        scope.launch {
                                            ledgerCloudViewModel.refreshReconciliationOnline(
                                                company = activeCompany,
                                                accountingEntityId = effectiveEntityId,
                                                uid = userUid,
                                                launchMode = launchMode,
                                                activeCloudEntity = activeCloudEntity,
                                                strict = false
                                            )
                                        }
                                    },
                                    enabled = !isBusy,
                                    modifier = Modifier.weight(1f).heightIn(min = 44.dp).testTag("ledger_cloud_recon_refresh_btn")
                                ) {
                                    Text(pick("فحص المطابقة", "Check Recon"))
                                }
                            }
                        }
                        state.reconciliationError?.let { err ->
                            item {
                                Text(err, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                            }
                        }
                        val recon = state.reconciliation
                        if (recon == null) {
                            item {
                                MizanEmptyState(
                                    icon = Icons.Default.CompareArrows,
                                    title = pick("لا توجد نتائج مطابقة بعد", "No reconciliation report yet"),
                                    subtitle = pick("اضغط فحص المطابقة لتحميل التقرير من الخادم.", "Tap Check Recon to load the server report."),
                                    modifier = Modifier.testTag("ledger_cloud_recon_empty")
                                )
                            }
                        } else {
                            item {
                                Surface(
                                    color = if (recon.overallStatus == "RECONCILED") semantic.positiveContainer else MaterialTheme.colorScheme.errorContainer,
                                    shape = RoundedCornerShape(12.dp),
                                    modifier = Modifier.fillMaxWidth().testTag("ledger_cloud_recon_status")
                                ) {
                                    Text(
                                        text = recon.overallStatus,
                                        fontWeight = FontWeight.Bold,
                                        color = if (recon.overallStatus == "RECONCILED") semantic.positive else MaterialTheme.colorScheme.error,
                                        modifier = Modifier.padding(12.dp)
                                    )
                                }
                            }
                            items(recon.rows, key = { it.subledgerCode }) { row ->
                                Card(
                                    shape = RoundedCornerShape(12.dp),
                                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                    modifier = Modifier.fillMaxWidth().testTag("ledger_cloud_recon_row_${row.subledgerCode}")
                                ) {
                                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Text(row.subledgerCode, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                                            MizanStatusBadge(
                                                label = if (row.reconciled) "OK" else "FAIL",
                                                containerColor = if (row.reconciled) semantic.positiveContainer else MaterialTheme.colorScheme.errorContainer,
                                                contentColor = if (row.reconciled) semantic.positive else MaterialTheme.colorScheme.error
                                            )
                                        }
                                        CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
                                            Text(
                                                text = "Sub: ${formatLedgerMinor(row.subledgerMinor, baseCurrencyScale, baseCurrencyCode)} | GL: ${formatLedgerMinor(row.glMinor, baseCurrencyScale, baseCurrencyCode)} | Var: ${formatLedgerMinor(row.varianceMinor, baseCurrencyScale, baseCurrencyCode)}",
                                                style = monoTnum.copy(fontSize = 11.sp),
                                                color = MaterialTheme.colorScheme.onSurfaceVariant
                                            )
                                        }
                                        row.failClosedReason?.let { reason ->
                                            Text(reason, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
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

    // --- Reversal Confirmation Dialog ---
    entryToReverse?.let { target ->
        AlertDialog(
            onDismissRequest = { if (!state.isSubmitting) entryToReverse = null },
            title = { Text(pick("تأكيد عكس القيد", "Confirm Journal Reversal")) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        pick(
                            "المستندات المرحّلة غير قابلة للتعديل (Append-Only). سيتم إنشاء قيد عكسي مرتبط بـ ${target.documentNumber}.",
                            "Posted entries are Append-Only. A linked reversal entry will be created for ${target.documentNumber}."
                        ),
                        style = MaterialTheme.typography.bodySmall
                    )
                    MizanDropdownField(
                        label = pick("الفترة المالية المفتوحة *", "Open Fiscal Period *"),
                        selectedLabel = openPeriodOptions.firstOrNull { it.first == revPeriodId }?.second ?: pick("اختر فترة مفتوحة", "Select open period"),
                        options = openPeriodOptions,
                        onSelect = { revPeriodId = it; revError = null },
                        modifier = Modifier.fillMaxWidth().testTag("ledger_cloud_rev_period_picker")
                    )
                    OutlinedTextField(
                        value = revDate,
                        onValueChange = { revDate = it; revError = null },
                        label = { Text(pick("تاريخ العكس (YYYY-MM-DD) *", "Reversal Date (YYYY-MM-DD) *")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("ledger_cloud_rev_date_input")
                    )
                    OutlinedTextField(
                        value = revReason,
                        onValueChange = { revReason = it; revError = null },
                        label = { Text(pick("السبب (3 أحرف على الأقل) *", "Reason (min 3 chars) *")) },
                        singleLine = false,
                        modifier = Modifier.fillMaxWidth().testTag("ledger_cloud_rev_reason_input")
                    )
                    revError?.let { msg ->
                        Text(msg, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        scope.launch {
                            val res = ledgerCloudViewModel.reverseJournalEntryOnline(
                                company = activeCompany,
                                accountingEntityId = effectiveEntityId,
                                entryId = target.id,
                                payload = RestReverseJournalPayload(
                                    fiscal_period_id = revPeriodId,
                                    reversal_date = revDate,
                                    reason = revReason
                                ),
                                uid = userUid,
                                launchMode = launchMode,
                                activeCloudEntity = activeCloudEntity
                            )
                            if (res.isSuccess) {
                                entryToReverse = null
                                revError = null
                            } else {
                                val apiErr = res.exceptionOrNull() as? MizanBackendClientException
                                revError = if (apiErr != null) "${apiErr.code}: ${apiErr.message}" else res.exceptionOrNull()?.message
                            }
                        }
                    },
                    enabled = !isBusy && revPeriodId.isNotBlank() && revDate.isNotBlank() && revReason.trim().length >= 3,
                    modifier = Modifier.heightIn(min = 44.dp).testTag("ledger_cloud_rev_confirm_btn")
                ) {
                    Text(pick("تأكيد العكس", "Confirm Reversal"))
                }
            },
            dismissButton = {
                TextButton(
                    onClick = { entryToReverse = null },
                    enabled = !isBusy,
                    modifier = Modifier.heightIn(min = 44.dp)
                ) {
                    Text(pick("إلغاء", "Cancel"))
                }
            }
        )
    }

    // --- Edit Account Dialog ---
    accountToEdit?.let { target ->
        AlertDialog(
            onDismissRequest = { if (!state.isSubmitting) accountToEdit = null },
            title = { Text(pick("تعديل الحساب ${target.code}", "Edit Account ${target.code}")) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = editAccName,
                        onValueChange = { editAccName = it; editAccError = null },
                        label = { Text(pick("اسم الحساب *", "Account Name *")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = editAccPostable, onCheckedChange = { editAccPostable = it })
                        Text(pick("قابل للترحيل", "Postable"), style = MaterialTheme.typography.bodySmall)
                        Spacer(Modifier.width(8.dp))
                        Checkbox(checked = editAccFxPosition, onCheckedChange = { editAccFxPosition = it })
                        Text(pick("مركز عملات", "FX"), style = MaterialTheme.typography.bodySmall)
                    }
                    editAccError?.let { msg ->
                        Text(msg, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        scope.launch {
                            val res = ledgerCloudViewModel.updateAccountOnline(
                                company = activeCompany,
                                accountingEntityId = effectiveEntityId,
                                accountId = target.id,
                                payload = RestUpdateAccountPayload(
                                    expected_version = target.version,
                                    name = editAccName,
                                    is_postable = editAccPostable,
                                    is_fx_position = editAccFxPosition
                                ),
                                uid = userUid,
                                launchMode = launchMode,
                                activeCloudEntity = activeCloudEntity
                            )
                            if (res.isSuccess) {
                                accountToEdit = null
                                editAccError = null
                            } else {
                                editAccError = res.exceptionOrNull()?.message
                            }
                        }
                    },
                    enabled = !isBusy && editAccName.isNotBlank(),
                    modifier = Modifier.heightIn(min = 44.dp)
                ) {
                    Text(pick("حفظ", "Save"))
                }
            },
            dismissButton = {
                TextButton(
                    onClick = { accountToEdit = null },
                    enabled = !isBusy,
                    modifier = Modifier.heightIn(min = 44.dp)
                ) {
                    Text(pick("إلغاء", "Cancel"))
                }
            }
        )
    }

    // --- Deactivate Account Dialog ---
    accountToDeactivate?.let { target ->
        AlertDialog(
            onDismissRequest = { if (!state.isSubmitting) accountToDeactivate = null },
            title = { Text(pick("تعطيل الحساب ${target.code}", "Deactivate Account ${target.code}")) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = deactivateReason,
                        onValueChange = { deactivateReason = it; deactivateError = null },
                        label = { Text(pick("السبب (اختياري، 3 أحرف على الأقل)", "Reason (optional, min 3 chars)")) },
                        singleLine = false,
                        modifier = Modifier.fillMaxWidth()
                    )
                    deactivateError?.let { msg ->
                        Text(msg, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        scope.launch {
                            val res = ledgerCloudViewModel.deactivateAccountOnline(
                                company = activeCompany,
                                accountingEntityId = effectiveEntityId,
                                accountId = target.id,
                                payload = RestDeactivateAccountPayload(
                                    expected_version = target.version,
                                    reason = deactivateReason.trim().takeIf { it.isNotEmpty() }
                                ),
                                uid = userUid,
                                launchMode = launchMode,
                                activeCloudEntity = activeCloudEntity
                            )
                            if (res.isSuccess) {
                                accountToDeactivate = null
                                deactivateError = null
                            } else {
                                deactivateError = res.exceptionOrNull()?.message
                            }
                        }
                    },
                    enabled = !isBusy,
                    modifier = Modifier.heightIn(min = 44.dp)
                ) {
                    Text(pick("تأكيد التعطيل", "Deactivate"))
                }
            },
            dismissButton = {
                TextButton(
                    onClick = { accountToDeactivate = null },
                    enabled = !isBusy,
                    modifier = Modifier.heightIn(min = 44.dp)
                ) {
                    Text(pick("إلغاء", "Cancel"))
                }
            }
        )
    }
}

private fun formatLedgerMinor(amountMinor: String, scale: Int?, currencyCode: String): String {
    val cleanCode = currencyCode.trim()
    val raw = amountMinor.trim()
    if (scale == null || scale !in 0..6 || cleanCode.isBlank()) {
        return "$raw ${cleanCode.ifBlank { "—" }} (minor)"
    }
    val parsed = raw.toLongOrNull() ?: return "$raw $cleanCode (minor)"
    return MoneyEngine.formatMinor(
        amountMinor = parsed,
        currencyCode = cleanCode,
        minorUnitScale = scale,
        displayScale = scale
    )
}
