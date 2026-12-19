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
  { code: "M48", priority: "P1", nameEn: "Roles & 187 Permissions", nameAr: "الأدوار والصلاحيات (187)", canonicalPath: "/rbac/catalog", requiredReadPermission: "role.read", section: "governance" },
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
  { code: "M20", priority: "P2A", nameEn: "Stock Transfers", nameAr: "التحويلات المخزنية", canonicalPath: "/stock-transfers", requiredReadPermission: "stock_transfer.read", section: "inventory" },
  { code: "M21", priority: "P2A", nameEn: "Stock Counts & Adjustments", nameAr: "الجرد والتسويات المخزنية", canonicalPath: "/stock-counts", requiredReadPermission: "stock_count.read", section: "inventory" },
  { code: "M22", priority: "P2A", nameEn: "Units of Measure", nameAr: "وحدات القياس", canonicalPath: "/units-of-measure", requiredReadPermission: "uom.read", section: "inventory" },
  { code: "M23", priority: "P2A", nameEn: "Inventory Valuation (FIFO)", nameAr: "تقييم المخزون FIFO", canonicalPath: "/fifo-layers", requiredReadPermission: "fifo_layer.read", section: "inventory" },
  // P2B (11)
  { code: "M10", priority: "P2B", nameEn: "Sales Invoices", nameAr: "فواتير المبيعات", canonicalPath: "/sales-invoices", requiredReadPermission: "sales_invoice.read", section: "commercial" },
  { code: "M11", priority: "P2B", nameEn: "Sales Delivery", nameAr: "تسليم المبيعات", canonicalPath: "/stock-movements", requiredReadPermission: "stock_movement.read", section: "inventory" },
  { code: "M12", priority: "P2B", nameEn: "Sales Returns", nameAr: "مرتجعات المبيعات", canonicalPath: "/sales-returns", requiredReadPermission: "sales_return.read", section: "commercial" },
  { code: "M15", priority: "P2B", nameEn: "Goods Receiving", nameAr: "استلام المشتريات", canonicalPath: "/goods-receipts", requiredReadPermission: "stock_movement.read", section: "inventory" },
  { code: "M16", priority: "P2B", nameEn: "Supplier Invoices", nameAr: "فواتير المشتريات", canonicalPath: "/supplier-invoices", requiredReadPermission: "supplier_invoice.read", section: "commercial" },
  { code: "M17", priority: "P2B", nameEn: "Purchase Returns & Debit Notes", nameAr: "مرتجعات المشتريات وإشعارات المدين", canonicalPath: "/debit-notes", requiredReadPermission: "purchase_return.read", section: "commercial" },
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
        testId: "nav-assets",
        labelAr: "الأصول الثابتة",
        labelEn: "Fixed Assets",
        keywords: ["asset", "depreciation", "أصول", "إهلاك"],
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
