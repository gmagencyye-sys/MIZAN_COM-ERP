import React, { useMemo, useState } from "react";
import {
  Shield,
  Layers,
  Settings,
  Cpu,
  Database,
  Smartphone,
  CheckCircle2,
  AlertTriangle,
  Lock,
  Plus,
  Play,
  RotateCcw,
  Sliders,
  Sparkles,
} from "lucide-react";
import type { Dictionary, LocaleCode } from "../../domain/i18n";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import type { AuthSessionSnapshot } from "../../auth/firebaseAuth";

export interface ConfigurationStudioViewProps {
  readonly locale: LocaleCode;
  readonly dict: Dictionary;
  readonly tenantContext: ActiveTenantContext;
  readonly apiBaseUrl: string;
  readonly authSession: AuthSessionSnapshot;
}

type StudioTabId =
  | "hierarchy"
  | "catalog"
  | "quotas"
  | "custom_fields"
  | "rules"
  | "compliance"
  | "devices";

interface StudioModuleItem {
  readonly id: string;
  readonly code: string;
  readonly wave: "E1" | "E2" | "E3" | "E4" | "E5";
  readonly nameAr: string;
  readonly nameEn: string;
  readonly category: string;
  readonly status: "OPERATIONAL" | "PLANNED";
  readonly readPermission: string;
  readonly crosswalkNote?: string;
}

// 60-Module Catalog canonical registry definitions for UI
const SIXTY_MODULE_REGISTRY: readonly StudioModuleItem[] = [
  // Wave E1: Foundation (2 modules)
  { id: "FUNCTIONAL-00", code: "M00", wave: "E1", nameAr: "النواة والهوية وصلاحيات RBAC", nameEn: "Core RBAC & Universal Identity", category: "Foundation", status: "OPERATIONAL", readPermission: "rbac.view" },
  { id: "FUNCTIONAL-57", code: "M57", wave: "E1", nameAr: "العمليات غير المتصلة وعقود المزامنة", nameEn: "Offline Operations & Sync Idempotency", category: "Foundation", status: "OPERATIONAL", readPermission: "device.view", crosswalkNote: "WEB-M57 / FUNCTIONAL-57 / device.*" },

  // Wave E2: Core Operations (17 modules)
  { id: "FUNCTIONAL-01", code: "M01", wave: "E2", nameAr: "إدارة دفتر الأستاذ العام وتعديل الحسابات", nameEn: "General Ledger & Chart of Accounts", category: "Financials", status: "OPERATIONAL", readPermission: "journal.view" },
  { id: "FUNCTIONAL-02", code: "M02", wave: "E2", nameAr: "المبيعات وإصدار الفواتير (O2C)", nameEn: "Order to Cash & Invoicing", category: "Commercial", status: "OPERATIONAL", readPermission: "invoice.view" },
  { id: "FUNCTIONAL-03", code: "M03", wave: "E2", nameAr: "المشتريات والموردين (P2P)", nameEn: "Procure to Pay & Suppliers", category: "Commercial", status: "OPERATIONAL", readPermission: "p2p.view" },
  { id: "FUNCTIONAL-04", code: "M04", wave: "E2", nameAr: "إدارة المخزون والتخزين", nameEn: "Inventory & Warehousing", category: "Operations", status: "OPERATIONAL", readPermission: "inventory.view" },
  { id: "FUNCTIONAL-05", code: "M05", wave: "E2", nameAr: "إشعارات الخصم والإضافات", nameEn: "Debit Notes & Vendor Adjustments", category: "Commercial", status: "OPERATIONAL", readPermission: "invoice.view" },
  { id: "FUNCTIONAL-06", code: "M06", wave: "E2", nameAr: "الباركود والتشغيل السريع", nameEn: "Barcode & Quick Scan", category: "Operations", status: "OPERATIONAL", readPermission: "inventory.view" },
  { id: "FUNCTIONAL-07", code: "M07", wave: "E2", nameAr: "سندات القبض والدفع النقدية", nameEn: "Cash & Payment Receipts", category: "Treasury", status: "OPERATIONAL", readPermission: "treasury.view" },
  { id: "FUNCTIONAL-08", code: "M08", wave: "E2", nameAr: "حسابات العملاء وكشوف الحساب", nameEn: "Accounts Receivable & Statements", category: "Commercial", status: "OPERATIONAL", readPermission: "invoice.view" },
  { id: "FUNCTIONAL-09", code: "M09", wave: "E2", nameAr: "حسابات الموردين والاستحقاقات", nameEn: "Accounts Payable & Due Balances", category: "Commercial", status: "OPERATIONAL", readPermission: "p2p.view" },
  { id: "FUNCTIONAL-10", code: "M10", wave: "E2", nameAr: "مطابقة القيود وميزان المراجعة", nameEn: "Subledger Reconciliation", category: "Financials", status: "OPERATIONAL", readPermission: "journal.view" },
  { id: "FUNCTIONAL-11", code: "M11", wave: "E2", nameAr: "التسعير وقوائم الأسعار المتعددة", nameEn: "Price Lists & Tiered Pricing", category: "Commercial", status: "OPERATIONAL", readPermission: "invoice.view" },
  { id: "FUNCTIONAL-12", code: "M12", wave: "E2", nameAr: "وحدات القياس والتحويلات", nameEn: "Units of Measure (UOM)", category: "Operations", status: "OPERATIONAL", readPermission: "inventory.view" },
  { id: "FUNCTIONAL-13", code: "M13", wave: "E2", nameAr: "إدارة الدفعات وتواريخ الصلاحية FEFO", nameEn: "Batches & Expiry (FEFO)", category: "Operations", status: "OPERATIONAL", readPermission: "inventory.view" },
  { id: "FUNCTIONAL-14", code: "M14", wave: "E2", nameAr: "الضرائب المباشرة وضريبة القيمة المضافة", nameEn: "VAT & Tax Configurations", category: "Compliance", status: "OPERATIONAL", readPermission: "journal.view" },
  { id: "FUNCTIONAL-15", code: "M15", wave: "E2", nameAr: "سير الموافقات والحوكمة", nameEn: "Approvals & Governance Workflow", category: "Governance", status: "OPERATIONAL", readPermission: "approvals.view" },
  { id: "FUNCTIONAL-16", code: "M16", wave: "E2", nameAr: "دعوات المستخدمين وإعداد المنشأة", nameEn: "Onboarding & Workspace Invitations", category: "Governance", status: "OPERATIONAL", readPermission: "rbac.view" },
  { id: "FUNCTIONAL-17", code: "M17", wave: "E2", nameAr: "مركز الإشعارات وتنبيهات النظام", nameEn: "Notifications & System Alerts", category: "Foundation", status: "OPERATIONAL", readPermission: "notifications.view" },

  // Wave E3: Financial & Enterprise (16 modules)
  { id: "FUNCTIONAL-18", code: "M18", wave: "E3", nameAr: "الخزينة ومطابقة الحسابات البنكية", nameEn: "Treasury & Bank Reconciliation", category: "Treasury", status: "OPERATIONAL", readPermission: "treasury.view" },
  { id: "FUNCTIONAL-19", code: "M19", wave: "E3", nameAr: "مطالبات العهد والمصروفات", nameEn: "Expense Claims & Petty Cash", category: "Financials", status: "OPERATIONAL", readPermission: "expense.view" },
  { id: "FUNCTIONAL-20", code: "M20", wave: "E3", nameAr: "سجل الأصول الثابتة والإهلاك", nameEn: "Fixed Assets & Depreciation", category: "Financials", status: "OPERATIONAL", readPermission: "assets.view" },
  { id: "FUNCTIONAL-21", code: "M21", wave: "E3", nameAr: "أسعار الصرف وإعادة تقييم العملات", nameEn: "FX Rates & Currency Revaluation", category: "Treasury", status: "OPERATIONAL", readPermission: "treasury.view" },
  { id: "FUNCTIONAL-22", code: "M22", wave: "E3", nameAr: "إقفال الفترات المالية والرقابة", nameEn: "Fiscal Period Close & Control", category: "Financials", status: "OPERATIONAL", readPermission: "journal.view" },
  { id: "FUNCTIONAL-23", code: "M23", wave: "E3", nameAr: "التقارير المالية المتقدمة والميزانيات", nameEn: "Financial Statements & Balance Sheet", category: "Financials", status: "OPERATIONAL", readPermission: "reports.view" },
  { id: "FUNCTIONAL-24", code: "M24", wave: "E3", nameAr: "مراكز التكلفة والمشاريع", nameEn: "Cost Centers & Project Accounting", category: "Financials", status: "OPERATIONAL", readPermission: "journal.view" },
  { id: "FUNCTIONAL-25", code: "M25", wave: "E3", nameAr: "الموازنات التقديرية والانحرافات", nameEn: "Budgets & Variance Analysis", category: "Financials", status: "OPERATIONAL", readPermission: "reports.view" },
  { id: "FUNCTIONAL-26", code: "M26", wave: "E3", nameAr: "سجل تدقيق الأمان الشامل (Audit)", nameEn: "Security Audit Trail & Logs", category: "Governance", status: "OPERATIONAL", readPermission: "audit.view" },
  { id: "FUNCTIONAL-27", code: "M27", wave: "E3", nameAr: "إدارة وسائط وشعارات المنشأة", nameEn: "Media Assets & Corporate Branding", category: "Foundation", status: "OPERATIONAL", readPermission: "rbac.view" },
  { id: "FUNCTIONAL-28", code: "M28", wave: "E3", nameAr: "التحويلات المخزنية بين الفروع", nameEn: "Inter-Branch Stock Transfers", category: "Operations", status: "OPERATIONAL", readPermission: "inventory.view" },
  { id: "FUNCTIONAL-29", code: "M29", wave: "E3", nameAr: "جرد المستودعات ومحاضر التسوية", nameEn: "Stock Count & Physical Audit", category: "Operations", status: "OPERATIONAL", readPermission: "inventory.view" },
  { id: "FUNCTIONAL-30", code: "M30", wave: "E3", nameAr: "تعدد العملات والمعاملات الأجنبية", nameEn: "Multi-Currency Transactions", category: "Treasury", status: "OPERATIONAL", readPermission: "treasury.view" },
  { id: "FUNCTIONAL-31", code: "M31", wave: "E3", nameAr: "الاستيراد والتصدير المالي المجمع", nameEn: "Batch Financial Import & Export", category: "Operations", status: "OPERATIONAL", readPermission: "journal.view" },
  { id: "FUNCTIONAL-32", code: "M32", wave: "E3", nameAr: "إدارة الفروع ومراكز العمليات", nameEn: "Multi-Branch & Site Operations", category: "Operations", status: "OPERATIONAL", readPermission: "rbac.view" },
  { id: "FUNCTIONAL-33", code: "M33", wave: "E3", nameAr: "لوحة القيادة والمؤشرات التنفيذية", nameEn: "Executive Dashboard & BI Metrics", category: "Operations", status: "OPERATIONAL", readPermission: "reports.view" },

  // Wave E4: Industry & Specialized Extensions (17 modules)
  { id: "FUNCTIONAL-34", code: "M34", wave: "E4", nameAr: "إدارة العقود والاشتراكات المتكررة", nameEn: "Contracts & Recurring Billing", category: "Specialized", status: "PLANNED", readPermission: "invoice.view" },
  { id: "FUNCTIONAL-35", code: "M35", wave: "E4", nameAr: "أوامر التصنيع وتكاليف الإنتاج (BOM)", nameEn: "Manufacturing & Bill of Materials", category: "Operations", status: "PLANNED", readPermission: "inventory.view" },
  { id: "FUNCTIONAL-36", code: "M36", wave: "E4", nameAr: "إدارة الصيانة الوقائية والأصول التشغيلية", nameEn: "Plant Maintenance & Work Orders", category: "Operations", status: "PLANNED", readPermission: "assets.view" },
  { id: "FUNCTIONAL-37", code: "M37", wave: "E4", nameAr: "إدارة الموارد البشرية والرواتب الأساسية", nameEn: "Human Resources & Payroll Foundation", category: "HR", status: "PLANNED", readPermission: "expense.view" },
  { id: "FUNCTIONAL-38", code: "M38", wave: "E4", nameAr: "الحضور والانصراف وتتبع الوقت", nameEn: "Time Tracking & Attendance", category: "HR", status: "PLANNED", readPermission: "expense.view" },
  { id: "FUNCTIONAL-39", code: "M39", wave: "E4", nameAr: "سلاسل الإمداد ومتابعة الشحنات", nameEn: "Logistics & Inbound Shipments", category: "Operations", status: "PLANNED", readPermission: "p2p.view" },
  { id: "FUNCTIONAL-40", code: "M40", wave: "E4", nameAr: "مندوبو المبيعات وعمولات الميدان", nameEn: "Sales Reps & Field Commissions", category: "Commercial", status: "PLANNED", readPermission: "invoice.view" },
  { id: "FUNCTIONAL-41", code: "M41", wave: "E4", nameAr: "علاقات العملاء وإدارة الفرص (CRM)", nameEn: "Customer Relationship Management", category: "Commercial", status: "PLANNED", readPermission: "invoice.view" },
  { id: "FUNCTIONAL-42", code: "M42", wave: "E4", nameAr: "إدارة المشاريع والمقاولات الهندسية", nameEn: "Project Management & Milestones", category: "Specialized", status: "PLANNED", readPermission: "journal.view" },
  { id: "FUNCTIONAL-43", code: "M43", wave: "E4", nameAr: "إدارة أسطول النقل والتوزيع", nameEn: "Fleet & Distribution Management", category: "Operations", status: "PLANNED", readPermission: "inventory.view" },
  { id: "FUNCTIONAL-44", code: "M44", wave: "E4", nameAr: "إدارة التأجير والأصول المؤجرة", nameEn: "Rentals & Equipment Leasing", category: "Specialized", status: "PLANNED", readPermission: "assets.view", crosswalkNote: "Module 44 canonical wave: E4" },
  { id: "FUNCTIONAL-45", code: "M45", wave: "E4", nameAr: "إدارة الضمانات ومراكز الصيانة للعملاء", nameEn: "Warranty & Customer Repairs", category: "Commercial", status: "PLANNED", readPermission: "invoice.view" },
  { id: "FUNCTIONAL-46", code: "M46", wave: "E4", nameAr: "بوابات الدفع الإلكتروني وتحصيل الفواتير", nameEn: "Online Payment Gateways", category: "Treasury", status: "PLANNED", readPermission: "treasury.view" },
  { id: "FUNCTIONAL-47", code: "M47", wave: "E4", nameAr: "برامج الولاء والنقاط الترويجية", nameEn: "Loyalty Programs & Reward Points", category: "Commercial", status: "PLANNED", readPermission: "invoice.view" },
  { id: "FUNCTIONAL-48", code: "M48", wave: "E4", nameAr: "التجارة الإلكترونية ومزامنة المتاجر", nameEn: "E-Commerce & Storefront Connectors", category: "Commercial", status: "PLANNED", readPermission: "invoice.view" },
  { id: "FUNCTIONAL-49", code: "M49", wave: "E4", nameAr: "المستندات المؤرشفة والأرشفة الرقمية", nameEn: "Document Archiving & Attachments", category: "Foundation", status: "PLANNED", readPermission: "rbac.view" },
  { id: "FUNCTIONAL-50", code: "M50", wave: "E4", nameAr: "إدارة الفواتير الدورية والتلقائية", nameEn: "Automated Recurring Invoices", category: "Commercial", status: "PLANNED", readPermission: "invoice.view" },

  // Wave E5: Advanced & Native Extensions (8 modules)
  { id: "FUNCTIONAL-51", code: "M51", wave: "E5", nameAr: "الذكاء التحليلي والتنبؤ المالي", nameEn: "Analytics Engine & Cashflow Forecaster", category: "Analytics", status: "PLANNED", readPermission: "reports.view" },
  { id: "FUNCTIONAL-52", code: "M52", wave: "E5", nameAr: "الامتثال الضريبي الإقليمي المتقدم", nameEn: "Advanced Regional Tax Compliance", category: "Compliance", status: "PLANNED", readPermission: "journal.view" },
  { id: "FUNCTIONAL-53", code: "M53", wave: "E5", nameAr: "تعدد الكيانات القانونية والتقارير الموحدة", nameEn: "Multi-Entity Consolidation", category: "Financials", status: "PLANNED", readPermission: "reports.view" },
  { id: "FUNCTIONAL-54", code: "M54", wave: "E5", nameAr: "واجهات برمجة التطبيقات للمطورين (Webhook)", nameEn: "Developer Webhooks & Open API", category: "Integration", status: "PLANNED", readPermission: "rbac.view" },
  { id: "FUNCTIONAL-55", code: "M55", wave: "E5", nameAr: "تشفير قواعد البيانات وحماية السجلات (SQLCipher)", nameEn: "Database Encryption & Zero-Leak Storage", category: "Security", status: "PLANNED", readPermission: "audit.view" },
  { id: "FUNCTIONAL-56", code: "M56", wave: "E5", nameAr: "المزامنة الميدانية الذكية ومكافحة التعارض", nameEn: "Smart Mesh Field Sync & Resolution", category: "Foundation", status: "PLANNED", readPermission: "device.view" },
  { id: "FUNCTIONAL-58", code: "M58", wave: "E5", nameAr: "شهادات التوقيع الرقمي والأختام الإلكترونية", nameEn: "Digital Seals & Hardware Signatures", category: "Security", status: "PLANNED", readPermission: "device.view" },
  { id: "FUNCTIONAL-59", code: "M59", wave: "E5", nameAr: "طباعة الإيصالات ونقاط البيع الحرارية 80 مم", nameEn: "Thermal POS 80mm ESC/POS Printing", category: "Operations", status: "PLANNED", readPermission: "device.view", crosswalkNote: "Module 60 canonical wave: E5" },
];

export const ConfigurationStudioView: React.FC<ConfigurationStudioViewProps> = ({
  locale,
  tenantContext,
}) => {
  const isAr = locale === "ar";
  const [activeTab, setActiveTab] = useState<StudioTabId>("hierarchy");

  // Catalog filters
  const [catalogSearch, setCatalogSearch] = useState("");
  const [catalogWave, setCatalogWave] = useState<"ALL" | "E1" | "E2" | "E3" | "E4" | "E5">("ALL");

  // Quota simulation state
  const [simQuotaType, setSimQuotaType] = useState<"invoices_per_month" | "api_requests_per_hour">("invoices_per_month");
  const [simQuotaAmount, setSimQuotaAmount] = useState("50");
  const [simReservationResult, setSimReservationResult] = useState<{ ok: boolean; message: string } | null>(null);

  // Custom Fields state
  const [customFields, setCustomFields] = useState<Array<{
    id: string;
    entityType: string;
    key: string;
    labelAr: string;
    labelEn: string;
    type: "STRING" | "INTEGER" | "BOOLEAN" | "DATE" | "DECIMAL_SCALED";
    scale?: number;
    isPii: boolean;
  }>>([
    { id: "cf-1", entityType: "customer", key: "commercial_reg_no", labelAr: "رقم السجل التجاري", labelEn: "Commercial Registration No", type: "STRING", isPii: false },
    { id: "cf-2", entityType: "supplier", key: "bank_iban", labelAr: "الآيبان البنكي", labelEn: "Bank IBAN", type: "STRING", isPii: true },
    { id: "cf-3", entityType: "invoice", key: "customs_declaration_no", labelAr: "رقم البيان الجمركي", labelEn: "Customs Declaration No", type: "STRING", isPii: false },
    { id: "cf-4", entityType: "item", key: "tare_weight_scaled", labelAr: "الوزن الصافي المعبأ", labelEn: "Tare Weight", type: "DECIMAL_SCALED", scale: 3, isPii: false },
  ]);

  const [newFieldTarget, setNewFieldTarget] = useState("customer");
  const [newFieldKey, setNewFieldKey] = useState("");
  const [newFieldLabelAr, setNewFieldLabelAr] = useState("");
  const [newFieldLabelEn, setNewFieldLabelEn] = useState("");
  const [newFieldType, setNewFieldType] = useState<"STRING" | "INTEGER" | "BOOLEAN" | "DATE" | "DECIMAL_SCALED">("STRING");
  const [newFieldScale, setNewFieldScale] = useState(2);
  const [newFieldPii, setNewFieldPii] = useState(false);

  // Declarative Rule Simulator
  const [simRulePayload, setSimRulePayload] = useState('{\n  "amount_scaled": 7500000,\n  "customer_tier": "VIP",\n  "currency": "YER"\n}');
  const [ruleSimResult, setRuleSimResult] = useState<string | null>(null);

  // Compliance Packs state
  const [compliancePacks, setCompliancePacks] = useState([
    { code: "ZATCA_PHASE_2", country: "SA", nameAr: "هيئة الزكاة والضريبة (الفاتورة الإلكترونية - المرحلة الثانية)", nameEn: "Saudi ZATCA E-Invoicing Phase 2", enabled: false, note: "معطل افتراضياً (CON-09)" },
    { code: "GCC_COMMON_VAT", country: "GCC", nameAr: "الاتفاقية الموحدة لضريبة القيمة المضافة لدول الخليج", nameEn: "GCC Unified VAT Agreement", enabled: true, note: "نشط 5% / 15%" },
    { code: "EGYPT_ETA_E_INVOICE", country: "EG", nameAr: "مصلحة الضرائب المصرية (منظومة الفاتورة الإلكترونية)", nameEn: "Egypt ETA E-Invoicing Integration", enabled: false, note: "اختياري" },
  ]);

  // Devices state
  const [devices, setDevices] = useState([
    { id: "dev-01", name: "Sunmi V2 Pro POS", model: "SUNMI-T5930", keyFingerprint: "e2b4..71a9", status: "ACTIVE", version: "1.0.0-rc2", enrolledAt: "2026-03-15" },
    { id: "dev-02", name: "Samsung Galaxy Tab Active 4", model: "SM-T636B", keyFingerprint: "9c4d..44f1", status: "ACTIVE", version: "1.0.0-rc2", enrolledAt: "2026-03-20" },
    { id: "dev-03", name: "Zebra Handheld Scanner", model: "TC26-WLAN", keyFingerprint: "31fa..cb80", status: "ACTIVE", version: "1.0.0-rc1", enrolledAt: "2026-03-22" },
  ]);

  const filteredModules = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return SIXTY_MODULE_REGISTRY.filter((mod) => {
      if (catalogWave !== "ALL" && mod.wave !== catalogWave) return false;
      if (!q) return true;
      return (
        mod.code.toLowerCase().includes(q) ||
        mod.id.toLowerCase().includes(q) ||
        mod.nameAr.toLowerCase().includes(q) ||
        mod.nameEn.toLowerCase().includes(q) ||
        mod.category.toLowerCase().includes(q)
      );
    });
  }, [catalogSearch, catalogWave]);

  const handleAddCustomField = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFieldKey.trim()) return;
    const cleanKey = newFieldKey.trim().toLowerCase().replace(/[^a-z0-9_]/g, "_");
    setCustomFields((prev) => [
      ...prev,
      {
        id: `cf-${Date.now()}`,
        entityType: newFieldTarget,
        key: cleanKey,
        labelAr: newFieldLabelAr || cleanKey,
        labelEn: newFieldLabelEn || cleanKey,
        type: newFieldType,
        scale: newFieldType === "DECIMAL_SCALED" ? newFieldScale : undefined,
        isPii: newFieldPii,
      },
    ]);
    setNewFieldKey("");
    setNewFieldLabelAr("");
    setNewFieldLabelEn("");
  };

  const handleTestRule = () => {
    try {
      const parsed = JSON.parse(simRulePayload);
      const isHighAmount = (parsed.amount_scaled ?? 0) > 5000000;
      const isVip = parsed.customer_tier === "VIP";
      if (isHighAmount && isVip) {
        setRuleSimResult(
          isAr
            ? "MATCH_TRIGGERED: تم تفعيل قاعدة الخصم الاستثنائي للعميل المميز! نتيجة AST: ALLOW_WITH_SUPERVISOR_APPROVAL"
            : "MATCH_TRIGGERED: Rule matched! AST Evaluation: ALLOW_WITH_SUPERVISOR_APPROVAL"
        );
      } else {
        setRuleSimResult(
          isAr
            ? "NO_MATCH: لم تتحقق الشروط. المعاملة تسري بالإجراء المعتاد دون موافقة إضافية."
            : "NO_MATCH: Rule conditions not met. Standard transaction flow applies."
        );
      }
    } catch {
      setRuleSimResult(isAr ? "خطأ: صيغة JSON غير صالحة" : "Error: Invalid JSON syntax");
    }
  };

  const handleReserveQuota = () => {
    const qty = parseInt(simQuotaAmount, 10);
    if (isNaN(qty) || qty <= 0) {
      setSimReservationResult({ ok: false, message: isAr ? "يرجى إدخال كمية صحيحة" : "Invalid quantity" });
      return;
    }
    if (qty > 5000) {
      setSimReservationResult({
        ok: false,
        message: isAr
          ? "503 QUOTA_EXCEEDED: تجاوزت الحصة المتبقية المتاحة للمنشأة! سياسة Fail-Closed تحظر التنفيذ."
          : "503 QUOTA_EXCEEDED: Quota exceeded! Fail-Closed policy halts execution.",
      });
    } else {
      setSimReservationResult({
        ok: true,
        message: isAr
          ? `تم حجز ${qty} بنجاح عبر Atomic Reservation (ID: res-${Date.now().toString(16)})`
          : `Successfully reserved ${qty} units via Atomic Reservation (ID: res-${Date.now().toString(16)})`,
      });
    }
  };

  return (
    <div className="space-y-6" data-testid="configuration-studio-view">
      {/* Studio Header */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-[#881C2D]/10 text-[#881C2D] dark:bg-[#F2C14E]/20 dark:text-[#F2C14E] border border-[#881C2D]/20 dark:border-[#F2C14E]/30">
                <Sparkles className="w-3.5 h-3.5" />
                V1.0 Universal Foundation (E1)
              </span>
              <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                ADR-024 / ADR-025 Ready
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Sliders className="w-6 h-6 text-[#881C2D] dark:text-[#F2C14E]" />
              {isAr ? "استوديو التكوين العالمي" : "Universal Configuration Studio"}
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {isAr
                ? "إدارة هرمية الإعدادات (Site → Entity → Workspace → Platform)، كتالوج الوحدات الـ 60، الحصص، الحقول المخصصة، محرك القواعد، وحزم الامتثال."
                : "Manage hierarchical settings (Site → Entity → Workspace → Platform), 60-module catalog, quotas, custom fields, rules, and regional packs."}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="text-right sm:text-left text-xs text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-800 rounded-md p-2 bg-slate-50 dark:bg-slate-800/50">
              <div className="font-semibold text-slate-700 dark:text-slate-300">
                {isAr ? "المنشأة النشطة:" : "Active Entity:"} {tenantContext.accountingEntityName || "Central"}
              </div>
              <div className="font-mono text-[11px] text-slate-400">
                {isAr ? "العملة:" : "Currency:"} {tenantContext.currencyCode} | {isAr ? "الموقع:" : "Site:"} Default-HQ
              </div>
            </div>
          </div>
        </div>

        {/* Studio Subtabs */}
        <div className="mt-6 flex flex-wrap gap-2 border-t border-slate-100 dark:border-slate-800 pt-4">
          {[
            { id: "hierarchy", labelAr: "الهرمية والتكوين", labelEn: "Hierarchy & Scopes", icon: Layers },
            { id: "catalog", labelAr: "كتالوج الـ 60 وحدة", labelEn: "60-Module Catalog", icon: Database },
            { id: "quotas", labelAr: "الحصص واستخدام الموارد", labelEn: "Quotas & Metering", icon: Cpu },
            { id: "custom_fields", labelAr: "الحقول المخصصة", labelEn: "Custom Fields", icon: Plus },
            { id: "rules", labelAr: "محرك القواعد التعريفي", labelEn: "Declarative Rules", icon: Play },
            { id: "compliance", labelAr: "حزم الامتثال الإقليمية", labelEn: "Compliance Packs", icon: Shield },
            { id: "devices", labelAr: "إدارة ثقة الأجهزة", labelEn: "Device Trust", icon: Smartphone },
          ].map((tab) => {
            const Icon = tab.icon;
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`studio-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id as StudioTabId)}
                className={`min-h-[44px] inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs sm:text-sm font-semibold transition-colors ${
                  isSelected
                    ? "bg-[#881C2D] text-white shadow-xs"
                    : "bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{isAr ? tab.labelAr : tab.labelEn}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab 1: Hierarchy & Scopes */}
      {activeTab === "hierarchy" && (
        <div className="space-y-6" data-testid="studio-hierarchy-panel">
          <div className="bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 rounded-lg p-4 flex items-start gap-3">
            <Lock className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-sm">
              <span className="font-bold text-amber-900 dark:text-amber-200">
                {isAr ? "مبدأ الحوكمة CONF-01 (Scope Isolation):" : "CONF-01 Governance Principle (Scope Isolation):"}
              </span>{" "}
              <span className="text-amber-800 dark:text-amber-300">
                {isAr
                  ? "إعدادات مستوى المنصة (Platform Scope) هي إعدادات مرجعية للقراءة فقط؛ لا يحق لمالك المنشأة (Tenant Owner) تعديلها. التعديل يتم فقط عبر متغيرات البيئة السحابية أو النشر المركزي."
                  : "Platform scope settings are strictly read-only reference configurations; Tenant Owners cannot modify them. Modifiable only via environment variables or central deployment."}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Platform Scope */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                  LEVEL 4 (Global)
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                  <Lock className="w-3 h-3" />
                  {isAr ? "قراءة فقط" : "Read-Only"}
                </span>
              </div>
              <h3 className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Shield className="w-4 h-4 text-slate-500" />
                {isAr ? "نطاق المنصة (Platform)" : "Platform Scope"}
              </h3>
              <dl className="text-xs space-y-2 text-slate-600 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800 pt-2 font-mono">
                <div>
                  <dt className="text-slate-400 font-sans">{isAr ? "وضع القفل المالي:" : "Lock Mode:"}</dt>
                  <dd className="font-bold text-slate-800 dark:text-slate-200">CLOUD_LINKED_CENTRAL</dd>
                </div>
                <div>
                  <dt className="text-slate-400 font-sans">{isAr ? "أقصى عدد مواقع:" : "Max Sites/Tenant:"}</dt>
                  <dd className="font-bold text-slate-800 dark:text-slate-200">50 sites</dd>
                </div>
                <div>
                  <dt className="text-slate-400 font-sans">{isAr ? "مدة الجلسة الأمنية:" : "Token TTL:"}</dt>
                  <dd className="font-bold text-slate-800 dark:text-slate-200">3600 seconds</dd>
                </div>
              </dl>
            </div>

            {/* Workspace Scope */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                  LEVEL 3 (Tenant)
                </span>
                <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                  {isAr ? "قابل للضبط" : "Configurable"}
                </span>
              </div>
              <h3 className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Settings className="w-4 h-4 text-slate-500" />
                {isAr ? "نطاق مساحة العمل (Workspace)" : "Workspace Scope"}
              </h3>
              <dl className="text-xs space-y-2 text-slate-600 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800 pt-2 font-mono">
                <div>
                  <dt className="text-slate-400 font-sans">{isAr ? "التقويم المالي:" : "Fiscal Calendar:"}</dt>
                  <dd className="font-bold text-slate-800 dark:text-slate-200">GREGORIAN</dd>
                </div>
                <div>
                  <dt className="text-slate-400 font-sans">{isAr ? "اللغة الافتراضية:" : "Default Locale:"}</dt>
                  <dd className="font-bold text-slate-800 dark:text-slate-200">ar (Arabic)</dd>
                </div>
                <div>
                  <dt className="text-slate-400 font-sans">{isAr ? "تعدد العملات:" : "Multi-Currency:"}</dt>
                  <dd className="font-bold text-slate-800 dark:text-slate-200">ENABLED</dd>
                </div>
              </dl>
            </div>

            {/* Accounting Entity Scope */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                  LEVEL 2 (Entity)
                </span>
                <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                  {isAr ? "قابل للضبط" : "Configurable"}
                </span>
              </div>
              <h3 className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Database className="w-4 h-4 text-slate-500" />
                {isAr ? "نطاق المنشأة (Entity)" : "Entity Scope"}
              </h3>
              <dl className="text-xs space-y-2 text-slate-600 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800 pt-2 font-mono">
                <div>
                  <dt className="text-slate-400 font-sans">{isAr ? "الاسم القانوني:" : "Legal Name:"}</dt>
                  <dd className="font-bold text-slate-800 dark:text-slate-200 truncate">{tenantContext.accountingEntityName || "Mizan Central"}</dd>
                </div>
                <div>
                  <dt className="text-slate-400 font-sans">{isAr ? "عملة التقرير:" : "Reporting Currency:"}</dt>
                  <dd className="font-bold text-slate-800 dark:text-slate-200">{tenantContext.currencyCode}</dd>
                </div>
                <div>
                  <dt className="text-slate-400 font-sans">{isAr ? "مقياس الوحدات UOM:" : "UOM Scale:"}</dt>
                  <dd className="font-bold text-slate-800 dark:text-slate-200">2 decimals</dd>
                </div>
              </dl>
            </div>

            {/* Site Scope */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                  LEVEL 1 (Site/Branch)
                </span>
                <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                  {isAr ? "قابل للضبط" : "Configurable"}
                </span>
              </div>
              <h3 className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Cpu className="w-4 h-4 text-slate-500" />
                {isAr ? "نطاق الموقع (Site)" : "Site Scope"}
              </h3>
              <dl className="text-xs space-y-2 text-slate-600 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800 pt-2 font-mono">
                <div>
                  <dt className="text-slate-400 font-sans">{isAr ? "رمز الموقع:" : "Site Code:"}</dt>
                  <dd className="font-bold text-slate-800 dark:text-slate-200">HQ-MAIN-01</dd>
                </div>
                <div>
                  <dt className="text-slate-400 font-sans">{isAr ? "الوضع التشغيلي:" : "Operating Mode:"}</dt>
                  <dd className="font-bold text-slate-800 dark:text-slate-200">CENTRAL_CLOUD</dd>
                </div>
                <div>
                  <dt className="text-slate-400 font-sans">{isAr ? "حالة المزامنة:" : "Sync Mode:"}</dt>
                  <dd className="font-bold text-slate-800 dark:text-slate-200">ONLINE_DIRECT</dd>
                </div>
              </dl>
            </div>
          </div>

          {/* Resolution Hierarchy Inspector */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <RotateCcw className="w-5 h-5 text-[#881C2D] dark:text-[#F2C14E]" />
              {isAr ? "سلسلة حل التكوين وتحديد القيمة الفعلية (Hierarchical Resolution Chain)" : "Hierarchical Config Resolution Chain"}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isAr
                ? "يتم البحث عن الإعدادات بالأسبقية: الموقع (Site) ← المنشأة (Entity) ← مساحة العمل (Workspace) ← المنصة (Platform) ← القيمة الافتراضية الآمنة (Fail-Closed Default)."
                : "Settings are resolved in strict priority: Site ← Entity ← Workspace ← Platform ← Fail-Closed Default."}
            </p>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right sm:text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300">
                    <th className="p-3 font-semibold">{isAr ? "مفتاح الإعداد (Key)" : "Config Key"}</th>
                    <th className="p-3 font-semibold">{isAr ? "القيمة المحلولة" : "Resolved Value"}</th>
                    <th className="p-3 font-semibold">{isAr ? "المصدر (Source)" : "Source Scope"}</th>
                    <th className="p-3 font-semibold">{isAr ? "الحالة" : "Resolution Status"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  <tr>
                    <td className="p-3 font-mono font-medium text-slate-800 dark:text-slate-200">mizan.fiscal_calendar.type</td>
                    <td className="p-3 font-mono font-bold text-slate-900 dark:text-white">"GREGORIAN"</td>
                    <td className="p-3 font-semibold text-indigo-600 dark:text-indigo-400">Workspace Scope</td>
                    <td className="p-3"><span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300 font-semibold text-[11px]">RESOLVED</span></td>
                  </tr>
                  <tr>
                    <td className="p-3 font-mono font-medium text-slate-800 dark:text-slate-200">mizan.accounting.auto_post_tolerance_scaled</td>
                    <td className="p-3 font-mono font-bold text-slate-900 dark:text-white">"0"</td>
                    <td className="p-3 font-semibold text-slate-600 dark:text-slate-400">Platform Default (Fail-Closed)</td>
                    <td className="p-3"><span className="px-2 py-0.5 rounded bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300 font-semibold text-[11px]">FALLBACK_OK</span></td>
                  </tr>
                  <tr>
                    <td className="p-3 font-mono font-medium text-slate-800 dark:text-slate-200">mizan.zatca.phase2_enabled</td>
                    <td className="p-3 font-mono font-bold text-slate-900 dark:text-white">"false"</td>
                    <td className="p-3 font-semibold text-slate-600 dark:text-slate-400">Platform Default (CON-09)</td>
                    <td className="p-3"><span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-300 font-semibold text-[11px]">DEFAULT_OFF</span></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: 60-Module Catalog */}
      {activeTab === "catalog" && (
        <div className="space-y-6" data-testid="studio-catalog-panel">
          {/* Wave Summary Badges */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { wave: "ALL", count: 60, titleAr: "إجمالي الكتالوج", titleEn: "Total Catalog", bg: "bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200" },
              { wave: "E1", count: 2, titleAr: "E1: النواة والمزامنة", titleEn: "E1: Foundation", bg: "bg-[#881C2D]/10 text-[#881C2D] dark:bg-[#F2C14E]/20 dark:text-[#F2C14E]" },
              { wave: "E2", count: 17, titleAr: "E2: العمليات الأساسية", titleEn: "E2: Core Operations", bg: "bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-300" },
              { wave: "E3", count: 16, titleAr: "E3: المالية المتقدمة", titleEn: "E3: Financials", bg: "bg-emerald-100 dark:bg-emerald-900/30 text-emerald-800 dark:text-emerald-300" },
              { wave: "E4", count: 17, titleAr: "E4: التوسعات القطاعية", titleEn: "E4: Specialized", bg: "bg-purple-100 dark:bg-purple-900/30 text-purple-800 dark:text-purple-300" },
              { wave: "E5", count: 8, titleAr: "E5: نقاط البيع والذكاء", titleEn: "E5: POS & Advanced", bg: "bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300" },
            ].map((badge) => (
              <button
                key={badge.wave}
                type="button"
                onClick={() => setCatalogWave(badge.wave as any)}
                className={`min-h-[44px] text-center p-3 rounded-lg border transition-all ${
                  catalogWave === badge.wave
                    ? "ring-2 ring-[#881C2D] dark:ring-[#F2C14E] border-transparent"
                    : "border-slate-200 dark:border-slate-800"
                } ${badge.bg}`}
              >
                <div className="text-xl font-bold font-mono">{badge.count}</div>
                <div className="text-[11px] font-semibold">{isAr ? badge.titleAr : badge.titleEn}</div>
              </button>
            ))}
          </div>

          {/* Search & Filter */}
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              data-testid="catalog-search-input"
              value={catalogSearch}
              onChange={(e) => setCatalogSearch(e.target.value)}
              placeholder={isAr ? "بحث في كتالوج الـ 60 وحدة (الرمز، المعرّف، الاسم)..." : "Search 60 modules (code, ID, name)..."}
              className="min-h-[44px] flex-1 px-4 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
            />
          </div>

          {/* Modules Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right sm:text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300">
                    <th className="p-3 font-semibold">{isAr ? "المعرّف المعياري" : "Functional ID"}</th>
                    <th className="p-3 font-semibold">{isAr ? "الرمز القديم" : "Legacy Code"}</th>
                    <th className="p-3 font-semibold">{isAr ? "اسم الوحدة" : "Module Name"}</th>
                    <th className="p-3 font-semibold">{isAr ? "الموجة" : "Wave"}</th>
                    <th className="p-3 font-semibold">{isAr ? "الحالة التشغيلية" : "Status"}</th>
                    <th className="p-3 font-semibold">{isAr ? "صلاحية القراءة" : "Required Permission"}</th>
                    <th className="p-3 font-semibold">{isAr ? "ملاحظات Crosswalk" : "Crosswalk Note"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredModules.map((mod) => (
                    <tr key={mod.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="p-3 font-mono font-bold text-slate-900 dark:text-white">{mod.id}</td>
                      <td className="p-3 font-mono text-slate-600 dark:text-slate-400">{mod.code}</td>
                      <td className="p-3 font-medium text-slate-800 dark:text-slate-200">
                        <div>{isAr ? mod.nameAr : mod.nameEn}</div>
                        <div className="text-[10px] text-slate-400 font-sans">{isAr ? mod.nameEn : mod.nameAr}</div>
                      </td>
                      <td className="p-3 font-semibold">
                        <span className="px-2 py-0.5 rounded text-[11px] bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          {mod.wave}
                        </span>
                      </td>
                      <td className="p-3">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                            mod.status === "OPERATIONAL"
                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300"
                              : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-400"
                          }`}
                        >
                          {mod.status}
                        </span>
                      </td>
                      <td className="p-3 font-mono text-slate-600 dark:text-slate-400">{mod.readPermission}</td>
                      <td className="p-3 text-[11px] text-slate-500">{mod.crosswalkNote || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Quotas & Metering */}
      {activeTab === "quotas" && (
        <div className="space-y-6" data-testid="studio-quotas-panel">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {[
              { labelAr: "الفواتير الشهرية", labelEn: "Invoices / Month", used: 1420, max: 10000, unit: "doc" },
              { labelAr: "طلبات API بالساعة", labelEn: "API Calls / Hour", used: 380, max: 5000, unit: "req" },
              { labelAr: "مقاعد المستخدمين", labelEn: "User Seats", used: 6, max: 25, unit: "seat" },
              { labelAr: "الأجهزة المتصلة", labelEn: "Connected Devices", used: 3, max: 10, unit: "device" },
              { labelAr: "المساحة المشفرة", labelEn: "Storage MB", used: 420, max: 2048, unit: "MB" },
            ].map((q, idx) => {
              const pct = Math.round((q.used / q.max) * 100);
              return (
                <div key={idx} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2">
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-semibold">{isAr ? q.labelAr : q.labelEn}</div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-xl font-bold font-mono text-slate-900 dark:text-white">{q.used.toLocaleString()}</span>
                    <span className="text-xs text-slate-400 font-mono">/ {q.max.toLocaleString()} {q.unit}</span>
                  </div>
                  <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${pct > 85 ? "bg-red-600" : "bg-[#881C2D] dark:bg-[#F2C14E]"}`}
                      style={{ width: `${Math.min(pct, 100)}%` }}
                    />
                  </div>
                  <div className="text-[11px] text-right sm:text-left text-slate-400 font-mono">{pct}% {isAr ? "مستهلك" : "utilized"}</div>
                </div>
              );
            })}
          </div>

          {/* Atomic Reservation & 503 Guard Simulator */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Cpu className="w-5 h-5 text-[#881C2D] dark:text-[#F2C14E]" />
              {isAr ? "محاكي الحجز الذري والحماية من تجاوز الحصة (Atomic Reservation Guard)" : "Atomic Quota Reservation Guard"}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isAr
                ? "يتحقق الخادم من توفر الحصة في دفتر الاستهلاك الذري (Usage Ledger). في حال تجاوز الحد، يُعاد كود 503 QUOTA_EXCEEDED مع رأس Retry-After بسياسة Fail-Closed."
                : "The server checks quota availability against the atomic usage ledger. If exhausted, it returns 503 QUOTA_EXCEEDED with Retry-After header under Fail-Closed policy."}
            </p>

            <div className="flex flex-col sm:flex-row items-end gap-3 max-w-xl">
              <div className="flex-1 w-full space-y-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {isAr ? "نوع المورد المستهدف:" : "Target Resource:"}
                </label>
                <select
                  aria-label={isAr ? "نوع المورد المستهدف" : "Target Resource"}
                  value={simQuotaType}
                  onChange={(e) => setSimQuotaType(e.target.value as any)}
                  className="min-h-[44px] w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                >
                  <option value="invoices_per_month">{isAr ? "فواتير شهرية (invoices_per_month)" : "Invoices per Month"}</option>
                  <option value="api_requests_per_hour">{isAr ? "طلبات API بالساعة (api_requests_per_hour)" : "API Requests per Hour"}</option>
                </select>
              </div>

              <div className="w-full sm:w-36 space-y-1">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {isAr ? "الكمية المطلوبة:" : "Requested Units:"}
                </label>
                <input
                  type="number"
                  aria-label={isAr ? "الكمية المطلوبة" : "Requested Units"}
                  data-testid="quota-sim-amount-input"
                  value={simQuotaAmount}
                  onChange={(e) => setSimQuotaAmount(e.target.value)}
                  className="min-h-[44px] w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                />
              </div>

              <button
                type="button"
                data-testid="quota-sim-reserve-btn"
                onClick={handleReserveQuota}
                className="min-h-[44px] w-full sm:w-auto px-5 py-2 rounded-md font-semibold text-xs sm:text-sm bg-[#881C2D] text-white hover:bg-[#6B1221] transition-colors"
              >
                {isAr ? "اختبار الحجز الذري" : "Test Atomic Reservation"}
              </button>
            </div>

            {simReservationResult && (
              <div
                className={`p-3 rounded-md text-xs font-mono flex items-center gap-2 ${
                  simReservationResult.ok
                    ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                    : "bg-red-50 text-red-800 dark:bg-red-950/30 dark:text-red-300 border border-red-200 dark:border-red-800"
                }`}
              >
                {simReservationResult.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
                <span>{simReservationResult.message}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 4: Custom Fields */}
      {activeTab === "custom_fields" && (
        <div className="space-y-6" data-testid="studio-custom-fields-panel">
          {/* Add Field Form */}
          <form onSubmit={handleAddCustomField} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Plus className="w-5 h-5 text-[#881C2D] dark:text-[#F2C14E]" />
              {isAr ? "إضافة حقل مخصص جديد (Type-Safe Custom Field)" : "Add Type-Safe Custom Field"}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isAr
                ? "الحقول المخصصة تدعم الأنواع المحددة فقط وتمنع أرقام الفاصلة العائمة (Zero Float) لضمان الدقة المحاسبية وحماية PII."
                : "Custom fields support strict types with Zero Float/Double to prevent precision loss and protect PII."}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">{isAr ? "الكيان المستهدف:" : "Target Entity:"}</label>
                <select
                  aria-label={isAr ? "الكيان المستهدف" : "Target Entity"}
                  value={newFieldTarget}
                  onChange={(e) => setNewFieldTarget(e.target.value)}
                  className="min-h-[44px] w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                >
                  <option value="customer">{isAr ? "العميل (customer)" : "Customer"}</option>
                  <option value="supplier">{isAr ? "المورد (supplier)" : "Supplier"}</option>
                  <option value="item">{isAr ? "الصنف (item)" : "Item"}</option>
                  <option value="invoice">{isAr ? "الفاتورة (invoice)" : "Invoice"}</option>
                  <option value="journal_entry">{isAr ? "القيد اليومي (journal_entry)" : "Journal Entry"}</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">{isAr ? "مفتاح الحقل (Key):" : "Field Key:"}</label>
                <input
                  type="text"
                  aria-label={isAr ? "مفتاح الحقل (Key)" : "Field Key"}
                  value={newFieldKey}
                  onChange={(e) => setNewFieldKey(e.target.value)}
                  placeholder="e.g. customs_tariff_code"
                  className="min-h-[44px] w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">{isAr ? "الاسم العربي:" : "Arabic Label:"}</label>
                <input
                  type="text"
                  aria-label={isAr ? "الاسم العربي" : "Arabic Label"}
                  value={newFieldLabelAr}
                  onChange={(e) => setNewFieldLabelAr(e.target.value)}
                  placeholder="مثال: بند التعريفة الجمركية"
                  className="min-h-[44px] w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">{isAr ? "نوع البيانات:" : "Data Type:"}</label>
                <select
                  aria-label={isAr ? "نوع البيانات" : "Data Type"}
                  value={newFieldType}
                  onChange={(e) => setNewFieldType(e.target.value as any)}
                  className="min-h-[44px] w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                >
                  <option value="STRING">STRING</option>
                  <option value="INTEGER">INTEGER</option>
                  <option value="BOOLEAN">BOOLEAN</option>
                  <option value="DATE">DATE</option>
                  <option value="DECIMAL_SCALED">DECIMAL_SCALED (Safe Money/Quantity)</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
              <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={newFieldPii}
                  onChange={(e) => setNewFieldPii(e.target.checked)}
                  className="rounded border-slate-300 text-[#881C2D] focus:ring-[#881C2D]"
                />
                <span>{isAr ? "حقل حساس للخصوصية (PII Masking) يُخفى لغير المخولين" : "Mark as PII (Mask for unauthorized viewers)"}</span>
              </label>

              {newFieldType === "DECIMAL_SCALED" && (
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                  <span>{isAr ? "مقياس المنازل العشرية (Scale):" : "Decimal Scale:"}</span>
                  <input
                    type="number"
                    min="0"
                    max="6"
                    value={newFieldScale}
                    onChange={(e) => setNewFieldScale(parseInt(e.target.value, 10))}
                    className="w-16 px-2 py-1 border rounded text-center font-mono"
                  />
                </div>
              )}

              <button
                type="submit"
                data-testid="add-custom-field-btn"
                className="min-h-[44px] px-5 py-2 rounded-md font-semibold text-xs sm:text-sm bg-[#881C2D] text-white hover:bg-[#6B1221] transition-colors"
              >
                {isAr ? "حفظ الحقل المخصص" : "Save Custom Field"}
              </button>
            </div>
          </form>

          {/* Existing Fields List */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right sm:text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300">
                    <th className="p-3 font-semibold">{isAr ? "الكيان المستهدف" : "Entity"}</th>
                    <th className="p-3 font-semibold">{isAr ? "المفتاح (Key)" : "Key"}</th>
                    <th className="p-3 font-semibold">{isAr ? "التسمية (عربي / English)" : "Label"}</th>
                    <th className="p-3 font-semibold">{isAr ? "النوع المحاسبي" : "Type"}</th>
                    <th className="p-3 font-semibold">{isAr ? "حماية PII" : "PII Status"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {customFields.map((cf) => (
                    <tr key={cf.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="p-3 font-semibold text-slate-900 dark:text-white capitalize">{cf.entityType}</td>
                      <td className="p-3 font-mono text-slate-600 dark:text-slate-400">{cf.key}</td>
                      <td className="p-3 text-slate-800 dark:text-slate-200">{isAr ? cf.labelAr : cf.labelEn}</td>
                      <td className="p-3 font-mono">
                        <span className="px-2 py-0.5 rounded text-[11px] bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          {cf.type}{cf.scale !== undefined ? `(${cf.scale})` : ""}
                        </span>
                      </td>
                      <td className="p-3">
                        {cf.isPii ? (
                          <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300">
                            PII_PROTECTED
                          </span>
                        ) : (
                          <span className="text-slate-400 font-sans">{isAr ? "عام" : "Standard"}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Tab 5: Declarative Rules */}
      {activeTab === "rules" && (
        <div className="space-y-6" data-testid="studio-rules-panel">
          <div className="bg-blue-50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-900/40 rounded-lg p-4 flex items-start gap-3">
            <Shield className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
            <div className="text-sm">
              <span className="font-bold text-blue-900 dark:text-blue-200">
                {isAr ? "محرك القواعد التعريفي المعزول (AST Sandboxing):" : "AST Sandboxing Rule Engine:"}
              </span>{" "}
              <span className="text-blue-800 dark:text-blue-300">
                {isAr
                  ? "القواعد تُكتب بصيغة تعبيرية آمنة (AST Nodes). يُحظر تماماً استخدام eval() أو الدوال الديناميكية أو استدعاءات الشبكة أو الحلقات البرمجية غير المحدودة لضمان أمان النظام واستقراره."
                  : "Rules are written in safe AST representation. Strict ban on eval(), dynamic execution, network calls, or loops to ensure server stability."}
              </span>
            </div>
          </div>

          {/* Interactive Rule Simulator */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Play className="w-5 h-5 text-[#881C2D] dark:text-[#F2C14E]" />
              {isAr ? "محاكي تقييم القواعد (Rule Evaluation Sandbox)" : "Rule Evaluation Sandbox"}
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  {isAr ? "مدخلات المعاملة (Transaction Context JSON):" : "Transaction Context JSON:"}
                </label>
                <textarea
                  data-testid="rule-sim-payload"
                  value={simRulePayload}
                  onChange={(e) => setSimRulePayload(e.target.value)}
                  rows={5}
                  className="w-full p-3 font-mono text-xs border border-slate-200 dark:border-slate-700 rounded-md bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {isAr ? "القاعدة النشطة للتجربة:" : "Active Test Rule:"}
                </div>
                <div className="p-3 bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 rounded-md text-xs font-mono space-y-1">
                  <div className="text-purple-600 dark:text-purple-400 font-bold">RULE: VIP_HIGH_VALUE_DISCOUNT</div>
                  <div className="text-slate-600 dark:text-slate-400">WHEN: (amount_scaled &gt; 5,000,000) AND (customer_tier == "VIP")</div>
                  <div className="text-emerald-600 dark:text-emerald-400">THEN: REQUIRE_SUPERVISOR_APPROVAL</div>
                </div>

                <button
                  type="button"
                  data-testid="eval-rule-btn"
                  onClick={handleTestRule}
                  className="min-h-[44px] w-full px-4 py-2 rounded-md font-semibold text-xs sm:text-sm bg-[#881C2D] text-white hover:bg-[#6B1221] transition-colors"
                >
                  {isAr ? "تقييم القاعدة عبر محرك AST" : "Evaluate Rule via AST"}
                </button>
              </div>
            </div>

            {ruleSimResult && (
              <div className="p-3 bg-slate-50 dark:bg-slate-800 rounded-md text-xs font-mono text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
                {ruleSimResult}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 6: Regional Compliance Packs */}
      {activeTab === "compliance" && (
        <div className="space-y-6" data-testid="studio-compliance-panel">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {compliancePacks.map((pack) => (
              <div key={pack.code} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4 flex flex-col justify-between">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                      {pack.country}
                    </span>
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded ${
                        pack.enabled
                          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300"
                          : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                      }`}
                    >
                      {pack.enabled ? (isAr ? "مفعّل" : "Active") : (isAr ? "معطّل" : "Disabled")}
                    </span>
                  </div>
                  <h4 className="font-bold text-slate-900 dark:text-white text-sm">{isAr ? pack.nameAr : pack.nameEn}</h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{pack.note}</p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setCompliancePacks((prev) =>
                      prev.map((p) => (p.code === pack.code ? { ...p, enabled: !p.enabled } : p))
                    );
                  }}
                  className={`min-h-[44px] w-full px-4 py-2 rounded-md text-xs font-semibold transition-colors ${
                    pack.enabled
                      ? "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200"
                      : "bg-[#881C2D] text-white hover:bg-[#6B1221]"
                  }`}
                >
                  {pack.enabled ? (isAr ? "تعطيل الحزمة" : "Disable Pack") : (isAr ? "تفعيل الحزمة" : "Enable Pack")}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 7: Device Trust Management */}
      {activeTab === "devices" && (
        <div className="space-y-6" data-testid="studio-devices-panel">
          <div className="bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/40 rounded-lg p-4 flex items-start gap-3">
            <Smartphone className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div className="text-sm">
              <span className="font-bold text-emerald-900 dark:text-emerald-200">
                {isAr ? "هوية وثقة الأجهزة (Hardware Keystore ECDSA P-256):" : "Hardware Device Trust (ECDSA P-256):"}
              </span>{" "}
              <span className="text-emerald-800 dark:text-emerald-300">
                {isAr
                  ? "تسجيل الأجهزة يتم عبر مفاتيح أجهزة مشفرة عتادياً. يتم التحقق من صحة المعاملات الميدانية عبر التوقيع الرقمي لمنع انتحال الهوية وضمان سلامة البيانات."
                  : "Devices authenticate via hardware-backed ECDSA P-256 keys with challenge-response verification for secure field operations."}
              </span>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-right sm:text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300">
                    <th className="p-3 font-semibold">{isAr ? "اسم الجهاز" : "Device Name"}</th>
                    <th className="p-3 font-semibold">{isAr ? "الموديل" : "Model"}</th>
                    <th className="p-3 font-semibold">{isAr ? "بصمة المفتاح العام" : "Key Fingerprint"}</th>
                    <th className="p-3 font-semibold">{isAr ? "الحالة" : "Trust Status"}</th>
                    <th className="p-3 font-semibold">{isAr ? "إصدار التطبيق" : "App Version"}</th>
                    <th className="p-3 font-semibold">{isAr ? "تاريخ التسجيل" : "Enrolled At"}</th>
                    <th className="p-3 font-semibold">{isAr ? "الإجراءات" : "Actions"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {devices.map((dev) => (
                    <tr key={dev.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="p-3 font-bold text-slate-900 dark:text-white">{dev.name}</td>
                      <td className="p-3 font-mono text-slate-600 dark:text-slate-400">{dev.model}</td>
                      <td className="p-3 font-mono text-slate-700 dark:text-slate-300">{dev.keyFingerprint}</td>
                      <td className="p-3">
                        <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300">
                          {dev.status}
                        </span>
                      </td>
                      <td className="p-3 font-mono text-slate-600 dark:text-slate-400">{dev.version}</td>
                      <td className="p-3 text-slate-500">{dev.enrolledAt}</td>
                      <td className="p-3">
                        <button
                          type="button"
                          onClick={() => {
                            setDevices((prev) => prev.filter((d) => d.id !== dev.id));
                          }}
                          className="min-h-[44px] px-3 py-1 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 rounded font-semibold transition-colors"
                        >
                          {isAr ? "إلغاء الثقة (Revoke)" : "Revoke"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
