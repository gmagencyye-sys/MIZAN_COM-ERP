package com.example.ui.screens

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
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.data.cloud.RestCapitalizeFixedAssetPayload
import com.example.data.cloud.RestCommandOutcome
import com.example.data.cloud.RestCreateDepreciationRunPayload
import com.example.data.cloud.RestCreateExpenseClaimPayload
import com.example.data.cloud.RestCreateFixedAssetCategoryPayload
import com.example.data.cloud.RestCreateFixedAssetPayload
import com.example.data.cloud.RestDisposeFixedAssetPayload
import com.example.data.cloud.RestExpenseClaimLineInput
import com.example.data.cloud.RestReimburseExpenseClaimPayload
import com.example.data.cloud.RestReverseDepreciationRunPayload
import com.example.data.cloud.RestReverseExpenseClaimPayload
import com.example.data.cloud.RestTransitionDepreciationRunPayload
import com.example.data.cloud.RestTransitionExpenseClaimPayload
import com.example.data.cloud.RestTransitionFixedAssetStatusPayload
import com.example.data.local.entity.CompanyEntity
import com.example.ui.components.MizanDropdownField
import com.example.ui.viewmodel.Batch3CloudUiState
import com.example.ui.viewmodel.Batch3CloudViewModel

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun Batch3ExpensesSection(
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
    val cashOptions = remember(state.cashAccounts) { state.cashAccounts.map { it.id to "${it.code} - ${it.title}" } }
    val bankOptions = remember(state.bankAccounts) { state.bankAccounts.map { it.id to "${it.code} - ${it.title}" } }

    // Create Expense Claim state
    var expPeriodId by remember { mutableStateOf("") }
    var expDate by remember { mutableStateOf("") }
    var expPayee by remember { mutableStateOf("") }
    var expDesc by remember { mutableStateOf("") }
    var expSourceType by remember { mutableStateOf("cash") }
    var expAccountId by remember { mutableStateOf("") }
    var expCcy by remember { mutableStateOf("") }
    var expFxRate by remember { mutableStateOf("1.000000") }
    var expLineAccId by remember { mutableStateOf("") }
    var expLineDesc by remember { mutableStateOf("") }
    var expLineAmountMinor by remember { mutableStateOf("") }
    var expLineTaxMinor by remember { mutableStateOf("0") }

    // Inline row expansion states
    var rejectExpenseId by remember { mutableStateOf<String?>(null) }
    var rejectReason by remember { mutableStateOf("") }

    var reimbExpenseId by remember { mutableStateOf<String?>(null) }
    var reimbPeriodId by remember { mutableStateOf("") }
    var reimbDate by remember { mutableStateOf("") }
    var reimbSrcType by remember { mutableStateOf("bank") }
    var reimbAccId by remember { mutableStateOf("") }
    var reimbFxRate by remember { mutableStateOf("1.000000") }

    var revExpenseId by remember { mutableStateOf<String?>(null) }
    var revDate by remember { mutableStateOf("") }
    var revReason by remember { mutableStateOf("") }

    LazyColumn(
        verticalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier.testTag("b3_expenses_list")
    ) {
        if (state.hasPermission("expense_claim.submit")) {
            item(key = "b3_exp_hdr") {
                Text(
                    text = if (isArabic) "إنشاء مطالبة مصروف تشغيلي" else "Create Expense Claim",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold
                )
            }
            item(key = "b3_exp_form_1") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    MizanDropdownField(
                        label = if (isArabic) "الفترة المحاسبية" else "Fiscal Period",
                        selectedLabel = periodOptions.firstOrNull { it.first == expPeriodId }?.second ?: "",
                        options = periodOptions,
                        onSelect = { expPeriodId = it },
                        modifier = Modifier.fillMaxWidth().testTag("b3_exp_period_picker")
                    )
                    OutlinedTextField(
                        value = expDate,
                        onValueChange = { expDate = it },
                        label = { Text(if (isArabic) "تاريخ المصروف (YYYY-MM-DD)" else "Expense Date (YYYY-MM-DD)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_exp_date_input")
                    )
                }
            }
            item(key = "b3_exp_form_2") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = expPayee,
                        onValueChange = { expPayee = it },
                        label = { Text(if (isArabic) "المستفيد" else "Payee Name") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_exp_payee_input")
                    )
                    OutlinedTextField(
                        value = expDesc,
                        onValueChange = { expDesc = it },
                        label = { Text(if (isArabic) "البيان" else "Description") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_exp_desc_input")
                    )
                }
            }
            item(key = "b3_exp_form_3") {
                val srcTypes = listOf(
                    "cash" to if (isArabic) "نقدي (صندوق)" else "Cash",
                    "bank" to if (isArabic) "بنكي" else "Bank",
                    "payable" to if (isArabic) "ذمم دائنة" else "Payable"
                )
                val acctOptions = when (expSourceType) {
                    "cash" -> cashOptions
                    "bank" -> bankOptions
                    else -> emptyList()
                }
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    MizanDropdownField(
                        label = if (isArabic) "مصدر السداد" else "Payment Source",
                        selectedLabel = srcTypes.firstOrNull { it.first == expSourceType }?.second ?: expSourceType,
                        options = srcTypes,
                        onSelect = {
                            expSourceType = it
                            expAccountId = ""
                        },
                        modifier = Modifier.fillMaxWidth().testTag("b3_exp_source_picker")
                    )
                    if (expSourceType != "payable") {
                        MizanDropdownField(
                            label = if (isArabic) "حساب الصندوق/البنك" else "Cash/Bank Account",
                            selectedLabel = acctOptions.firstOrNull { it.first == expAccountId }?.second ?: "",
                            options = acctOptions,
                            onSelect = { expAccountId = it },
                            modifier = Modifier.fillMaxWidth().testTag("b3_exp_account_picker")
                        )
                    }
                }
            }
            item(key = "b3_exp_form_4") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    MizanDropdownField(
                        label = if (isArabic) "العملة" else "Currency",
                        selectedLabel = currencies.firstOrNull { it.first == expCcy }?.second ?: expCcy,
                        options = currencies,
                        onSelect = { expCcy = it },
                        modifier = Modifier.fillMaxWidth().testTag("b3_exp_ccy_picker")
                    )
                    OutlinedTextField(
                        value = expFxRate,
                        onValueChange = { expFxRate = it },
                        label = { Text(if (isArabic) "سعر الصرف" else "Exchange Rate") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_exp_fx_input")
                    )
                }
            }
            item(key = "b3_exp_form_5") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = expLineAccId,
                        onValueChange = { expLineAccId = it },
                        label = { Text(if (isArabic) "معرّف حساب المصروف (UUID)" else "Expense Account UUID") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_exp_line_account_input")
                    )
                    OutlinedTextField(
                        value = expLineDesc,
                        onValueChange = { expLineDesc = it },
                        label = { Text(if (isArabic) "بيان البند" else "Line Description") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_exp_line_desc_input")
                    )
                }
            }
            item(key = "b3_exp_form_6") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = expLineAmountMinor,
                        onValueChange = { expLineAmountMinor = it },
                        label = { Text(if (isArabic) "مبلغ البند (وحدة صغرى)" else "Line Amount (Minor)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_exp_line_amount_input")
                    )
                    OutlinedTextField(
                        value = expLineTaxMinor,
                        onValueChange = { expLineTaxMinor = it },
                        label = { Text(if (isArabic) "ضريبة البند (وحدة صغرى)" else "Line Tax (Minor)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_exp_line_tax_input")
                    )
                    Button(
                        enabled = !isBusy,
                        onClick = {
                            when {
                                expPeriodId.isBlank() -> onValidationError(if (isArabic) "اختر الفترة المحاسبية." else "Select fiscal period.")
                                !isBatch3IsoDate(expDate) -> onValidationError(if (isArabic) "تاريخ المصروف غير صالح." else "Invalid expense date.")
                                expPayee.trim().isBlank() -> onValidationError(if (isArabic) "أدخل اسم المستفيد." else "Enter payee name.")
                                expDesc.trim().length < 3 -> onValidationError(if (isArabic) "أدخل وصف المصروف (3 أحرف)." else "Enter description (min 3 chars).")
                                expSourceType != "payable" && expAccountId.isBlank() -> onValidationError(if (isArabic) "اختر حساب السداد." else "Select cash or bank account.")
                                expCcy.isBlank() -> onValidationError(if (isArabic) "اختر العملة." else "Select currency.")
                                !isBatch3FxRate(expFxRate) -> onValidationError(if (isArabic) "سعر الصرف غير صالح." else "Invalid exchange rate.")
                                !isBatch3Uuid(expLineAccId) -> onValidationError(if (isArabic) "معرّف حساب المصروف UUID غير صالح." else "Invalid expense account UUID.")
                                expLineDesc.trim().isBlank() -> onValidationError(if (isArabic) "بيان البند مطلوب." else "Line description required.")
                                !isBatch3PositiveMinor(expLineAmountMinor) -> onValidationError(if (isArabic) "مبلغ البند يجب أن يكون موجباً صحيحاً." else "Line amount must be positive integer.")
                                !isBatch3NonNegMinor(expLineTaxMinor) -> onValidationError(if (isArabic) "الضريبة يجب أن تكون عدداً صحيحاً غير سالب." else "Tax must be non-negative integer.")
                                else -> onExecuteCommand {
                                    viewModel.createExpenseOnline(
                                        company,
                                        accountingEntityId,
                                        RestCreateExpenseClaimPayload(
                                            fiscal_period_id = expPeriodId,
                                            expense_date = expDate.trim(),
                                            payee_name = expPayee.trim(),
                                            payment_source_type = expSourceType,
                                            cash_account_id = if (expSourceType == "cash") expAccountId else null,
                                            bank_account_id = if (expSourceType == "bank") expAccountId else null,
                                            currency_code = expCcy,
                                            exchange_rate = expFxRate.trim(),
                                            description = expDesc.trim(),
                                            lines = listOf(
                                                RestExpenseClaimLineInput(
                                                    expense_account_id = expLineAccId.trim(),
                                                    description = expLineDesc.trim(),
                                                    amount_minor = expLineAmountMinor.trim(),
                                                    tax_minor = expLineTaxMinor.trim()
                                                )
                                            )
                                        )
                                    )
                                }
                            }
                        },
                        modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_exp_submit_btn")
                    ) {
                        Text(if (isArabic) "إنشاء مطالبة مصروف" else "Create Expense Claim")
                    }
                }
            }
        }

        items(state.expenses, key = { "exp_${it.id}" }) { exp ->
            Card(modifier = Modifier.fillMaxWidth().testTag("b3_exp_card_${exp.id}")) {
                Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("${exp.code} · ${exp.title} · ${exp.status}", fontWeight = FontWeight.Medium)
                    Batch3LtrMonoText("${exp.amountMinor} ${exp.currencyCode} (${exp.date})")
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (exp.status == "draft" && state.hasPermission("expense_claim.submit")) {
                            Button(
                                enabled = !isBusy,
                                onClick = {
                                    onExecuteCommand {
                                        viewModel.transitionExpenseOnline(company, accountingEntityId, exp.id, RestTransitionExpenseClaimPayload("submit"))
                                    }
                                },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_exp_submit_${exp.id}")
                            ) { Text(if (isArabic) "تقديم" else "Submit") }
                        }
                        if (exp.status == "submitted" && state.hasPermission("expense_claim.approve")) {
                            Button(
                                enabled = !isBusy,
                                onClick = {
                                    onExecuteCommand {
                                        viewModel.transitionExpenseOnline(company, accountingEntityId, exp.id, RestTransitionExpenseClaimPayload("approve"))
                                    }
                                },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_exp_approve_${exp.id}")
                            ) { Text(if (isArabic) "اعتماد" else "Approve") }

                            OutlinedButton(
                                enabled = !isBusy,
                                onClick = { rejectExpenseId = if (rejectExpenseId == exp.id) null else exp.id },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_exp_reject_${exp.id}")
                            ) { Text(if (isArabic) "رفض" else "Reject") }
                        }
                        if (exp.status == "approved" && state.hasPermission("expense_claim.approve")) {
                            Button(
                                enabled = !isBusy,
                                onClick = {
                                    onExecuteCommand {
                                        viewModel.transitionExpenseOnline(company, accountingEntityId, exp.id, RestTransitionExpenseClaimPayload("post", confirm_post = true))
                                    }
                                },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_exp_post_${exp.id}")
                            ) { Text(if (isArabic) "ترحيل" else "Post") }
                        }
                        if (exp.status == "posted" && state.hasPermission("expense_claim.reimburse")) {
                            OutlinedButton(
                                enabled = !isBusy,
                                onClick = { reimbExpenseId = if (reimbExpenseId == exp.id) null else exp.id },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_exp_reimb_open_${exp.id}")
                            ) { Text(if (isArabic) "تعويض/صرف" else "Reimburse") }
                        }
                        if ((exp.status == "posted" || exp.status == "reimbursed") && state.hasPermission("journal_entry.reverse")) {
                            OutlinedButton(
                                enabled = !isBusy,
                                onClick = { revExpenseId = if (revExpenseId == exp.id) null else exp.id },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_exp_rev_open_${exp.id}")
                            ) { Text(if (isArabic) "عكس" else "Reverse") }
                        }
                    }

                    if (rejectExpenseId == exp.id) {
                        OutlinedTextField(
                            value = rejectReason,
                            onValueChange = { rejectReason = it },
                            label = { Text(if (isArabic) "سبب الرفض" else "Reject Reason") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_exp_reject_reason_${exp.id}")
                        )
                        Button(
                            enabled = !isBusy,
                            onClick = {
                                if (rejectReason.trim().isBlank()) {
                                    onValidationError(if (isArabic) "أدخل سبب الرفض." else "Enter reject reason.")
                                } else {
                                    val r = rejectReason.trim()
                                    rejectExpenseId = null
                                    onExecuteCommand {
                                        viewModel.transitionExpenseOnline(company, accountingEntityId, exp.id, RestTransitionExpenseClaimPayload("reject", reason = r))
                                    }
                                }
                            },
                            modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_exp_reject_confirm_${exp.id}")
                        ) { Text(if (isArabic) "تأكيد الرفض" else "Confirm Reject") }
                    }

                    if (reimbExpenseId == exp.id) {
                        val reimbTypes = listOf("cash" to "Cash", "bank" to "Bank")
                        val acctOpts = if (reimbSrcType == "cash") cashOptions else bankOptions
                        MizanDropdownField(
                            label = if (isArabic) "فترة الصرف" else "Period",
                            selectedLabel = periodOptions.firstOrNull { it.first == reimbPeriodId }?.second ?: "",
                            options = periodOptions,
                            onSelect = { reimbPeriodId = it },
                            modifier = Modifier.fillMaxWidth().testTag("b3_exp_reimb_period_${exp.id}")
                        )
                        OutlinedTextField(
                            value = reimbDate,
                            onValueChange = { reimbDate = it },
                            label = { Text(if (isArabic) "تاريخ الصرف (YYYY-MM-DD)" else "Reimburse Date (YYYY-MM-DD)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_exp_reimb_date_${exp.id}")
                        )
                        MizanDropdownField(
                            label = if (isArabic) "مصدر الصرف" else "Source Type",
                            selectedLabel = reimbSrcType,
                            options = reimbTypes,
                            onSelect = { reimbSrcType = it; reimbAccId = "" },
                            modifier = Modifier.fillMaxWidth().testTag("b3_exp_reimb_src_${exp.id}")
                        )
                        MizanDropdownField(
                            label = if (isArabic) "حساب الصرف" else "Cash/Bank Account",
                            selectedLabel = acctOpts.firstOrNull { it.first == reimbAccId }?.second ?: "",
                            options = acctOpts,
                            onSelect = { reimbAccId = it },
                            modifier = Modifier.fillMaxWidth().testTag("b3_exp_reimb_acc_${exp.id}")
                        )
                        OutlinedTextField(
                            value = reimbFxRate,
                            onValueChange = { reimbFxRate = it },
                            label = { Text(if (isArabic) "سعر الصرف" else "Exchange Rate") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_exp_reimb_fx_${exp.id}")
                        )
                        Button(
                            enabled = !isBusy,
                            onClick = {
                                when {
                                    reimbPeriodId.isBlank() -> onValidationError(if (isArabic) "اختر الفترة." else "Select period.")
                                    !isBatch3IsoDate(reimbDate) -> onValidationError(if (isArabic) "تاريخ الصرف غير صالح." else "Invalid date.")
                                    reimbAccId.isBlank() -> onValidationError(if (isArabic) "اختر حساب الصرف." else "Select cash/bank account.")
                                    !isBatch3FxRate(reimbFxRate) -> onValidationError(if (isArabic) "سعر الصرف غير صالح." else "Invalid exchange rate.")
                                    else -> {
                                        val pid = reimbPeriodId
                                        val d = reimbDate.trim()
                                        val src = reimbSrcType
                                        val aid = reimbAccId
                                        val fx = reimbFxRate.trim()
                                        reimbExpenseId = null
                                        onExecuteCommand {
                                            viewModel.reimburseExpenseOnline(
                                                company,
                                                accountingEntityId,
                                                exp.id,
                                                RestReimburseExpenseClaimPayload(
                                                    fiscal_period_id = pid,
                                                    reimbursement_date = d,
                                                    payment_source_type = src,
                                                    cash_account_id = if (src == "cash") aid else null,
                                                    bank_account_id = if (src == "bank") aid else null,
                                                    exchange_rate = fx
                                                )
                                            )
                                        }
                                    }
                                }
                            },
                            modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_exp_reimb_confirm_${exp.id}")
                        ) { Text(if (isArabic) "تأكيد الصرف" else "Confirm Reimburse") }
                    }

                    if (revExpenseId == exp.id) {
                        OutlinedTextField(
                            value = revDate,
                            onValueChange = { revDate = it },
                            label = { Text(if (isArabic) "تاريخ العكس (YYYY-MM-DD)" else "Reversal Date (YYYY-MM-DD)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_exp_rev_date_${exp.id}")
                        )
                        OutlinedTextField(
                            value = revReason,
                            onValueChange = { revReason = it },
                            label = { Text(if (isArabic) "سبب العكس" else "Reversal Reason") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_exp_rev_reason_${exp.id}")
                        )
                        Button(
                            enabled = !isBusy,
                            onClick = {
                                when {
                                    !isBatch3IsoDate(revDate) -> onValidationError(if (isArabic) "تاريخ العكس غير صالح." else "Invalid reversal date.")
                                    revReason.trim().length < 3 -> onValidationError(if (isArabic) "أدخل سبب العكس (3 أحرف)." else "Reason min 3 chars.")
                                    else -> {
                                        val d = revDate.trim()
                                        val r = revReason.trim()
                                        revExpenseId = null
                                        onExecuteCommand {
                                            viewModel.reverseExpenseOnline(company, accountingEntityId, exp.id, RestReverseExpenseClaimPayload(d, r))
                                        }
                                    }
                                }
                            },
                            modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_exp_rev_confirm_${exp.id}")
                        ) { Text(if (isArabic) "تأكيد العكس" else "Confirm Reverse") }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun Batch3FixedAssetsSection(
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
    val catOptions = remember(state.fixedAssetCategories) {
        state.fixedAssetCategories.map { it.id to "${it.code} - ${it.title}" }
    }
    val cashOptions = remember(state.cashAccounts) { state.cashAccounts.map { it.id to "${it.code} - ${it.title}" } }
    val bankOptions = remember(state.bankAccounts) { state.bankAccounts.map { it.id to "${it.code} - ${it.title}" } }

    // Create Category state
    var facCode by remember { mutableStateOf("") }
    var facName by remember { mutableStateOf("") }
    var facLifeMonths by remember { mutableStateOf("60") }
    var facAssetAcc by remember { mutableStateOf("") }
    var facAccumAcc by remember { mutableStateOf("") }
    var facDeprAcc by remember { mutableStateOf("") }
    var facDispAcc by remember { mutableStateOf("") }

    // Create Asset state
    var faCode by remember { mutableStateOf("") }
    var faName by remember { mutableStateOf("") }
    var faCatId by remember { mutableStateOf("") }
    var faAcqDate by remember { mutableStateOf("") }
    var faInServiceDate by remember { mutableStateOf("") }
    var faCcy by remember { mutableStateOf("") }
    var faFxRate by remember { mutableStateOf("1.000000") }
    var faCostMinor by remember { mutableStateOf("") }
    var faSalvageMinor by remember { mutableStateOf("0") }
    var faLifeMonths by remember { mutableStateOf("60") }
    var faSourceType by remember { mutableStateOf("manual_bank") }

    // Inline row actions
    var capAssetId by remember { mutableStateOf<String?>(null) }
    var capPeriodId by remember { mutableStateOf("") }
    var capDate by remember { mutableStateOf("") }
    var capServiceDate by remember { mutableStateOf("") }
    var capPaySrc by remember { mutableStateOf("bank") }
    var capAccId by remember { mutableStateOf("") }

    var statusAssetId by remember { mutableStateOf<String?>(null) }
    var statusTarget by remember { mutableStateOf("impaired") }
    var statusImpairMinor by remember { mutableStateOf("0") }
    var statusReason by remember { mutableStateOf("") }

    var dispAssetId by remember { mutableStateOf<String?>(null) }
    var dispPeriodId by remember { mutableStateOf("") }
    var dispDate by remember { mutableStateOf("") }
    var dispType by remember { mutableStateOf("sale") }
    var dispCcy by remember { mutableStateOf("") }
    var dispFxRate by remember { mutableStateOf("1.000000") }
    var dispProceedsMinor by remember { mutableStateOf("0") }
    var dispReason by remember { mutableStateOf("") }

    // Depreciation Run create + reverse
    var depPeriodId by remember { mutableStateOf("") }
    var depRunDate by remember { mutableStateOf("") }
    var revDepId by remember { mutableStateOf<String?>(null) }
    var revDepDate by remember { mutableStateOf("") }
    var revDepReason by remember { mutableStateOf("") }

    LazyColumn(
        verticalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier.testTag("b3_fixed_assets_list")
    ) {
        item(key = "b3_fa_recon") {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                state.fixedAssetsRecon?.let { rec ->
                    Card(
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                        modifier = Modifier.fillMaxWidth().testTag("b3_fa_recon_card")
                    ) {
                        Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                text = if (isArabic) "مطابقة الأصول الثابتة والأستاذ" else "Fixed Assets Reconciliation",
                                fontWeight = FontWeight.SemiBold
                            )
                            Batch3LtrMonoText("Sub=${rec.subledgerNetBookMinor} GL=${rec.glNetBookMinor} Var=${rec.varianceMinor} (${if (rec.reconciled) "RECONCILED" else "FAIL"})")
                        }
                    }
                }
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                    modifier = Modifier.fillMaxWidth().testTag("b3_fa_edit_gap_notice")
                ) {
                    Text(
                        text = if (isArabic) {
                            "ملاحظة: تعديل بيانات الأصل المسجّل غير متاح عبر الخادم؛ يمكنك تغيير حالة التشغيل أو الرسملة أو الاستبعاد."
                        } else {
                            "Note: Master asset metadata update is not exposed by backend REST; use capitalize, status transition, or disposal."
                        },
                        modifier = Modifier.padding(10.dp),
                        style = MaterialTheme.typography.bodySmall
                    )
                }
            }
        }

        // --- Create Fixed Asset Category ---
        if (state.hasPermission("fixed_asset.create")) {
            item(key = "b3_fac_hdr") {
                Text(
                    text = if (isArabic) "إنشاء فئة أصول ثابتة (${state.fixedAssetCategories.size})" else "Create Asset Category (${state.fixedAssetCategories.size})",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold
                )
            }
            item(key = "b3_fac_form_1") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = facCode,
                        onValueChange = { facCode = it },
                        label = { Text(if (isArabic) "رمز الفئة" else "Category Code") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_fac_code_input")
                    )
                    OutlinedTextField(
                        value = facName,
                        onValueChange = { facName = it },
                        label = { Text(if (isArabic) "اسم الفئة" else "Category Name") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_fac_name_input")
                    )
                    OutlinedTextField(
                        value = facLifeMonths,
                        onValueChange = { facLifeMonths = it },
                        label = { Text(if (isArabic) "العمر الافتراضي (أشهر)" else "Default Useful Life (Months)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_fac_life_input")
                    )
                }
            }
            item(key = "b3_fac_form_2") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = facAssetAcc,
                        onValueChange = { facAssetAcc = it },
                        label = { Text(if (isArabic) "حساب الأصل (UUID)" else "Asset Account UUID") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_fac_asset_acc_input")
                    )
                    OutlinedTextField(
                        value = facAccumAcc,
                        onValueChange = { facAccumAcc = it },
                        label = { Text(if (isArabic) "مجمع الإهلاك (UUID)" else "Accum Depr Account UUID") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_fac_accum_acc_input")
                    )
                }
            }
            item(key = "b3_fac_form_3") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = facDeprAcc,
                        onValueChange = { facDeprAcc = it },
                        label = { Text(if (isArabic) "مصروف الإهلاك (UUID)" else "Depr Expense Account UUID") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_fac_depr_acc_input")
                    )
                    OutlinedTextField(
                        value = facDispAcc,
                        onValueChange = { facDispAcc = it },
                        label = { Text(if (isArabic) "أرباح/خسائر الاستبعاد (UUID)" else "Disposal Gain/Loss UUID") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_fac_disp_acc_input")
                    )
                    Button(
                        enabled = !isBusy,
                        onClick = {
                            val life = facLifeMonths.trim().toIntOrNull()
                            when {
                                facCode.trim().length < 2 -> onValidationError(if (isArabic) "أدخل رمز الفئة." else "Enter category code.")
                                facName.trim().length < 2 -> onValidationError(if (isArabic) "أدخل اسم الفئة." else "Enter category name.")
                                life == null || life !in 1..1200 -> onValidationError(if (isArabic) "العمر بالأشهر 1..1200." else "Useful life must be 1..1200 months.")
                                !isBatch3Uuid(facAssetAcc) || !isBatch3Uuid(facAccumAcc) || !isBatch3Uuid(facDeprAcc) || !isBatch3Uuid(facDispAcc) ->
                                    onValidationError(if (isArabic) "تحقق من معرّفات الحسابات الأربعة (UUID)." else "All 4 GL account UUIDs must be valid.")
                                else -> onExecuteCommand {
                                    viewModel.createFixedAssetCategoryOnline(
                                        company,
                                        accountingEntityId,
                                        RestCreateFixedAssetCategoryPayload(
                                            code = facCode.trim(),
                                            name = facName.trim(),
                                            default_useful_life_months = life,
                                            asset_account_id = facAssetAcc.trim(),
                                            accum_depr_account_id = facAccumAcc.trim(),
                                            depr_expense_account_id = facDeprAcc.trim(),
                                            disposal_gain_loss_account_id = facDispAcc.trim()
                                        )
                                    )
                                }
                            }
                        },
                        modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_fac_submit_btn")
                    ) { Text(if (isArabic) "إنشاء الفئة" else "Create Category") }
                }
            }

            // --- Create Fixed Asset ---
            item(key = "b3_fa_hdr") {
                Text(
                    text = if (isArabic) "تسجيل أصل ثابت جديد" else "Register Fixed Asset",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold
                )
            }
            item(key = "b3_fa_form_1") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = faCode,
                        onValueChange = { faCode = it },
                        label = { Text(if (isArabic) "رمز الأصل" else "Asset Code") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_fa_code_input")
                    )
                    OutlinedTextField(
                        value = faName,
                        onValueChange = { faName = it },
                        label = { Text(if (isArabic) "اسم الأصل" else "Asset Name") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_fa_name_input")
                    )
                    MizanDropdownField(
                        label = if (isArabic) "فئة الأصل" else "Asset Category",
                        selectedLabel = catOptions.firstOrNull { it.first == faCatId }?.second ?: "",
                        options = catOptions,
                        onSelect = { faCatId = it },
                        modifier = Modifier.fillMaxWidth().testTag("b3_fa_cat_picker")
                    )
                }
            }
            item(key = "b3_fa_form_2") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = faAcqDate,
                        onValueChange = { faAcqDate = it },
                        label = { Text(if (isArabic) "تاريخ الاستحواذ (YYYY-MM-DD)" else "Acquisition Date (YYYY-MM-DD)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_fa_acq_date_input")
                    )
                    OutlinedTextField(
                        value = faInServiceDate,
                        onValueChange = { faInServiceDate = it },
                        label = { Text(if (isArabic) "تاريخ التشغيل (اختياري)" else "In-Service Date (Optional)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_fa_in_service_input")
                    )
                }
            }
            item(key = "b3_fa_form_3") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    MizanDropdownField(
                        label = if (isArabic) "العملة" else "Currency",
                        selectedLabel = currencies.firstOrNull { it.first == faCcy }?.second ?: faCcy,
                        options = currencies,
                        onSelect = { faCcy = it },
                        modifier = Modifier.fillMaxWidth().testTag("b3_fa_ccy_picker")
                    )
                    OutlinedTextField(
                        value = faFxRate,
                        onValueChange = { faFxRate = it },
                        label = { Text(if (isArabic) "سعر الصرف" else "Exchange Rate") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_fa_fx_input")
                    )
                    OutlinedTextField(
                        value = faCostMinor,
                        onValueChange = { faCostMinor = it },
                        label = { Text(if (isArabic) "تكلفة الاستحواذ (وحدة صغرى)" else "Acquisition Cost (Minor)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_fa_cost_input")
                    )
                }
            }
            item(key = "b3_fa_form_4") {
                val faSources = listOf(
                    "manual_bank" to "manual_bank",
                    "manual_cash" to "manual_cash",
                    "supplier_invoice_line" to "supplier_invoice_line",
                    "cip" to "cip",
                    "opening" to "opening"
                )
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = faSalvageMinor,
                        onValueChange = { faSalvageMinor = it },
                        label = { Text(if (isArabic) "قيمة الخردة (وحدة صغرى)" else "Salvage Value (Minor)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_fa_salvage_input")
                    )
                    OutlinedTextField(
                        value = faLifeMonths,
                        onValueChange = { faLifeMonths = it },
                        label = { Text(if (isArabic) "العمر الإنتاجي (أشهر)" else "Useful Life (Months)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_fa_life_input")
                    )
                    MizanDropdownField(
                        label = if (isArabic) "مصدر الأصل" else "Source Type",
                        selectedLabel = faSourceType,
                        options = faSources,
                        onSelect = { faSourceType = it },
                        modifier = Modifier.fillMaxWidth().testTag("b3_fa_source_picker")
                    )
                    Button(
                        enabled = !isBusy,
                        onClick = {
                            val life = faLifeMonths.trim().toIntOrNull()
                            when {
                                faCode.trim().length < 2 -> onValidationError(if (isArabic) "أدخل رمز الأصل." else "Enter asset code.")
                                faName.trim().length < 2 -> onValidationError(if (isArabic) "أدخل اسم الأصل." else "Enter asset name.")
                                !isBatch3IsoDate(faAcqDate) -> onValidationError(if (isArabic) "تاريخ الاستحواذ غير صالح." else "Invalid acquisition date.")
                                faInServiceDate.isNotBlank() && !isBatch3IsoDate(faInServiceDate) -> onValidationError(if (isArabic) "تاريخ التشغيل غير صالح." else "Invalid in-service date.")
                                faCcy.isBlank() -> onValidationError(if (isArabic) "اختر العملة." else "Select currency.")
                                !isBatch3FxRate(faFxRate) -> onValidationError(if (isArabic) "سعر الصرف غير صالح." else "Invalid exchange rate.")
                                !isBatch3PositiveMinor(faCostMinor) -> onValidationError(if (isArabic) "التكلفة يجب أن تكون موجبة صحيحة." else "Cost must be positive integer.")
                                !isBatch3NonNegMinor(faSalvageMinor) -> onValidationError(if (isArabic) "قيمة الخردة غير صالحة." else "Salvage must be non-negative integer.")
                                life == null || life !in 1..1200 -> onValidationError(if (isArabic) "العمر 1..1200 شهراً." else "Useful life 1..1200 months.")
                                else -> onExecuteCommand {
                                    viewModel.createFixedAssetOnline(
                                        company,
                                        accountingEntityId,
                                        RestCreateFixedAssetPayload(
                                            asset_code = faCode.trim(),
                                            name = faName.trim(),
                                            category_id = faCatId.ifBlank { null },
                                            acquisition_date = faAcqDate.trim(),
                                            in_service_date = faInServiceDate.trim().ifBlank { null },
                                            currency_code = faCcy,
                                            exchange_rate = faFxRate.trim(),
                                            acquisition_cost_minor = faCostMinor.trim(),
                                            salvage_value_minor = faSalvageMinor.trim(),
                                            useful_life_months = life,
                                            source_type = faSourceType
                                        )
                                    )
                                }
                            }
                        },
                        modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_fa_submit_btn")
                    ) { Text(if (isArabic) "تسجيل الأصل" else "Create Fixed Asset") }
                }
            }
        }

        // --- Fixed Assets List ---
        items(state.fixedAssets, key = { "fa_${it.id}" }) { asset ->
            Card(modifier = Modifier.fillMaxWidth().testTag("b3_fa_card_${asset.id}")) {
                Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("${asset.code} — ${asset.title} (${asset.status})", fontWeight = FontWeight.Medium)
                    Batch3LtrMonoText("NBV: ${asset.amountMinor} ${asset.currencyCode}")
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (asset.status == "draft" && state.hasPermission("fixed_asset.capitalize")) {
                            Button(
                                enabled = !isBusy,
                                onClick = { capAssetId = if (capAssetId == asset.id) null else asset.id },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_fa_cap_open_${asset.id}")
                            ) { Text(if (isArabic) "رسملة" else "Capitalize") }
                        }
                        if (asset.status != "disposed" && state.hasPermission("fixed_asset.update")) {
                            OutlinedButton(
                                enabled = !isBusy,
                                onClick = { statusAssetId = if (statusAssetId == asset.id) null else asset.id },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_fa_status_open_${asset.id}")
                            ) { Text(if (isArabic) "تغيير الحالة" else "Status") }
                        }
                        if (asset.status != "disposed" && asset.status != "draft" && state.hasPermission("fixed_asset.dispose")) {
                            OutlinedButton(
                                enabled = !isBusy,
                                onClick = { dispAssetId = if (dispAssetId == asset.id) null else asset.id },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_fa_disp_open_${asset.id}")
                            ) { Text(if (isArabic) "استبعاد" else "Dispose") }
                        }
                    }

                    if (capAssetId == asset.id) {
                        val paySrcs = listOf("cash" to "cash", "bank" to "bank", "ap_or_cip" to "ap_or_cip", "opening" to "opening")
                        val acctOpts = when (capPaySrc) {
                            "cash" -> cashOptions
                            "bank" -> bankOptions
                            else -> emptyList()
                        }
                        MizanDropdownField(
                            label = if (isArabic) "الفترة" else "Period",
                            selectedLabel = periodOptions.firstOrNull { it.first == capPeriodId }?.second ?: "",
                            options = periodOptions,
                            onSelect = { capPeriodId = it },
                            modifier = Modifier.fillMaxWidth().testTag("b3_fa_cap_period_${asset.id}")
                        )
                        OutlinedTextField(
                            value = capDate,
                            onValueChange = { capDate = it },
                            label = { Text(if (isArabic) "تاريخ الرسملة (YYYY-MM-DD)" else "Capitalization Date") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_fa_cap_date_${asset.id}")
                        )
                        OutlinedTextField(
                            value = capServiceDate,
                            onValueChange = { capServiceDate = it },
                            label = { Text(if (isArabic) "تاريخ التشغيل (YYYY-MM-DD)" else "In-Service Date") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_fa_cap_service_${asset.id}")
                        )
                        MizanDropdownField(
                            label = if (isArabic) "مصدر السداد" else "Payment Source",
                            selectedLabel = capPaySrc,
                            options = paySrcs,
                            onSelect = { capPaySrc = it; capAccId = "" },
                            modifier = Modifier.fillMaxWidth().testTag("b3_fa_cap_src_${asset.id}")
                        )
                        if (capPaySrc == "cash" || capPaySrc == "bank") {
                            MizanDropdownField(
                                label = if (isArabic) "الحساب" else "Account",
                                selectedLabel = acctOpts.firstOrNull { it.first == capAccId }?.second ?: "",
                                options = acctOpts,
                                onSelect = { capAccId = it },
                                modifier = Modifier.fillMaxWidth().testTag("b3_fa_cap_acc_${asset.id}")
                            )
                        }
                        Button(
                            enabled = !isBusy,
                            onClick = {
                                when {
                                    capPeriodId.isBlank() -> onValidationError(if (isArabic) "اختر الفترة." else "Select period.")
                                    !isBatch3IsoDate(capDate) || !isBatch3IsoDate(capServiceDate) -> onValidationError(if (isArabic) "تواريخ الرسملة غير صالحة." else "Invalid capitalization dates.")
                                    (capPaySrc == "cash" || capPaySrc == "bank") && capAccId.isBlank() -> onValidationError(if (isArabic) "اختر الحساب." else "Select account.")
                                    else -> {
                                        val pid = capPeriodId
                                        val cd = capDate.trim()
                                        val sd = capServiceDate.trim()
                                        val ps = capPaySrc
                                        val aid = capAccId
                                        capAssetId = null
                                        onExecuteCommand {
                                            viewModel.capitalizeFixedAssetOnline(
                                                company,
                                                accountingEntityId,
                                                asset.id,
                                                RestCapitalizeFixedAssetPayload(
                                                    fiscal_period_id = pid,
                                                    capitalization_date = cd,
                                                    in_service_date = sd,
                                                    payment_source = ps,
                                                    cash_account_id = if (ps == "cash") aid else null,
                                                    bank_account_id = if (ps == "bank") aid else null
                                                )
                                            )
                                        }
                                    }
                                }
                            },
                            modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_fa_cap_confirm_${asset.id}")
                        ) { Text(if (isArabic) "تأكيد الرسملة" else "Confirm Capitalize") }
                    }

                    if (statusAssetId == asset.id) {
                        val stOpts = listOf("active" to "active", "impaired" to "impaired", "suspended" to "suspended")
                        MizanDropdownField(
                            label = if (isArabic) "الحالة الجديدة" else "Target Status",
                            selectedLabel = statusTarget,
                            options = stOpts,
                            onSelect = { statusTarget = it },
                            modifier = Modifier.fillMaxWidth().testTag("b3_fa_status_picker_${asset.id}")
                        )
                        if (statusTarget == "impaired") {
                            OutlinedTextField(
                                value = statusImpairMinor,
                                onValueChange = { statusImpairMinor = it },
                                label = { Text(if (isArabic) "مبلغ الاضمحلال (وحدة صغرى)" else "Impairment (Minor)") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth().testTag("b3_fa_impair_input_${asset.id}")
                            )
                        }
                        OutlinedTextField(
                            value = statusReason,
                            onValueChange = { statusReason = it },
                            label = { Text(if (isArabic) "السبب" else "Reason") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_fa_status_reason_${asset.id}")
                        )
                        Button(
                            enabled = !isBusy,
                            onClick = {
                                when {
                                    statusTarget == "impaired" && !isBatch3NonNegMinor(statusImpairMinor) ->
                                        onValidationError(if (isArabic) "مبلغ الاضمحلال غير صالح." else "Invalid impairment amount.")
                                    statusReason.isNotBlank() && statusReason.trim().length < 3 ->
                                        onValidationError(if (isArabic) "السبب 3 أحرف على الأقل." else "Reason min 3 chars.")
                                    else -> {
                                        val st = statusTarget
                                        val imp = if (st == "impaired") statusImpairMinor.trim() else null
                                        val r = statusReason.trim().ifBlank { null }
                                        statusAssetId = null
                                        onExecuteCommand {
                                            viewModel.transitionFixedAssetStatusOnline(
                                                company,
                                                accountingEntityId,
                                                asset.id,
                                                RestTransitionFixedAssetStatusPayload(st, imp, r)
                                            )
                                        }
                                    }
                                }
                            },
                            modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_fa_status_confirm_${asset.id}")
                        ) { Text(if (isArabic) "تحديث الحالة" else "Update Status") }
                    }

                    if (dispAssetId == asset.id) {
                        val dispTypes = listOf("sale" to "sale", "scrap" to "scrap", "write_off" to "write_off")
                        MizanDropdownField(
                            label = if (isArabic) "الفترة" else "Period",
                            selectedLabel = periodOptions.firstOrNull { it.first == dispPeriodId }?.second ?: "",
                            options = periodOptions,
                            onSelect = { dispPeriodId = it },
                            modifier = Modifier.fillMaxWidth().testTag("b3_fa_disp_period_${asset.id}")
                        )
                        OutlinedTextField(
                            value = dispDate,
                            onValueChange = { dispDate = it },
                            label = { Text(if (isArabic) "تاريخ الاستبعاد (YYYY-MM-DD)" else "Disposal Date") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_fa_disp_date_${asset.id}")
                        )
                        MizanDropdownField(
                            label = if (isArabic) "نوع الاستبعاد" else "Disposal Type",
                            selectedLabel = dispType,
                            options = dispTypes,
                            onSelect = { dispType = it },
                            modifier = Modifier.fillMaxWidth().testTag("b3_fa_disp_type_${asset.id}")
                        )
                        MizanDropdownField(
                            label = if (isArabic) "العملة" else "Currency",
                            selectedLabel = currencies.firstOrNull { it.first == dispCcy }?.second ?: dispCcy,
                            options = currencies,
                            onSelect = { dispCcy = it },
                            modifier = Modifier.fillMaxWidth().testTag("b3_fa_disp_ccy_${asset.id}")
                        )
                        OutlinedTextField(
                            value = dispFxRate,
                            onValueChange = { dispFxRate = it },
                            label = { Text(if (isArabic) "سعر الصرف" else "Exchange Rate") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_fa_disp_fx_${asset.id}")
                        )
                        OutlinedTextField(
                            value = dispProceedsMinor,
                            onValueChange = { dispProceedsMinor = it },
                            label = { Text(if (isArabic) "متحصلات البيع (وحدة صغرى)" else "Proceeds (Minor)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_fa_disp_proceeds_${asset.id}")
                        )
                        OutlinedTextField(
                            value = dispReason,
                            onValueChange = { dispReason = it },
                            label = { Text(if (isArabic) "سبب الاستبعاد" else "Reason") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_fa_disp_reason_${asset.id}")
                        )
                        Button(
                            enabled = !isBusy,
                            onClick = {
                                when {
                                    dispPeriodId.isBlank() -> onValidationError(if (isArabic) "اختر الفترة." else "Select period.")
                                    !isBatch3IsoDate(dispDate) -> onValidationError(if (isArabic) "تاريخ الاستبعاد غير صالح." else "Invalid disposal date.")
                                    dispCcy.isBlank() -> onValidationError(if (isArabic) "اختر العملة." else "Select currency.")
                                    !isBatch3FxRate(dispFxRate) -> onValidationError(if (isArabic) "سعر الصرف غير صالح." else "Invalid exchange rate.")
                                    !isBatch3NonNegMinor(dispProceedsMinor) -> onValidationError(if (isArabic) "المتحصلات غير صالحة." else "Invalid proceeds minor.")
                                    else -> {
                                        val pid = dispPeriodId
                                        val dt = dispDate.trim()
                                        val tp = dispType
                                        val ccy = dispCcy
                                        val fx = dispFxRate.trim()
                                        val pr = dispProceedsMinor.trim()
                                        val rs = dispReason.trim().ifBlank { null }
                                        dispAssetId = null
                                        onExecuteCommand {
                                            viewModel.disposeFixedAssetOnline(
                                                company,
                                                accountingEntityId,
                                                asset.id,
                                                RestDisposeFixedAssetPayload(
                                                    fiscal_period_id = pid,
                                                    disposal_date = dt,
                                                    disposal_type = tp,
                                                    currency_code = ccy,
                                                    exchange_rate = fx,
                                                    proceeds_minor = pr,
                                                    reason = rs
                                                )
                                            )
                                        }
                                    }
                                }
                            },
                            modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_fa_disp_confirm_${asset.id}")
                        ) { Text(if (isArabic) "تأكيد الاستبعاد" else "Confirm Dispose") }
                    }
                }
            }
        }

        // --- Create Depreciation Run ---
        if (state.hasPermission("depreciation.preview")) {
            item(key = "b3_dep_hdr") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(
                        text = if (isArabic) "تشغيل الإهلاك" else "Depreciation Runs",
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.Bold
                    )
                    MizanDropdownField(
                        label = if (isArabic) "الفترة المحاسبية" else "Fiscal Period",
                        selectedLabel = periodOptions.firstOrNull { it.first == depPeriodId }?.second ?: "",
                        options = periodOptions,
                        onSelect = { depPeriodId = it },
                        modifier = Modifier.fillMaxWidth().testTag("b3_dep_period_picker")
                    )
                    OutlinedTextField(
                        value = depRunDate,
                        onValueChange = { depRunDate = it },
                        label = { Text(if (isArabic) "تاريخ التشغيل (YYYY-MM-DD)" else "Run Date (YYYY-MM-DD)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_dep_date_input")
                    )
                    Button(
                        enabled = !isBusy,
                        onClick = {
                            when {
                                depPeriodId.isBlank() -> onValidationError(if (isArabic) "اختر الفترة." else "Select period.")
                                !isBatch3IsoDate(depRunDate) -> onValidationError(if (isArabic) "تاريخ التشغيل غير صالح." else "Invalid run date.")
                                else -> onExecuteCommand {
                                    viewModel.createDepreciationRunOnline(
                                        company,
                                        accountingEntityId,
                                        RestCreateDepreciationRunPayload(depPeriodId, depRunDate.trim())
                                    )
                                }
                            }
                        },
                        modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_dep_create_btn")
                    ) { Text(if (isArabic) "إنشاء تشغيل إهلاك" else "Create Depreciation Run") }
                }
            }
        }

        items(state.depreciationRuns, key = { "dep_${it.id}" }) { run ->
            Card(modifier = Modifier.fillMaxWidth().testTag("b3_dep_card_${run.id}")) {
                Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("${run.code} · ${run.status}", fontWeight = FontWeight.Medium)
                    Batch3LtrMonoText("Total: ${run.amountMinor} (${run.date})")
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (run.status == "draft" && state.hasPermission("depreciation.preview")) {
                            OutlinedButton(
                                enabled = !isBusy,
                                onClick = {
                                    onExecuteCommand {
                                        viewModel.transitionDepreciationRunOnline(company, accountingEntityId, run.id, RestTransitionDepreciationRunPayload("review"))
                                    }
                                },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_dep_review_${run.id}")
                            ) { Text(if (isArabic) "مراجعة" else "Review") }
                        }
                        if (run.status == "reviewed" && state.hasPermission("depreciation.preview")) {
                            Button(
                                enabled = !isBusy,
                                onClick = {
                                    onExecuteCommand {
                                        viewModel.transitionDepreciationRunOnline(company, accountingEntityId, run.id, RestTransitionDepreciationRunPayload("approve"))
                                    }
                                },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_dep_approve_${run.id}")
                            ) { Text(if (isArabic) "اعتماد" else "Approve") }
                        }
                        if (run.status == "approved" && state.hasPermission("depreciation.post")) {
                            Button(
                                enabled = !isBusy,
                                onClick = {
                                    onExecuteCommand {
                                        viewModel.transitionDepreciationRunOnline(company, accountingEntityId, run.id, RestTransitionDepreciationRunPayload("post", confirm_post = true))
                                    }
                                },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_dep_post_${run.id}")
                            ) { Text(if (isArabic) "ترحيل" else "Post") }
                        }
                        if (run.status == "posted" && state.hasPermission("depreciation.post")) {
                            OutlinedButton(
                                enabled = !isBusy,
                                onClick = {
                                    onExecuteCommand {
                                        viewModel.transitionDepreciationRunOnline(company, accountingEntityId, run.id, RestTransitionDepreciationRunPayload("close"))
                                    }
                                },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_dep_close_${run.id}")
                            ) { Text(if (isArabic) "إغلاق" else "Close") }
                        }
                        if ((run.status == "posted" || run.status == "closed") && state.hasPermission("depreciation.reverse")) {
                            OutlinedButton(
                                enabled = !isBusy,
                                onClick = { revDepId = if (revDepId == run.id) null else run.id },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_dep_rev_open_${run.id}")
                            ) { Text(if (isArabic) "عكس" else "Reverse") }
                        }
                    }
                    if (revDepId == run.id) {
                        OutlinedTextField(
                            value = revDepDate,
                            onValueChange = { revDepDate = it },
                            label = { Text(if (isArabic) "تاريخ العكس (YYYY-MM-DD)" else "Reversal Date") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_dep_rev_date_${run.id}")
                        )
                        OutlinedTextField(
                            value = revDepReason,
                            onValueChange = { revDepReason = it },
                            label = { Text(if (isArabic) "سبب العكس" else "Reason") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_dep_rev_reason_${run.id}")
                        )
                        Button(
                            enabled = !isBusy,
                            onClick = {
                                when {
                                    !isBatch3IsoDate(revDepDate) -> onValidationError(if (isArabic) "تاريخ العكس غير صالح." else "Invalid reversal date.")
                                    revDepReason.trim().length < 3 -> onValidationError(if (isArabic) "السبب 3 أحرف على الأقل." else "Reason min 3 chars.")
                                    else -> {
                                        val d = revDepDate.trim()
                                        val r = revDepReason.trim()
                                        revDepId = null
                                        onExecuteCommand {
                                            viewModel.reverseDepreciationRunOnline(company, accountingEntityId, run.id, RestReverseDepreciationRunPayload(d, r))
                                        }
                                    }
                                }
                            },
                            modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_dep_rev_confirm_${run.id}")
                        ) { Text(if (isArabic) "تأكيد العكس" else "Confirm Reverse") }
                    }
                }
            }
        }
    }
}
