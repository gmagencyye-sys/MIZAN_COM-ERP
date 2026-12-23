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
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.ErrorOutline
import androidx.compose.material.icons.filled.Inventory2
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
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
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.data.cloud.CLOUD_BATCH_STATUSES
import com.example.data.cloud.CloudCreateBarcodeRequest
import com.example.data.cloud.CloudCreateBatchRequest
import com.example.data.cloud.CloudItemBatch
import com.example.data.cloud.CloudUpdateBatchRequest
import com.example.ui.theme.LocalMizanSemanticColors
import com.example.ui.viewmodel.CloudBatchesNotificationsViewModel
import kotlinx.coroutines.launch
import java.util.UUID

/**
 * Wave 2B-2 Cloud Multi-Barcode, Packaging (numerator/denominator), Batches/Expiry & FEFO Preview Screen.
 *
 * - Reuses existing offline ML Kit [BarcodeScannerDialog] + manual/HID Enter-key scanner input.
 * - Zero Float/Double: all quantities, prices, and conversion ratios use exact integer strings.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun CloudBatchesExpiryScreen(
    viewModel: CloudBatchesNotificationsViewModel,
    userUid: String,
    accountingEntityId: String?,
    isArabic: Boolean
) {
    val uiState by viewModel.uiState.collectAsStateWithLifecycle()
    val semantic = LocalMizanSemanticColors.current
    val scope = rememberCoroutineScope()
    fun pick(ar: String, en: String): String = if (isArabic) ar else en

    val activeAeId = accountingEntityId?.takeIf { it.isNotBlank() }

    var showScannerDialog by remember { mutableStateOf(false) }
    var barcodeQuery by remember { mutableStateOf("") }
    var batchStatusFilter by remember { mutableStateOf<String?>(null) }

    // Attach barcode form
    var showAddBarcodeDialog by remember { mutableStateOf(false) }
    var bcItemId by remember { mutableStateOf("") }
    var bcValue by remember { mutableStateOf("") }
    var bcFormat by remember { mutableStateOf("EAN13") }
    var bcPackageName by remember { mutableStateOf("") }
    var bcNumerator by remember { mutableStateOf("1") }
    var bcDenominator by remember { mutableStateOf("1") }
    var bcPriceMinor by remember { mutableStateOf("") }
    var bcIdemKey by remember { mutableStateOf("bc-${UUID.randomUUID()}") }

    // Create/Edit batch form
    var showCreateBatchDialog by remember { mutableStateOf(false) }
    var editingBatch by remember { mutableStateOf<CloudItemBatch?>(null) }
    var batchItemId by remember { mutableStateOf("") }
    var batchWarehouseId by remember { mutableStateOf("") }
    var batchLotNumber by remember { mutableStateOf("") }
    var batchQtyScaled by remember { mutableStateOf("") }
    var batchUnitScale by remember { mutableStateOf("") }
    var batchReceivedDate by remember { mutableStateOf("") }
    var batchProductionDate by remember { mutableStateOf("") }
    var batchExpiryDate by remember { mutableStateOf("") }
    var batchSupplierPartyId by remember { mutableStateOf("") }
    var batchStatusDraft by remember { mutableStateOf("ACTIVE") }
    var batchIdemKey by remember { mutableStateOf("batch-${UUID.randomUUID()}") }

    // FEFO preview
    var fefoItemId by remember { mutableStateOf("") }
    var fefoRequestedQty by remember { mutableStateOf("") }
    var fefoWarehouseId by remember { mutableStateOf("") }
    var fefoAsOfDate by remember { mutableStateOf("") }

    LaunchedEffect(userUid, activeAeId, batchStatusFilter) {
        if (userUid.isNotBlank() && !activeAeId.isNullOrBlank()) {
            viewModel.loadBatches(userUid, activeAeId, status = batchStatusFilter)
        }
    }

    val runLookup: (String) -> Unit = { code ->
        val clean = code.trim()
        if (clean.isNotEmpty() && userUid.isNotBlank() && !activeAeId.isNullOrBlank()) {
            barcodeQuery = clean
            scope.launch {
                val res = viewModel.lookupBarcode(userUid, activeAeId, clean)
                res.getOrNull()?.let { found ->
                    bcItemId = found.item.id
                    batchItemId = found.item.id
                    fefoItemId = found.item.id
                }
            }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp)
            .testTag("cloud_batches_screen"),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Icon(Icons.Default.Inventory2, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                Text(
                    text = pick("الباركود والدفعات والصلاحية (FEFO)", "Barcodes, Batches & FEFO"),
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.Bold
                )
            }
            IconButton(
                onClick = {
                    if (!activeAeId.isNullOrBlank()) {
                        scope.launch { viewModel.loadBatches(userUid, activeAeId, status = batchStatusFilter) }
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
                        "سجّل الدخول واختر منشأة سحابية نشطة أولاً لعرض وإدارة الباركود والدفعات.",
                        "Sign in and select an active cloud entity first to manage barcodes & batches."
                    ),
                    style = MaterialTheme.typography.bodySmall,
                    color = semantic.warning,
                    modifier = Modifier.padding(12.dp)
                )
            }
            return@Column
        }

        uiState.errorMessage?.let { msg ->
            Surface(
                color = semantic.negativeContainer,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth().testTag("cloud_batches_error_banner")
            ) {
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

        // 1. Barcode Lookup (Camera + Manual / HID Enter)
        Card(shape = RoundedCornerShape(16.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = pick("البحث بالباركود أو الكاميرا", "Barcode Lookup (Camera / HID)"),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold
                )
                OutlinedTextField(
                    value = barcodeQuery,
                    onValueChange = { barcodeQuery = it },
                    label = { Text(pick("أدخل الباركود أو امسح بقارئ HID", "Enter barcode or scan with HID")) },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                    keyboardActions = KeyboardActions(onSearch = { runLookup(barcodeQuery) }),
                    trailingIcon = {
                        IconButton(onClick = { showScannerDialog = true }) {
                            Icon(Icons.Default.QrCodeScanner, contentDescription = pick("مسح بالكاميرا", "Scan Camera"))
                        }
                    },
                    modifier = Modifier.fillMaxWidth().testTag("cloud_barcode_search_input")
                )
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = { runLookup(barcodeQuery) },
                        enabled = barcodeQuery.trim().isNotEmpty() && !uiState.isLoading
                    ) {
                        Icon(Icons.Default.Search, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(pick("بحث", "Lookup"))
                    }
                    OutlinedButton(onClick = { showScannerDialog = true }) {
                        Icon(Icons.Default.QrCodeScanner, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(pick("فتح الماسح", "Scan"))
                    }
                    OutlinedButton(onClick = { showAddBarcodeDialog = true }) {
                        Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(pick("ربط باركود/عبوة", "Attach Barcode"))
                    }
                }

                uiState.lookupResult?.let { found ->
                    Surface(
                        color = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.55f),
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.fillMaxWidth().testTag("cloud_barcode_lookup_card")
                    ) {
                        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text("${found.item.name} (${found.item.sku})", fontWeight = FontWeight.Bold)
                            Text(
                                text = "${pick("الباركود:", "Barcode:")} ${found.barcode.barcode} • ${found.barcode.barcodeFormat} • ${found.barcode.packageName ?: pick("وحدة أساسية", "Base unit")}",
                                style = MaterialTheme.typography.bodySmall
                            )
                            Text(
                                text = "${pick("نسبة التحويل:", "Conversion:")} ${found.barcode.conversionNumerator} / ${found.barcode.conversionDenominator} • ${pick("السعر:", "Price (minor):")} ${found.barcode.unitPriceMinor ?: "-"}",
                                style = MaterialTheme.typography.bodySmall
                            )
                            Text(
                                text = "${pick("سياسة الانتهاء:", "Expiry policy:")} ${found.item.expiryPolicy} • ${pick("تقييم:", "Valuation:")} ${found.item.valuationMethod}",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                }
            }
        }

        // 2. FEFO Allocation Preview
        Card(shape = RoundedCornerShape(16.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = pick("معاينة الصرف حسب الأقرب انتهاءً (FEFO)", "FEFO Allocation Preview"),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold
                )
                OutlinedTextField(
                    value = fefoItemId,
                    onValueChange = { fefoItemId = it },
                    label = { Text(pick("معرّف الصنف UUID *", "Item UUID *")) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    OutlinedTextField(
                        value = fefoRequestedQty,
                        onValueChange = { fefoRequestedQty = it.filter(Char::isDigit) },
                        label = { Text(pick("الكمية المطلوبة (مقيسة) *", "Qty (scaled int) *")) },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                    OutlinedTextField(
                        value = fefoAsOfDate,
                        onValueChange = { fefoAsOfDate = it },
                        label = { Text(pick("بتاريخ YYYY-MM-DD", "As-of YYYY-MM-DD")) },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                }
                OutlinedTextField(
                    value = fefoWarehouseId,
                    onValueChange = { fefoWarehouseId = it },
                    label = { Text(pick("معرّف المستودع UUID (اختياري)", "Warehouse UUID (optional)")) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Button(
                    onClick = {
                        scope.launch {
                            viewModel.runFefoPreview(
                                uid = userUid,
                                accountingEntityId = activeAeId,
                                itemId = fefoItemId.trim(),
                                requestedQuantityScaled = fefoRequestedQty.trim(),
                                warehouseId = fefoWarehouseId.trim().takeIf { it.isNotEmpty() },
                                asOfDate = fefoAsOfDate.trim().takeIf { it.isNotEmpty() }
                            )
                        }
                    },
                    enabled = fefoItemId.trim().length >= 32 && fefoRequestedQty.isNotBlank() && !uiState.isLoading,
                    modifier = Modifier.fillMaxWidth().testTag("cloud_fefo_preview_button")
                ) {
                    Icon(Icons.Default.PlayArrow, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(pick("تشغيل معاينة FEFO", "Run FEFO Preview"))
                }

                uiState.fefoPreview?.let { preview ->
                    Surface(
                        color = if (preview.blocked) semantic.negativeContainer else if (preview.hasExpiredBatches) semantic.warningContainer else semantic.positiveContainer,
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.fillMaxWidth().testTag("cloud_fefo_preview_result")
                    ) {
                        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(
                                text = "${pick("السياسة:", "Policy:")} ${preview.expiryPolicy} • ${pick("مخصّص:", "Allocated:")} ${preview.allocatedQuantityScaled} / ${preview.requestedQuantityScaled}",
                                fontWeight = FontWeight.Bold
                            )
                            Text(preview.message, style = MaterialTheme.typography.bodySmall)
                            preview.allocations.forEach { line ->
                                HorizontalDivider()
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text("${line.lotNumber} (${line.status})", fontWeight = FontWeight.Medium)
                                        Text(
                                            text = "${pick("الانتهاء:", "Expiry:")} ${line.expiryDate ?: "-"} • ${pick("متاح:", "Avail:")} ${line.availableQuantityScaled}",
                                            style = MaterialTheme.typography.labelSmall
                                        )
                                        line.warning?.let { w ->
                                            Text(w, style = MaterialTheme.typography.labelSmall, color = semantic.warning)
                                        }
                                    }
                                    Text(
                                        text = line.allocatedQuantityScaled,
                                        style = MaterialTheme.typography.titleSmall,
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        // 3. Batches List & Management
        Card(shape = RoundedCornerShape(16.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = pick("الدفعات (${uiState.batches.size})", "Batches (${uiState.batches.size})"),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.SemiBold
                    )
                    OutlinedButton(onClick = { showCreateBatchDialog = true }) {
                        Icon(Icons.Default.Add, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(4.dp))
                        Text(pick("إضافة دفعة", "Add Batch"))
                    }
                }

                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    FilterChip(
                        selected = batchStatusFilter == null,
                        onClick = { batchStatusFilter = null },
                        label = { Text(pick("الكل", "All")) }
                    )
                    CLOUD_BATCH_STATUSES.forEach { st ->
                        FilterChip(
                            selected = batchStatusFilter == st,
                            onClick = { batchStatusFilter = st },
                            label = { Text(st) }
                        )
                    }
                }

                if (uiState.isLoading) {
                    CircularProgressIndicator(modifier = Modifier.size(22.dp), strokeWidth = 2.dp)
                } else if (uiState.batches.isEmpty()) {
                    Text(pick("لا توجد دفعات مطابقة.", "No batches found."), style = MaterialTheme.typography.bodySmall)
                } else {
                    uiState.batches.forEach { b ->
                        val statusColor = when (b.status) {
                            "ACTIVE" -> semantic.positive
                            "EXPIRED" -> semantic.negative
                            "QUARANTINED" -> semantic.warning
                            else -> MaterialTheme.colorScheme.onSurfaceVariant
                        }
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
                                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                                        Text(b.lotNumber, fontWeight = FontWeight.Bold)
                                        Text(b.status, style = MaterialTheme.typography.labelSmall, color = statusColor, fontWeight = FontWeight.Bold)
                                    }
                                    Text(
                                        text = "${pick("الكمية:", "Qty:")} ${b.quantityOnHandScaled} • ${pick("محجوز:", "Res:")} ${b.reservedQuantityScaled}",
                                        style = MaterialTheme.typography.bodySmall
                                    )
                                    Text(
                                        text = "${pick("إنتاج:", "Prod:")} ${b.productionDate ?: "-"} • ${pick("انتهاء:", "Exp:")} ${b.expiryDate ?: "-"}",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                IconButton(
                                    onClick = {
                                        editingBatch = b
                                        batchStatusDraft = b.status
                                        batchProductionDate = b.productionDate.orEmpty()
                                        batchExpiryDate = b.expiryDate.orEmpty()
                                        batchQtyScaled = b.quantityOnHandScaled
                                        batchSupplierPartyId = b.supplierPartyId.orEmpty()
                                    }
                                ) {
                                    Icon(Icons.Default.Edit, contentDescription = pick("تعديل الدفعة", "Edit Batch"))
                                }
                            }
                        }
                    }
                }
            }
        }
        Spacer(modifier = Modifier.height(24.dp))
    }

    if (showScannerDialog) {
        BarcodeScannerDialog(
            isArabic = isArabic,
            onDismiss = { showScannerDialog = false },
            onBarcodeScanned = { scanned ->
                showScannerDialog = false
                runLookup(scanned)
            }
        )
    }

    if (showAddBarcodeDialog) {
        AlertDialog(
            onDismissRequest = { showAddBarcodeDialog = false },
            title = { Text(pick("ربط باركود أو عبوة بصنف", "Attach Barcode / Package")) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.verticalScroll(rememberScrollState())) {
                    OutlinedTextField(value = bcItemId, onValueChange = { bcItemId = it }, label = { Text(pick("معرّف الصنف UUID *", "Item UUID *")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = bcValue, onValueChange = { bcValue = it }, label = { Text(pick("الباركود *", "Barcode *")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = bcFormat, onValueChange = { bcFormat = it }, label = { Text(pick("التنسيق (EAN13/CODE128)", "Format")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = bcPackageName, onValueChange = { bcPackageName = it }, label = { Text(pick("اسم العبوة (كرتون/حبة)", "Package Name")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(value = bcNumerator, onValueChange = { bcNumerator = it.filter(Char::isDigit) }, label = { Text(pick("البسط", "Numerator")) }, singleLine = true, modifier = Modifier.weight(1f))
                        OutlinedTextField(value = bcDenominator, onValueChange = { bcDenominator = it.filter(Char::isDigit) }, label = { Text(pick("المقام", "Denominator")) }, singleLine = true, modifier = Modifier.weight(1f))
                    }
                    OutlinedTextField(value = bcPriceMinor, onValueChange = { bcPriceMinor = it.filter(Char::isDigit) }, label = { Text(pick("سعر البيع (وحدة صغرى اختياري)", "Unit Price Minor (optional)")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                }
            },
            dismissButton = { TextButton(onClick = { showAddBarcodeDialog = false }) { Text(pick("إلغاء", "Cancel")) } },
            confirmButton = {
                Button(
                    onClick = {
                        scope.launch {
                            val aeId = activeAeId ?: return@launch
                            val res = viewModel.registerItemBarcode(
                                uid = userUid,
                                accountingEntityId = aeId,
                                itemId = bcItemId.trim(),
                                request = CloudCreateBarcodeRequest(
                                    barcode = bcValue.trim(),
                                    barcodeFormat = bcFormat.trim().ifBlank { "EAN13" },
                                    packageName = bcPackageName.trim().takeIf { it.isNotEmpty() },
                                    conversionNumerator = bcNumerator.ifBlank { "1" },
                                    conversionDenominator = bcDenominator.ifBlank { "1" },
                                    unitPriceMinor = bcPriceMinor.trim().takeIf { it.isNotEmpty() }
                                ),
                                idempotencyKey = bcIdemKey
                            )
                            if (res.isSuccess) {
                                bcIdemKey = "bc-${UUID.randomUUID()}"
                                showAddBarcodeDialog = false
                            }
                        }
                    },
                    enabled = bcItemId.trim().length >= 32 && bcValue.isNotBlank() && !uiState.isSubmitting
                ) { Text(pick("حفظ", "Save")) }
            }
        )
    }

    if (showCreateBatchDialog) {
        val parsedBatchUnitScale = batchUnitScale.trim().toIntOrNull()?.takeIf { it in 0..6 }
        val dateInvalid = batchProductionDate.isNotBlank() && batchExpiryDate.isNotBlank() && batchExpiryDate < batchProductionDate
        AlertDialog(
            onDismissRequest = { showCreateBatchDialog = false },
            title = { Text(pick("إضافة دفعة جديدة", "Create Batch / Lot")) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.verticalScroll(rememberScrollState())) {
                    OutlinedTextField(value = batchItemId, onValueChange = { batchItemId = it }, label = { Text(pick("معرّف الصنف UUID *", "Item UUID *")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = batchWarehouseId, onValueChange = { batchWarehouseId = it }, label = { Text(pick("معرّف المستودع UUID *", "Warehouse UUID *")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = batchLotNumber, onValueChange = { batchLotNumber = it }, label = { Text(pick("رقم التشغيلة / الدفعة *", "Lot Number *")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = batchQtyScaled, onValueChange = { batchQtyScaled = it.filter(Char::isDigit) }, label = { Text(pick("الكمية (عدد صحيح مقيس) *", "Qty On Hand (scaled) *")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(
                        value = batchUnitScale,
                        onValueChange = { batchUnitScale = it.filter(Char::isDigit).take(1) },
                        label = { Text(pick("مقياس الوحدة (0..6) *", "Unit Scale (0..6) *")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("cloud_batch_unit_scale_input")
                    )
                    OutlinedTextField(value = batchReceivedDate, onValueChange = { batchReceivedDate = it }, label = { Text(pick("تاريخ الاستلام YYYY-MM-DD *", "Received Date YYYY-MM-DD *")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = batchProductionDate, onValueChange = { batchProductionDate = it }, label = { Text(pick("تاريخ الإنتاج YYYY-MM-DD", "Production Date YYYY-MM-DD")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = batchExpiryDate, onValueChange = { batchExpiryDate = it }, label = { Text(pick("تاريخ الانتهاء YYYY-MM-DD", "Expiry Date YYYY-MM-DD")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = batchSupplierPartyId, onValueChange = { batchSupplierPartyId = it }, label = { Text(pick("معرّف المورد UUID (اختياري)", "Supplier Party UUID (optional)")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    if (dateInvalid) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            Icon(Icons.Default.Warning, contentDescription = null, tint = semantic.negative, modifier = Modifier.size(16.dp))
                            Text(pick("تاريخ الانتهاء يجب أن لا يسبق تاريخ الإنتاج.", "Expiry date cannot precede production date."), style = MaterialTheme.typography.labelSmall, color = semantic.negative)
                        }
                    }
                }
            },
            dismissButton = { TextButton(onClick = { showCreateBatchDialog = false }) { Text(pick("إلغاء", "Cancel")) } },
            confirmButton = {
                Button(
                    onClick = {
                        val validScale = parsedBatchUnitScale ?: return@Button
                        scope.launch {
                            val aeId = activeAeId ?: return@launch
                            val res = viewModel.createCloudBatch(
                                uid = userUid,
                                accountingEntityId = aeId,
                                request = CloudCreateBatchRequest(
                                    itemId = batchItemId.trim(),
                                    warehouseId = batchWarehouseId.trim(),
                                    lotNumber = batchLotNumber.trim(),
                                    quantityOnHandScaled = batchQtyScaled.trim(),
                                    unitScale = validScale,
                                    productionDate = batchProductionDate.trim().takeIf { it.isNotEmpty() },
                                    receivedDate = batchReceivedDate.trim(),
                                    expiryDate = batchExpiryDate.trim().takeIf { it.isNotEmpty() },
                                    supplierPartyId = batchSupplierPartyId.trim().takeIf { it.isNotEmpty() }
                                ),
                                idempotencyKey = batchIdemKey
                            )
                            if (res.isSuccess) {
                                batchUnitScale = ""
                                batchIdemKey = "batch-${UUID.randomUUID()}"
                                showCreateBatchDialog = false
                            }
                        }
                    },
                    enabled = !dateInvalid &&
                        batchItemId.trim().length >= 32 &&
                        batchWarehouseId.trim().length >= 32 &&
                        batchLotNumber.isNotBlank() &&
                        batchQtyScaled.isNotBlank() &&
                        parsedBatchUnitScale != null &&
                        batchReceivedDate.length == 10 &&
                        !uiState.isSubmitting
                ) { Text(pick("إنشاء", "Create")) }
            }
        )
    }

    editingBatch?.let { b ->
        val dateInvalid = batchProductionDate.isNotBlank() && batchExpiryDate.isNotBlank() && batchExpiryDate < batchProductionDate
        AlertDialog(
            onDismissRequest = { editingBatch = null },
            title = { Text("${pick("تعديل الدفعة:", "Edit Batch:")} ${b.lotNumber}") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.verticalScroll(rememberScrollState())) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        CLOUD_BATCH_STATUSES.forEach { st ->
                            FilterChip(selected = batchStatusDraft == st, onClick = { batchStatusDraft = st }, label = { Text(st) })
                        }
                    }
                    OutlinedTextField(value = batchQtyScaled, onValueChange = { batchQtyScaled = it.filter(Char::isDigit) }, label = { Text(pick("الكمية المقيسة", "Qty Scaled")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = batchProductionDate, onValueChange = { batchProductionDate = it }, label = { Text(pick("تاريخ الإنتاج YYYY-MM-DD", "Production Date")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(value = batchExpiryDate, onValueChange = { batchExpiryDate = it }, label = { Text(pick("تاريخ الانتهاء YYYY-MM-DD", "Expiry Date")) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    if (dateInvalid) {
                        Text(pick("تاريخ الانتهاء يجب أن لا يسبق تاريخ الإنتاج.", "Expiry date cannot precede production date."), style = MaterialTheme.typography.labelSmall, color = semantic.negative)
                    }
                }
            },
            dismissButton = { TextButton(onClick = { editingBatch = null }) { Text(pick("إلغاء", "Cancel")) } },
            confirmButton = {
                Button(
                    onClick = {
                        scope.launch {
                            val aeId = activeAeId ?: return@launch
                            val res = viewModel.updateCloudBatch(
                                uid = userUid,
                                accountingEntityId = aeId,
                                batchId = b.id,
                                request = CloudUpdateBatchRequest(
                                    status = batchStatusDraft,
                                    productionDate = batchProductionDate.trim().takeIf { it.isNotEmpty() },
                                    expiryDate = batchExpiryDate.trim().takeIf { it.isNotEmpty() },
                                    quantityOnHandScaled = batchQtyScaled.trim().takeIf { it.isNotEmpty() }
                                )
                            )
                            if (res.isSuccess) editingBatch = null
                        }
                    },
                    enabled = !dateInvalid && !uiState.isSubmitting
                ) { Text(pick("حفظ", "Save")) }
            }
        )
    }
}
