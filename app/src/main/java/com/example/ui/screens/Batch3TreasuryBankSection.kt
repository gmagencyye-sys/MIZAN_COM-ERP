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
import com.example.data.cloud.RestBankStatementImportLineInput
import com.example.data.cloud.RestCommandOutcome
import com.example.data.cloud.RestCreateBankAccountPayload
import com.example.data.cloud.RestCreateBankReconAdjustmentPayload
import com.example.data.cloud.RestCreateBankReconciliationSessionPayload
import com.example.data.cloud.RestCreateCashAccountPayload
import com.example.data.cloud.RestCreateTreasuryTransferPayload
import com.example.data.cloud.RestImportBankStatementPayload
import com.example.data.cloud.RestMatchBankAllocationInput
import com.example.data.cloud.RestMatchBankStatementLinePayload
import com.example.data.cloud.RestReverseTreasuryTransferPayload
import com.example.data.cloud.RestTransitionBankReconPayload
import com.example.data.cloud.RestUnmatchBankStatementPayload
import com.example.data.local.entity.CompanyEntity
import com.example.ui.components.MizanDropdownField
import com.example.ui.viewmodel.Batch3CloudUiState
import com.example.ui.viewmodel.Batch3CloudViewModel

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun Batch3TreasuryBankSection(
    state: Batch3CloudUiState,
    isArabic: Boolean,
    company: CompanyEntity?,
    accountingEntityId: String,
    viewModel: Batch3CloudViewModel,
    onExecuteCommand: (suspend () -> Result<RestCommandOutcome>) -> Unit,
    onLoadDetail: (String) -> Unit,
    onValidationError: (String) -> Unit
) {
    val isBusy = state.isLoading || state.isSubmitting
    val periods = remember(state.fiscalPeriods, state.entityContext?.fiscalPeriods) { batch3Periods(state) }
    val currencies = remember(state.entityContext) { batch3CurrencyOptions(state) }

    val periodOptions = remember(periods) { periods.map { it.id to "${it.periodCode} (${it.status})" } }
    val bankOptions = remember(state.bankAccounts) {
        state.bankAccounts.map { it.id to "${it.code} - ${it.title} (${it.currencyCode})" }
    }
    val allTreasuryOptions = remember(state.cashAccounts, state.bankAccounts) {
        buildList {
            state.cashAccounts.forEach { add("cash:${it.id}" to "Cash: ${it.code} - ${it.title} (${it.currencyCode})") }
            state.bankAccounts.forEach { add("bank:${it.id}" to "Bank: ${it.code} - ${it.title} (${it.currencyCode})") }
        }
    }

    // Cash Account Form State
    var caCode by remember { mutableStateOf("") }
    var caName by remember { mutableStateOf("") }
    var caLedgerId by remember { mutableStateOf("") }
    var caCcy by remember { mutableStateOf("") }
    var caOpeningMinor by remember { mutableStateOf("0") }

    // Bank Account Form State
    var baCode by remember { mutableStateOf("") }
    var baName by remember { mutableStateOf("") }
    var baBankName by remember { mutableStateOf("") }
    var baLedgerId by remember { mutableStateOf("") }
    var baCcy by remember { mutableStateOf("") }
    var baIban by remember { mutableStateOf("") }
    var baOpeningMinor by remember { mutableStateOf("0") }

    // Treasury Transfer Form State
    var trPeriodId by remember { mutableStateOf("") }
    var trDate by remember { mutableStateOf("") }
    var trFromKey by remember { mutableStateOf("") }
    var trToKey by remember { mutableStateOf("") }
    var trAmountMinor by remember { mutableStateOf("") }
    var trFxRate by remember { mutableStateOf("") }
    var trNotes by remember { mutableStateOf("") }

    // Reverse Transfer Inline State
    var reverseTransferId by remember { mutableStateOf<String?>(null) }
    var reverseTransferDate by remember { mutableStateOf("") }
    var reverseTransferReason by remember { mutableStateOf("") }

    // Bank Statement Import Form State
    var bsiBankId by remember { mutableStateOf("") }
    var bsiFileName by remember { mutableStateOf("") }
    var bsiRawCsv by remember { mutableStateOf("") }
    var bsiLineDate by remember { mutableStateOf("") }
    var bsiLineDesc by remember { mutableStateOf("") }
    var bsiLineAmountMinor by remember { mutableStateOf("") }

    // Bank Recon Session Create Form State
    var brecBankId by remember { mutableStateOf("") }
    var brecPeriodId by remember { mutableStateOf("") }
    var brecStartDate by remember { mutableStateOf("") }
    var brecEndDate by remember { mutableStateOf("") }
    var brecOpenBalMinor by remember { mutableStateOf("") }
    var brecCloseBalMinor by remember { mutableStateOf("") }

    // Bank Recon Reopen Reason State
    var reopenReconId by remember { mutableStateOf<String?>(null) }
    var reopenReconReason by remember { mutableStateOf("") }

    // Bank Recon Match / Unmatch / Adjustment Form State
    var matchLineId by remember { mutableStateOf("") }
    var matchJeId by remember { mutableStateOf("") }
    var matchPostingId by remember { mutableStateOf("") }
    var matchAmountMinor by remember { mutableStateOf("") }
    var unmatchReasonById by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var adjPeriodId by remember { mutableStateOf("") }
    var adjDate by remember { mutableStateOf("") }
    var adjType by remember { mutableStateOf("bank_fee") }
    var adjAmountMinor by remember { mutableStateOf("") }
    var adjOffsetAccountId by remember { mutableStateOf("") }
    var adjDesc by remember { mutableStateOf("") }

    LazyColumn(
        verticalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier.testTag("b3_treasury_bank_list")
    ) {
        item(key = "b3_t_summary") {
            Card(modifier = Modifier.fillMaxWidth().testTag("b3_t_summary")) {
                Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        text = if (isArabic) {
                            "الصناديق (${state.cashAccounts.size}) · البنوك (${state.bankAccounts.size}) · التحويلات (${state.treasuryTransfers.size})"
                        } else {
                            "Cash (${state.cashAccounts.size}) · Banks (${state.bankAccounts.size}) · Transfers (${state.treasuryTransfers.size})"
                        },
                        fontWeight = FontWeight.SemiBold
                    )
                    state.cashAccounts.forEach { c ->
                        Batch3LtrMonoText("${c.code} · ${c.title}: ${c.amountMinor} ${c.currencyCode}")
                    }
                    state.bankAccounts.forEach { b ->
                        Batch3LtrMonoText("${b.code} · ${b.title}: ${b.amountMinor} ${b.currencyCode}")
                    }
                }
            }
        }

        // --- Create Cash Account ---
        if (state.hasPermission("cash_account.create")) {
            item(key = "b3_ca_hdr") {
                Text(
                    text = if (isArabic) "إنشاء حساب صندوق نقدي" else "Create Cash Account",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold
                )
            }
            item(key = "b3_ca_row1") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = caCode,
                        onValueChange = { caCode = it },
                        label = { Text(if (isArabic) "رمز الصندوق" else "Cash Code") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_ca_code_input")
                    )
                    OutlinedTextField(
                        value = caName,
                        onValueChange = { caName = it },
                        label = { Text(if (isArabic) "اسم الصندوق" else "Cash Name") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_ca_name_input")
                    )
                }
            }
            item(key = "b3_ca_row2") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = caLedgerId,
                        onValueChange = { caLedgerId = it },
                        label = { Text(if (isArabic) "معرّف حساب الأستاذ (UUID)" else "Ledger Account UUID") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_ca_ledger_input")
                    )
                    MizanDropdownField(
                        label = if (isArabic) "العملة" else "Currency",
                        selectedLabel = currencies.firstOrNull { it.first == caCcy }?.second ?: caCcy,
                        options = currencies,
                        onSelect = { caCcy = it },
                        modifier = Modifier.fillMaxWidth().testTag("b3_ca_ccy_picker")
                    )
                }
            }
            item(key = "b3_ca_row3") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = caOpeningMinor,
                        onValueChange = { caOpeningMinor = it },
                        label = { Text(if (isArabic) "الرصيد الافتتاحي (وحدة صغرى)" else "Opening Balance (Minor)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_ca_open_bal_input")
                    )
                    Button(
                        enabled = !isBusy,
                        onClick = {
                            when {
                                caCode.trim().length < 2 -> onValidationError(if (isArabic) "أدخل رمز صندوق صالح (حرفان على الأقل)." else "Enter valid cash code (min 2 chars).")
                                caName.trim().length < 2 -> onValidationError(if (isArabic) "أدخل اسم الصندوق." else "Enter valid cash name.")
                                !isBatch3Uuid(caLedgerId) -> onValidationError(if (isArabic) "معرّف حساب الأستاذ UUID غير صالح." else "Invalid ledger account UUID.")
                                caCcy.isBlank() -> onValidationError(if (isArabic) "اختر العملة من السياق." else "Select currency.")
                                !isBatch3NonNegMinor(caOpeningMinor) -> onValidationError(if (isArabic) "الرصيد الافتتاحي يجب أن يكون عدداً صحيحاً غير سالب." else "Opening balance must be a non-negative integer.")
                                else -> onExecuteCommand {
                                    viewModel.createCashAccountOnline(
                                        company,
                                        accountingEntityId,
                                        RestCreateCashAccountPayload(
                                            code = caCode.trim(),
                                            name = caName.trim(),
                                            ledger_account_id = caLedgerId.trim(),
                                            currency_code = caCcy.trim(),
                                            opening_balance_minor = caOpeningMinor.trim()
                                        )
                                    )
                                }
                            }
                        },
                        modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_ca_submit_btn")
                    ) {
                        Text(if (isArabic) "إنشاء الصندوق" else "Create Cash Account")
                    }
                }
            }
        }

        // --- Create Bank Account ---
        if (state.hasPermission("bank_account.create")) {
            item(key = "b3_ba_hdr") {
                Text(
                    text = if (isArabic) "إنشاء حساب بنكي" else "Create Bank Account",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold
                )
            }
            item(key = "b3_ba_row1") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = baCode,
                        onValueChange = { baCode = it },
                        label = { Text(if (isArabic) "رمز البنك" else "Bank Code") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_ba_code_input")
                    )
                    OutlinedTextField(
                        value = baName,
                        onValueChange = { baName = it },
                        label = { Text(if (isArabic) "اسم الحساب البنكي" else "Account Name") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_ba_name_input")
                    )
                }
            }
            item(key = "b3_ba_row2") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = baBankName,
                        onValueChange = { baBankName = it },
                        label = { Text(if (isArabic) "اسم المصرف" else "Bank Name") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_ba_bank_name_input")
                    )
                    OutlinedTextField(
                        value = baLedgerId,
                        onValueChange = { baLedgerId = it },
                        label = { Text(if (isArabic) "معرّف حساب الأستاذ (UUID)" else "Ledger Account UUID") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_ba_ledger_input")
                    )
                }
            }
            item(key = "b3_ba_row3") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    MizanDropdownField(
                        label = if (isArabic) "العملة" else "Currency",
                        selectedLabel = currencies.firstOrNull { it.first == baCcy }?.second ?: baCcy,
                        options = currencies,
                        onSelect = { baCcy = it },
                        modifier = Modifier.fillMaxWidth().testTag("b3_ba_ccy_picker")
                    )
                    OutlinedTextField(
                        value = baIban,
                        onValueChange = { baIban = it },
                        label = { Text(if (isArabic) "IBAN مقنّع (اختياري)" else "Masked IBAN (Optional)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_ba_iban_input")
                    )
                }
            }
            item(key = "b3_ba_row4") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = baOpeningMinor,
                        onValueChange = { baOpeningMinor = it },
                        label = { Text(if (isArabic) "الرصيد الافتتاحي (وحدة صغرى)" else "Opening Balance (Minor)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_ba_open_bal_input")
                    )
                    Button(
                        enabled = !isBusy,
                        onClick = {
                            when {
                                baCode.trim().length < 2 -> onValidationError(if (isArabic) "أدخل رمز بنك صالح." else "Enter valid bank code.")
                                baName.trim().length < 2 -> onValidationError(if (isArabic) "أدخل اسم الحساب." else "Enter valid account name.")
                                baBankName.trim().length < 2 -> onValidationError(if (isArabic) "أدخل اسم المصرف." else "Enter bank name.")
                                !isBatch3Uuid(baLedgerId) -> onValidationError(if (isArabic) "معرّف حساب الأستاذ UUID غير صالح." else "Invalid ledger account UUID.")
                                baCcy.isBlank() -> onValidationError(if (isArabic) "اختر العملة." else "Select currency.")
                                !isBatch3NonNegMinor(baOpeningMinor) -> onValidationError(if (isArabic) "الرصيد الافتتاحي يجب أن يكون عدداً صحيحاً غير سالب." else "Opening balance must be a non-negative integer.")
                                else -> onExecuteCommand {
                                    viewModel.createBankAccountOnline(
                                        company,
                                        accountingEntityId,
                                        RestCreateBankAccountPayload(
                                            code = baCode.trim(),
                                            name = baName.trim(),
                                            bank_name = baBankName.trim(),
                                            ledger_account_id = baLedgerId.trim(),
                                            currency_code = baCcy.trim(),
                                            iban_masked = baIban.trim().ifBlank { null },
                                            opening_balance_minor = baOpeningMinor.trim()
                                        )
                                    )
                                }
                            }
                        },
                        modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_ba_submit_btn")
                    ) {
                        Text(if (isArabic) "إنشاء الحساب البنكي" else "Create Bank Account")
                    }
                }
            }
        }

        // --- Treasury Transfer Create ---
        if (state.hasPermission("treasury_transfer.create")) {
            item(key = "b3_tr_hdr") {
                Text(
                    text = if (isArabic) "إنشاء تحويل خزينة" else "Create Treasury Transfer",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold
                )
            }
            item(key = "b3_tr_row1") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    MizanDropdownField(
                        label = if (isArabic) "الفترة المحاسبية" else "Fiscal Period",
                        selectedLabel = periodOptions.firstOrNull { it.first == trPeriodId }?.second ?: "",
                        options = periodOptions,
                        onSelect = { trPeriodId = it },
                        modifier = Modifier.fillMaxWidth().testTag("b3_tr_period_picker")
                    )
                    OutlinedTextField(
                        value = trDate,
                        onValueChange = { trDate = it },
                        label = { Text(if (isArabic) "تاريخ التحويل (YYYY-MM-DD)" else "Transfer Date (YYYY-MM-DD)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_tr_date_input")
                    )
                }
            }
            item(key = "b3_tr_row2") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    MizanDropdownField(
                        label = if (isArabic) "من حساب" else "From Account",
                        selectedLabel = allTreasuryOptions.firstOrNull { it.first == trFromKey }?.second ?: "",
                        options = allTreasuryOptions,
                        onSelect = { trFromKey = it },
                        modifier = Modifier.fillMaxWidth().testTag("b3_tr_from_picker")
                    )
                    MizanDropdownField(
                        label = if (isArabic) "إلى حساب" else "To Account",
                        selectedLabel = allTreasuryOptions.firstOrNull { it.first == trToKey }?.second ?: "",
                        options = allTreasuryOptions,
                        onSelect = { trToKey = it },
                        modifier = Modifier.fillMaxWidth().testTag("b3_tr_to_picker")
                    )
                }
            }
            item(key = "b3_tr_row3") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = trAmountMinor,
                        onValueChange = { trAmountMinor = it },
                        label = { Text(if (isArabic) "مبلغ التحويل (وحدة صغرى)" else "Transfer Amount (Minor)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_tr_amount_input")
                    )
                    OutlinedTextField(
                        value = trFxRate,
                        onValueChange = { trFxRate = it },
                        label = { Text(if (isArabic) "سعر الصرف (اختياري)" else "Exchange Rate (Optional)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_tr_fx_input")
                    )
                    OutlinedTextField(
                        value = trNotes,
                        onValueChange = { trNotes = it },
                        label = { Text(if (isArabic) "ملاحظات (اختياري)" else "Notes (Optional)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_tr_notes_input")
                    )
                }
            }
            item(key = "b3_tr_row4") {
                Button(
                    enabled = !isBusy,
                    onClick = {
                        val fromParts = trFromKey.split(":", limit = 2)
                        val toParts = trToKey.split(":", limit = 2)
                        when {
                            trPeriodId.isBlank() -> onValidationError(if (isArabic) "اختر الفترة المحاسبية." else "Select fiscal period.")
                            !isBatch3IsoDate(trDate) -> onValidationError(if (isArabic) "أدخل تاريخ التحويل بصيغة YYYY-MM-DD." else "Enter valid transfer date (YYYY-MM-DD).")
                            fromParts.size != 2 -> onValidationError(if (isArabic) "اختر حساب المصدر." else "Select source account.")
                            toParts.size != 2 -> onValidationError(if (isArabic) "اختر الحساب المستلم." else "Select destination account.")
                            trFromKey == trToKey -> onValidationError(if (isArabic) "حساب المصدر والمستلم متطابقان." else "Source and destination accounts cannot match.")
                            !isBatch3PositiveMinor(trAmountMinor) -> onValidationError(if (isArabic) "المبلغ يجب أن يكون عدداً صحيحاً موجباً." else "Transfer amount must be a positive integer.")
                            trFxRate.isNotBlank() && !isBatch3FxRate(trFxRate) -> onValidationError(if (isArabic) "سعر الصرف غير صالح." else "Invalid exchange rate.")
                            else -> onExecuteCommand {
                                viewModel.createTreasuryTransferOnline(
                                    company,
                                    accountingEntityId,
                                    RestCreateTreasuryTransferPayload(
                                        fiscal_period_id = trPeriodId,
                                        transfer_date = trDate.trim(),
                                        from_account_type = fromParts[0],
                                        from_account_id = fromParts[1],
                                        to_account_type = toParts[0],
                                        to_account_id = toParts[1],
                                        from_amount_minor = trAmountMinor.trim(),
                                        from_exchange_rate = trFxRate.trim().ifBlank { null },
                                        notes = trNotes.trim().ifBlank { null }
                                    )
                                )
                            }
                        }
                    },
                    modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_tr_submit_btn")
                ) {
                    Text(if (isArabic) "إنشاء تحويل خزينة" else "Create Treasury Transfer")
                }
            }
        }

        // --- Treasury Transfers List ---
        items(state.treasuryTransfers, key = { "tr_${it.id}" }) { tr ->
            Card(modifier = Modifier.fillMaxWidth().testTag("b3_tr_card_${tr.id}")) {
                Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("${tr.code} · ${tr.status}", fontWeight = FontWeight.Medium)
                    Batch3LtrMonoText("${tr.amountMinor} ${tr.currencyCode} (${tr.date})")
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (tr.status == "draft" && state.hasPermission("treasury_transfer.post")) {
                            Button(
                                enabled = !isBusy,
                                onClick = {
                                    onExecuteCommand {
                                        viewModel.postTreasuryTransferOnline(company, accountingEntityId, tr.id)
                                    }
                                },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_tr_post_${tr.id}")
                            ) {
                                Text(if (isArabic) "ترحيل" else "Post")
                            }
                        }
                        if (tr.status == "posted" && state.hasPermission("treasury_transfer.reverse")) {
                            OutlinedButton(
                                enabled = !isBusy,
                                onClick = {
                                    reverseTransferId = if (reverseTransferId == tr.id) null else tr.id
                                },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_tr_rev_open_${tr.id}")
                            ) {
                                Text(if (isArabic) "عكس التحويل" else "Reverse")
                            }
                        }
                    }
                    if (reverseTransferId == tr.id) {
                        OutlinedTextField(
                            value = reverseTransferDate,
                            onValueChange = { reverseTransferDate = it },
                            label = { Text(if (isArabic) "تاريخ العكس (YYYY-MM-DD)" else "Reversal Date (YYYY-MM-DD)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_tr_rev_date_input")
                        )
                        OutlinedTextField(
                            value = reverseTransferReason,
                            onValueChange = { reverseTransferReason = it },
                            label = { Text(if (isArabic) "سبب العكس" else "Reversal Reason") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_tr_rev_reason_input")
                        )
                        Button(
                            enabled = !isBusy,
                            onClick = {
                                when {
                                    !isBatch3IsoDate(reverseTransferDate) -> onValidationError(if (isArabic) "أدخل تاريخ عكس صالح." else "Enter valid reversal date.")
                                    reverseTransferReason.trim().length < 3 -> onValidationError(if (isArabic) "أدخل سبب العكس (3 أحرف على الأقل)." else "Reason min 3 chars.")
                                    else -> {
                                        val d = reverseTransferDate.trim()
                                        val r = reverseTransferReason.trim()
                                        reverseTransferId = null
                                        onExecuteCommand {
                                            viewModel.reverseTreasuryTransferOnline(
                                                company,
                                                accountingEntityId,
                                                tr.id,
                                                RestReverseTreasuryTransferPayload(d, r)
                                            )
                                        }
                                    }
                                }
                            },
                            modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_tr_rev_confirm_${tr.id}")
                        ) {
                            Text(if (isArabic) "تأكيد العكس" else "Confirm Reverse")
                        }
                    }
                }
            }
        }

        // --- Bank Statement Import ---
        if (state.hasPermission("bank_reconciliation.import")) {
            item(key = "b3_bsi_hdr") {
                Text(
                    text = if (isArabic) "استيراد كشف حساب بنكي (${state.bankStatementImports.size})" else "Import Bank Statement (${state.bankStatementImports.size})",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold
                )
            }
            item(key = "b3_bsi_row1") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    MizanDropdownField(
                        label = if (isArabic) "الحساب البنكي" else "Bank Account",
                        selectedLabel = bankOptions.firstOrNull { it.first == bsiBankId }?.second ?: "",
                        options = bankOptions,
                        onSelect = { bsiBankId = it },
                        modifier = Modifier.fillMaxWidth().testTag("b3_bsi_bank_picker")
                    )
                    OutlinedTextField(
                        value = bsiFileName,
                        onValueChange = { bsiFileName = it },
                        label = { Text(if (isArabic) "اسم ملف الكشف" else "Statement File Name") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_bsi_filename_input")
                    )
                }
            }
            item(key = "b3_bsi_row2") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = bsiRawCsv,
                        onValueChange = { bsiRawCsv = it },
                        label = { Text(if (isArabic) "نص CSV الخام (أو أدخل سطراً أدناه)" else "Raw CSV (or enter line below)") },
                        modifier = Modifier.fillMaxWidth().testTag("b3_bsi_csv_input")
                    )
                    OutlinedTextField(
                        value = bsiLineDate,
                        onValueChange = { bsiLineDate = it },
                        label = { Text(if (isArabic) "تاريخ السطر (YYYY-MM-DD)" else "Line Date (YYYY-MM-DD)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_bsi_line_date_input")
                    )
                }
            }
            item(key = "b3_bsi_row3") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = bsiLineDesc,
                        onValueChange = { bsiLineDesc = it },
                        label = { Text(if (isArabic) "وصف الحركة" else "Line Description") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_bsi_line_desc_input")
                    )
                    OutlinedTextField(
                        value = bsiLineAmountMinor,
                        onValueChange = { bsiLineAmountMinor = it },
                        label = { Text(if (isArabic) "مبلغ السطر (صحيح غير صفري)" else "Line Amount (Non-zero Int)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_bsi_line_amount_input")
                    )
                    Button(
                        enabled = !isBusy,
                        onClick = {
                            val hasRawCsv = bsiRawCsv.trim().isNotBlank()
                            val hasLineFields = bsiLineDate.isNotBlank() || bsiLineDesc.isNotBlank() || bsiLineAmountMinor.isNotBlank()
                            when {
                                bsiBankId.isBlank() -> onValidationError(if (isArabic) "اختر الحساب البنكي." else "Select bank account.")
                                bsiFileName.trim().isBlank() -> onValidationError(if (isArabic) "أدخل اسم الملف." else "Enter file name.")
                                !hasRawCsv && !hasLineFields -> onValidationError(if (isArabic) "أدخل نص CSV أو تفاصيل السطر." else "Enter raw CSV or statement line.")
                                !hasRawCsv && !isBatch3IsoDate(bsiLineDate) -> onValidationError(if (isArabic) "تاريخ السطر غير صالح." else "Invalid line date.")
                                !hasRawCsv && bsiLineDesc.trim().isBlank() -> onValidationError(if (isArabic) "وصف السطر مطلوب." else "Line description required.")
                                !hasRawCsv && !isBatch3SignedNonZeroMinor(bsiLineAmountMinor) -> onValidationError(if (isArabic) "مبلغ السطر يجب أن يكون عدداً صحيحاً غير صفري." else "Line amount must be a non-zero integer.")
                                else -> {
                                    val lines = if (!hasRawCsv) {
                                        listOf(
                                            RestBankStatementImportLineInput(
                                                txn_date = bsiLineDate.trim(),
                                                description = bsiLineDesc.trim(),
                                                amount_minor = bsiLineAmountMinor.trim()
                                            )
                                        )
                                    } else {
                                        null
                                    }
                                    onExecuteCommand {
                                        viewModel.importBankStatementOnline(
                                            company,
                                            accountingEntityId,
                                            RestImportBankStatementPayload(
                                                bank_account_id = bsiBankId,
                                                file_name = bsiFileName.trim(),
                                                raw_csv_text = bsiRawCsv.trim().ifBlank { null },
                                                lines = lines
                                            )
                                        )
                                    }
                                }
                            }
                        },
                        modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_bsi_submit_btn")
                    ) {
                        Text(if (isArabic) "استيراد الكشف" else "Import Statement")
                    }
                }
            }
        }

        // --- Create Bank Reconciliation Session ---
        if (state.hasPermission("bank_reconciliation.match")) {
            item(key = "b3_brec_hdr") {
                Text(
                    text = if (isArabic) "بدء جلسة تسوية بنكية" else "Create Bank Reconciliation Session",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold
                )
            }
            item(key = "b3_brec_row1") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    MizanDropdownField(
                        label = if (isArabic) "الحساب البنكي" else "Bank Account",
                        selectedLabel = bankOptions.firstOrNull { it.first == brecBankId }?.second ?: "",
                        options = bankOptions,
                        onSelect = { brecBankId = it },
                        modifier = Modifier.fillMaxWidth().testTag("b3_brec_bank_picker")
                    )
                    MizanDropdownField(
                        label = if (isArabic) "الفترة المحاسبية" else "Fiscal Period",
                        selectedLabel = periodOptions.firstOrNull { it.first == brecPeriodId }?.second ?: "",
                        options = periodOptions,
                        onSelect = { brecPeriodId = it },
                        modifier = Modifier.fillMaxWidth().testTag("b3_brec_period_picker")
                    )
                }
            }
            item(key = "b3_brec_row2") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = brecStartDate,
                        onValueChange = { brecStartDate = it },
                        label = { Text(if (isArabic) "بداية الكشف (YYYY-MM-DD)" else "Start Date (YYYY-MM-DD)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_brec_start_input")
                    )
                    OutlinedTextField(
                        value = brecEndDate,
                        onValueChange = { brecEndDate = it },
                        label = { Text(if (isArabic) "نهاية الكشف (YYYY-MM-DD)" else "End Date (YYYY-MM-DD)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_brec_end_input")
                    )
                }
            }
            item(key = "b3_brec_row3") {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedTextField(
                        value = brecOpenBalMinor,
                        onValueChange = { brecOpenBalMinor = it },
                        label = { Text(if (isArabic) "الرصيد الافتتاحي للكشف (صحيح)" else "Opening Balance (Int Minor)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_brec_open_bal_input")
                    )
                    OutlinedTextField(
                        value = brecCloseBalMinor,
                        onValueChange = { brecCloseBalMinor = it },
                        label = { Text(if (isArabic) "الرصيد الختامي للكشف (صحيح)" else "Closing Balance (Int Minor)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("b3_brec_close_bal_input")
                    )
                    Button(
                        enabled = !isBusy,
                        onClick = {
                            when {
                                brecBankId.isBlank() -> onValidationError(if (isArabic) "اختر الحساب البنكي." else "Select bank account.")
                                brecPeriodId.isBlank() -> onValidationError(if (isArabic) "اختر الفترة." else "Select fiscal period.")
                                !isBatch3IsoDate(brecStartDate) || !isBatch3IsoDate(brecEndDate) ->
                                    onValidationError(if (isArabic) "تواريخ بداية ونهاية الكشف غير صالحة." else "Invalid statement dates.")
                                !isBatch3SignedMinor(brecOpenBalMinor) || !isBatch3SignedMinor(brecCloseBalMinor) ->
                                    onValidationError(if (isArabic) "الأرصدة يجب أن تكون أعداداً صحيحة." else "Balances must be integer minor strings.")
                                else -> onExecuteCommand {
                                    viewModel.createBankReconciliationOnline(
                                        company,
                                        accountingEntityId,
                                        RestCreateBankReconciliationSessionPayload(
                                            bank_account_id = brecBankId,
                                            fiscal_period_id = brecPeriodId,
                                            statement_start_date = brecStartDate.trim(),
                                            statement_end_date = brecEndDate.trim(),
                                            opening_statement_balance_minor = brecOpenBalMinor.trim(),
                                            closing_statement_balance_minor = brecCloseBalMinor.trim()
                                        )
                                    )
                                }
                            }
                        },
                        modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_brec_submit_btn")
                    ) {
                        Text(if (isArabic) "إنشاء جلسة تسوية" else "Create Recon Session")
                    }
                }
            }
        }

        // --- Bank Reconciliations List ---
        items(state.bankReconciliations, key = { "br_${it.id}" }) { br ->
            Card(modifier = Modifier.fillMaxWidth().testTag("b3_brec_card_${br.id}")) {
                Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text("${br.code} · ${br.status}", fontWeight = FontWeight.Medium)
                    Batch3LtrMonoText("${br.title} (${br.amountMinor} ${br.currencyCode})")
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (state.hasPermission("bank_reconciliation.read")) {
                            OutlinedButton(
                                enabled = !isBusy,
                                onClick = { onLoadDetail(br.id) },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_brec_detail_${br.id}")
                            ) {
                                Text(if (isArabic) "التفاصيل" else "Details")
                            }
                        }
                        if ((br.status == "draft" || br.status == "open") && state.hasPermission("bank_reconciliation.match")) {
                            Button(
                                enabled = !isBusy,
                                onClick = {
                                    onExecuteCommand {
                                        viewModel.transitionBankReconciliationOnline(
                                            company,
                                            accountingEntityId,
                                            br.id,
                                            RestTransitionBankReconPayload("review")
                                        )
                                    }
                                },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_brec_review_${br.id}")
                            ) {
                                Text(if (isArabic) "مراجعة" else "Review")
                            }
                        }
                        if (br.status == "reviewed" && state.hasPermission("bank_reconciliation.finalize")) {
                            Button(
                                enabled = !isBusy,
                                onClick = {
                                    onExecuteCommand {
                                        viewModel.transitionBankReconciliationOnline(
                                            company,
                                            accountingEntityId,
                                            br.id,
                                            RestTransitionBankReconPayload("close")
                                        )
                                    }
                                },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_brec_close_${br.id}")
                            ) {
                                Text(if (isArabic) "إغلاق" else "Close")
                            }
                        }
                        if (br.status == "closed" && state.hasPermission("bank_reconciliation.finalize")) {
                            OutlinedButton(
                                enabled = !isBusy,
                                onClick = {
                                    reopenReconId = if (reopenReconId == br.id) null else br.id
                                },
                                modifier = Modifier.defaultMinSize(minHeight = 44.dp).testTag("b3_brec_reopen_${br.id}")
                            ) {
                                Text(if (isArabic) "إعادة فتح" else "Reopen")
                            }
                        }
                    }
                    if (reopenReconId == br.id) {
                        OutlinedTextField(
                            value = reopenReconReason,
                            onValueChange = { reopenReconReason = it },
                            label = { Text(if (isArabic) "سبب إعادة الفتح" else "Reopen Reason") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_brec_reopen_reason_${br.id}")
                        )
                        Button(
                            enabled = !isBusy,
                            onClick = {
                                if (reopenReconReason.trim().length < 3) {
                                    onValidationError(if (isArabic) "أدخل سبب إعادة الفتح." else "Enter reopen reason.")
                                } else {
                                    val r = reopenReconReason.trim()
                                    reopenReconId = null
                                    onExecuteCommand {
                                        viewModel.transitionBankReconciliationOnline(
                                            company,
                                            accountingEntityId,
                                            br.id,
                                            RestTransitionBankReconPayload("reopen", r)
                                        )
                                    }
                                }
                            },
                            modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_brec_reopen_confirm_${br.id}")
                        ) {
                            Text(if (isArabic) "تأكيد إعادة الفتح" else "Confirm Reopen")
                        }
                    }
                }
            }
        }

        // --- Selected Bank Recon Detail: Match / Unmatch / Adjustment ---
        val detail = state.selectedBankReconDetail
        if (detail != null) {
            item(key = "b3_brec_detail_hdr") {
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                    modifier = Modifier.fillMaxWidth().testTag("b3_brec_detail_card")
                ) {
                    Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            text = if (isArabic) "تفاصيل الجلسة ${detail.sessionId} (${detail.status})" else "Session ${detail.sessionId} (${detail.status})",
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            text = if (isArabic) {
                                "سطور الكشف: ${detail.statementLines.size} · المطابقات: ${detail.matches.size}"
                            } else {
                                "Statement Lines: ${detail.statementLines.size} · Matches: ${detail.matches.size}"
                            },
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                }
            }

            if (state.hasPermission("bank_reconciliation.match")) {
                val lineOptions = detail.statementLines.map { it.id to "${it.txnDate} ${it.description} (${it.amountMinor})" }
                item(key = "b3_match_form_1") {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        MizanDropdownField(
                            label = if (isArabic) "سطر الكشف البنكي" else "Statement Line",
                            selectedLabel = lineOptions.firstOrNull { it.first == matchLineId }?.second ?: matchLineId,
                            options = lineOptions,
                            onSelect = { matchLineId = it },
                            modifier = Modifier.fillMaxWidth().testTag("b3_match_line_picker")
                        )
                        OutlinedTextField(
                            value = matchJeId,
                            onValueChange = { matchJeId = it },
                            label = { Text(if (isArabic) "معرّف القيد (UUID)" else "Journal Entry UUID") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_match_je_input")
                        )
                    }
                }
                item(key = "b3_match_form_2") {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        OutlinedTextField(
                            value = matchPostingId,
                            onValueChange = { matchPostingId = it },
                            label = { Text(if (isArabic) "معرّف الترحيل (UUID)" else "Posting UUID") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_match_posting_input")
                        )
                        OutlinedTextField(
                            value = matchAmountMinor,
                            onValueChange = { matchAmountMinor = it },
                            label = { Text(if (isArabic) "المبلغ المطابق (صحيح موجب)" else "Matched Amount (Positive Int)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_match_amount_input")
                        )
                        Button(
                            enabled = !isBusy,
                            onClick = {
                                when {
                                    matchLineId.isBlank() -> onValidationError(if (isArabic) "اختر سطر الكشف." else "Select statement line.")
                                    !isBatch3Uuid(matchJeId) || !isBatch3Uuid(matchPostingId) ->
                                        onValidationError(if (isArabic) "معرّف القيد أو الترحيل UUID غير صالح." else "Invalid journal entry or posting UUID.")
                                    !isBatch3PositiveMinor(matchAmountMinor) ->
                                        onValidationError(if (isArabic) "المبلغ المطابق يجب أن يكون عدداً صحيحاً موجباً." else "Matched amount must be positive integer.")
                                    else -> onExecuteCommand {
                                        viewModel.matchBankStatementLineOnline(
                                            company,
                                            accountingEntityId,
                                            detail.sessionId,
                                            RestMatchBankStatementLinePayload(
                                                statement_line_id = matchLineId.trim(),
                                                allocations = listOf(
                                                    RestMatchBankAllocationInput(
                                                        journal_entry_id = matchJeId.trim(),
                                                        posting_id = matchPostingId.trim(),
                                                        matched_amount_minor = matchAmountMinor.trim()
                                                    )
                                                )
                                            )
                                        )
                                    }
                                }
                            },
                            modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_match_submit_btn")
                        ) {
                            Text(if (isArabic) "مطابقة السطر" else "Match Statement Line")
                        }
                    }
                }

                items(detail.matches, key = { "m_${it.id}" }) { m ->
                    val reason = unmatchReasonById[m.id].orEmpty()
                    Card(modifier = Modifier.fillMaxWidth().testTag("b3_match_card_${m.id}")) {
                        Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Batch3LtrMonoText("Match ${m.id} · Line ${m.statementLineId} · ${m.matchedAmountMinor}")
                            OutlinedTextField(
                                value = reason,
                                onValueChange = { v -> unmatchReasonById = unmatchReasonById + (m.id to v) },
                                label = { Text(if (isArabic) "سبب فك المطابقة" else "Unmatch Reason") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth().testTag("b3_unmatch_reason_${m.id}")
                            )
                            OutlinedButton(
                                enabled = !isBusy,
                                onClick = {
                                    if (reason.trim().length < 3) {
                                        onValidationError(if (isArabic) "أدخل سبب فك المطابقة (3 أحرف)." else "Enter unmatch reason (min 3 chars).")
                                    } else {
                                        onExecuteCommand {
                                            viewModel.unmatchBankStatementLineOnline(
                                                company,
                                                accountingEntityId,
                                                detail.sessionId,
                                                RestUnmatchBankStatementPayload(m.id, reason.trim())
                                            )
                                        }
                                    }
                                },
                                modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_unmatch_btn_${m.id}")
                            ) {
                                Text(if (isArabic) "فك المطابقة" else "Unmatch")
                            }
                        }
                    }
                }

                item(key = "b3_adj_form_1") {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(
                            text = if (isArabic) "تسوية بنكية (رسوم / فوائد)" else "Bank Recon Adjustment",
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold
                        )
                        MizanDropdownField(
                            label = if (isArabic) "الفترة المحاسبية" else "Fiscal Period",
                            selectedLabel = periodOptions.firstOrNull { it.first == adjPeriodId }?.second ?: "",
                            options = periodOptions,
                            onSelect = { adjPeriodId = it },
                            modifier = Modifier.fillMaxWidth().testTag("b3_adj_period_picker")
                        )
                        OutlinedTextField(
                            value = adjDate,
                            onValueChange = { adjDate = it },
                            label = { Text(if (isArabic) "تاريخ التسوية (YYYY-MM-DD)" else "Adjustment Date (YYYY-MM-DD)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_adj_date_input")
                        )
                    }
                }
                item(key = "b3_adj_form_2") {
                    val adjTypes = listOf(
                        "bank_fee" to if (isArabic) "رسوم بنكية" else "Bank Fee",
                        "interest_income" to if (isArabic) "عائد بنكي" else "Interest Income",
                        "other_bank_charge" to if (isArabic) "مصاريف بنكية أخرى" else "Other Bank Charge"
                    )
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        MizanDropdownField(
                            label = if (isArabic) "نوع التسوية" else "Adjustment Type",
                            selectedLabel = adjTypes.firstOrNull { it.first == adjType }?.second ?: adjType,
                            options = adjTypes,
                            onSelect = { adjType = it },
                            modifier = Modifier.fillMaxWidth().testTag("b3_adj_type_picker")
                        )
                        OutlinedTextField(
                            value = adjAmountMinor,
                            onValueChange = { adjAmountMinor = it },
                            label = { Text(if (isArabic) "مبلغ التسوية (صحيح موجب)" else "Amount (Positive Int)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_adj_amount_input")
                        )
                    }
                }
                item(key = "b3_adj_form_3") {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        OutlinedTextField(
                            value = adjOffsetAccountId,
                            onValueChange = { adjOffsetAccountId = it },
                            label = { Text(if (isArabic) "معرّف الحساب المقابل (UUID)" else "Offset Account UUID") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_adj_offset_input")
                        )
                        OutlinedTextField(
                            value = adjDesc,
                            onValueChange = { adjDesc = it },
                            label = { Text(if (isArabic) "وصف التسوية" else "Description") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth().testTag("b3_adj_desc_input")
                        )
                        Button(
                            enabled = !isBusy,
                            onClick = {
                                when {
                                    adjPeriodId.isBlank() -> onValidationError(if (isArabic) "اختر الفترة المحاسبية." else "Select fiscal period.")
                                    !isBatch3IsoDate(adjDate) -> onValidationError(if (isArabic) "أدخل تاريخ تسوية صالح." else "Invalid adjustment date.")
                                    !isBatch3PositiveMinor(adjAmountMinor) -> onValidationError(if (isArabic) "المبلغ يجب أن يكون موجباً صحيحاً." else "Amount must be positive integer.")
                                    !isBatch3Uuid(adjOffsetAccountId) -> onValidationError(if (isArabic) "معرّف الحساب المقابل UUID غير صالح." else "Invalid offset account UUID.")
                                    adjDesc.trim().length < 3 -> onValidationError(if (isArabic) "أدخل وصف التسوية (3 أحرف)." else "Enter description (min 3 chars).")
                                    else -> onExecuteCommand {
                                        viewModel.createBankReconAdjustmentOnline(
                                            company,
                                            accountingEntityId,
                                            detail.sessionId,
                                            RestCreateBankReconAdjustmentPayload(
                                                fiscal_period_id = adjPeriodId,
                                                statement_line_id = matchLineId.trim().ifBlank { null },
                                                adjustment_date = adjDate.trim(),
                                                adjustment_type = adjType,
                                                amount_minor = adjAmountMinor.trim(),
                                                offset_account_id = adjOffsetAccountId.trim(),
                                                description = adjDesc.trim()
                                            )
                                        )
                                    }
                                }
                            },
                            modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 44.dp).testTag("b3_adj_submit_btn")
                        ) {
                            Text(if (isArabic) "إنشاء تسوية بنكية" else "Create Bank Adjustment")
                        }
                    }
                }
            }
        }
    }
}
