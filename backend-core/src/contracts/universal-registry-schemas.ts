import { z } from "zod";
import { CANONICAL_PERMISSION_SET } from "../security/permissions.js";

// =============================================================================
// Axis A: Universal 60 Modules Registry & Crosswalk
// =============================================================================

export const ExecutionWaveSchema = z.enum(["E1", "E2", "E3", "E4", "E5"]);
export type ExecutionWave = z.infer<typeof ExecutionWaveSchema>;

export const UniversalModuleDefinitionSchema = z.strictObject({
  functional_module_id: z.number().int().min(1).max(60),
  module_code: z.string().regex(/^M(0[1-9]|[1-5][0-9]|60)$/),
  legacy_module_code: z.string().optional(),
  name_en: z.string().min(2).max(100),
  name_ar: z.string().min(2).max(100),
  execution_wave: ExecutionWaveSchema,
  release_target: z.string().default("V1.0 Universal"),
  canonical_path: z.string().min(1),
  required_read_permission: z.string().refine((p) => CANONICAL_PERMISSION_SET.has(p), {
    message: "Must be one of the canonical 257 permissions",
  }),
  dependencies: z.array(z.string()).default([]),
  is_implemented: z.boolean().default(false),
});
export type UniversalModuleDefinition = z.infer<typeof UniversalModuleDefinitionSchema>;

export const UniversalModuleRuntimeStatusSchema = z.strictObject({
  functional_module_id: z.number().int().min(1).max(60),
  module_code: z.string(),
  name_en: z.string(),
  name_ar: z.string(),
  execution_wave: ExecutionWaveSchema,
  release_target: z.string(),
  canonical_path: z.string(),
  required_read_permission: z.string(),
  dependencies: z.array(z.string()),
  implemented: z.boolean(),
  enabled: z.boolean(),
  entitled: z.boolean(),
  authorized: z.boolean(),
  released: z.boolean(),
  quota_available: z.boolean(),
});
export type UniversalModuleRuntimeStatus = z.infer<typeof UniversalModuleRuntimeStatusSchema>;

export const UniversalCatalogResponseSchema = z.strictObject({
  accounting_entity_id: z.string().uuid(),
  release_target: z.literal("V1.0 Universal"),
  total_modules: z.literal(60),
  modules: z.array(UniversalModuleRuntimeStatusSchema).length(60),
  wave_counts: z.strictObject({
    E1: z.number().int(),
    E2: z.number().int(),
    E3: z.number().int(),
    E4: z.number().int(),
    E5: z.number().int(),
  }),
});
export type UniversalCatalogResponse = z.infer<typeof UniversalCatalogResponseSchema>;

// Authoritative 60-module descriptor inventory:
// Distribution strictly: E1: 2, E2: 17, E3: 16, E4: 17, E5: 8 = 60
const RAW_60_MODULE_DEFINITIONS: UniversalModuleDefinition[] = [
  // E1: Universal Foundation & Governance (2 -> M48, M55)
  { functional_module_id: 48, module_code: "M48", name_en: "Roles & Permissions", name_ar: "الأدوار والصلاحيات", execution_wave: "E1", release_target: "V1.0 Universal", canonical_path: "/rbac/catalog", required_read_permission: "role.read", dependencies: [], is_implemented: true },
  { functional_module_id: 55, module_code: "M55", name_en: "Audit & Compliance Log", name_ar: "سجل التدقيق والامتثال", execution_wave: "E1", release_target: "V1.0 Universal", canonical_path: "/audit-events", required_read_permission: "audit_event.read", dependencies: [], is_implemented: true },

  // E2: Financial Core, Parties, Treasury, AR/AP, FX, Approvals & Core Reports (17)
  { functional_module_id: 1, module_code: "M01", name_en: "General Ledger", name_ar: "الأستاذ العام والقيود", execution_wave: "E2", release_target: "V1.0 Universal", canonical_path: "/journal-entries", required_read_permission: "ledger.read", dependencies: [], is_implemented: true },
  { functional_module_id: 2, module_code: "M02", name_en: "Chart of Accounts & Posting Maps", name_ar: "شجرة الحسابات وخرائط الترحيل", execution_wave: "E2", release_target: "V1.0 Universal", canonical_path: "/accounts", required_read_permission: "account.read", dependencies: ["M01"], is_implemented: true },
  { functional_module_id: 3, module_code: "M03", name_en: "Journals & Fiscal Periods", name_ar: "اليوميات والفترات المالية", execution_wave: "E2", release_target: "V1.0 Universal", canonical_path: "/journals", required_read_permission: "fiscal_period.read", dependencies: ["M01"], is_implemented: true },
  { functional_module_id: 4, module_code: "M04", name_en: "Customers", name_ar: "العملاء", execution_wave: "E2", release_target: "V1.0 Universal", canonical_path: "/parties?role=customer", required_read_permission: "party_link.read", dependencies: ["M02"], is_implemented: true },
  { functional_module_id: 5, module_code: "M05", name_en: "Suppliers", name_ar: "الموردون", execution_wave: "E2", release_target: "V1.0 Universal", canonical_path: "/parties?role=supplier", required_read_permission: "party_link.read", dependencies: ["M02"], is_implemented: true },
  { functional_module_id: 6, module_code: "M06", name_en: "Unified Parties", name_ar: "دليل الأطراف الموحّد", execution_wave: "E2", release_target: "V1.0 Universal", canonical_path: "/parties", required_read_permission: "party_identity.read", dependencies: [], is_implemented: true },
  { functional_module_id: 10, module_code: "M10", name_en: "Sales Invoices", name_ar: "فواتير المبيعات", execution_wave: "E2", release_target: "V1.0 Universal", canonical_path: "/sales-invoices", required_read_permission: "sales_invoice.read", dependencies: ["M01", "M02", "M04"], is_implemented: true },
  { functional_module_id: 12, module_code: "M12", name_en: "Sales Returns", name_ar: "مرتجعات المبيعات", execution_wave: "E2", release_target: "V1.0 Universal", canonical_path: "/sales-returns", required_read_permission: "sales_return.read", dependencies: ["M10"], is_implemented: true },
  { functional_module_id: 25, module_code: "M25", name_en: "Cash Management", name_ar: "إدارة النقدية", execution_wave: "E2", release_target: "V1.0 Universal", canonical_path: "/cash-accounts", required_read_permission: "cash_account.read", dependencies: ["M02"], is_implemented: true },
  { functional_module_id: 26, module_code: "M26", name_en: "Treasury Transfers", name_ar: "تحويلات الخزينة", execution_wave: "E2", release_target: "V1.0 Universal", canonical_path: "/treasury-transfers", required_read_permission: "treasury_transfer.read", dependencies: ["M25"], is_implemented: true },
  { functional_module_id: 27, module_code: "M27", name_en: "Bank Accounts", name_ar: "الحسابات البنكية", execution_wave: "E2", release_target: "V1.0 Universal", canonical_path: "/bank-accounts", required_read_permission: "bank_account.read", dependencies: ["M02"], is_implemented: true },
  { functional_module_id: 28, module_code: "M28", name_en: "Cash Receipts & Payments", name_ar: "سندات القبض والصرف", execution_wave: "E2", release_target: "V1.0 Universal", canonical_path: "/cash-receipts", required_read_permission: "cash_receipt.read", dependencies: ["M25", "M27"], is_implemented: true },
  { functional_module_id: 29, module_code: "M29", name_en: "Bank Reconciliation & Control", name_ar: "التسوية البنكية ومطابقة الذمم", execution_wave: "E2", release_target: "V1.0 Universal", canonical_path: "/reconciliation/subledger-to-gl", required_read_permission: "bank_reconciliation.read", dependencies: ["M27"], is_implemented: true },
  { functional_module_id: 30, module_code: "M30", name_en: "AR/AP Allocations & Aging", name_ar: "تخصيص الدفعات وأعمار الذمم", execution_wave: "E2", release_target: "V1.0 Universal", canonical_path: "/allocations", required_read_permission: "allocation.read", dependencies: ["M10", "M16", "M28"], is_implemented: true },
  { functional_module_id: 31, module_code: "M31", name_en: "Multi-Currency FX Revaluation", name_ar: "إعادة تقييم فروقات العملات", execution_wave: "E2", release_target: "V1.0 Universal", canonical_path: "/fx-revaluation", required_read_permission: "exchange_rate.read", dependencies: ["M01"], is_implemented: true },
  { functional_module_id: 45, module_code: "M45", name_en: "Maker-Checker Approvals", name_ar: "الاعتمادات والموافقات", execution_wave: "E2", release_target: "V1.0 Universal", canonical_path: "/approvals", required_read_permission: "approval.read", dependencies: [], is_implemented: true },
  { functional_module_id: 52, module_code: "M52", name_en: "Core Financial Reports", name_ar: "التقارير المالية والمطابقة", execution_wave: "E2", release_target: "V1.0 Universal", canonical_path: "/reports/trial-balance", required_read_permission: "report.financial.read", dependencies: ["M01"], is_implemented: true },

  // E3: Commercial Operations, Orders, POS, Procurement & Inventory (16)
  { functional_module_id: 7, module_code: "M07", name_en: "Quotations & Price Lists", name_ar: "عروض الأسعار وقوائم التسعير", execution_wave: "E3", release_target: "V1.0 Universal", canonical_path: "/quotations", required_read_permission: "sales_invoice.read", dependencies: ["M04"], is_implemented: true },
  { functional_module_id: 8, module_code: "M08", name_en: "Sales Orders", name_ar: "أوامر البيع", execution_wave: "E3", release_target: "V1.0 Universal", canonical_path: "/sales-orders", required_read_permission: "sales_invoice.read", dependencies: ["M04", "M07"], is_implemented: true },
  { functional_module_id: 9, module_code: "M09", name_en: "POS Sessions & Retail Checkout", name_ar: "نقاط البيع وجلسات الصندوق", execution_wave: "E3", release_target: "V1.0 Universal", canonical_path: "/pos/sessions", required_read_permission: "sales_invoice.read", dependencies: ["M10", "M25"], is_implemented: true },
  { functional_module_id: 11, module_code: "M11", name_en: "Sales Delivery", name_ar: "تسليم المبيعات", execution_wave: "E3", release_target: "V1.0 Universal", canonical_path: "/stock-movements", required_read_permission: "stock_movement.read", dependencies: ["M10", "M18"], is_implemented: true },
  { functional_module_id: 13, module_code: "M13", name_en: "Recurring Billing & Installments", name_ar: "الفوترة الدورية والأقساط", execution_wave: "E3", release_target: "V1.0 Universal", canonical_path: "/recurring-templates", required_read_permission: "sales_invoice.read", dependencies: ["M10"], is_implemented: true },
  { functional_module_id: 14, module_code: "M14", name_en: "Purchase Orders", name_ar: "أوامر الشراء", execution_wave: "E3", release_target: "V1.0 Universal", canonical_path: "/purchase-orders", required_read_permission: "supplier_invoice.read", dependencies: ["M05"], is_implemented: true },
  { functional_module_id: 15, module_code: "M15", name_en: "Goods Receiving", name_ar: "استلام المشتريات", execution_wave: "E3", release_target: "V1.0 Universal", canonical_path: "/goods-receipts", required_read_permission: "stock_movement.read", dependencies: ["M14", "M16", "M18"], is_implemented: true },
  { functional_module_id: 16, module_code: "M16", name_en: "Supplier Invoices", name_ar: "فواتير المشتريات", execution_wave: "E3", release_target: "V1.0 Universal", canonical_path: "/supplier-invoices", required_read_permission: "supplier_invoice.read", dependencies: ["M01", "M02", "M05"], is_implemented: true },
  { functional_module_id: 17, module_code: "M17", name_en: "Purchase Returns & Debit Notes", name_ar: "مرتجعات المشتريات وإشعارات المدين", execution_wave: "E3", release_target: "V1.0 Universal", canonical_path: "/debit-notes", required_read_permission: "purchase_return.read", dependencies: ["M16"], is_implemented: true },
  { functional_module_id: 18, module_code: "M18", name_en: "Inventory & Items", name_ar: "المخزون والأصناف", execution_wave: "E3", release_target: "V1.0 Universal", canonical_path: "/items", required_read_permission: "item.read", dependencies: ["M02"], is_implemented: true },
  { functional_module_id: 19, module_code: "M19", name_en: "Warehouses (CON-05)", name_ar: "المستودعات (حراس CON-05)", execution_wave: "E3", release_target: "V1.0 Universal", canonical_path: "/warehouses", required_read_permission: "warehouse.read", dependencies: [], is_implemented: true },
  { functional_module_id: 20, module_code: "M20", name_en: "Stock Transfers", name_ar: "التحويلات المخزنية", execution_wave: "E3", release_target: "V1.0 Universal", canonical_path: "/stock-transfers", required_read_permission: "stock_transfer.read", dependencies: ["M18", "M19"], is_implemented: true },
  { functional_module_id: 21, module_code: "M21", name_en: "Stock Counts & Adjustments", name_ar: "الجرد والتسويات المخزنية", execution_wave: "E3", release_target: "V1.0 Universal", canonical_path: "/stock-counts", required_read_permission: "stock_count.read", dependencies: ["M18", "M19"], is_implemented: true },
  { functional_module_id: 22, module_code: "M22", name_en: "Units of Measure", name_ar: "وحدات القياس", execution_wave: "E3", release_target: "V1.0 Universal", canonical_path: "/units-of-measure", required_read_permission: "uom.read", dependencies: [], is_implemented: true },
  { functional_module_id: 23, module_code: "M23", name_en: "Inventory Valuation (FIFO)", name_ar: "تقييم المخزون FIFO", execution_wave: "E3", release_target: "V1.0 Universal", canonical_path: "/fifo-layers", required_read_permission: "fifo_layer.read", dependencies: ["M18"], is_implemented: true },
  { functional_module_id: 24, module_code: "M24", name_en: "Barcodes & Multi-Tier Pricing", name_ar: "الباركود وشرائح التسعير", execution_wave: "E3", release_target: "V1.0 Universal", canonical_path: "/items/barcodes", required_read_permission: "item.read", dependencies: ["M18"], is_implemented: true },

  // E4: Assets, Expenses, Dimensions, HR, Rentals (#44), Projects, Manufacturing & Workflows (17)
  { functional_module_id: 32, module_code: "M32", name_en: "Fixed Assets", name_ar: "الأصول الثابتة", execution_wave: "E4", release_target: "V1.0 Universal", canonical_path: "/fixed-assets", required_read_permission: "fixed_asset.read", dependencies: ["M02"], is_implemented: true },
  { functional_module_id: 33, module_code: "M33", name_en: "Depreciation Runs", name_ar: "الإهلاك الدوري", execution_wave: "E4", release_target: "V1.0 Universal", canonical_path: "/depreciation-runs", required_read_permission: "depreciation.read", dependencies: ["M32"], is_implemented: true },
  { functional_module_id: 34, module_code: "M34", name_en: "Operational Expenses", name_ar: "المصروفات التشغيلية", execution_wave: "E4", release_target: "V1.0 Universal", canonical_path: "/expenses", required_read_permission: "expense_claim.read", dependencies: ["M02"], is_implemented: true },
  { functional_module_id: 35, module_code: "M35", name_en: "Cost Centers & Dimensions", name_ar: "مراكز التكلفة والأبعاد التحليلية", execution_wave: "E4", release_target: "V1.0 Universal", canonical_path: "/cost-centers", required_read_permission: "account.read", dependencies: ["M01"], is_implemented: true },
  { functional_module_id: 36, module_code: "M36", name_en: "Budgets & Variance Control", name_ar: "الموازنات التقديرية والانحرافات", execution_wave: "E4", release_target: "V1.0 Universal", canonical_path: "/budgets", required_read_permission: "report.financial.read", dependencies: ["M35"], is_implemented: true },
  { functional_module_id: 37, module_code: "M37", name_en: "Employees & HR Directory", name_ar: "الموظفون وشؤون العاملين", execution_wave: "E4", release_target: "V1.0 Universal", canonical_path: "/employees", required_read_permission: "entity.members.read", dependencies: [], is_implemented: true },
  { functional_module_id: 38, module_code: "M38", name_en: "Payroll Runs & Disbursement", name_ar: "مسيرات الرواتب والأجور", execution_wave: "E4", release_target: "V1.0 Universal", canonical_path: "/payroll-runs", required_read_permission: "payroll_run.read", dependencies: ["M37", "M25"], is_implemented: true },
  { functional_module_id: 39, module_code: "M39", name_en: "Asset & Property Rental Leases", name_ar: "إدارة الإيجارات وعقود الأصول", execution_wave: "E4", release_target: "V1.0 Universal", canonical_path: "/rentals/contracts", required_read_permission: "fixed_asset.read", dependencies: ["M32"], is_implemented: true },
  { functional_module_id: 40, module_code: "M40", name_en: "Projects & Time Tracking", name_ar: "المشاريع وسجل ساعات العمل", execution_wave: "E4", release_target: "V1.0 Universal", canonical_path: "/projects", required_read_permission: "project.read", dependencies: ["M35", "M37"], is_implemented: true },
  { functional_module_id: 41, module_code: "M41", name_en: "Work Orders & Maintenance", name_ar: "أوامر العمل والصيانة", execution_wave: "E4", release_target: "V1.0 Universal", canonical_path: "/work-orders", required_read_permission: "work_order.read", dependencies: ["M32", "M37"], is_implemented: true },
  { functional_module_id: 42, module_code: "M42", name_en: "Bill of Materials (BOM)", name_ar: "قوائم مكونات التصنيع (BOM)", execution_wave: "E4", release_target: "V1.0 Universal", canonical_path: "/boms", required_read_permission: "bom.read", dependencies: ["M18"], is_implemented: false },
  { functional_module_id: 43, module_code: "M43", name_en: "Production & Manufacturing Orders", name_ar: "أوامر الإنتاج والتصنيع", execution_wave: "E4", release_target: "V1.0 Universal", canonical_path: "/production-orders", required_read_permission: "production_order.read", dependencies: ["M42", "M18"], is_implemented: false },
  { functional_module_id: 44, module_code: "M44", name_en: "Resource Bookings & Rentals", name_ar: "حجوزات الموارد والتأجير", execution_wave: "E4", release_target: "V1.0 Universal", canonical_path: "/bookings", required_read_permission: "booking.read", dependencies: [], is_implemented: false },
  { functional_module_id: 46, module_code: "M46", name_en: "CRM Leads & Opportunities", name_ar: "علاقات العملاء والفرص البيعية", execution_wave: "E4", release_target: "V1.0 Universal", canonical_path: "/crm/leads", required_read_permission: "crm_lead.read", dependencies: ["M04"], is_implemented: false },
  { functional_module_id: 47, module_code: "M47", name_en: "Multi-Branch & Site Operations", name_ar: "إدارة الفروع والمواقع", execution_wave: "E4", release_target: "V1.0 Universal", canonical_path: "/sites", required_read_permission: "site.read", dependencies: [], is_implemented: false },
  { functional_module_id: 49, module_code: "M49", name_en: "Document Attachments & Private Media", name_ar: "المرفقات ومخزن الوسائط الخاص", execution_wave: "E4", release_target: "V1.0 Universal", canonical_path: "/attachments", required_read_permission: "attachment.read", dependencies: [], is_implemented: false },
  { functional_module_id: 50, module_code: "M50", name_en: "Multi-Step Approval Workflows", name_ar: "سلاسل الاعتماد متعددة المراحل", execution_wave: "E4", release_target: "V1.0 Universal", canonical_path: "/approval-workflows", required_read_permission: "approval_workflow.read", dependencies: ["M45"], is_implemented: false },

  // E5: Notifications, Analytics, Compliance, Backup, Offline Sync (#57), Exports & Printing (#59 A4 / #60 Thermal 80mm) (8)
  { functional_module_id: 51, module_code: "M51", name_en: "Notifications & Escalations", name_ar: "التنبيهات والتصعيد الإداري", execution_wave: "E5", release_target: "V1.0 Universal", canonical_path: "/notifications", required_read_permission: "entity.read", dependencies: [], is_implemented: true },
  { functional_module_id: 53, module_code: "M53", name_en: "Custom Financial Report Builder", name_ar: "منشئ التقارير المالية المخصصة", execution_wave: "E5", release_target: "V1.0 Universal", canonical_path: "/custom-reports", required_read_permission: "custom_report.read", dependencies: ["M52"], is_implemented: false },
  { functional_module_id: 54, module_code: "M54", name_en: "Regional E-Invoicing & Compliance", name_ar: "إضافات الفوترة الإلكترونية والامتثال", execution_wave: "E5", release_target: "V1.0 Universal", canonical_path: "/tax-plugins", required_read_permission: "e_invoice.read", dependencies: ["M10"], is_implemented: false },
  { functional_module_id: 56, module_code: "M56", name_en: "Encrypted Backup & Restore", name_ar: "النسخ الاحتياطي والاستعادة", execution_wave: "E5", release_target: "V1.0 Universal", canonical_path: "/backup-jobs", required_read_permission: "export.backup.export", dependencies: [], is_implemented: true },
  { functional_module_id: 57, module_code: "M57", name_en: "Offline Sync & Device Trust", name_ar: "المزامنة والأجهزة الموثوقة", execution_wave: "E5", release_target: "V1.0 Universal", canonical_path: "/idempotency", required_read_permission: "entity.read", dependencies: [], is_implemented: true },
  { functional_module_id: 58, module_code: "M58", name_en: "Safe CSV/PDF Export", name_ar: "التصدير الآمن CSV/PDF", execution_wave: "E5", release_target: "V1.0 Universal", canonical_path: "/exports", required_read_permission: "export.csv", dependencies: [], is_implemented: true },
  // Historical note: فروقات_الوحدات!B63 = A4 Printing, C63 = Post-V1.0 / V1.x (superseded by V1.0 Universal)
  { functional_module_id: 59, module_code: "M59", name_en: "A4 Printing & Stationery Layouts", name_ar: "الطباعة المكتبية A4 وتنسيقات المستندات", execution_wave: "E5", release_target: "V1.0 Universal", canonical_path: "/printing/a4", required_read_permission: "print_layout.read", dependencies: ["M58"], is_implemented: false },
  { functional_module_id: 60, module_code: "M60", name_en: "Thermal Printing 80mm & Hardware", name_ar: "الطباعة الحرارية 80mm والتجهيزات", execution_wave: "E5", release_target: "V1.0 Universal", canonical_path: "/hardware/printers", required_read_permission: "printer_profile.read", dependencies: ["M09"], is_implemented: false },
];
RAW_60_MODULE_DEFINITIONS.sort((a, b) => a.functional_module_id - b.functional_module_id);

export const UNIVERSAL_60_MODULE_DEFINITIONS: readonly UniversalModuleDefinition[] = Object.freeze(RAW_60_MODULE_DEFINITIONS);

export const MODULE_WAVE_DISTRIBUTION = Object.freeze({
  E1: 2,
  E2: 17,
  E3: 16,
  E4: 17,
  E5: 8,
} as const);

export function getCrosswalkByFunctionalId(id: number): UniversalModuleDefinition | undefined {
  return UNIVERSAL_60_MODULE_DEFINITIONS.find((m) => m.functional_module_id === id);
}

export function getCrosswalkByLegacyCode(code: string): UniversalModuleDefinition | undefined {
  return UNIVERSAL_60_MODULE_DEFINITIONS.find((m) => m.module_code === code);
}

if (UNIVERSAL_60_MODULE_DEFINITIONS.length !== 60) {
  throw new Error(`UNIVERSAL_CATALOG_INVARIANT_VIOLATION: expected 60 modules, got ${UNIVERSAL_60_MODULE_DEFINITIONS.length}`);
}

// =============================================================================
// Axis B: Global Configuration Studio
// =============================================================================

export const ConfigScopeTypeSchema = z.enum(["PLATFORM", "WORKSPACE", "ACCOUNTING_ENTITY", "SITE"]);
export type ConfigScopeType = z.infer<typeof ConfigScopeTypeSchema>;

export const ConfigValueTypeSchema = z.enum(["string", "integer", "bigint", "boolean", "json", "currency_code"]);
export type ConfigValueType = z.infer<typeof ConfigValueTypeSchema>;

export const PutConfigurationEntryPayloadSchema = z.strictObject({
  scope_type: ConfigScopeTypeSchema,
  site_id: z.string().uuid().optional(),
  config_namespace: z.string().regex(/^[a-z0-9_]{2,64}$/),
  config_key: z.string().regex(/^[a-z0-9_\.]{2,128}$/),
  config_value: z.any(),
  value_type: ConfigValueTypeSchema,
  is_secret: z.boolean().default(false),
  effective_from_utc: z.string().datetime().optional(),
});
export type PutConfigurationEntryPayload = z.infer<typeof PutConfigurationEntryPayloadSchema>;

export const ConfigurationEntryResponseSchema = z.strictObject({
  id: z.string().uuid(),
  scope_type: ConfigScopeTypeSchema,
  workspace_id: z.string().uuid().nullable(),
  accounting_entity_id: z.string().uuid().nullable(),
  site_id: z.string().uuid().nullable(),
  config_namespace: z.string(),
  config_key: z.string(),
  config_value: z.any(),
  value_type: ConfigValueTypeSchema,
  is_secret: z.boolean(),
  effective_from_utc: z.string(),
  updated_by_principal_id: z.string().uuid().nullable(),
  created_at_utc: z.string(),
  updated_at_utc: z.string(),
});
export type ConfigurationEntryResponse = z.infer<typeof ConfigurationEntryResponseSchema>;

export const EffectiveConfigurationResponseSchema = z.strictObject({
  accounting_entity_id: z.string().uuid(),
  config_namespace: z.string(),
  config_key: z.string(),
  effective_value: z.any(),
  value_type: ConfigValueTypeSchema,
  resolved_scope: ConfigScopeTypeSchema,
  effective_from_utc: z.string(),
});
export type EffectiveConfigurationResponse = z.infer<typeof EffectiveConfigurationResponseSchema>;

// =============================================================================
// Axis D: Atomic Quota Usage & Reservations (Non-destructive extension)
// =============================================================================

export const QuotaResourceTypeSchema = z.enum([
  "JOURNAL_ENTRY",
  "STORAGE_BYTES",
  "USER_SEAT",
  "SITE_SEAT",
  "API_CALL",
]);
export type QuotaResourceType = z.infer<typeof QuotaResourceTypeSchema>;

export const ReserveQuotaPayloadSchema = z.strictObject({
  resource_type: QuotaResourceTypeSchema,
  reserved_amount: z.string().regex(/^[1-9]\d*$/), // BigInt string > 0
  idempotency_key: z.string().min(8).max(128),
  ttl_seconds: z.number().int().min(10).max(86400).default(300),
});
export type ReserveQuotaPayload = z.infer<typeof ReserveQuotaPayloadSchema>;

export const ConsumeQuotaPayloadSchema = z.strictObject({
  resource_type: QuotaResourceTypeSchema,
  delta_amount: z.string().regex(/^[1-9]\d*$/), // BigInt string > 0
  idempotency_key: z.string().min(8).max(128),
  reservation_id: z.string().uuid().optional(),
  reference_document_type: z.string().max(64).optional(),
  reference_document_id: z.string().uuid().optional(),
});
export type ConsumeQuotaPayload = z.infer<typeof ConsumeQuotaPayloadSchema>;

export const QuotaReservationResponseSchema = z.strictObject({
  id: z.string().uuid(),
  accounting_entity_id: z.string().uuid(),
  resource_type: QuotaResourceTypeSchema,
  reserved_amount: z.string(),
  status: z.enum(["ACTIVE", "CONSUMED", "RELEASED", "EXPIRED"]),
  idempotency_key: z.string(),
  expires_at_utc: z.string(),
  created_at_utc: z.string(),
});
export type QuotaReservationResponse = z.infer<typeof QuotaReservationResponseSchema>;

export const QuotaUsageStatusResponseSchema = z.strictObject({
  accounting_entity_id: z.string().uuid(),
  plan_code: z.string(),
  resources: z.record(
    QuotaResourceTypeSchema,
    z.strictObject({
      limit: z.string(),
      used: z.string(),
      reserved: z.string(),
      available: z.string(),
    })
  ),
  billing_cycle_start: z.string(),
  billing_cycle_end: z.string(),
});
export type QuotaUsageStatusResponse = z.infer<typeof QuotaUsageStatusResponseSchema>;

// =============================================================================
// Axis E: Custom Fields Engine
// =============================================================================

export const CustomFieldTargetEntitySchema = z.enum([
  "CUSTOMER",
  "SUPPLIER",
  "ITEM",
  "SALES_INVOICE",
  "SUPPLIER_INVOICE",
  "STOCK_MOVEMENT",
]);
export type CustomFieldTargetEntity = z.infer<typeof CustomFieldTargetEntitySchema>;

export const CustomFieldDataTypeSchema = z.enum([
  "text",
  "integer",
  "bigint",
  "boolean",
  "date",
  "timestamp",
  "enum",
]);
export type CustomFieldDataType = z.infer<typeof CustomFieldDataTypeSchema>;

export const PiiClassificationSchema = z.enum(["NONE", "INTERNAL", "CONFIDENTIAL", "RESTRICTED_PII"]);
export type PiiClassification = z.infer<typeof PiiClassificationSchema>;

export const CreateCustomFieldDefPayloadSchema = z.strictObject({
  target_entity_type: CustomFieldTargetEntitySchema,
  field_key: z.string().regex(/^[a-z0-9_]{2,64}$/),
  field_label_en: z.string().min(2).max(100),
  field_label_ar: z.string().min(2).max(100),
  data_type: CustomFieldDataTypeSchema,
  enum_options: z.array(z.string().min(1)).default([]),
  is_required: z.boolean().default(false),
  pii_classification: PiiClassificationSchema.default("NONE"),
});
export type CreateCustomFieldDefPayload = z.infer<typeof CreateCustomFieldDefPayloadSchema>;

export const CustomFieldDefResponseSchema = z.strictObject({
  id: z.string().uuid(),
  accounting_entity_id: z.string().uuid(),
  target_entity_type: CustomFieldTargetEntitySchema,
  field_key: z.string(),
  field_label_en: z.string(),
  field_label_ar: z.string(),
  data_type: CustomFieldDataTypeSchema,
  enum_options: z.array(z.string()),
  is_required: z.boolean(),
  pii_classification: PiiClassificationSchema,
  version: z.number().int(),
  is_active: z.boolean(),
  created_at_utc: z.string(),
  updated_at_utc: z.string(),
});
export type CustomFieldDefResponse = z.infer<typeof CustomFieldDefResponseSchema>;

export const SetCustomFieldValuePayloadSchema = z.strictObject({
  field_key: z.string(),
  target_entity_id: z.string().uuid(),
  value: z.union([
    z.string(),
    z.number().int(),
    z.boolean(),
    z.null(),
  ]),
});
export type SetCustomFieldValuePayload = z.infer<typeof SetCustomFieldValuePayloadSchema>;

// =============================================================================
// Axis F: Safe Declarative Rule Engine (AST Allowlist)
// =============================================================================

export const RuleOperatorSchema = z.enum([
  "EQ",
  "NEQ",
  "GT",
  "GTE",
  "LT",
  "LTE",
  "IN",
  "NOT_IN",
  "AND",
  "OR",
  "NOT",
]);
export type RuleOperator = z.infer<typeof RuleOperatorSchema>;

export interface AstNode {
  readonly op: RuleOperator;
  readonly field?: string | undefined;
  readonly value?: string | number | boolean | readonly (string | number)[] | undefined;
  readonly children?: readonly AstNode[] | undefined;
}

export const AstNodeSchema: z.ZodType<AstNode> = z.lazy(() =>
  z.strictObject({
    op: RuleOperatorSchema,
    field: z.string().optional(),
    value: z.union([
      z.string(),
      z.number(),
      z.boolean(),
      z.array(z.union([z.string(), z.number()])),
    ]).optional(),
    children: z.array(AstNodeSchema).max(20).optional(),
  })
);

export const RuleTargetEventSchema = z.enum([
  "ON_INVOICE_SUBMIT",
  "ON_PAYMENT_SUBMIT",
  "ON_STOCK_MOVEMENT",
  "ON_APPROVAL_REQUEST",
]);
export type RuleTargetEvent = z.infer<typeof RuleTargetEventSchema>;

export const RuleActionTypeSchema = z.enum(["VALIDATE", "ROUTE_APPROVAL", "SET_FIELD_VISIBILITY", "ALERT"]);
export type RuleActionType = z.infer<typeof RuleActionTypeSchema>;

export const CreateDeclarativeRulePayloadSchema = z.strictObject({
  rule_code: z.string().regex(/^[A-Z0-9_]{3,64}$/),
  rule_name_en: z.string().min(2).max(100),
  rule_name_ar: z.string().min(2).max(100),
  target_event: RuleTargetEventSchema,
  ast_expression: AstNodeSchema,
  action_type: RuleActionTypeSchema,
  action_payload: z.record(z.string(), z.any()).default({}),
  is_enabled: z.boolean().default(true),
});
export type CreateDeclarativeRulePayload = z.infer<typeof CreateDeclarativeRulePayloadSchema>;

export const DeclarativeRuleResponseSchema = z.strictObject({
  id: z.string().uuid(),
  accounting_entity_id: z.string().uuid(),
  rule_code: z.string(),
  rule_name_en: z.string(),
  rule_name_ar: z.string(),
  target_event: RuleTargetEventSchema,
  ast_expression: AstNodeSchema,
  action_type: RuleActionTypeSchema,
  action_payload: z.record(z.string(), z.any()),
  is_enabled: z.boolean(),
  version: z.number().int(),
  created_at_utc: z.string(),
  updated_at_utc: z.string(),
});
export type DeclarativeRuleResponse = z.infer<typeof DeclarativeRuleResponseSchema>;

export const EvaluateRulePayloadSchema = z.strictObject({
  target_event: RuleTargetEventSchema,
  context_data: z.record(z.string(), z.any()),
});
export type EvaluateRulePayload = z.infer<typeof EvaluateRulePayloadSchema>;

export const EvaluateRuleResultSchema = z.strictObject({
  rule_code: z.string(),
  matched: z.boolean(),
  action_type: RuleActionTypeSchema,
  action_payload: z.record(z.string(), z.any()),
});
export type EvaluateRuleResult = z.infer<typeof EvaluateRuleResultSchema>;

// =============================================================================
// Axis G: Optional Compliance Packs Registry
// =============================================================================

export const CompliancePackResponseSchema = z.strictObject({
  id: z.string().uuid(),
  pack_code: z.string(),
  name_en: z.string(),
  name_ar: z.string(),
  country_code: z.string().regex(/^[A-Z]{2}$/),
  version: z.string(),
  config_schema: z.record(z.string(), z.any()),
  default_enabled: z.boolean(),
  documentation_url: z.string().nullable(),
  created_at_utc: z.string(),
});
export type CompliancePackResponse = z.infer<typeof CompliancePackResponseSchema>;

export const SubscribeCompliancePackPayloadSchema = z.strictObject({
  pack_code: z.string(),
  status: z.enum(["ACTIVE", "INACTIVE", "SUSPENDED"]),
  configuration_data: z.record(z.string(), z.any()).default({}),
});
export type SubscribeCompliancePackPayload = z.infer<typeof SubscribeCompliancePackPayloadSchema>;

export const EntityComplianceSubscriptionResponseSchema = z.strictObject({
  id: z.string().uuid(),
  accounting_entity_id: z.string().uuid(),
  pack_code: z.string(),
  status: z.enum(["ACTIVE", "INACTIVE", "SUSPENDED"]),
  configuration_data: z.record(z.string(), z.any()),
  activated_at_utc: z.string().nullable(),
  created_at_utc: z.string(),
  updated_at_utc: z.string(),
});
export type EntityComplianceSubscriptionResponse = z.infer<typeof EntityComplianceSubscriptionResponseSchema>;

// =============================================================================
// Axis H: Device Trust Foundation
// =============================================================================

export const DevicePlatformSchema = z.enum(["android", "web", "desktop"]);
export type DevicePlatform = z.infer<typeof DevicePlatformSchema>;

export const DeviceStatusSchema = z.enum(["ACTIVE", "SUSPENDED", "REVOKED"]);
export type DeviceStatus = z.infer<typeof DeviceStatusSchema>;

export const UpdateModuleEntitlementPayloadSchema = z.strictObject({
  status: z.enum(["ENABLED", "DISABLED", "SUSPENDED"]),
  notes: z.string().max(300).optional(),
});
export type UpdateModuleEntitlementPayload = z.infer<typeof UpdateModuleEntitlementPayloadSchema>;

export const EnrollDevicePayloadSchema = z.strictObject({
  accounting_entity_id: z.string().uuid().optional(),
  device_name: z.string().min(2).max(120),
  platform: DevicePlatformSchema,
  public_key_spki_base64: z.string().min(64),
});
export type EnrollDevicePayload = z.infer<typeof EnrollDevicePayloadSchema>;

export const CreateDeviceChallengePayloadSchema = z.strictObject({
  device_id: z.string().uuid(),
  client_timestamp: z.string().datetime(),
});
export type CreateDeviceChallengePayload = z.infer<typeof CreateDeviceChallengePayloadSchema>;

export const DeviceChallengeResponseSchema = z.strictObject({
  challenge_nonce: z.string().min(32),
  device_id: z.string().uuid(),
  server_timestamp: z.string(),
  expires_at_utc: z.string(),
});
export type DeviceChallengeResponse = z.infer<typeof DeviceChallengeResponseSchema>;

export const VerifyDeviceSignaturePayloadSchema = z.strictObject({
  device_id: z.string().uuid(),
  challenge_nonce: z.string().min(32),
  signature_base64: z.string().min(32),
  payload_canonical_hash: z.string().regex(/^[a-f0-9]{64}$/),
});
export type VerifyDeviceSignaturePayload = z.infer<typeof VerifyDeviceSignaturePayloadSchema>;

export const RegisteredDeviceResponseSchema = z.strictObject({
  id: z.string().uuid(),
  accounting_entity_id: z.string().uuid(),
  user_uid: z.string(),
  device_name: z.string(),
  platform: DevicePlatformSchema,
  public_key_fingerprint: z.string(),
  status: DeviceStatusSchema,
  last_seen_at_utc: z.string().nullable(),
  enrolled_at_utc: z.string(),
  revoked_at_utc: z.string().nullable(),
});
export type RegisteredDeviceResponse = z.infer<typeof RegisteredDeviceResponseSchema>;

export const UpdateDeviceStatusPayloadSchema = z.strictObject({
  status: z.enum(["SUSPENDED", "REVOKED", "ACTIVE"]),
  revocation_reason: z.string().max(255).optional(),
});
export type UpdateDeviceStatusPayload = z.infer<typeof UpdateDeviceStatusPayloadSchema>;
