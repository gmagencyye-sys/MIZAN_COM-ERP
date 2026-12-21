package com.example.ui.screens

import android.content.Intent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.data.cloud.RestAnnualCloseFiscalPeriodPayload
import com.example.data.cloud.RestBatch3CsvExportResult
import com.example.data.cloud.RestCloseFiscalPeriodPayload
import com.example.data.cloud.RestCommandOutcome
import com.example.data.cloud.RestCreateFxRevaluationBatchPayload
import com.example.data.cloud.RestFinancialReportExportCsvPayload
import com.example.data.cloud.RestPeriodExceptionOverrideInput
import com.example.data.cloud.RestProposeExchangeRatePayload
import com.example.data.cloud.RestReopenFiscalPeriodPayload
import com.example.data.cloud.RestRequestReopenFiscalPeriodPayload
import com.example.data.cloud.RestReverseFxRevaluationBatchPayload
import com.example.data.cloud.RestReviewExchangeRateProposalPayload
import com.example.data.cloud.RestTransitionFxRevaluationBatchPayload
import com.example.data.local.entity.CompanyEntity
import com.example.ui.components.MizanDropdownField
import com.example.ui.viewmodel.Batch3CloudUiState
import com.example.ui.viewmodel.Batch3CloudViewModel

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun Batch3FxSection(
    state: Batch3CloudUiState,
    isArabic: Boolean,
    company: CompanyEntity?,
    accountingEntityId: String,
    viewModel: Batch3CloudViewModel,
    onExecuteCommand: (suspend () -> Result<RestCommandOutcome>) -> Unit,
    onValidationError: (String) -> Unit
) {
    val isBusy = state.isLoading || state.isSubmitting
    val periods = remember(state.fiscalPeriods, state.entityContext?.fiscalPeriods) { batch3Periods(state) }
    val periodOptions = remember(periods) { periods.map { it.id to "${it.periodCode} (${it.status})" } }
    val currencies = remember(state.entityContext) { batch3CurrencyOptions(state) }

    var fxpFromCcy by remember { mutableStateOf("") }
    var fxpToCcy by remember { mutableStateOf("") }
    var fxpDate by remember { mutableStateOf("") }
    var fxpRate by remember { mutableStateOf("") }
    var fxpSource by remember { mutableStateOf("") }
    var reviewNoteById by remember { mutableStateOf<Map<String, String>>(emptyMap()) }

    var fxrPeriodId by remember { mutableStateOf("") }
    var fxrDate by remember { mutableStateOf("") }
    var fxrRateDate by remember { mutableStateOf("") }
    var fxrPolicy by remember { mutableStateOf("manual_or_explicit") }

    var revFxrId by remember { mutableStateOf<String?>(null) }
    var revFxrDate by remember { mutableStateOf("") }
    var revFxrReason by remember { mutableStateOf("") }

    LazyColumn(
        verticalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier.testTag("b3_fx_list")
    ) {
        if (state.hasPermission("exchange_rate.append")) {
            item(key = "b3_fxp_hdr") {
                Text(
                    text = if (isArabic) "اقتراح سعر صرف (صانع-مراجع)" else "Propose Exchange Rate (Maker-Checker)",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold
                )
            }
            item(key = "b3_fxp_form_1") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    MizanDropdownField(
                        label = if (isArabic) "من عملة" else "From Currency",
                        selectedLabel = currencies.firstOrNull { it.first == fxpFromCcy }?.second ?: fxpFromCcy,
                        options = currencies,
                        onSelect = { fxpFromCcy = it },
                        modifier = Modifier.fillMaxWidth().testTag("b3_fxp_from_picker")
                    )
                    MizanDropdownField(
                        label = if (isArabic) "إلى عملة" else "To Currency",
                        selectedLabel = currencies.firstOrNull { it.first == fxpToCcy }?.second ?: fxpToCcy,
                        options = currencies,
                        onSelect = { fxpToCcy = it },
                        modifier = Modifier.fillMaxWidth().testTag("b3_fxp_to_picker")
                    )
                }
            }
            item(key = "b3_fxp_form_2") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = fxpDate,
                        onValueChange = { fxpDate = it },
                        label = { Text(if (isArabic) "تاريخ السريان (YYYY-MM-DD)" else "Effective Date (YYYY-MM-DD)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_fxp_date_input")
                    )
                    OutlinedTextField(
                        value = fxpRate,
                        onValueChange = { fxpRate = it },
                        label = { Text(if (isArabic) "السعر المقترح" else "Proposed Rate") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_fxp_rate_input")
                    )
                    OutlinedTextField(
                        value = fxpSource,
                        onValueChange = { fxpSource = it },
                        label = { Text(if (isArabic) "المصدر" else "Rate Source") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_fxp_source_input")
                    )
                    Button(
                        enabled = !isBusy,
                        onClick = {
                            when {
                                fxpFromCcy.isBlank() || fxpToCcy.isBlank() -> onValidationError(if (isArabic) "اختر العملتين." else "Select both currencies.")
                                fxpFromCcy == fxpToCcy -> onValidationError(if (isArabic) "العملتان متطابقتان." else "Currencies must differ.")
                                !isBatch3IsoDate(fxpDate) -> onValidationError(if (isArabic) "تاريخ السريان غير صالح." else "Invalid effective date.")
                                !isBatch3FxRate(fxpRate) -> onValidationError(if (isArabic) "السعر المقترح غير صالح." else "Invalid FX rate.")
                                fxpSource.trim().length < 2 -> onValidationError(if (isArabic) "أدخل مصدر السعر." else "Enter rate source (min 2 chars).")
                                else -> onExecuteCommand {
                                    viewModel.proposeExchangeRateOnline(
                                        company,
                                        accountingEntityId,
                                        RestProposeExchangeRatePayload(
                                            from_currency = fxpFromCcy,
                                            to_currency = fxpToCcy,
                                            effective_date = fxpDate.trim(),
                                            proposed_rate = fxpRate.trim(),
                                            source = fxpSource.trim()
                                        )
                                    )
                                }
                            }
                        },
                        modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_fxp_submit_btn")
                    ) { Text(if (isArabic) "إرسال المقترح" else "Propose Rate") }
                }
            }
        }

        items(state.fxProposals, key = { "fxp_${it.id}" }) { p ->
            val note = reviewNoteById[p.id].orEmpty()
            Card(modifier = Modifier.fillMaxWidth().testTag("b3_fxp_card_${p.id}")) {
                Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("${p.code} · ${p.status}", fontWeight = FontWeight.Medium)
                    Batch3LtrMonoText("Rate: ${p.amountMinor} (${p.date}) · ${p.title}")
                    if (p.status == "pending" && state.hasPermission("approval.approve")) {
                        OutlinedTextField(
                            value = note,
                            onValueChange = { v -> reviewNoteById = reviewNoteById + (p.id to v) },
                            label = { Text(if (isArabic) "ملاحظة المراجعة" else "Review Note") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_fxp_note_${p.id}")
                        )
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Button(
                                enabled = !isBusy,
                                onClick = {
                                    onExecuteCommand {
                                        viewModel.reviewExchangeRateProposalOnline(
                                            company,
                                            accountingEntityId,
                                            p.id,
                                            RestReviewExchangeRateProposalPayload("approved", note.trim().ifBlank { null })
                                        )
                                    }
                                },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_fxp_approve_${p.id}")
                            ) { Text(if (isArabic) "اعتماد" else "Approve") }
                            OutlinedButton(
                                enabled = !isBusy,
                                onClick = {
                                    onExecuteCommand {
                                        viewModel.reviewExchangeRateProposalOnline(
                                            company,
                                            accountingEntityId,
                                            p.id,
                                            RestReviewExchangeRateProposalPayload("rejected", note.trim().ifBlank { null })
                                        )
                                    }
                                },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_fxp_reject_${p.id}")
                            ) { Text(if (isArabic) "رفض" else "Reject") }
                        }
                    }
                }
            }
        }

        items(state.exchangeRates, key = { "fx_${it.id}" }) { fx ->
            Card(
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                modifier = Modifier.fillMaxWidth().testTag("b3_fx_rate_card_${fx.id}")
            ) {
                Column(Modifier.padding(10.dp)) {
                    Batch3LtrMonoText("${fx.code}→${fx.currencyCode}: ${fx.amountMinor} (${fx.status}) · ${fx.title}")
                }
            }
        }

        if (state.hasPermission("journal_entry.post")) {
            val policies = listOf(
                "manual_or_explicit" to "manual_or_explicit",
                "next_period_auto_reverse" to "next_period_auto_reverse"
            )
            item(key = "b3_fxr_hdr") {
                Text(
                    text = if (isArabic) "إعادة تقييم العملات الأجنبية" else "FX Revaluation Batch",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold
                )
            }
            item(key = "b3_fxr_form_1") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    MizanDropdownField(
                        label = if (isArabic) "الفترة المحاسبية" else "Fiscal Period",
                        selectedLabel = periodOptions.firstOrNull { it.first == fxrPeriodId }?.second ?: "",
                        options = periodOptions,
                        onSelect = { fxrPeriodId = it },
                        modifier = Modifier.fillMaxWidth().testTag("b3_fxr_period_picker")
                    )
                    OutlinedTextField(
                        value = fxrDate,
                        onValueChange = { fxrDate = it },
                        label = { Text(if (isArabic) "تاريخ إعادة التقييم (YYYY-MM-DD)" else "Revaluation Date") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_fxr_date_input")
                    )
                }
            }
            item(key = "b3_fxr_form_2") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = fxrRateDate,
                        onValueChange = { fxrRateDate = it },
                        label = { Text(if (isArabic) "تاريخ سعر الصرف (YYYY-MM-DD)" else "Exchange Rate Date") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_fxr_rate_date_input")
                    )
                    MizanDropdownField(
                        label = if (isArabic) "سياسة العكس" else "Reversal Policy",
                        selectedLabel = fxrPolicy,
                        options = policies,
                        onSelect = { fxrPolicy = it },
                        modifier = Modifier.fillMaxWidth().testTag("b3_fxr_policy_picker")
                    )
                    Button(
                        enabled = !isBusy,
                        onClick = {
                            when {
                                fxrPeriodId.isBlank() -> onValidationError(if (isArabic) "اختر الفترة." else "Select fiscal period.")
                                !isBatch3IsoDate(fxrDate) || !isBatch3IsoDate(fxrRateDate) ->
                                    onValidationError(if (isArabic) "أدخل تواريخ صالحة لإعادة التقييم." else "Invalid revaluation dates.")
                                else -> onExecuteCommand {
                                    viewModel.createFxRevaluationOnline(
                                        company,
                                        accountingEntityId,
                                        RestCreateFxRevaluationBatchPayload(
                                            fiscal_period_id = fxrPeriodId,
                                            revaluation_date = fxrDate.trim(),
                                            exchange_rate_date = fxrRateDate.trim(),
                                            reversal_policy = fxrPolicy
                                        )
                                    )
                                }
                            }
                        },
                        modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_fxr_submit_btn")
                    ) { Text(if (isArabic) "حساب دفعة إعادة التقييم" else "Compute FX Revaluation") }
                }
            }
        }

        items(state.fxRevaluations, key = { "fxr_${it.id}" }) { rev ->
            Card(modifier = Modifier.fillMaxWidth().testTag("b3_fxr_card_${rev.id}")) {
                Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("${rev.code} · ${rev.status}", fontWeight = FontWeight.Medium)
                    Batch3LtrMonoText("Net Gain/Loss: ${rev.amountMinor} (${rev.date})")
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (rev.status == "draft" && state.hasPermission("journal_entry.post")) {
                            OutlinedButton(
                                enabled = !isBusy,
                                onClick = {
                                    onExecuteCommand {
                                        viewModel.transitionFxRevaluationOnline(company, accountingEntityId, rev.id, RestTransitionFxRevaluationBatchPayload("review"))
                                    }
                                },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_fxr_review_${rev.id}")
                            ) { Text(if (isArabic) "مراجعة" else "Review") }
                        }
                        if (rev.status == "reviewed" && state.hasPermission("journal_entry.post")) {
                            Button(
                                enabled = !isBusy,
                                onClick = {
                                    onExecuteCommand {
                                        viewModel.transitionFxRevaluationOnline(company, accountingEntityId, rev.id, RestTransitionFxRevaluationBatchPayload("approve"))
                                    }
                                },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_fxr_approve_${rev.id}")
                            ) { Text(if (isArabic) "اعتماد" else "Approve") }
                        }
                        if (rev.status == "approved" && state.hasPermission("journal_entry.post")) {
                            Button(
                                enabled = !isBusy,
                                onClick = {
                                    onExecuteCommand {
                                        viewModel.transitionFxRevaluationOnline(company, accountingEntityId, rev.id, RestTransitionFxRevaluationBatchPayload("post", confirm_post = true))
                                    }
                                },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_fxr_post_${rev.id}")
                            ) { Text(if (isArabic) "ترحيل" else "Post") }
                        }
                        if (rev.status == "posted" && state.hasPermission("journal_entry.reverse")) {
                            OutlinedButton(
                                enabled = !isBusy,
                                onClick = { revFxrId = if (revFxrId == rev.id) null else rev.id },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_fxr_rev_open_${rev.id}")
                            ) { Text(if (isArabic) "عكس" else "Reverse") }
                        }
                    }
                    if (revFxrId == rev.id) {
                        OutlinedTextField(
                            value = revFxrDate,
                            onValueChange = { revFxrDate = it },
                            label = { Text(if (isArabic) "تاريخ العكس (YYYY-MM-DD)" else "Reversal Date") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_fxr_rev_date_${rev.id}")
                        )
                        OutlinedTextField(
                            value = revFxrReason,
                            onValueChange = { revFxrReason = it },
                            label = { Text(if (isArabic) "سبب العكس" else "Reason") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_fxr_rev_reason_${rev.id}")
                        )
                        Button(
                            enabled = !isBusy,
                            onClick = {
                                when {
                                    !isBatch3IsoDate(revFxrDate) -> onValidationError(if (isArabic) "تاريخ العكس غير صالح." else "Invalid reversal date.")
                                    revFxrReason.trim().length < 3 -> onValidationError(if (isArabic) "السبب 3 أحرف على الأقل." else "Reason min 3 chars.")
                                    else -> {
                                        val d = revFxrDate.trim()
                                        val r = revFxrReason.trim()
                                        revFxrId = null
                                        onExecuteCommand {
                                            viewModel.reverseFxRevaluationOnline(company, accountingEntityId, rev.id, RestReverseFxRevaluationBatchPayload(d, r))
                                        }
                                    }
                                }
                            },
                            modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_fxr_rev_confirm_${rev.id}")
                        ) { Text(if (isArabic) "تأكيد العكس" else "Confirm Reverse") }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun Batch3FiscalPeriodsSection(
    state: Batch3CloudUiState,
    isArabic: Boolean,
    company: CompanyEntity?,
    accountingEntityId: String,
    viewModel: Batch3CloudViewModel,
    onExecuteCommand: (suspend () -> Result<RestCommandOutcome>) -> Unit,
    onPreviewClose: (String) -> Unit,
    onValidationError: (String) -> Unit
) {
    val isBusy = state.isLoading || state.isSubmitting
    var periodReopenReason by remember { mutableStateOf("") }
    var overrideReason by remember { mutableStateOf("") }
    var overrideExpiresUtc by remember { mutableStateOf("") }
    var annualClosingDate by remember { mutableStateOf("") }
    var annualDesc by remember { mutableStateOf("") }

    LazyColumn(
        verticalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier.testTag("b3_fiscal_periods_list")
    ) {
        item(key = "b3_fp_controls_1") {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                OutlinedTextField(
                    value = periodReopenReason,
                    onValueChange = { periodReopenReason = it },
                    label = { Text(if (isArabic) "سبب إعادة الفتح (5+ أحرف)" else "Reopen Reason (min 5 chars)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth().testTag("b3_fp_reopen_reason_input")
                )
                OutlinedTextField(
                    value = annualClosingDate,
                    onValueChange = { annualClosingDate = it },
                    label = { Text(if (isArabic) "تاريخ الإقفال السنوي (اختياري YYYY-MM-DD)" else "Annual Close Date (Optional YYYY-MM-DD)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth().testTag("b3_fp_annual_date_input")
                )
            }
        }
        item(key = "b3_fp_controls_2") {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                OutlinedTextField(
                    value = annualDesc,
                    onValueChange = { annualDesc = it },
                    label = { Text(if (isArabic) "وصف الإقفال السنوي (اختياري)" else "Annual Close Description (Optional)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth().testTag("b3_fp_annual_desc_input")
                )
                if (state.hasPermission("fiscal_period.reopen")) {
                    OutlinedTextField(
                        value = overrideReason,
                        onValueChange = { overrideReason = it },
                        label = { Text(if (isArabic) "سبب تجاوز الاستثناء (اختياري)" else "Override Reason (Optional)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_fp_override_reason_input")
                    )
                    OutlinedTextField(
                        value = overrideExpiresUtc,
                        onValueChange = { overrideExpiresUtc = it },
                        label = { Text(if (isArabic) "انتهاء التجاوز UTC (مثال: 2026-06-01T00:00:00Z)" else "Override Expires UTC (ISO)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_fp_override_exp_input")
                    )
                }
            }
        }

        state.periodClosePreview?.let { prev ->
            item(key = "b3_fp_preview") {
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer),
                    modifier = Modifier.fillMaxWidth().testTag("b3_fp_preview_banner")
                ) {
                    Text(
                        text = prev.summaryText,
                        modifier = Modifier.padding(10.dp),
                        style = MaterialTheme.typography.bodySmall
                    )
                }
            }
        }

        items(state.fiscalPeriods, key = { "fp_${it.id}" }) { fp ->
            Card(modifier = Modifier.fillMaxWidth().testTag("b3_fp_card_${fp.id}")) {
                Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Batch3LtrMonoText("${fp.periodCode} (${fp.startDate}..${fp.endDate}) — ${fp.status} v${fp.closeVersion}")
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (state.hasPermission("fiscal_period.read")) {
                            OutlinedButton(
                                enabled = !isBusy,
                                onClick = { onPreviewClose(fp.id) },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_fp_preview_${fp.id}")
                            ) { Text(if (isArabic) "معاينة الإغلاق" else "Preview Close") }
                        }
                        if (fp.status == "open" && state.hasPermission("fiscal_period.close")) {
                            Button(
                                enabled = !isBusy,
                                onClick = {
                                    val hasOverride = overrideReason.isNotBlank() || overrideExpiresUtc.isNotBlank()
                                    if (hasOverride && (overrideReason.trim().length < 5 || overrideExpiresUtc.trim().isBlank())) {
                                        onValidationError(if (isArabic) "أكمل سبب وتاريخ انتهاء التجاوز." else "Complete override reason (min 5 chars) and UTC expiry.")
                                    } else {
                                        val ov = if (hasOverride) {
                                            RestPeriodExceptionOverrideInput(overrideReason.trim(), overrideExpiresUtc.trim())
                                        } else {
                                            null
                                        }
                                        onExecuteCommand {
                                            viewModel.closeFiscalPeriodOnline(company, accountingEntityId, fp.id, RestCloseFiscalPeriodPayload(ov))
                                        }
                                    }
                                },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_fp_close_${fp.id}")
                            ) { Text(if (isArabic) "إغلاق الفترة" else "Close Period") }

                            OutlinedButton(
                                enabled = !isBusy,
                                onClick = {
                                    val targetDate = annualClosingDate.trim().ifBlank { fp.endDate }
                                    if (!isBatch3IsoDate(targetDate)) {
                                        onValidationError(if (isArabic) "تاريخ الإقفال السنوي غير صالح." else "Invalid annual closing date.")
                                    } else {
                                        onExecuteCommand {
                                            viewModel.annualCloseFiscalPeriodOnline(
                                                company,
                                                accountingEntityId,
                                                fp.id,
                                                RestAnnualCloseFiscalPeriodPayload(
                                                    closing_date = targetDate,
                                                    description = annualDesc.trim().ifBlank { null }
                                                )
                                            )
                                        }
                                    }
                                },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_fp_annual_${fp.id}")
                            ) { Text(if (isArabic) "إقفال سنوي" else "Annual Close") }
                        }
                        if (fp.status == "closed" && state.hasPermission("fiscal_period.close")) {
                            OutlinedButton(
                                enabled = !isBusy,
                                onClick = {
                                    if (periodReopenReason.trim().length < 5) {
                                        onValidationError(if (isArabic) "أدخل سبب إعادة الفتح (5 أحرف على الأقل)." else "Reopen reason requires at least 5 characters.")
                                    } else {
                                        onExecuteCommand {
                                            viewModel.requestReopenFiscalPeriodOnline(
                                                company,
                                                accountingEntityId,
                                                fp.id,
                                                RestRequestReopenFiscalPeriodPayload(periodReopenReason.trim())
                                            )
                                        }
                                    }
                                },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_fp_req_reopen_${fp.id}")
                            ) { Text(if (isArabic) "طلب إعادة فتح" else "Req Reopen") }
                        }
                        if (fp.status == "closed" && state.hasPermission("fiscal_period.reopen")) {
                            OutlinedButton(
                                enabled = !isBusy,
                                onClick = {
                                    if (periodReopenReason.trim().length < 5) {
                                        onValidationError(if (isArabic) "أدخل سبب إعادة الفتح (5 أحرف على الأقل)." else "Reopen reason requires at least 5 characters.")
                                    } else {
                                        onExecuteCommand {
                                            viewModel.reopenFiscalPeriodOnline(
                                                company,
                                                accountingEntityId,
                                                fp.id,
                                                RestReopenFiscalPeriodPayload(reason = periodReopenReason.trim())
                                            )
                                        }
                                    }
                                },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_fp_reopen_${fp.id}")
                            ) { Text(if (isArabic) "اعتماد إعادة الفتح" else "Reopen") }
                        }
                        if (fp.status != "locked" && state.hasPermission("fiscal_period.lock")) {
                            Button(
                                enabled = !isBusy,
                                onClick = {
                                    onExecuteCommand {
                                        viewModel.lockFiscalPeriodOnline(company, accountingEntityId, fp.id)
                                    }
                                },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_fp_lock_${fp.id}")
                            ) { Text(if (isArabic) "قفل نهائي" else "Lock") }
                        }
                    }
                }
            }
        }
    }
}

@Composable
internal fun Batch3ReportsSection(
    state: Batch3CloudUiState,
    isArabic: Boolean,
    company: CompanyEntity?,
    accountingEntityId: String,
    viewModel: Batch3CloudViewModel,
    onLoadReport: (reportType: String, periodId: String?, asOfDate: String?, accountId: String?) -> Unit,
    onExportCsv: (RestFinancialReportExportCsvPayload) -> Unit,
    onValidationError: (String) -> Unit
) {
    val context = LocalContext.current
    val isBusy = state.isLoading || state.isSubmitting
    val periods = remember(state.fiscalPeriods, state.entityContext?.fiscalPeriods) { batch3Periods(state) }
    val periodOptions = remember(periods) { periods.map { it.id to "${it.periodCode} (${it.status})" } }

    var selectedReportType by remember { mutableStateOf("trial_balance") }
    var selectedPeriodId by remember { mutableStateOf("") }
    var asOfDate by remember { mutableStateOf("") }
    var accountUuid by remember { mutableStateOf("") }

    val reportTypes = listOf(
        "trial_balance" to if (isArabic) "ميزان المراجعة الموسع" else "Extended Trial Balance",
        "income_statement" to if (isArabic) "قائمة الدخل" else "Income Statement",
        "balance_sheet" to if (isArabic) "الميزانية العمومية" else "Balance Sheet",
        "general_ledger" to if (isArabic) "الأستاذ العام" else "General Ledger",
        "cash_flow" to if (isArabic) "التدفقات النقدية" else "Cash Flow"
    )

    val canReadSelectedReport = when (selectedReportType) {
        "trial_balance" -> state.hasPermission("ledger.trial_balance.read")
        "general_ledger" -> state.hasPermission("ledger.statement.read")
        else -> state.hasPermission("report.financial.read")
    }

    val trimmedAsOf = asOfDate.trim()
    val hasValidPeriod = selectedPeriodId.isNotBlank()
    val hasValidAsOfDate = trimmedAsOf.isNotBlank() && isBatch3IsoDate(trimmedAsOf)
    val trimmedAccountUuid = accountUuid.trim()
    val hasValidAccountUuid = trimmedAccountUuid.isBlank() || isBatch3Uuid(trimmedAccountUuid)
    val hasRequiredReportScope = when (selectedReportType) {
        "balance_sheet", "trial_balance" ->
            (hasValidPeriod || hasValidAsOfDate) && (trimmedAsOf.isBlank() || hasValidAsOfDate)
        "general_ledger" ->
            hasValidPeriod && hasValidAccountUuid
        else ->
            hasValidPeriod
    }

    LazyColumn(
        verticalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier.testTag("b3_reports_list")
    ) {
        item(key = "b3_rep_controls_1") {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                MizanDropdownField(
                    label = if (isArabic) "نوع التقرير" else "Report Type",
                    selectedLabel = reportTypes.firstOrNull { it.first == selectedReportType }?.second ?: selectedReportType,
                    options = reportTypes,
                    onSelect = { selectedReportType = it },
                    modifier = Modifier.fillMaxWidth().testTag("b3_rep_type_picker")
                )
                MizanDropdownField(
                    label = if (isArabic) "الفترة المحاسبية" else "Fiscal Period",
                    selectedLabel = periodOptions.firstOrNull { it.first == selectedPeriodId }?.second ?: "",
                    options = periodOptions,
                    onSelect = { selectedPeriodId = it },
                    modifier = Modifier.fillMaxWidth().testTag("b3_rep_period_picker")
                )
            }
        }
        item(key = "b3_rep_controls_2") {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (selectedReportType == "balance_sheet" || selectedReportType == "trial_balance") {
                    OutlinedTextField(
                        value = asOfDate,
                        onValueChange = { asOfDate = it },
                        label = { Text(if (isArabic) "كما في تاريخ (YYYY-MM-DD اختياري)" else "As Of Date (Optional YYYY-MM-DD)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_rep_asof_input")
                    )
                }
                if (selectedReportType == "general_ledger") {
                    OutlinedTextField(
                        value = accountUuid,
                        onValueChange = { accountUuid = it },
                        label = { Text(if (isArabic) "معرّف الحساب (UUID)" else "Account UUID") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_rep_account_input")
                    )
                }
                if (!hasRequiredReportScope) {
                    Text(
                        text = when (selectedReportType) {
                            "balance_sheet", "trial_balance" ->
                                if (isArabic) "اختر فترة مالية صراحةً أو أدخل تاريخ كما في صالح (YYYY-MM-DD) لتفعيل تحميل التقرير وتصدير CSV."
                                else "Select a fiscal period explicitly or enter a valid as-of date (YYYY-MM-DD) to enable report loading and CSV export."
                            else ->
                                if (isArabic) "اختر فترة مالية صراحةً لتفعيل تحميل هذا التقرير وتصدير CSV."
                                else "Select a fiscal period explicitly to enable loading and CSV export for this report."
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.testTag("b3_rep_scope_hint")
                    )
                }
                if (canReadSelectedReport) {
                    OutlinedButton(
                        enabled = !isBusy && hasRequiredReportScope,
                        onClick = {
                            when {
                                trimmedAsOf.isNotBlank() && !isBatch3IsoDate(trimmedAsOf) ->
                                    onValidationError(if (isArabic) "تاريخ التقرير غير صالح." else "Invalid as-of date.")
                                selectedReportType == "general_ledger" && trimmedAccountUuid.isNotBlank() && !isBatch3Uuid(trimmedAccountUuid) ->
                                    onValidationError(if (isArabic) "معرّف الحساب UUID غير صالح." else "Invalid account UUID.")
                                !hasRequiredReportScope ->
                                    onValidationError(
                                        if (isArabic) "اختر فترة مالية أو تاريخ YYYY-MM-DD صالح أولاً."
                                        else "Select a fiscal period or enter a valid YYYY-MM-DD date first."
                                    )
                                else -> onLoadReport(
                                    selectedReportType,
                                    selectedPeriodId.ifBlank { null },
                                    trimmedAsOf.ifBlank { null },
                                    trimmedAccountUuid.ifBlank { null }
                                )
                            }
                        },
                        modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_rep_load_btn")
                    ) { Text(if (isArabic) "عرض التقرير" else "Load Report") }
                }
                if (state.hasPermission("export.csv")) {
                    Button(
                        enabled = !isBusy && hasRequiredReportScope,
                        onClick = {
                            when {
                                trimmedAsOf.isNotBlank() && !isBatch3IsoDate(trimmedAsOf) ->
                                    onValidationError(if (isArabic) "تاريخ التقرير غير صالح." else "Invalid as-of date.")
                                selectedReportType == "general_ledger" && trimmedAccountUuid.isNotBlank() && !isBatch3Uuid(trimmedAccountUuid) ->
                                    onValidationError(if (isArabic) "معرّف الحساب UUID غير صالح." else "Invalid account UUID.")
                                !hasRequiredReportScope ->
                                    onValidationError(
                                        if (isArabic) "اختر فترة مالية أو تاريخ YYYY-MM-DD صالح أولاً."
                                        else "Select a fiscal period or enter a valid YYYY-MM-DD date first."
                                    )
                                else -> onExportCsv(
                                    RestFinancialReportExportCsvPayload(
                                        report_type = selectedReportType,
                                        locale = if (isArabic) "ar" else "en",
                                        fiscal_period_id = selectedPeriodId.ifBlank { null },
                                        as_of_date = trimmedAsOf.ifBlank { null },
                                        account_id = trimmedAccountUuid.ifBlank { null }
                                    )
                                )
                            }
                        },
                        modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_rep_csv_btn")
                    ) { Text(if (isArabic) "تصدير CSV آمن" else "Safe Export CSV") }
                }
            }
        }

        state.lastReportSummary?.let { summary ->
            item(key = "b3_rep_summary") {
                Card(modifier = Modifier.fillMaxWidth().testTag("b3_rep_summary_card")) {
                    Batch3LtrMonoText(
                        text = summary,
                        modifier = Modifier.padding(12.dp)
                    )
                }
            }
        }

        state.lastCsvExport?.let { csv ->
            item(key = "b3_rep_csv") {
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer),
                    modifier = Modifier.fillMaxWidth().testTag("b3_rep_csv_card")
                ) {
                    Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Batch3LtrMonoText("${csv.filename} (${csv.rowCount} rows)")
                        Text(csv.csvContent.take(240), style = MaterialTheme.typography.bodySmall)
                        Button(
                            onClick = {
                                dispatchCsvShareIntent(context, csv, isArabic)
                            },
                            modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_rep_share_csv_btn")
                        ) {
                            Text(if (isArabic) "مشاركة ملف CSV" else "Share CSV")
                        }
                    }
                }
            }
        }
    }
}

internal fun dispatchCsvShareIntent(
    context: android.content.Context,
    csv: RestBatch3CsvExportResult,
    isArabic: Boolean
) {
    val sendIntent = Intent(Intent.ACTION_SEND).apply {
        type = "text/csv"
        putExtra(Intent.EXTRA_SUBJECT, csv.filename)
        putExtra(Intent.EXTRA_TEXT, csv.csvContent)
    }
    val chooser = Intent.createChooser(
        sendIntent,
        if (isArabic) "مشاركة التقرير المالي (CSV)" else "Share Financial Report (CSV)"
    ).apply {
        if (context !is android.app.Activity) {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
    }
    runCatching { context.startActivity(chooser) }
}
