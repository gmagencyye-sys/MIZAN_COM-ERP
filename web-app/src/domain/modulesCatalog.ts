/**
 * MIZAN ERP — Authoritative V1.0 33-Module Catalog (Parity with backend-core/src/contracts/v1-module-schemas.ts)
 * Also defines the Commercial Business Navigation Groups (7 groups) and Quick-Jump command catalog.
 */

export type ModulePriority = "P0" | "P1" | "P2A" | "P2B" | "P2C";

export type WorkspaceSectionId =
  | "overview"
  | "ledger"
  | "commercial"
  | "reconciliation"
  | "inventory"
  | "treasury"
  | "expenses"
  | "assets"
  | "fx"
  | "period_close"
  | "reports"
  | "governance"
  | "operations"
  | "onboarding"
  | "batches"
  | "notifications"
  | "settings";

export interface WebV1ModuleDescriptor {
  readonly code: string;
  readonly priority: ModulePriority;
  readonly nameEn: string;
  readonly nameAr: string;
  readonly canonicalPath: string;
  readonly requiredReadPermission: string;
  readonly section: WorkspaceSectionId;
}

export const WEB_V1_0_THIRTY_THREE_MODULES: readonly WebV1ModuleDescriptor[] = Object.freeze([
  // P0 (4)
  { code: "M01", priority: "P0", nameEn: "General Ledger", nameAr: "الأستاذ العام والقيود", canonicalPath: "/journal-entries", requiredReadPermission: "ledger.read", section: "ledger" },
  { code: "M02", priority: "P0", nameEn: "Chart of Accounts & Posting Maps", nameAr: "شجرة الحسابات وخرائط الترحيل", canonicalPath: "/accounts", requiredReadPermission: "account.read", section: "ledger" },
  { code: "M03", priority: "P0", nameEn: "Journals & Fiscal Periods", nameAr: "اليوميات والفترات المالية", canonicalPath: "/fiscal-periods", requiredReadPermission: "fiscal_period.read", section: "ledger" },
  { code: "M55", priority: "P0", nameEn: "Audit & Compliance Log", nameAr: "سجل التدقيق والامتثال", canonicalPath: "/audit-events", requiredReadPermission: "audit_event.read", section: "governance" },
  // P1 (6)
  { code: "M45", priority: "P1", nameEn: "Maker-Checker Approvals", nameAr: "الاعتمادات والموافقات", canonicalPath: "/approvals", requiredReadPermission: "approval.read", section: "operations" },
  { code: "M48", priority: "P1", nameEn: "Roles & Permissions", nameAr: "الأدوار والصلاحيات", canonicalPath: "/rbac/catalog", requiredReadPermission: "role.read", section: "governance" },
  { code: "M52", priority: "P1", nameEn: "Core Financial Reports & Reconciliation", nameAr: "التقارير المالية والمطابقة", canonicalPath: "/reports/trial-balance", requiredReadPermission: "report.financial.read", section: "reconciliation" },
  { code: "M56", priority: "P1", nameEn: "Encrypted Backup & Restore", nameAr: "النسخ الاحتياطي والاستعادة", canonicalPath: "/backup-jobs", requiredReadPermission: "export.backup.export", section: "operations" },
  { code: "M57", priority: "P1", nameEn: "Idempotency & Sync Contracts", nameAr: "عقود منع التكرار والمزامنة", canonicalPath: "/idempotency", requiredReadPermission: "entity.read", section: "operations" },
  { code: "M58", priority: "P1", nameEn: "Safe CSV/PDF Export", nameAr: "التصدير الآمن CSV/PDF", canonicalPath: "/exports", requiredReadPermission: "export.csv", section: "ledger" },
  // P2A (9)
  { code: "M04", priority: "P2A", nameEn: "Customers", nameAr: "العملاء", canonicalPath: "/parties?role=customer", requiredReadPermission: "party_link.read", section: "commercial" },
  { code: "M05", priority: "P2A", nameEn: "Suppliers", nameAr: "الموردون", canonicalPath: "/parties?role=supplier", requiredReadPermission: "party_link.read", section: "commercial" },
  { code: "M06", priority: "P2A", nameEn: "Unified Parties", nameAr: "دليل الأطراف الموحّد", canonicalPath: "/parties", requiredReadPermission: "party_identity.read", section: "commercial" },
  { code: "M18", priority: "P2A", nameEn: "Inventory & Items", nameAr: "المخزون والأصناف", canonicalPath: "/items", requiredReadPermission: "item.read", section: "inventory" },
  { code: "M19", priority: "P2A", nameEn: "Warehouses (CON-05)", nameAr: "المستودعات (حراس CON-05)", canonicalPath: "/warehouses", requiredReadPermission: "warehouse.read", section: "inventory" },
  { code: "M20", priority: "P2A", nameEn: "Stock Transfers", nameAr: "التحويلات المخزنية", canonicalPath: "/transfers", requiredReadPermission: "stock_transfer.read", section: "inventory" },
  { code: "M21", priority: "P2A", nameEn: "Stock Counts & Adjustments", nameAr: "الجرد والتسويات المخزنية", canonicalPath: "/counts", requiredReadPermission: "stock_count.read", section: "inventory" },
  { code: "M22", priority: "P2A", nameEn: "Units of Measure", nameAr: "وحدات القياس", canonicalPath: "/uoms", requiredReadPermission: "uom.read", section: "inventory" },
  { code: "M23", priority: "P2A", nameEn: "Inventory Valuation (FIFO)", nameAr: "تقييم المخزون FIFO", canonicalPath: "/valuation", requiredReadPermission: "fifo_layer.read", section: "inventory" },
  // P2B (11)
  { code: "M10", priority: "P2B", nameEn: "Sales Invoices", nameAr: "فواتير المبيعات", canonicalPath: "/sales-invoices", requiredReadPermission: "sales_invoice.read", section: "commercial" },
  { code: "M11", priority: "P2B", nameEn: "Sales Delivery", nameAr: "تسليم المبيعات", canonicalPath: "/stock-movements", requiredReadPermission: "stock_movement.read", section: "inventory" },
  { code: "M12", priority: "P2B", nameEn: "Sales Returns", nameAr: "مرتجعات المبيعات", canonicalPath: "/sales-returns", requiredReadPermission: "sales_return.read", section: "commercial" },
  { code: "M15", priority: "P2B", nameEn: "Goods Receiving", nameAr: "استلام المشتريات", canonicalPath: "/goods-receipts", requiredReadPermission: "stock_movement.read", section: "inventory" },
  { code: "M16", priority: "P2B", nameEn: "Supplier Invoices", nameAr: "فواتير المشتريات", canonicalPath: "/supplier-invoices", requiredReadPermission: "supplier_invoice.read", section: "commercial" },
  { code: "M17", priority: "P2B", nameEn: "Purchase Returns & Debit Notes", nameAr: "مرتجعات المشتريات وإشعارات المدين", canonicalPath: "/purchase-returns", requiredReadPermission: "purchase_return.read", section: "commercial" },
  { code: "M25", priority: "P2B", nameEn: "Cash Management", nameAr: "إدارة النقدية", canonicalPath: "/cash-accounts", requiredReadPermission: "cash_account.read", section: "operations" },
  { code: "M26", priority: "P2B", nameEn: "Treasury Transfers", nameAr: "تحويلات الخزينة", canonicalPath: "/treasury-transfers", requiredReadPermission: "treasury_transfer.read", section: "operations" },
  { code: "M27", priority: "P2B", nameEn: "Bank Accounts", nameAr: "الحسابات البنكية", canonicalPath: "/bank-accounts", requiredReadPermission: "bank_account.read", section: "operations" },
  { code: "M28", priority: "P2B", nameEn: "Cash Receipts & Payments", nameAr: "سندات القبض والصرف", canonicalPath: "/cash-receipts", requiredReadPermission: "cash_receipt.read", section: "operations" },
  { code: "M29", priority: "P2B", nameEn: "Bank Reconciliation & AR/AP Control", nameAr: "التسوية البنكية ومطابقة الذمم", canonicalPath: "/reconciliation/subledger-to-gl", requiredReadPermission: "bank_reconciliation.read", section: "reconciliation" },
  // P2C (3)
  { code: "M32", priority: "P2C", nameEn: "Fixed Assets", nameAr: "الأصول الثابتة", canonicalPath: "/fixed-assets", requiredReadPermission: "fixed_asset.read", section: "operations" },
  { code: "M33", priority: "P2C", nameEn: "Depreciation Runs", nameAr: "الإهلاك الدوري", canonicalPath: "/depreciation-runs", requiredReadPermission: "depreciation.read", section: "operations" },
  { code: "M34", priority: "P2C", nameEn: "Operational Expenses", nameAr: "المصروفات التشغيلية", canonicalPath: "/expenses", requiredReadPermission: "expense_claim.read", section: "operations" },
]);

export type ExecutionWave = "E1" | "E2" | "E3" | "E4" | "E5";

export interface WebUniversalModuleDescriptor {
  readonly functional_module_id: number;
  readonly code: string;
  readonly executionWave: ExecutionWave;
  readonly releaseTarget: "V1.0 Universal";
  readonly nameEn: string;
  readonly nameAr: string;
  readonly canonicalPath: string;
  readonly requiredReadPermission: string;
  readonly isImplemented: boolean;
  readonly section: WorkspaceSectionId;
}

/**
 * Authoritative V1.0 Universal 60-Module Catalog (E1:2, E2:17, E3:16, E4:17, E5:8 = 60).
 * Parity with backend-core/src/contracts/universal-registry-schemas.ts.
 */
export const WEB_UNIVERSAL_60_MODULES: readonly WebUniversalModuleDescriptor[] = Object.freeze([
  // E1 (2)
  { functional_module_id: 48, code: "M48", executionWave: "E1", releaseTarget: "V1.0 Universal", nameEn: "Roles & Permissions", nameAr: "الأدوار والصلاحيات", canonicalPath: "/rbac/catalog", requiredReadPermission: "role.read", isImplemented: true, section: "governance" },
  { functional_module_id: 55, code: "M55", executionWave: "E1", releaseTarget: "V1.0 Universal", nameEn: "Audit & Compliance Log", nameAr: "سجل التدقيق والامتثال", canonicalPath: "/audit-events", requiredReadPermission: "audit_event.read", isImplemented: true, section: "governance" },
  // E2 (17)
  { functional_module_id: 1, code: "M01", executionWave: "E2", releaseTarget: "V1.0 Universal", nameEn: "General Ledger", nameAr: "الأستاذ العام والقيود", canonicalPath: "/journal-entries", requiredReadPermission: "ledger.read", isImplemented: true, section: "ledger" },
  { functional_module_id: 2, code: "M02", executionWave: "E2", releaseTarget: "V1.0 Universal", nameEn: "Chart of Accounts & Posting Maps", nameAr: "شجرة الحسابات وخرائط الترحيل", canonicalPath: "/accounts", requiredReadPermission: "account.read", isImplemented: true, section: "ledger" },
  { functional_module_id: 3, code: "M03", executionWave: "E2", releaseTarget: "V1.0 Universal", nameEn: "Journals & Fiscal Periods", nameAr: "اليوميات والفترات المالية", canonicalPath: "/journals", requiredReadPermission: "fiscal_period.read", isImplemented: true, section: "ledger" },
  { functional_module_id: 4, code: "M04", executionWave: "E2", releaseTarget: "V1.0 Universal", nameEn: "Customers", nameAr: "العملاء", canonicalPath: "/parties?role=customer", requiredReadPermission: "party_link.read", isImplemented: true, section: "commercial" },
  { functional_module_id: 5, code: "M05", executionWave: "E2", releaseTarget: "V1.0 Universal", nameEn: "Suppliers", nameAr: "الموردون", canonicalPath: "/parties?role=supplier", requiredReadPermission: "party_link.read", isImplemented: true, section: "commercial" },
  { functional_module_id: 6, code: "M06", executionWave: "E2", releaseTarget: "V1.0 Universal", nameEn: "Unified Parties", nameAr: "دليل الأطراف الموحّد", canonicalPath: "/parties", requiredReadPermission: "party_identity.read", isImplemented: true, section: "commercial" },
  { functional_module_id: 10, code: "M10", executionWave: "E2", releaseTarget: "V1.0 Universal", nameEn: "Sales Invoices", nameAr: "فواتير المبيعات", canonicalPath: "/sales-invoices", requiredReadPermission: "sales_invoice.read", isImplemented: true, section: "commercial" },
  { functional_module_id: 12, code: "M12", executionWave: "E2", releaseTarget: "V1.0 Universal", nameEn: "Sales Returns", nameAr: "مرتجعات المبيعات", canonicalPath: "/sales-returns", requiredReadPermission: "sales_return.read", isImplemented: true, section: "commercial" },
  { functional_module_id: 25, code: "M25", executionWave: "E2", releaseTarget: "V1.0 Universal", nameEn: "Cash Management", nameAr: "إدارة النقدية", canonicalPath: "/cash-accounts", requiredReadPermission: "cash_account.read", isImplemented: true, section: "treasury" },
  { functional_module_id: 26, code: "M26", executionWave: "E2", releaseTarget: "V1.0 Universal", nameEn: "Treasury Transfers", nameAr: "تحويلات الخزينة", canonicalPath: "/treasury-transfers", requiredReadPermission: "treasury_transfer.read", isImplemented: true, section: "treasury" },
  { functional_module_id: 27, code: "M27", executionWave: "E2", releaseTarget: "V1.0 Universal", nameEn: "Bank Accounts", nameAr: "الحسابات البنكية", canonicalPath: "/bank-accounts", requiredReadPermission: "bank_account.read", isImplemented: true, section: "treasury" },
  { functional_module_id: 28, code: "M28", executionWave: "E2", releaseTarget: "V1.0 Universal", nameEn: "Cash Receipts & Payments", nameAr: "سندات القبض والصرف", canonicalPath: "/cash-receipts", requiredReadPermission: "cash_receipt.read", isImplemented: true, section: "treasury" },
  { functional_module_id: 29, code: "M29", executionWave: "E2", releaseTarget: "V1.0 Universal", nameEn: "Bank Reconciliation & Control", nameAr: "التسوية البنكية ومطابقة الذمم", canonicalPath: "/reconciliation/subledger-to-gl", requiredReadPermission: "bank_reconciliation.read", isImplemented: true, section: "reconciliation" },
  { functional_module_id: 30, code: "M30", executionWave: "E2", releaseTarget: "V1.0 Universal", nameEn: "AR/AP Allocations & Aging", nameAr: "تخصيص الدفعات وأعمار الذمم", canonicalPath: "/allocations", requiredReadPermission: "allocation.read", isImplemented: true, section: "reconciliation" },
  { functional_module_id: 31, code: "M31", executionWave: "E2", releaseTarget: "V1.0 Universal", nameEn: "Multi-Currency FX Revaluation", nameAr: "إعادة تقييم فروقات العملات", canonicalPath: "/fx-revaluation", requiredReadPermission: "exchange_rate.read", isImplemented: true, section: "fx" },
  { functional_module_id: 45, code: "M45", executionWave: "E2", releaseTarget: "V1.0 Universal", nameEn: "Maker-Checker Approvals", nameAr: "الاعتمادات والموافقات", canonicalPath: "/approvals", requiredReadPermission: "approval.read", isImplemented: true, section: "operations" },
  { functional_module_id: 52, code: "M52", executionWave: "E2", releaseTarget: "V1.0 Universal", nameEn: "Core Financial Reports", nameAr: "التقارير المالية والمطابقة", canonicalPath: "/reports/trial-balance", requiredReadPermission: "report.financial.read", isImplemented: true, section: "reports" },
  // E3 (16)
  { functional_module_id: 7, code: "M07", executionWave: "E3", releaseTarget: "V1.0 Universal", nameEn: "Quotations & Price Lists", nameAr: "عروض الأسعار وقوائم التسعير", canonicalPath: "/quotations", requiredReadPermission: "sales_invoice.read", isImplemented: true, section: "commercial" },
  { functional_module_id: 8, code: "M08", executionWave: "E3", releaseTarget: "V1.0 Universal", nameEn: "Sales Orders", nameAr: "أوامر البيع", canonicalPath: "/sales-orders", requiredReadPermission: "sales_invoice.read", isImplemented: true, section: "commercial" },
  { functional_module_id: 9, code: "M09", executionWave: "E3", releaseTarget: "V1.0 Universal", nameEn: "POS Sessions & Retail Checkout", nameAr: "نقاط البيع وجلسات الصندوق", canonicalPath: "/pos/sessions", requiredReadPermission: "sales_invoice.read", isImplemented: true, section: "commercial" },
  { functional_module_id: 11, code: "M11", executionWave: "E3", releaseTarget: "V1.0 Universal", nameEn: "Sales Delivery", nameAr: "تسليم المبيعات", canonicalPath: "/stock-movements", requiredReadPermission: "stock_movement.read", isImplemented: true, section: "inventory" },
  { functional_module_id: 13, code: "M13", executionWave: "E3", releaseTarget: "V1.0 Universal", nameEn: "Recurring Billing & Installments", nameAr: "الفوترة الدورية والأقساط", canonicalPath: "/recurring-templates", requiredReadPermission: "sales_invoice.read", isImplemented: true, section: "commercial" },
  { functional_module_id: 14, code: "M14", executionWave: "E3", releaseTarget: "V1.0 Universal", nameEn: "Purchase Orders", nameAr: "أوامر الشراء", canonicalPath: "/purchase-orders", requiredReadPermission: "supplier_invoice.read", isImplemented: true, section: "commercial" },
  { functional_module_id: 15, code: "M15", executionWave: "E3", releaseTarget: "V1.0 Universal", nameEn: "Goods Receiving", nameAr: "استلام المشتريات", canonicalPath: "/goods-receipts", requiredReadPermission: "stock_movement.read", isImplemented: true, section: "inventory" },
  { functional_module_id: 16, code: "M16", executionWave: "E3", releaseTarget: "V1.0 Universal", nameEn: "Supplier Invoices", nameAr: "فواتير المشتريات", canonicalPath: "/supplier-invoices", requiredReadPermission: "supplier_invoice.read", isImplemented: true, section: "commercial" },
  { functional_module_id: 17, code: "M17", executionWave: "E3", releaseTarget: "V1.0 Universal", nameEn: "Purchase Returns & Debit Notes", nameAr: "مرتجعات المشتريات وإشعارات المدين", canonicalPath: "/debit-notes", requiredReadPermission: "purchase_return.read", isImplemented: true, section: "commercial" },
  { functional_module_id: 18, code: "M18", executionWave: "E3", releaseTarget: "V1.0 Universal", nameEn: "Inventory & Items", nameAr: "المخزون والأصناف", canonicalPath: "/items", requiredReadPermission: "item.read", isImplemented: true, section: "inventory" },
  { functional_module_id: 19, code: "M19", executionWave: "E3", releaseTarget: "V1.0 Universal", nameEn: "Warehouses (CON-05)", nameAr: "المستودعات (حراس CON-05)", canonicalPath: "/warehouses", requiredReadPermission: "warehouse.read", isImplemented: true, section: "inventory" },
  { functional_module_id: 20, code: "M20", executionWave: "E3", releaseTarget: "V1.0 Universal", nameEn: "Stock Transfers", nameAr: "التحويلات المخزنية", canonicalPath: "/stock-transfers", requiredReadPermission: "stock_transfer.read", isImplemented: true, section: "inventory" },
  { functional_module_id: 21, code: "M21", executionWave: "E3", releaseTarget: "V1.0 Universal", nameEn: "Stock Counts & Adjustments", nameAr: "الجرد والتسويات المخزنية", canonicalPath: "/stock-counts", requiredReadPermission: "stock_count.read", isImplemented: true, section: "inventory" },
  { functional_module_id: 22, code: "M22", executionWave: "E3", releaseTarget: "V1.0 Universal", nameEn: "Units of Measure", nameAr: "وحدات القياس", canonicalPath: "/units-of-measure", requiredReadPermission: "uom.read", isImplemented: true, section: "inventory" },
  { functional_module_id: 23, code: "M23", executionWave: "E3", releaseTarget: "V1.0 Universal", nameEn: "Inventory Valuation (FIFO)", nameAr: "تقييم المخزون FIFO", canonicalPath: "/fifo-layers", requiredReadPermission: "fifo_layer.read", isImplemented: true, section: "inventory" },
  { functional_module_id: 24, code: "M24", executionWave: "E3", releaseTarget: "V1.0 Universal", nameEn: "Barcodes & Multi-Tier Pricing", nameAr: "الباركود وشرائح التسعير", canonicalPath: "/items/barcodes", requiredReadPermission: "item.read", isImplemented: true, section: "inventory" },
  // E4 (17)
  { functional_module_id: 32, code: "M32", executionWave: "E4", releaseTarget: "V1.0 Universal", nameEn: "Fixed Assets", nameAr: "الأصول الثابتة", canonicalPath: "/fixed-assets", requiredReadPermission: "fixed_asset.read", isImplemented: true, section: "assets" },
  { functional_module_id: 33, code: "M33", executionWave: "E4", releaseTarget: "V1.0 Universal", nameEn: "Depreciation Runs", nameAr: "الإهلاك الدوري", canonicalPath: "/depreciation-runs", requiredReadPermission: "depreciation.read", isImplemented: true, section: "assets" },
  { functional_module_id: 34, code: "M34", executionWave: "E4", releaseTarget: "V1.0 Universal", nameEn: "Operational Expenses", nameAr: "المصروفات التشغيلية", canonicalPath: "/expenses", requiredReadPermission: "expense_claim.read", isImplemented: true, section: "expenses" },
  { functional_module_id: 35, code: "M35", executionWave: "E4", releaseTarget: "V1.0 Universal", nameEn: "Cost Centers & Dimensions", nameAr: "مراكز التكلفة والأبعاد التحليلية", canonicalPath: "/cost-centers", requiredReadPermission: "account.read", isImplemented: true, section: "operations" },
  { functional_module_id: 36, code: "M36", executionWave: "E4", releaseTarget: "V1.0 Universal", nameEn: "Budgets & Variance Control", nameAr: "الموازنات التقديرية والانحرافات", canonicalPath: "/budgets", requiredReadPermission: "report.financial.read", isImplemented: true, section: "operations" },
  { functional_module_id: 37, code: "M37", executionWave: "E4", releaseTarget: "V1.0 Universal", nameEn: "Employees & HR Directory", nameAr: "الموظفون وشؤون العاملين", canonicalPath: "/employees", requiredReadPermission: "entity.members.read", isImplemented: true, section: "operations" },
  { functional_module_id: 38, code: "M38", executionWave: "E4", releaseTarget: "V1.0 Universal", nameEn: "Payroll Runs & Disbursement", nameAr: "مسيرات الرواتب والأجور", canonicalPath: "/payroll-runs", requiredReadPermission: "payroll_run.read", isImplemented: true, section: "operations" },
  { functional_module_id: 39, code: "M39", executionWave: "E4", releaseTarget: "V1.0 Universal", nameEn: "Asset & Property Rental Leases", nameAr: "إدارة الإيجارات وعقود الأصول", canonicalPath: "/rentals/contracts", requiredReadPermission: "fixed_asset.read", isImplemented: true, section: "operations" },
  { functional_module_id: 40, code: "M40", executionWave: "E4", releaseTarget: "V1.0 Universal", nameEn: "Projects & Time Tracking", nameAr: "المشاريع وسجل ساعات العمل", canonicalPath: "/projects", requiredReadPermission: "project.read", isImplemented: false, section: "operations" },
  { functional_module_id: 41, code: "M41", executionWave: "E4", releaseTarget: "V1.0 Universal", nameEn: "Work Orders & Maintenance", nameAr: "أوامر العمل والصيانة", canonicalPath: "/work-orders", requiredReadPermission: "work_order.read", isImplemented: false, section: "operations" },
  { functional_module_id: 42, code: "M42", executionWave: "E4", releaseTarget: "V1.0 Universal", nameEn: "Bill of Materials (BOM)", nameAr: "قوائم مكونات التصنيع (BOM)", canonicalPath: "/boms", requiredReadPermission: "bom.read", isImplemented: false, section: "operations" },
  { functional_module_id: 43, code: "M43", executionWave: "E4", releaseTarget: "V1.0 Universal", nameEn: "Production & Manufacturing Orders", nameAr: "أوامر الإنتاج والتصنيع", canonicalPath: "/production-orders", requiredReadPermission: "production_order.read", isImplemented: false, section: "operations" },
  { functional_module_id: 44, code: "M44", executionWave: "E4", releaseTarget: "V1.0 Universal", nameEn: "Resource Bookings & Rentals", nameAr: "حجوزات الموارد والتأجير", canonicalPath: "/bookings", requiredReadPermission: "booking.read", isImplemented: false, section: "operations" },
  { functional_module_id: 46, code: "M46", executionWave: "E4", releaseTarget: "V1.0 Universal", nameEn: "CRM Leads & Opportunities", nameAr: "علاقات العملاء والفرص البيعية", canonicalPath: "/crm/leads", requiredReadPermission: "crm_lead.read", isImplemented: false, section: "operations" },
  { functional_module_id: 47, code: "M47", executionWave: "E4", releaseTarget: "V1.0 Universal", nameEn: "Multi-Branch & Site Operations", nameAr: "إدارة الفروع والمواقع", canonicalPath: "/sites", requiredReadPermission: "site.read", isImplemented: false, section: "operations" },
  { functional_module_id: 49, code: "M49", executionWave: "E4", releaseTarget: "V1.0 Universal", nameEn: "Document Attachments & Private Media", nameAr: "المرفقات ومخزن الوسائط الخاص", canonicalPath: "/attachments", requiredReadPermission: "attachment.read", isImplemented: false, section: "operations" },
  { functional_module_id: 50, code: "M50", executionWave: "E4", releaseTarget: "V1.0 Universal", nameEn: "Multi-Step Approval Workflows", nameAr: "سلاسل الاعتماد متعددة المراحل", canonicalPath: "/approval-workflows", requiredReadPermission: "approval_workflow.read", isImplemented: false, section: "operations" },
  // E5 (8)
  { functional_module_id: 51, code: "M51", executionWave: "E5", releaseTarget: "V1.0 Universal", nameEn: "Notifications & Escalations", nameAr: "التنبيهات والتصعيد الإداري", canonicalPath: "/notifications", requiredReadPermission: "entity.read", isImplemented: true, section: "notifications" },
  { functional_module_id: 53, code: "M53", executionWave: "E5", releaseTarget: "V1.0 Universal", nameEn: "Custom Financial Report Builder", nameAr: "منشئ التقارير المالية المخصصة", canonicalPath: "/custom-reports", requiredReadPermission: "custom_report.read", isImplemented: false, section: "reports" },
  { functional_module_id: 54, code: "M54", executionWave: "E5", releaseTarget: "V1.0 Universal", nameEn: "Regional E-Invoicing & Compliance", nameAr: "إضافات الفوترة الإلكترونية والامتثال", canonicalPath: "/tax-plugins", requiredReadPermission: "e_invoice.read", isImplemented: false, section: "governance" },
  { functional_module_id: 56, code: "M56", executionWave: "E5", releaseTarget: "V1.0 Universal", nameEn: "Encrypted Backup & Restore", nameAr: "النسخ الاحتياطي والاستعادة", canonicalPath: "/backup-jobs", requiredReadPermission: "export.backup.export", isImplemented: true, section: "operations" },
  { functional_module_id: 57, code: "M57", executionWave: "E5", releaseTarget: "V1.0 Universal", nameEn: "Offline Sync & Device Trust", nameAr: "المزامنة والأجهزة الموثوقة", canonicalPath: "/idempotency", requiredReadPermission: "entity.read", isImplemented: true, section: "operations" },
  { functional_module_id: 58, code: "M58", executionWave: "E5", releaseTarget: "V1.0 Universal", nameEn: "Safe CSV/PDF Export", nameAr: "التصدير الآمن CSV/PDF", canonicalPath: "/exports", requiredReadPermission: "export.csv", isImplemented: true, section: "ledger" },
  { functional_module_id: 59, code: "M59", executionWave: "E5", releaseTarget: "V1.0 Universal", nameEn: "A4 Printing & Stationery Layouts", nameAr: "الطباعة المكتبية A4 وتنسيقات المستندات", canonicalPath: "/printing/a4", requiredReadPermission: "print_layout.read", isImplemented: false, section: "operations" },
  { functional_module_id: 60, code: "M60", executionWave: "E5", releaseTarget: "V1.0 Universal", nameEn: "Thermal Printing 80mm & Hardware", nameAr: "الطباعة الحرارية 80mm والتجهيزات", canonicalPath: "/hardware/printers", requiredReadPermission: "printer_profile.read", isImplemented: false, section: "operations" },
]);

export type BusinessNavGroupId =
  | "dashboard"
  | "sales"
  | "purchasing"
  | "inventory"
  | "accounting"
  | "treasury"
  | "reports_admin";

export interface NavigationTarget {
  readonly section: WorkspaceSectionId;
  readonly subTab?: string;
}

export interface BusinessNavItem {
  readonly key: string;
  readonly section: WorkspaceSectionId;
  readonly subTab?: string;
  /** Only set on the canonical primary button for each section to preserve unique testids. */
  readonly testId?: string;
  readonly labelAr: string;
  readonly labelEn: string;
  readonly keywords?: readonly string[];
  readonly showUnreadBadge?: boolean;
}

export interface BusinessNavGroup {
  readonly id: BusinessNavGroupId;
  readonly labelAr: string;
  readonly labelEn: string;
  readonly items: readonly BusinessNavItem[];
}

export const BUSINESS_NAV_GROUPS: readonly BusinessNavGroup[] = Object.freeze([
  {
    id: "dashboard",
    labelAr: "لوحة القيادة",
    labelEn: "Dashboard",
    items: [
      {
        key: "overview",
        section: "overview",
        testId: "nav-overview",
        labelAr: "الرئيسية",
        labelEn: "Overview",
        keywords: ["dashboard", "home", "kpi", "ملخص", "مؤشرات", "لوحة"],
      },
      {
        key: "notifications",
        section: "notifications",
        testId: "nav-notifications",
        labelAr: "المهام والتنبيهات",
        labelEn: "Tasks & Alerts",
        keywords: ["alerts", "tasks", "bell", "إشعارات", "تنبيهات", "مهام"],
        showUnreadBadge: true,
      },
    ],
  },
  {
    id: "sales",
    labelAr: "المبيعات والعملاء",
    labelEn: "Sales & Customers",
    items: [
      {
        key: "commercial",
        section: "commercial",
        subTab: "o2c:invoices",
        testId: "nav-commercial",
        labelAr: "فواتير المبيعات والتحصيل",
        labelEn: "Sales & Collections",
        keywords: ["sales", "invoices", "customers", "o2c", "مبيعات", "فواتير", "عملاء", "تحصيل"],
      },
      {
        key: "sales-customers",
        section: "commercial",
        subTab: "o2c:customers",
        labelAr: "العملاء",
        labelEn: "Customers",
        keywords: ["customer", "client", "عميل", "عملاء", "ذمم مدينة"],
      },
      {
        key: "sales-returns",
        section: "commercial",
        subTab: "o2c:returns",
        labelAr: "المرتجعات",
        labelEn: "Sales Returns",
        keywords: ["return", "credit", "مرتجع", "مرتجعات"],
      },
      {
        key: "sales-receipts",
        section: "commercial",
        subTab: "o2c:receipts",
        labelAr: "التحصيل والتخصيص",
        labelEn: "Receipts & Allocations",
        keywords: ["receipt", "payment", "allocation", "قبض", "سند قبض", "تخصيص"],
      },
    ],
  },
  {
    id: "purchasing",
    labelAr: "المشتريات والموردون",
    labelEn: "Purchasing & Suppliers",
    items: [
      {
        key: "purchasing-suppliers",
        section: "inventory",
        subTab: "p2p:suppliers",
        labelAr: "الموردون",
        labelEn: "Suppliers",
        keywords: ["supplier", "vendor", "مورد", "موردين", "ذمم دائنة"],
      },
      {
        key: "purchasing-invoices",
        section: "inventory",
        subTab: "p2p:supplier-invoices",
        labelAr: "فواتير الشراء",
        labelEn: "Supplier Invoices",
        keywords: ["purchase", "bill", "po", "أمر شراء", "فواتير شراء", "مشتريات"],
      },
      {
        key: "purchasing-receipts",
        section: "inventory",
        subTab: "p2p:goods-receipts",
        labelAr: "استلام البضائع",
        labelEn: "Goods Receiving",
        keywords: ["receiving", "goods receipt", "استلام", "بضاعة"],
      },
      {
        key: "purchasing-payments",
        section: "inventory",
        subTab: "p2p:payments",
        labelAr: "مدفوعات الموردين",
        labelEn: "Supplier Payments",
        keywords: ["pay", "disbursement", "مدفوعات", "سداد", "صرف"],
      },
    ],
  },
  {
    id: "inventory",
    labelAr: "المخزون والمستودعات",
    labelEn: "Inventory & Warehouses",
    items: [
      {
        key: "inventory",
        section: "inventory",
        subTab: "p2p:stock-valuation",
        testId: "nav-inventory",
        labelAr: "الأصناف والمستودعات",
        labelEn: "Items & Warehouses",
        keywords: ["inventory", "items", "warehouse", "stock", "أصناف", "مخزون", "مستودع"],
      },
      {
        key: "inventory-transfers",
        section: "inventory",
        subTab: "p2p:transfers",
        labelAr: "التحويلات المخزنية",
        labelEn: "Stock Transfers",
        keywords: ["transfer", "movement", "تحويل", "نقل", "حركة مخزون"],
      },
      {
        key: "inventory-counts",
        section: "inventory",
        subTab: "p2p:counts",
        labelAr: "الجرد والتسويات",
        labelEn: "Stock Counts",
        keywords: ["count", "adjustment", "جرد", "تسوية"],
      },
      {
        key: "batches",
        section: "batches",
        testId: "nav-batches",
        labelAr: "الباركود والدفعات",
        labelEn: "Barcodes & Batches",
        keywords: ["barcode", "batch", "expiry", "fefo", "باركود", "دفعات", "صلاحية"],
      },
    ],
  },
  {
    id: "accounting",
    labelAr: "المحاسبة والمالية",
    labelEn: "Accounting & Finance",
    items: [
      {
        key: "ledger-coa",
        section: "ledger",
        subTab: "ledger:coa",
        labelAr: "دليل الحسابات",
        labelEn: "Chart of Accounts",
        keywords: ["coa", "accounts", "شجرة", "دليل الحسابات", "حسابات"],
      },
      {
        key: "ledger",
        section: "ledger",
        subTab: "ledger:journal",
        testId: "nav-ledger",
        labelAr: "القيود والأستاذ العام",
        labelEn: "Journals & Ledger",
        keywords: ["journal", "ledger", "entry", "قيد", "قيود", "يومية", "أستاذ عام"],
      },
      {
        key: "ledger-cost-centers",
        section: "ledger",
        subTab: "ledger:cost_centers",
        testId: "nav-cost-centers",
        labelAr: "مراكز التكلفة والأبعاد",
        labelEn: "Cost Centers & Dimensions",
        keywords: ["cost center", "dimension", "analytics", "مراكز تكلفة", "مركز تكلفة", "أبعاد"],
      },
      {
        key: "ledger-budgets",
        section: "ledger",
        subTab: "ledger:budgets",
        testId: "nav-budgets",
        labelAr: "الموازنات والانحرافات",
        labelEn: "Budgets & Variance",
        keywords: ["budget", "variance", "control", "موازنة", "ميزانية", "انحراف"],
      },
      {
        key: "ledger-employees",
        section: "ledger",
        subTab: "ledger:employees",
        testId: "nav-employees",
        labelAr: "الموظفون وشؤون العاملين",
        labelEn: "Employees & HR",
        keywords: ["employee", "employees", "staff", "hr", "موظف", "موظفون", "موارد بشرية"],
      },
      {
        key: "ledger-payroll",
        section: "ledger",
        subTab: "ledger:payroll",
        testId: "nav-payroll",
        labelAr: "مسيرات الرواتب والأجور",
        labelEn: "Payroll Runs",
        keywords: ["payroll", "salary", "salaries", "wages", "رواتب", "مسير", "أجور"],
      },
      {
        key: "reconciliation",
        section: "reconciliation",
        testId: "nav-reconciliation",
        labelAr: "المطابقة المالية",
        labelEn: "Subledger Reconciliation",
        keywords: ["reconcile", "control", "مطابقة", "ذمم"],
      },
      {
        key: "assets",
        section: "assets",
        subTab: "assets:fixed_assets",
        testId: "nav-assets",
        labelAr: "الأصول الثابتة",
        labelEn: "Fixed Assets",
        keywords: ["asset", "depreciation", "أصول", "إهلاك"],
      },
      {
        key: "assets-rentals",
        section: "assets",
        subTab: "assets:rentals",
        testId: "nav-rentals",
        labelAr: "الإيجارات وعقود الأصول",
        labelEn: "Rental Leases & Assets",
        keywords: ["rental", "lease", "contract", "deposit", "installment", "إيجار", "تأجير", "عقود", "أقساط", "تأمين"],
      },
      {
        key: "fx",
        section: "fx",
        testId: "nav-fx",
        labelAr: "العملات وإعادة التقييم",
        labelEn: "FX & Revaluation",
        keywords: ["fx", "currency", "exchange", "عملات", "صرف", "إعادة تقييم"],
      },
      {
        key: "expenses",
        section: "expenses",
        testId: "nav-expenses",
        labelAr: "المصروفات التشغيلية",
        labelEn: "Operating Expenses",
        keywords: ["expense", "claim", "مصروف", "مصروفات", "عهد"],
      },
      {
        key: "period_close",
        section: "period_close",
        testId: "nav-period_close",
        labelAr: "إغلاق الفترات",
        labelEn: "Period Close",
        keywords: ["period", "close", "fiscal", "فترة", "إغلاق", "سنة مالية"],
      },
    ],
  },
  {
    id: "treasury",
    labelAr: "الخزينة والبنوك",
    labelEn: "Treasury & Banking",
    items: [
      {
        key: "treasury",
        section: "treasury",
        testId: "nav-treasury",
        labelAr: "الخزينة والتسوية البنكية",
        labelEn: "Treasury & Bank Recon",
        keywords: ["cash", "bank", "treasury", "خزينة", "بنك", "نقدية", "تسوية بنكية"],
      },
    ],
  },
  {
    id: "reports_admin",
    labelAr: "التقارير والإدارة",
    labelEn: "Reports & Admin",
    items: [
      {
        key: "reports",
        section: "reports",
        testId: "nav-reports",
        labelAr: "التقارير المالية",
        labelEn: "Financial Reports",
        keywords: ["report", "trial balance", "income", "balance sheet", "تقارير", "ميزان مراجعة", "قائمة دخل"],
      },
      {
        key: "governance",
        section: "governance",
        subTab: "governance:rbac",
        testId: "nav-governance",
        labelAr: "الصلاحيات وسجل التدقيق",
        labelEn: "Permissions & Audit",
        keywords: ["rbac", "roles", "permissions", "audit", "approvals", "صلاحيات", "تدقيق", "موافقات"],
      },
      {
        key: "onboarding",
        section: "onboarding",
        testId: "nav-onboarding",
        labelAr: "تهيئة المنشأة والفريق",
        labelEn: "Company Setup & Team",
        keywords: ["onboarding", "setup", "team", "invite", "تهيئة", "فريق", "دعوة"],
      },
      {
        key: "operations",
        section: "operations",
        testId: "nav-operations",
        labelAr: "متابعة العمليات",
        labelEn: "Operations Tracking",
        keywords: ["operations", "tracking", "recovery", "عمليات", "متابعة"],
      },
      {
        key: "settings",
        section: "settings",
        testId: "nav-settings",
        labelAr: "الإعدادات",
        labelEn: "Settings",
        keywords: ["settings", "diagnostics", "admin", "إعدادات", "تشخيص", "تفضيلات"],
      },
    ],
  },
]);

export function searchQuickJumpItems(
  query: string,
  groups: readonly BusinessNavGroup[] = BUSINESS_NAV_GROUPS
): readonly (BusinessNavItem & { readonly groupLabelAr: string; readonly groupLabelEn: string })[] {
  const q = query.trim().toLowerCase();
  const flattened = groups.flatMap((g) =>
    g.items.map((item) => ({
      ...item,
      groupLabelAr: g.labelAr,
      groupLabelEn: g.labelEn,
    }))
  );
  if (!q) return flattened;
  return flattened.filter((item) => {
    if (item.labelAr.toLowerCase().includes(q)) return true;
    if (item.labelEn.toLowerCase().includes(q)) return true;
    if (item.groupLabelAr.toLowerCase().includes(q)) return true;
    if (item.groupLabelEn.toLowerCase().includes(q)) return true;
    return (item.keywords ?? []).some((kw) => kw.toLowerCase().includes(q));
  });
}

/**
 * UI Presentation Filter ONLY.
 * Authoritative RBAC & Tenant Isolation are enforced strictly inside PostgreSQL + backend-core.
 */
export function filterModulesByPermissions(
  modules: readonly WebV1ModuleDescriptor[],
  grantedPermissions: ReadonlySet<string> | null
): readonly WebV1ModuleDescriptor[] {
  if (!grantedPermissions) {
    return modules;
  }
  return modules.filter((m) => grantedPermissions.has(m.requiredReadPermission));
}
