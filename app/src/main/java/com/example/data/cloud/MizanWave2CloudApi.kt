package com.example.data.cloud

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import java.net.URLEncoder
import java.util.UUID

/**
 * MIZAN ERP — Wave 2A & Wave 2B (`0019/0020`) Android REST Models & Client Extensions.
 *
 * Strictly aligned with:
 * - backend-core/src/contracts/onboarding-schemas.ts & onboarding-routes.ts
 * - backend-core/src/contracts/wave2b-schemas.ts & wave2b-routes.ts
 * - backend-core/src/accounting/iso-currencies.ts
 *
 * Architectural Guarantees:
 * - Zero Float/Double for money, quantities, or conversion ratios (BigInt decimal strings only).
 * - Zero default currency (CON-13); user explicitly selects from supported ISO-4217 catalog.
 * - One-time invite_token is strictly ephemeral in-memory (NEVER persisted).
 * - SECURITY_ALERT & in_app remain immutable client-side (matching backend CHECK constraints).
 */

data class MizanIsoCurrencySpec(
    val code: String,
    val name: String,
    val symbol: String,
    val minorUnitScale: Int
)

object MizanIsoCurrencies {
    val SUPPORTED: List<MizanIsoCurrencySpec> = listOf(
        // 0-decimal currencies
        MizanIsoCurrencySpec("JPY", "Japanese Yen", "¥", 0),
        MizanIsoCurrencySpec("KRW", "South Korean Won", "₩", 0),
        MizanIsoCurrencySpec("VND", "Vietnamese Dong", "₫", 0),
        MizanIsoCurrencySpec("CLP", "Chilean Peso", "$", 0),
        MizanIsoCurrencySpec("ISK", "Icelandic Krona", "kr", 0),
        MizanIsoCurrencySpec("XAF", "Central African CFA Franc", "FCFA", 0),
        MizanIsoCurrencySpec("XOF", "West African CFA Franc", "CFA", 0),
        MizanIsoCurrencySpec("UGX", "Ugandan Shilling", "USh", 0),
        MizanIsoCurrencySpec("PYG", "Paraguayan Guarani", "₲", 0),
        MizanIsoCurrencySpec("RWF", "Rwandan Franc", "RF", 0),
        MizanIsoCurrencySpec("DJF", "Djiboutian Franc", "Fdj", 0),
        MizanIsoCurrencySpec("GNF", "Guinean Franc", "FG", 0),
        MizanIsoCurrencySpec("XPF", "CFP Franc", "₣", 0),
        MizanIsoCurrencySpec("BIF", "Burundian Franc", "FBu", 0),
        MizanIsoCurrencySpec("KMF", "Comorian Franc", "CF", 0),
        MizanIsoCurrencySpec("VUV", "Vanuatu Vatu", "VT", 0),
        // 3-decimal currencies
        MizanIsoCurrencySpec("KWD", "Kuwaiti Dinar", "د.ك", 3),
        MizanIsoCurrencySpec("BHD", "Bahraini Dinar", ".د.ب", 3),
        MizanIsoCurrencySpec("OMR", "Omani Rial", "ر.ع.", 3),
        MizanIsoCurrencySpec("JOD", "Jordanian Dinar", "د.ا", 3),
        MizanIsoCurrencySpec("TND", "Tunisian Dinar", "د.ت", 3),
        MizanIsoCurrencySpec("LYD", "Libyan Dinar", "ل.د", 3),
        MizanIsoCurrencySpec("IQD", "Iraqi Dinar", "ع.د", 3),
        // 2-decimal currencies
        MizanIsoCurrencySpec("USD", "US Dollar", "$", 2),
        MizanIsoCurrencySpec("EUR", "Euro", "€", 2),
        MizanIsoCurrencySpec("GBP", "Pound Sterling", "£", 2),
        MizanIsoCurrencySpec("SAR", "Saudi Riyal", "ر.س", 2),
        MizanIsoCurrencySpec("YER", "Yemeni Rial", "ر.ي", 2),
        MizanIsoCurrencySpec("AED", "UAE Dirham", "د.إ", 2),
        MizanIsoCurrencySpec("EGP", "Egyptian Pound", "ج.م", 2),
        MizanIsoCurrencySpec("QAR", "Qatari Riyal", "ر.ق", 2),
        MizanIsoCurrencySpec("MAD", "Moroccan Dirham", "د.م.", 2),
        MizanIsoCurrencySpec("DZD", "Algerian Dinar", "د.ج", 2),
        MizanIsoCurrencySpec("SDG", "Sudanese Pound", "ج.س", 2),
        MizanIsoCurrencySpec("SYP", "Syrian Pound", "ل.س", 2),
        MizanIsoCurrencySpec("LBP", "Lebanese Pound", "ل.ل", 2),
        MizanIsoCurrencySpec("TRY", "Turkish Lira", "₺", 2),
        MizanIsoCurrencySpec("CHF", "Swiss Franc", "CHF", 2),
        MizanIsoCurrencySpec("CAD", "Canadian Dollar", "C$", 2),
        MizanIsoCurrencySpec("AUD", "Australian Dollar", "A$", 2),
        MizanIsoCurrencySpec("NZD", "New Zealand Dollar", "NZ$", 2),
        MizanIsoCurrencySpec("CNY", "Chinese Yuan", "¥", 2),
        MizanIsoCurrencySpec("HKD", "Hong Kong Dollar", "HK$", 2),
        MizanIsoCurrencySpec("SGD", "Singapore Dollar", "S$", 2),
        MizanIsoCurrencySpec("INR", "Indian Rupee", "₹", 2),
        MizanIsoCurrencySpec("PKR", "Pakistani Rupee", "₨", 2),
        MizanIsoCurrencySpec("IDR", "Indonesian Rupiah", "Rp", 2),
        MizanIsoCurrencySpec("MYR", "Malaysian Ringgit", "RM", 2),
        MizanIsoCurrencySpec("THB", "Thai Baht", "฿", 2),
        MizanIsoCurrencySpec("PHP", "Philippine Peso", "₱", 2),
        MizanIsoCurrencySpec("BRL", "Brazilian Real", "R$", 2),
        MizanIsoCurrencySpec("MXN", "Mexican Peso", "MX$", 2),
        MizanIsoCurrencySpec("ZAR", "South African Rand", "R", 2),
        MizanIsoCurrencySpec("NGN", "Nigerian Naira", "₦", 2),
        MizanIsoCurrencySpec("KES", "Kenyan Shilling", "KSh", 2),
        MizanIsoCurrencySpec("SEK", "Swedish Krona", "kr", 2),
        MizanIsoCurrencySpec("NOK", "Norwegian Krone", "kr", 2),
        MizanIsoCurrencySpec("DKK", "Danish Krone", "kr", 2),
        MizanIsoCurrencySpec("PLN", "Polish Zloty", "zł", 2),
        MizanIsoCurrencySpec("CZK", "Czech Koruna", "Kč", 2),
        MizanIsoCurrencySpec("HUF", "Hungarian Forint", "Ft", 2),
        MizanIsoCurrencySpec("RON", "Romanian Leu", "lei", 2),
        MizanIsoCurrencySpec("UAH", "Ukrainian Hryvnia", "₴", 2),
        MizanIsoCurrencySpec("ARS", "Argentine Peso", "$", 2),
        MizanIsoCurrencySpec("COP", "Colombian Peso", "$", 2),
        MizanIsoCurrencySpec("PEN", "Peruvian Sol", "S/", 2),
        MizanIsoCurrencySpec("BDT", "Bangladeshi Taka", "৳", 2),
        MizanIsoCurrencySpec("LKR", "Sri Lankan Rupee", "Rs", 2),
        MizanIsoCurrencySpec("NPR", "Nepalese Rupee", "₨", 2),
        MizanIsoCurrencySpec("ETB", "Ethiopian Birr", "Br", 2),
        MizanIsoCurrencySpec("GHS", "Ghanaian Cedi", "₵", 2),
        MizanIsoCurrencySpec("TZS", "Tanzanian Shilling", "TSh", 2),
        MizanIsoCurrencySpec("ZMW", "Zambian Kwacha", "ZK", 2),
        MizanIsoCurrencySpec("MUR", "Mauritian Rupee", "₨", 2)
    )

    fun find(code: String): MizanIsoCurrencySpec? =
        SUPPORTED.firstOrNull { it.code.equals(code.trim(), ignoreCase = true) }
}

// --- Wave 2A DTOs ---

enum class CloudEntityProfileMode(val wireValue: String, val labelAr: String, val labelEn: String) {
    PERSONAL("PERSONAL", "شخصي", "Personal"),
    SMALL_BUSINESS("SMALL_BUSINESS", "مشروع صغير", "Small Business"),
    ENTERPRISE("ENTERPRISE", "مؤسسة / شركة", "Enterprise");

    companion object {
        fun fromWire(raw: String?): CloudEntityProfileMode =
            entries.firstOrNull { it.wireValue.equals(raw, ignoreCase = true) } ?: SMALL_BUSINESS
    }
}

val CLOUD_ROLE_CODES: List<String> = listOf("owner", "admin", "accountant", "operator", "viewer")
val CLOUD_MEMBER_STATUSES: List<String> = listOf("active", "suspended", "revoked")

data class CloudPrincipalProfile(
    val id: String,
    val firebaseUid: String,
    val username: String,
    val displayName: String,
    val email: String,
    val preferredTimezone: String
)

data class CloudAccountingEntitySummary(
    val id: String,
    val workspaceId: String,
    val displayName: String,
    val entityType: String,
    val entityProfileMode: CloudEntityProfileMode,
    val status: String,
    val setupState: String,
    val baseCurrencyCode: String,
    val entityTimezone: String,
    val roleCode: String,
    val membershipStatus: String,
    val legalEntityId: String? = null,
    val legalName: String? = null,
    val countryCode: String? = null,
    val createdAtUtc: String = ""
)

data class CloudWorkspaceSummary(
    val id: String,
    val displayName: String,
    val workspaceType: String,
    val status: String,
    val roleCode: String,
    val membershipStatus: String,
    val createdAtUtc: String,
    val accountingEntities: List<CloudAccountingEntitySummary>
)

data class CloudPendingInvitation(
    val id: String,
    val workspaceId: String,
    val workspaceName: String,
    val accountingEntityId: String,
    val entityName: String,
    val entityProfileMode: CloudEntityProfileMode,
    val invitedEmail: String,
    val roleCode: String,
    val status: String,
    val expiresAt: String,
    val createdAt: String
)

data class CloudMeWorkspacesResponse(
    val requiresOnboarding: Boolean,
    val principal: CloudPrincipalProfile?,
    val workspaces: List<CloudWorkspaceSummary>,
    val pendingInvitations: List<CloudPendingInvitation>
)

data class CloudOnboardingBootstrapRequest(
    val workspaceId: String? = null,
    val workspaceName: String? = null,
    val entityName: String,
    val entityProfileMode: CloudEntityProfileMode,
    val baseCurrencyCode: String,
    val entityTimezone: String = "UTC",
    val legalName: String? = null,
    val taxNumber: String? = null,
    val countryCode: String? = null,
    val fiscalYearCode: String? = null,
    val fiscalPeriodStartDate: String? = null,
    val fiscalPeriodEndDate: String? = null,
    val displayName: String? = null
)

data class CloudOnboardingBootstrapResult(
    val workspaceId: String,
    val workspaceName: String,
    val accountingEntityId: String,
    val entityName: String,
    val entityProfileMode: CloudEntityProfileMode,
    val baseCurrencyCode: String,
    val baseCurrencyMinorUnitScale: Int,
    val roleCode: String,
    val coaAccountsCreated: Int,
    val fiscalPeriodsCreated: Int,
    val replayed: Boolean
)

data class CloudInvitationRecord(
    val id: String,
    val workspaceId: String,
    val accountingEntityId: String,
    val invitedEmail: String,
    val roleCode: String,
    val status: String,
    val invitedByPrincipalId: String = "",
    val acceptedByPrincipalId: String? = null,
    val acceptedAt: String? = null,
    val revokedAt: String? = null,
    val expiresAt: String = "",
    val createdAt: String = "",
    /** Strictly ephemeral — populated ONLY on initial 201 creation, never persisted. */
    val oneTimeInviteToken: String? = null,
    val tokenRedactedOnReplay: Boolean = false,
    val replayed: Boolean = false
)

data class CloudAcceptInvitationResult(
    val invitationId: String,
    val workspaceId: String,
    val accountingEntityId: String,
    val accountingEntityName: String,
    val entityProfileMode: CloudEntityProfileMode,
    val baseCurrencyCode: String,
    val roleCode: String,
    val membershipId: String,
    val principalId: String,
    val status: String
)

data class CloudMemberRecord(
    val membershipId: String,
    val accountingEntityId: String,
    val principalId: String,
    val username: String,
    val displayName: String,
    val email: String,
    val roleCode: String,
    val status: String,
    val createdAtUtc: String = "",
    val updatedAtUtc: String = ""
)

// --- Wave 2B (`0019/0020`) DTOs ---

object Wave2bNotificationCatalog {
    val CATEGORIES: List<String> = listOf(
        "BATCH_EXPIRING",
        "BATCH_EXPIRED",
        "STOCK_LOW",
        "INSTALLMENT_DUE",
        "AR_INVOICE_OVERDUE",
        "AP_BILL_DUE",
        "APPROVAL_PENDING",
        "TEAM_INVITATION",
        "TEAM_ROLE_CHANGED",
        "FISCAL_PERIOD_CLOSING",
        "SECURITY_ALERT",
        "SYSTEM_BACKUP"
    )

    val CHANNELS: List<String> = listOf("in_app", "email", "sms", "browser_push")

    const val LOCKED_CATEGORY = "SECURITY_ALERT"
    const val LOCKED_CHANNEL = "in_app"

    fun categoryLabel(key: String, isArabic: Boolean): String = when (key) {
        "BATCH_EXPIRING" -> if (isArabic) "دفعة قريبة الانتهاء" else "Batch Expiring"
        "BATCH_EXPIRED" -> if (isArabic) "دفعة منتهية الصلاحية" else "Batch Expired"
        "STOCK_LOW" -> if (isArabic) "انخفاض المخزون" else "Low Stock"
        "INSTALLMENT_DUE" -> if (isArabic) "قسط مستحق" else "Installment Due"
        "AR_INVOICE_OVERDUE" -> if (isArabic) "فاتورة عميل متأخرة" else "AR Invoice Overdue"
        "AP_BILL_DUE" -> if (isArabic) "فاتورة مورد مستحقة" else "AP Bill Due"
        "APPROVAL_PENDING" -> if (isArabic) "اعتماد معلق" else "Approval Pending"
        "TEAM_INVITATION" -> if (isArabic) "دعوة فريق" else "Team Invitation"
        "TEAM_ROLE_CHANGED" -> if (isArabic) "تغيير دور عضو" else "Team Role Changed"
        "FISCAL_PERIOD_CLOSING" -> if (isArabic) "إغلاق فترة مالية" else "Fiscal Period Closing"
        "SECURITY_ALERT" -> if (isArabic) "تنبيه أمني (إلزامي)" else "Security Alert (Locked)"
        "SYSTEM_BACKUP" -> if (isArabic) "النسخ الاحتياطي للنظام" else "System Backup"
        else -> key
    }

    fun channelLabel(key: String, isArabic: Boolean): String = when (key) {
        "in_app" -> if (isArabic) "داخل التطبيق (إلزامي)" else "In-App (Locked)"
        "email" -> if (isArabic) "البريد الإلكتروني" else "Email"
        "sms" -> if (isArabic) "رسالة نصية SMS" else "SMS"
        "browser_push" -> if (isArabic) "إشعارات الدفع Push" else "Push Notifications"
        else -> key
    }
}

val CLOUD_BATCH_STATUSES: List<String> = listOf("ACTIVE", "EXPIRED", "DEPLETED", "QUARANTINED")

data class CloudItemBarcode(
    val id: String,
    val accountingEntityId: String,
    val itemId: String,
    val barcode: String,
    val barcodeFormat: String,
    val isPrimary: Boolean,
    val packageName: String?,
    val uomId: String?,
    val conversionNumerator: String,
    val conversionDenominator: String,
    val unitPriceMinor: String?,
    val unitCostMinor: String?,
    val isActive: Boolean,
    val createdAtUtc: String
)

data class CloudBarcodeLookupItem(
    val id: String,
    val accountingEntityId: String,
    val sku: String,
    val name: String,
    val uomId: String,
    val valuationMethod: String,
    val trackBatches: Boolean,
    val trackExpiry: Boolean,
    val expiryPolicy: String,
    val minStockScaled: String,
    val isActive: Boolean
)

data class CloudBarcodeLookupResult(
    val barcode: CloudItemBarcode,
    val item: CloudBarcodeLookupItem
)

data class CloudCreateBarcodeRequest(
    val barcode: String,
    val barcodeFormat: String = "EAN13",
    val isPrimary: Boolean = false,
    val packageName: String? = null,
    val uomId: String? = null,
    val conversionNumerator: String = "1",
    val conversionDenominator: String = "1",
    val unitPriceMinor: String? = null,
    val unitCostMinor: String? = null,
    val isActive: Boolean = true
)

data class CloudItemBatch(
    val id: String,
    val accountingEntityId: String,
    val itemId: String,
    val warehouseId: String,
    val lotNumber: String,
    val status: String,
    val quantityOnHandScaled: String,
    val reservedQuantityScaled: String,
    val unitScale: Int?,
    val productionDate: String?,
    val receivedDate: String,
    val expiryDate: String?,
    val supplierPartyId: String?,
    val sourceDocumentType: String?,
    val sourceDocumentId: String?,
    val createdAtUtc: String,
    val updatedAtUtc: String
)

data class CloudCreateBatchRequest(
    val itemId: String,
    val warehouseId: String,
    val lotNumber: String,
    val status: String = "ACTIVE",
    val quantityOnHandScaled: String,
    val reservedQuantityScaled: String = "0",
    val unitScale: Int,
    val productionDate: String? = null,
    val receivedDate: String,
    val expiryDate: String? = null,
    val supplierPartyId: String? = null,
    val sourceDocumentType: String? = null,
    val sourceDocumentId: String? = null
)

data class CloudUpdateBatchRequest(
    val status: String? = null,
    val productionDate: String? = null,
    val clearProductionDate: Boolean = false,
    val expiryDate: String? = null,
    val clearExpiryDate: Boolean = false,
    val quantityOnHandScaled: String? = null,
    val reservedQuantityScaled: String? = null,
    val supplierPartyId: String? = null
)

data class CloudFefoAllocationLine(
    val batchId: String,
    val lotNumber: String,
    val warehouseId: String,
    val expiryDate: String?,
    val status: String,
    val availableQuantityScaled: String,
    val allocatedQuantityScaled: String,
    val isExpired: Boolean,
    val warning: String?
)

data class CloudFefoAllocatePreviewResult(
    val itemId: String,
    val requestedQuantityScaled: String,
    val allocatedQuantityScaled: String,
    val remainingUnallocatedScaled: String,
    val allocations: List<CloudFefoAllocationLine>,
    val expiryPolicy: String,
    val hasExpiredBatches: Boolean,
    val blocked: Boolean,
    val message: String
)

data class CloudNotificationPreferences(
    val principalId: String,
    val accountingEntityId: String?,
    val globalEnabled: Boolean,
    val expiryAlertsEnabled: Boolean,
    val expiryLeadDays: List<Int>,
    val reminderTimeLocal: String,
    val timezone: String,
    val quietHoursStart: String?,
    val quietHoursEnd: String?,
    val categories: Map<String, Boolean>,
    val channels: Map<String, Boolean>,
    val updatedAtUtc: String
)

data class CloudUpdateNotificationPreferencesRequest(
    val accountingEntityId: String? = null,
    val globalEnabled: Boolean? = null,
    val expiryAlertsEnabled: Boolean? = null,
    val expiryLeadDays: List<Int>? = null,
    val reminderTimeLocal: String? = null,
    val timezone: String? = null,
    val quietHoursStart: String? = null,
    val clearQuietHoursStart: Boolean = false,
    val quietHoursEnd: String? = null,
    val clearQuietHoursEnd: Boolean = false,
    val categories: Map<String, Boolean>? = null,
    val channels: Map<String, Boolean>? = null
)

data class CloudNotificationItem(
    val id: String,
    val principalId: String,
    val accountingEntityId: String?,
    val category: String,
    val severity: String,
    val title: String,
    val body: String,
    val dedupeKey: String,
    val status: String,
    val readAtUtc: String?,
    val dismissedAtUtc: String?,
    val createdAtUtc: String
)

data class CloudChannelDispatchResult(
    val attempted: Boolean,
    val status: String,
    val reason: String? = null
)

data class CloudEvaluateAlertsResult(
    val accountingEntityId: String,
    val evaluatedAtUtc: String,
    val alertsGeneratedCount: Int,
    val alerts: List<CloudNotificationItem>,
    val channelResults: Map<String, CloudChannelDispatchResult>
)

// --- Safe JSON helpers ---

private fun JsonObject.strOrNull(key: String): String? =
    this[key]?.takeIf { it !is JsonNull && it is JsonPrimitive }?.jsonPrimitive?.content

private fun JsonObject.str(key: String): String = strOrNull(key).orEmpty()

private fun JsonObject.bool(key: String, default: Boolean = false): Boolean =
    this[key]?.takeIf { it !is JsonNull && it is JsonPrimitive }?.jsonPrimitive?.booleanOrNull ?: default

private fun JsonObject.intVal(key: String, default: Int = 0): Int =
    this[key]?.takeIf { it !is JsonNull && it is JsonPrimitive }?.jsonPrimitive?.intOrNull ?: default

private fun JsonObject.objOrNull(key: String): JsonObject? =
    this[key]?.takeIf { it is JsonObject }?.jsonObject

private fun JsonObject.arrOrEmpty(key: String): JsonArray =
    this[key]?.takeIf { it is JsonArray }?.jsonArray ?: JsonArray(emptyList())

private fun encodePathSegment(raw: String): String =
    URLEncoder.encode(raw, "UTF-8").replace("+", "%20")

private fun parseBarcode(obj: JsonObject): CloudItemBarcode = CloudItemBarcode(
    id = obj.str("id"),
    accountingEntityId = obj.str("accounting_entity_id"),
    itemId = obj.str("item_id"),
    barcode = obj.str("barcode"),
    barcodeFormat = obj.str("barcode_format"),
    isPrimary = obj.bool("is_primary"),
    packageName = obj.strOrNull("package_name"),
    uomId = obj.strOrNull("uom_id"),
    conversionNumerator = obj.str("conversion_numerator").ifBlank { "1" },
    conversionDenominator = obj.str("conversion_denominator").ifBlank { "1" },
    unitPriceMinor = obj.strOrNull("unit_price_minor"),
    unitCostMinor = obj.strOrNull("unit_cost_minor"),
    isActive = obj.bool("is_active", true),
    createdAtUtc = obj.str("created_at_utc")
)

private fun parseBatch(obj: JsonObject): CloudItemBatch = CloudItemBatch(
    id = obj.str("id"),
    accountingEntityId = obj.str("accounting_entity_id"),
    itemId = obj.str("item_id"),
    warehouseId = obj.str("warehouse_id"),
    lotNumber = obj.str("lot_number"),
    status = obj.str("status").ifBlank { "ACTIVE" },
    quantityOnHandScaled = obj.str("quantity_on_hand_scaled").ifBlank { "0" },
    reservedQuantityScaled = obj.str("reserved_quantity_scaled").ifBlank { "0" },
    unitScale = obj["unit_scale"]?.takeIf { it !is JsonNull && it is JsonPrimitive }?.jsonPrimitive?.intOrNull?.takeIf { it in 0..6 },
    productionDate = obj.strOrNull("production_date"),
    receivedDate = obj.str("received_date"),
    expiryDate = obj.strOrNull("expiry_date"),
    supplierPartyId = obj.strOrNull("supplier_party_id"),
    sourceDocumentType = obj.strOrNull("source_document_type"),
    sourceDocumentId = obj.strOrNull("source_document_id"),
    createdAtUtc = obj.str("created_at_utc"),
    updatedAtUtc = obj.str("updated_at_utc")
)

private fun parseNotification(obj: JsonObject): CloudNotificationItem = CloudNotificationItem(
    id = obj.str("id"),
    principalId = obj.str("principal_id"),
    accountingEntityId = obj.strOrNull("accounting_entity_id"),
    category = obj.str("category"),
    severity = obj.str("severity").ifBlank { "INFO" },
    title = obj.str("title"),
    body = obj.str("body"),
    dedupeKey = obj.str("dedupe_key"),
    status = obj.str("status").ifBlank { "unread" },
    readAtUtc = obj.strOrNull("read_at_utc"),
    dismissedAtUtc = obj.strOrNull("dismissed_at_utc"),
    createdAtUtc = obj.str("created_at_utc")
)

private fun parsePreferences(obj: JsonObject): CloudNotificationPreferences {
    val catsObj = obj.objOrNull("categories") ?: JsonObject(emptyMap())
    val chObj = obj.objOrNull("channels") ?: JsonObject(emptyMap())
    val cats = LinkedHashMap<String, Boolean>()
    Wave2bNotificationCatalog.CATEGORIES.forEach { key ->
        val raw = catsObj[key]?.takeIf { it is JsonPrimitive }?.jsonPrimitive?.booleanOrNull
        cats[key] = if (key == Wave2bNotificationCatalog.LOCKED_CATEGORY) true else (raw ?: true)
    }
    val channels = LinkedHashMap<String, Boolean>()
    Wave2bNotificationCatalog.CHANNELS.forEach { key ->
        val raw = chObj[key]?.takeIf { it is JsonPrimitive }?.jsonPrimitive?.booleanOrNull
        channels[key] = if (key == Wave2bNotificationCatalog.LOCKED_CHANNEL) true else (raw ?: false)
    }
    val leadDays = obj.arrOrEmpty("expiry_lead_days")
        .mapNotNull { it.takeIf { e -> e is JsonPrimitive }?.jsonPrimitive?.intOrNull }
        .ifEmpty { listOf(30, 15, 7, 1) }

    return CloudNotificationPreferences(
        principalId = obj.str("principal_id"),
        accountingEntityId = obj.strOrNull("accounting_entity_id"),
        globalEnabled = obj.bool("global_enabled", true),
        expiryAlertsEnabled = obj.bool("expiry_alerts_enabled", true),
        expiryLeadDays = leadDays,
        reminderTimeLocal = obj.str("reminder_time_local").ifBlank { "09:00" },
        timezone = obj.str("timezone").ifBlank { "UTC" },
        quietHoursStart = obj.strOrNull("quiet_hours_start"),
        quietHoursEnd = obj.strOrNull("quiet_hours_end"),
        categories = cats,
        channels = channels,
        updatedAtUtc = obj.str("updated_at_utc")
    )
}

// ============================================================================
// Wave 2A Client Extensions (9 REST Routes)
// ============================================================================

suspend fun MizanBackendRestClient.getMyWorkspaces(): CloudMeWorkspacesResponse {
    val root = executeRawJson(method = "GET", path = "/api/v1/me/workspaces")
    val data = root.objOrNull("data") ?: root
    val principalObj = data.objOrNull("principal")
    val principal = principalObj?.let {
        CloudPrincipalProfile(
            id = it.str("id"),
            firebaseUid = it.str("firebase_uid"),
            username = it.str("username"),
            displayName = it.str("display_name"),
            email = it.str("email"),
            preferredTimezone = it.str("preferred_timezone").ifBlank { "UTC" }
        )
    }
    val workspaces = data.arrOrEmpty("workspaces").mapNotNull { el ->
        val ws = el as? JsonObject ?: return@mapNotNull null
        val entities = ws.arrOrEmpty("accounting_entities").mapNotNull { aeEl ->
            val ae = aeEl as? JsonObject ?: return@mapNotNull null
            CloudAccountingEntitySummary(
                id = ae.str("id"),
                workspaceId = ae.str("workspace_id"),
                displayName = ae.str("display_name"),
                entityType = ae.str("entity_type"),
                entityProfileMode = CloudEntityProfileMode.fromWire(ae.strOrNull("entity_profile_mode")),
                status = ae.str("status"),
                setupState = ae.str("setup_state"),
                baseCurrencyCode = ae.str("base_currency_code"),
                entityTimezone = ae.str("entity_timezone").ifBlank { "UTC" },
                roleCode = ae.str("role_code"),
                membershipStatus = ae.str("membership_status"),
                legalEntityId = ae.strOrNull("legal_entity_id"),
                legalName = ae.strOrNull("legal_name"),
                countryCode = ae.strOrNull("country_code"),
                createdAtUtc = ae.str("created_at_utc")
            )
        }
        CloudWorkspaceSummary(
            id = ws.str("id"),
            displayName = ws.str("display_name"),
            workspaceType = ws.str("workspace_type"),
            status = ws.str("status"),
            roleCode = ws.str("role_code"),
            membershipStatus = ws.str("membership_status"),
            createdAtUtc = ws.str("created_at_utc"),
            accountingEntities = entities
        )
    }
    val pending = data.arrOrEmpty("pending_invitations").mapNotNull { el ->
        val inv = el as? JsonObject ?: return@mapNotNull null
        CloudPendingInvitation(
            id = inv.str("id"),
            workspaceId = inv.str("workspace_id"),
            workspaceName = inv.str("workspace_name"),
            accountingEntityId = inv.str("accounting_entity_id"),
            entityName = inv.str("entity_name"),
            entityProfileMode = CloudEntityProfileMode.fromWire(inv.strOrNull("entity_profile_mode")),
            invitedEmail = inv.str("invited_email"),
            roleCode = inv.str("role_code"),
            status = inv.str("status"),
            expiresAt = inv.str("expires_at"),
            createdAt = inv.str("created_at")
        )
    }
    return CloudMeWorkspacesResponse(
        requiresOnboarding = data.bool("requires_onboarding", workspaces.isEmpty()),
        principal = principal,
        workspaces = workspaces,
        pendingInvitations = pending
    )
}

suspend fun MizanBackendRestClient.bootstrapOnboarding(
    request: CloudOnboardingBootstrapRequest,
    idempotencyKey: String
): CloudOnboardingBootstrapResult {
    val cleanCurrency = request.baseCurrencyCode.trim().uppercase()
    require(cleanCurrency.length == 3) { "Explicit ISO-4217 base_currency_code is required." }
    val payload = buildJsonObject {
        request.workspaceId?.takeIf { it.isNotBlank() }?.let { put("workspace_id", it.trim()) }
        request.workspaceName?.takeIf { it.isNotBlank() }?.let { put("workspace_name", it.trim()) }
        put("entity_name", request.entityName.trim())
        put("entity_profile_mode", request.entityProfileMode.wireValue)
        put("base_currency_code", cleanCurrency)
        put("entity_timezone", request.entityTimezone.trim().ifBlank { "UTC" })
        request.legalName?.takeIf { it.isNotBlank() }?.let { put("legal_name", it.trim()) }
        request.taxNumber?.takeIf { it.isNotBlank() }?.let { put("tax_number", it.trim()) }
        request.countryCode?.takeIf { it.isNotBlank() }?.let { put("country_code", it.trim().uppercase()) }
        request.fiscalYearCode?.takeIf { it.isNotBlank() }?.let { put("fiscal_year_code", it.trim()) }
        request.fiscalPeriodStartDate?.takeIf { it.isNotBlank() }?.let { put("fiscal_period_start_date", it.trim()) }
        request.fiscalPeriodEndDate?.takeIf { it.isNotBlank() }?.let { put("fiscal_period_end_date", it.trim()) }
        request.displayName?.takeIf { it.isNotBlank() }?.let { put("display_name", it.trim()) }
    }
    val (_, root) = executeSignedRawJson(
        method = "POST",
        accountingEntityId = "GLOBAL_ONBOARDING",
        path = "/api/v1/onboarding/bootstrap",
        idempotencyKey = idempotencyKey,
        payloadJson = payload
    )
    val data = root.objOrNull("data") ?: JsonObject(emptyMap())
    val ws = data.objOrNull("workspace") ?: JsonObject(emptyMap())
    val ae = data.objOrNull("accounting_entity") ?: JsonObject(emptyMap())
    val parsedBaseCurrencyScale = ae["base_currency_minor_unit_scale"]
        ?.takeIf { it !is JsonNull && it is JsonPrimitive }
        ?.jsonPrimitive
        ?.intOrNull
        ?.takeIf { it in 0..6 }
        ?: throw MizanBackendClientException(
            code = "INVALID_CURRENCY_SCALE",
            httpStatus = 500,
            message = "Missing or invalid base_currency_minor_unit_scale in /onboarding/bootstrap response (CON-13 fail-closed)."
        )
    return CloudOnboardingBootstrapResult(
        workspaceId = ws.str("id"),
        workspaceName = ws.str("display_name"),
        accountingEntityId = ae.str("id"),
        entityName = ae.str("display_name").ifBlank { ae.str("entity_name") },
        entityProfileMode = CloudEntityProfileMode.fromWire(ae.strOrNull("entity_profile_mode")),
        baseCurrencyCode = ae.str("base_currency_code"),
        baseCurrencyMinorUnitScale = parsedBaseCurrencyScale,
        roleCode = data.str("role_code").ifBlank { "owner" },
        coaAccountsCreated = data.intVal("coa_accounts_created", 0),
        fiscalPeriodsCreated = data.intVal("fiscal_periods_created", 0),
        replayed = data.bool("replayed", false)
    )
}

suspend fun MizanBackendRestClient.updateEntityProfileMode(
    accountingEntityId: String,
    mode: CloudEntityProfileMode
): CloudEntityProfileMode {
    val payload = buildJsonObject {
        put("entity_profile_mode", mode.wireValue)
    }
    val root = executeRawJson(
        method = "PATCH",
        path = "/api/v1/entities/$accountingEntityId/profile-mode",
        bodyJson = payload.toString()
    )
    val data = root.objOrNull("data") ?: JsonObject(emptyMap())
    return CloudEntityProfileMode.fromWire(data.strOrNull("entity_profile_mode") ?: mode.wireValue)
}

suspend fun MizanBackendRestClient.createInvitation(
    accountingEntityId: String,
    invitedEmail: String,
    roleCode: String,
    expiresInHours: Int = 72,
    idempotencyKey: String = "inv-${UUID.randomUUID()}"
): CloudInvitationRecord {
    val payload = buildJsonObject {
        put("invited_email", invitedEmail.trim().lowercase())
        put("role_code", roleCode.trim().lowercase())
        put("expires_in_hours", expiresInHours.coerceIn(1, 24 * 30))
    }
    val (_, root) = executeSignedRawJson(
        method = "POST",
        accountingEntityId = accountingEntityId,
        path = "/api/v1/entities/$accountingEntityId/invitations",
        idempotencyKey = idempotencyKey,
        payloadJson = payload
    )
    val d = root.objOrNull("data") ?: JsonObject(emptyMap())
    return CloudInvitationRecord(
        id = d.str("id").ifBlank { root.str("resource_id") },
        workspaceId = d.str("workspace_id"),
        accountingEntityId = d.str("accounting_entity_id").ifBlank { accountingEntityId },
        invitedEmail = d.str("invited_email"),
        roleCode = d.str("role_code"),
        status = d.str("status").ifBlank { "PENDING" },
        invitedByPrincipalId = d.str("invited_by_principal_id"),
        acceptedByPrincipalId = d.strOrNull("accepted_by_principal_id"),
        acceptedAt = d.strOrNull("accepted_at"),
        revokedAt = d.strOrNull("revoked_at"),
        expiresAt = d.str("expires_at"),
        createdAt = d.str("created_at"),
        oneTimeInviteToken = d.strOrNull("invite_token"),
        tokenRedactedOnReplay = d.bool("token_redacted_on_replay", false),
        replayed = d.bool("replayed", false)
    )
}

suspend fun MizanBackendRestClient.listInvitations(
    accountingEntityId: String
): List<CloudInvitationRecord> {
    val root = executeRawJson(
        method = "GET",
        path = "/api/v1/entities/$accountingEntityId/invitations"
    )
    val data = root.objOrNull("data") ?: JsonObject(emptyMap())
    return data.arrOrEmpty("invitations").mapNotNull { el ->
        val d = el as? JsonObject ?: return@mapNotNull null
        CloudInvitationRecord(
            id = d.str("id"),
            workspaceId = d.str("workspace_id"),
            accountingEntityId = d.str("accounting_entity_id").ifBlank { accountingEntityId },
            invitedEmail = d.str("invited_email"),
            roleCode = d.str("role_code"),
            status = d.str("status"),
            invitedByPrincipalId = d.str("invited_by_principal_id"),
            acceptedByPrincipalId = d.strOrNull("accepted_by_principal_id"),
            acceptedAt = d.strOrNull("accepted_at"),
            revokedAt = d.strOrNull("revoked_at"),
            expiresAt = d.str("expires_at"),
            createdAt = d.str("created_at"),
            oneTimeInviteToken = null
        )
    }
}

suspend fun MizanBackendRestClient.revokeInvitation(
    accountingEntityId: String,
    invitationId: String
): String {
    val root = executeRawJson(
        method = "POST",
        path = "/api/v1/entities/$accountingEntityId/invitations/$invitationId/revoke",
        bodyJson = "{}"
    )
    val d = root.objOrNull("data") ?: JsonObject(emptyMap())
    return d.str("status").ifBlank { "REVOKED" }
}

suspend fun MizanBackendRestClient.acceptInvitation(
    inviteToken: String,
    displayName: String? = null
): CloudAcceptInvitationResult {
    val payload = buildJsonObject {
        put("invite_token", inviteToken.trim())
        displayName?.takeIf { it.isNotBlank() }?.let { put("display_name", it.trim()) }
    }
    val root = executeRawJson(
        method = "POST",
        path = "/api/v1/invitations/accept",
        bodyJson = payload.toString()
    )
    val d = root.objOrNull("data") ?: JsonObject(emptyMap())
    return CloudAcceptInvitationResult(
        invitationId = d.str("invitation_id"),
        workspaceId = d.str("workspace_id"),
        accountingEntityId = d.str("accounting_entity_id"),
        accountingEntityName = d.str("accounting_entity_name"),
        entityProfileMode = CloudEntityProfileMode.fromWire(d.strOrNull("entity_profile_mode")),
        baseCurrencyCode = d.str("base_currency_code"),
        roleCode = d.str("role_code"),
        membershipId = d.str("membership_id"),
        principalId = d.str("principal_id"),
        status = d.str("status").ifBlank { "ACCEPTED" }
    )
}

suspend fun MizanBackendRestClient.listMembers(
    accountingEntityId: String
): List<CloudMemberRecord> {
    val root = executeRawJson(
        method = "GET",
        path = "/api/v1/entities/$accountingEntityId/members"
    )
    val data = root.objOrNull("data") ?: JsonObject(emptyMap())
    return data.arrOrEmpty("members").mapNotNull { el ->
        val m = el as? JsonObject ?: return@mapNotNull null
        CloudMemberRecord(
            membershipId = m.str("membership_id"),
            accountingEntityId = m.str("accounting_entity_id").ifBlank { accountingEntityId },
            principalId = m.str("principal_id"),
            username = m.str("username"),
            displayName = m.str("display_name"),
            email = m.str("email"),
            roleCode = m.str("role_code"),
            status = m.str("status"),
            createdAtUtc = m.str("created_at_utc"),
            updatedAtUtc = m.str("updated_at_utc")
        )
    }
}

suspend fun MizanBackendRestClient.updateMember(
    accountingEntityId: String,
    membershipId: String,
    roleCode: String? = null,
    status: String? = null
): CloudMemberRecord {
    require(roleCode != null || status != null) { "At least roleCode or status is required." }
    val payload = buildJsonObject {
        roleCode?.let { put("role_code", it.trim().lowercase()) }
        status?.let { put("status", it.trim().lowercase()) }
    }
    val root = executeRawJson(
        method = "PATCH",
        path = "/api/v1/entities/$accountingEntityId/members/$membershipId",
        bodyJson = payload.toString()
    )
    val m = root.objOrNull("data") ?: JsonObject(emptyMap())
    return CloudMemberRecord(
        membershipId = m.str("membership_id").ifBlank { membershipId },
        accountingEntityId = m.str("accounting_entity_id").ifBlank { accountingEntityId },
        principalId = m.str("principal_id"),
        username = m.str("username"),
        displayName = m.str("display_name"),
        email = m.str("email"),
        roleCode = m.str("role_code"),
        status = m.str("status"),
        updatedAtUtc = m.str("updated_at_utc")
    )
}

// ============================================================================
// Wave 2B (`0019/0020`) Client Extensions (13 REST Routes)
// ============================================================================

suspend fun MizanBackendRestClient.lookupItemByBarcode(
    accountingEntityId: String,
    barcode: String
): CloudBarcodeLookupResult {
    val cleanBarcode = barcode.trim()
    require(cleanBarcode.isNotEmpty()) { "Barcode must not be empty." }
    val encoded = encodePathSegment(cleanBarcode)
    val root = executeRawJson(
        method = "GET",
        path = "/api/v1/entities/$accountingEntityId/items/by-barcode/$encoded"
    )
    val d = root.objOrNull("data") ?: JsonObject(emptyMap())
    val bcObj = d.objOrNull("barcode") ?: JsonObject(emptyMap())
    val itemObj = d.objOrNull("item") ?: JsonObject(emptyMap())
    return CloudBarcodeLookupResult(
        barcode = parseBarcode(bcObj),
        item = CloudBarcodeLookupItem(
            id = itemObj.str("id"),
            accountingEntityId = itemObj.str("accounting_entity_id"),
            sku = itemObj.str("sku"),
            name = itemObj.str("name"),
            uomId = itemObj.str("uom_id"),
            valuationMethod = itemObj.str("valuation_method"),
            trackBatches = itemObj.bool("track_batches"),
            trackExpiry = itemObj.bool("track_expiry"),
            expiryPolicy = itemObj.str("expiry_policy").ifBlank { "WARN" },
            minStockScaled = itemObj.str("min_stock_scaled").ifBlank { "0" },
            isActive = itemObj.bool("is_active", true)
        )
    )
}

suspend fun MizanBackendRestClient.addItemBarcode(
    accountingEntityId: String,
    itemId: String,
    request: CloudCreateBarcodeRequest,
    idempotencyKey: String = "bc-${UUID.randomUUID()}"
): CloudItemBarcode {
    val payload = buildJsonObject {
        put("barcode", request.barcode.trim())
        put("barcode_format", request.barcodeFormat.trim().ifBlank { "EAN13" })
        put("is_primary", request.isPrimary)
        request.packageName?.takeIf { it.isNotBlank() }?.let { put("package_name", it.trim()) }
        request.uomId?.takeIf { it.isNotBlank() }?.let { put("uom_id", it.trim()) }
        put("conversion_numerator", request.conversionNumerator.trim().ifBlank { "1" })
        put("conversion_denominator", request.conversionDenominator.trim().ifBlank { "1" })
        request.unitPriceMinor?.takeIf { it.isNotBlank() }?.let { put("unit_price_minor", it.trim()) }
        request.unitCostMinor?.takeIf { it.isNotBlank() }?.let { put("unit_cost_minor", it.trim()) }
        put("is_active", request.isActive)
    }
    val (_, root) = executeSignedRawJson(
        method = "POST",
        accountingEntityId = accountingEntityId,
        path = "/api/v1/entities/$accountingEntityId/items/$itemId/barcodes",
        idempotencyKey = idempotencyKey,
        payloadJson = payload
    )
    return parseBarcode(root.objOrNull("data") ?: JsonObject(emptyMap()))
}

suspend fun MizanBackendRestClient.listBatches(
    accountingEntityId: String,
    itemId: String? = null,
    warehouseId: String? = null,
    status: String? = null
): List<CloudItemBatch> {
    val params = buildList {
        itemId?.takeIf { it.isNotBlank() }?.let { add("item_id=${encodePathSegment(it.trim())}") }
        warehouseId?.takeIf { it.isNotBlank() }?.let { add("warehouse_id=${encodePathSegment(it.trim())}") }
        status?.takeIf { it.isNotBlank() }?.let { add("status=${encodePathSegment(it.trim().uppercase())}") }
    }
    val qs = if (params.isNotEmpty()) "?${params.joinToString("&")}" else ""
    val root = executeRawJson(
        method = "GET",
        path = "/api/v1/entities/$accountingEntityId/batches$qs"
    )
    return root.arrOrEmpty("data").mapNotNull { el ->
        (el as? JsonObject)?.let(::parseBatch)
    }
}

suspend fun MizanBackendRestClient.createBatch(
    accountingEntityId: String,
    request: CloudCreateBatchRequest,
    idempotencyKey: String = "batch-${UUID.randomUUID()}"
): CloudItemBatch {
    val prod = request.productionDate?.trim()?.takeIf { it.isNotEmpty() }
    val exp = request.expiryDate?.trim()?.takeIf { it.isNotEmpty() }
    if (prod != null && exp != null && exp < prod) {
        throw MizanBackendClientException(
            code = "VALIDATION_FAILED",
            httpStatus = 422,
            message = "expiry_date must be greater than or equal to production_date."
        )
    }
    if (request.unitScale !in 0..6) {
        throw MizanBackendClientException(
            code = "VALIDATION_FAILED",
            httpStatus = 422,
            message = "unit_scale must be an explicit integer between 0 and 6 (CON-13)."
        )
    }
    val payload = buildJsonObject {
        put("item_id", request.itemId.trim())
        put("warehouse_id", request.warehouseId.trim())
        put("lot_number", request.lotNumber.trim())
        put("status", request.status.trim().uppercase().ifBlank { "ACTIVE" })
        put("quantity_on_hand_scaled", request.quantityOnHandScaled.trim())
        put("reserved_quantity_scaled", request.reservedQuantityScaled.trim().ifBlank { "0" })
        put("unit_scale", request.unitScale)
        prod?.let { put("production_date", it) }
        put("received_date", request.receivedDate.trim())
        exp?.let { put("expiry_date", it) }
        request.supplierPartyId?.takeIf { it.isNotBlank() }?.let { put("supplier_party_id", it.trim()) }
        request.sourceDocumentType?.takeIf { it.isNotBlank() }?.let { put("source_document_type", it.trim()) }
        request.sourceDocumentId?.takeIf { it.isNotBlank() }?.let { put("source_document_id", it.trim()) }
    }
    val (_, root) = executeSignedRawJson(
        method = "POST",
        accountingEntityId = accountingEntityId,
        path = "/api/v1/entities/$accountingEntityId/batches",
        idempotencyKey = idempotencyKey,
        payloadJson = payload
    )
    return parseBatch(root.objOrNull("data") ?: JsonObject(emptyMap()))
}

suspend fun MizanBackendRestClient.updateBatch(
    accountingEntityId: String,
    batchId: String,
    request: CloudUpdateBatchRequest
): CloudItemBatch {
    val prod = request.productionDate?.trim()?.takeIf { it.isNotEmpty() }
    val exp = request.expiryDate?.trim()?.takeIf { it.isNotEmpty() }
    if (prod != null && exp != null && exp < prod) {
        throw MizanBackendClientException(
            code = "VALIDATION_FAILED",
            httpStatus = 422,
            message = "expiry_date must be greater than or equal to production_date."
        )
    }
    val payload = buildJsonObject {
        request.status?.takeIf { it.isNotBlank() }?.let { put("status", it.trim().uppercase()) }
        if (request.clearProductionDate) put("production_date", JsonNull) else prod?.let { put("production_date", it) }
        if (request.clearExpiryDate) put("expiry_date", JsonNull) else exp?.let { put("expiry_date", it) }
        request.quantityOnHandScaled?.takeIf { it.isNotBlank() }?.let { put("quantity_on_hand_scaled", it.trim()) }
        request.reservedQuantityScaled?.takeIf { it.isNotBlank() }?.let { put("reserved_quantity_scaled", it.trim()) }
        request.supplierPartyId?.takeIf { it.isNotBlank() }?.let { put("supplier_party_id", it.trim()) }
    }
    val root = executeRawJson(
        method = "PATCH",
        path = "/api/v1/entities/$accountingEntityId/batches/$batchId",
        bodyJson = payload.toString()
    )
    return parseBatch(root.objOrNull("data") ?: JsonObject(emptyMap()))
}

suspend fun MizanBackendRestClient.previewFefoAllocation(
    accountingEntityId: String,
    itemId: String,
    requestedQuantityScaled: String,
    warehouseId: String? = null,
    asOfDate: String? = null
): CloudFefoAllocatePreviewResult {
    val payload = buildJsonObject {
        put("item_id", itemId.trim())
        put("requested_quantity_scaled", requestedQuantityScaled.trim())
        warehouseId?.takeIf { it.isNotBlank() }?.let { put("warehouse_id", it.trim()) }
        asOfDate?.takeIf { it.isNotBlank() }?.let { put("as_of_date", it.trim()) }
    }
    val root = executeRawJson(
        method = "POST",
        path = "/api/v1/entities/$accountingEntityId/batches/fefo-allocate-preview",
        bodyJson = payload.toString()
    )
    val d = root.objOrNull("data") ?: JsonObject(emptyMap())
    val lines = d.arrOrEmpty("allocations").mapNotNull { el ->
        val l = el as? JsonObject ?: return@mapNotNull null
        CloudFefoAllocationLine(
            batchId = l.str("batch_id"),
            lotNumber = l.str("lot_number"),
            warehouseId = l.str("warehouse_id"),
            expiryDate = l.strOrNull("expiry_date"),
            status = l.str("status"),
            availableQuantityScaled = l.str("available_quantity_scaled").ifBlank { "0" },
            allocatedQuantityScaled = l.str("allocated_quantity_scaled").ifBlank { "0" },
            isExpired = l.bool("is_expired"),
            warning = l.strOrNull("warning")
        )
    }
    return CloudFefoAllocatePreviewResult(
        itemId = d.str("item_id"),
        requestedQuantityScaled = d.str("requested_quantity_scaled").ifBlank { "0" },
        allocatedQuantityScaled = d.str("allocated_quantity_scaled").ifBlank { "0" },
        remainingUnallocatedScaled = d.str("remaining_unallocated_scaled").ifBlank { "0" },
        allocations = lines,
        expiryPolicy = d.str("expiry_policy").ifBlank { "WARN" },
        hasExpiredBatches = d.bool("has_expired_batches"),
        blocked = d.bool("blocked"),
        message = d.str("message")
    )
}

suspend fun MizanBackendRestClient.getNotificationPreferences(
    accountingEntityId: String? = null
): CloudNotificationPreferences {
    val qs = accountingEntityId?.takeIf { it.isNotBlank() }
        ?.let { "?accounting_entity_id=${encodePathSegment(it.trim())}" }.orEmpty()
    val root = executeRawJson(
        method = "GET",
        path = "/api/v1/me/notification-preferences$qs"
    )
    return parsePreferences(root.objOrNull("data") ?: JsonObject(emptyMap()))
}

suspend fun MizanBackendRestClient.updateNotificationPreferences(
    request: CloudUpdateNotificationPreferencesRequest,
    accountingEntityId: String? = request.accountingEntityId
): CloudNotificationPreferences {
    val cleanAeId = accountingEntityId?.trim()?.takeIf { it.isNotEmpty() }
    val qs = cleanAeId?.let { "?accounting_entity_id=${encodePathSegment(it)}" }.orEmpty()
    val payload = buildJsonObject {
        if (cleanAeId != null) put("accounting_entity_id", cleanAeId)
        request.globalEnabled?.let { put("global_enabled", it) }
        request.expiryAlertsEnabled?.let { put("expiry_alerts_enabled", it) }
        request.expiryLeadDays?.takeIf { it.isNotEmpty() }?.let { list ->
            put("expiry_lead_days", buildJsonArray { list.forEach { add(JsonPrimitive(it.coerceIn(0, 365))) } })
        }
        request.reminderTimeLocal?.takeIf { it.isNotBlank() }?.let { put("reminder_time_local", it.trim()) }
        request.timezone?.takeIf { it.isNotBlank() }?.let { put("timezone", it.trim()) }
        if (request.clearQuietHoursStart) put("quiet_hours_start", JsonNull)
        else request.quietHoursStart?.takeIf { it.isNotBlank() }?.let { put("quiet_hours_start", it.trim()) }
        if (request.clearQuietHoursEnd) put("quiet_hours_end", JsonNull)
        else request.quietHoursEnd?.takeIf { it.isNotBlank() }?.let { put("quiet_hours_end", it.trim()) }
        request.categories?.let { map ->
            put("categories", buildJsonObject {
                map.forEach { (k, v) ->
                    put(k, if (k == Wave2bNotificationCatalog.LOCKED_CATEGORY) true else v)
                }
            })
        }
        request.channels?.let { map ->
            put("channels", buildJsonObject {
                map.forEach { (k, v) ->
                    put(k, if (k == Wave2bNotificationCatalog.LOCKED_CHANNEL) true else v)
                }
            })
        }
    }
    val root = executeRawJson(
        method = "PUT",
        path = "/api/v1/me/notification-preferences$qs",
        bodyJson = payload.toString()
    )
    return parsePreferences(root.objOrNull("data") ?: JsonObject(emptyMap()))
}

suspend fun MizanBackendRestClient.listNotifications(
    accountingEntityId: String? = null,
    category: String? = null,
    status: String? = null,
    limit: Int = 50
): List<CloudNotificationItem> {
    val params = buildList {
        accountingEntityId?.takeIf { it.isNotBlank() }?.let { add("accounting_entity_id=${encodePathSegment(it.trim())}") }
        category?.takeIf { it.isNotBlank() }?.let { add("category=${encodePathSegment(it.trim())}") }
        status?.takeIf { it.isNotBlank() }?.let { add("status=${encodePathSegment(it.trim())}") }
        add("limit=${limit.coerceIn(1, 200)}")
    }
    val root = executeRawJson(
        method = "GET",
        path = "/api/v1/me/notifications?${params.joinToString("&")}"
    )
    return root.arrOrEmpty("data").mapNotNull { el ->
        (el as? JsonObject)?.let(::parseNotification)
    }
}

suspend fun MizanBackendRestClient.markNotificationRead(
    notificationId: String
): CloudNotificationItem {
    val root = executeRawJson(
        method = "POST",
        path = "/api/v1/me/notifications/$notificationId/read",
        bodyJson = "{}"
    )
    return parseNotification(root.objOrNull("data") ?: JsonObject(emptyMap()))
}

suspend fun MizanBackendRestClient.dismissNotification(
    notificationId: String
): CloudNotificationItem {
    val root = executeRawJson(
        method = "POST",
        path = "/api/v1/me/notifications/$notificationId/dismiss",
        bodyJson = "{}"
    )
    return parseNotification(root.objOrNull("data") ?: JsonObject(emptyMap()))
}

suspend fun MizanBackendRestClient.markAllNotificationsRead(): Int {
    val root = executeRawJson(
        method = "POST",
        path = "/api/v1/me/notifications/read-all",
        bodyJson = "{}"
    )
    val data = root.objOrNull("data") ?: JsonObject(emptyMap())
    return data.intVal("updated_count", 0)
}

suspend fun MizanBackendRestClient.evaluateEntityAlerts(
    accountingEntityId: String,
    asOfDate: String? = null,
    channelDispatch: String = "in_app_only"
): CloudEvaluateAlertsResult {
    val payload = buildJsonObject {
        asOfDate?.takeIf { it.isNotBlank() }?.let { put("as_of_date", it.trim()) }
        put("channel_dispatch", if (channelDispatch == "all_configured") "all_configured" else "in_app_only")
    }
    val root = executeRawJson(
        method = "POST",
        path = "/api/v1/entities/$accountingEntityId/notifications/evaluate-alerts",
        bodyJson = payload.toString()
    )
    val d = root.objOrNull("data") ?: JsonObject(emptyMap())
    val alerts = d.arrOrEmpty("alerts").mapNotNull { el ->
        (el as? JsonObject)?.let(::parseNotification)
    }
    val chResultsObj = d.objOrNull("channel_results") ?: JsonObject(emptyMap())
    val chResults = LinkedHashMap<String, CloudChannelDispatchResult>()
    chResultsObj.entries.forEach { (key, value) ->
        val obj = value as? JsonObject ?: return@forEach
        chResults[key] = CloudChannelDispatchResult(
            attempted = obj.bool("attempted"),
            status = obj.str("status"),
            reason = obj.strOrNull("reason")
        )
    }
    return CloudEvaluateAlertsResult(
        accountingEntityId = d.str("accounting_entity_id").ifBlank { accountingEntityId },
        evaluatedAtUtc = d.str("evaluated_at_utc"),
        alertsGeneratedCount = d.intVal("alerts_generated_count", alerts.size),
        alerts = alerts,
        channelResults = chResults
    )
}
