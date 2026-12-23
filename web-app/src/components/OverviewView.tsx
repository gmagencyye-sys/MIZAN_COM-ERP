import React, { useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Bell,
  BookOpen,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  FilePlus2,
  Lock,
  LogIn,
  LogOut,
  PackagePlus,
  ReceiptText,
  RefreshCw,
  Scale,
  Settings,
  UserPlus,
  Wallet,
  Warehouse,
} from "lucide-react";
import type { Dictionary, LocaleCode } from "../domain/i18n";
import type { WorkspaceSectionId } from "../domain/modulesCatalog";
import type { ActiveTenantContext } from "../domain/onlineOnlyGuard";
import type { AuthSessionSnapshot } from "../auth/firebaseAuth";
import { formatMinorBigInt } from "../domain/monetary";
import {
  computeExecutiveAnalytics,
  computeExecutiveKpis,
  getRoleFocusMetadata,
  resolveRoleDashboardFocus,
} from "../domain/executiveMetrics";
import { ExecutiveChartsPanel } from "./ui/ExecutiveChartsPanel";
import { MizanBrandLogo } from "./ui/MizanBrandLogo";
import type {
  Batch3ExpenseClaim,
  EntityContextData,
  MeWorkspacesResult,
  O2cSalesInvoice,
  P2pSupplierInvoice,
  SubledgerReconciliationReport,
} from "../api/mizanApiClient";

export type QuickActionId =
  | "new-sales-invoice"
  | "new-journal-entry"
  | "new-cash-receipt"
  | "add-customer"
  | "add-item"
  | "stock-movement"
  | "review-coa"
  | "setup-entity"
  | "open-approvals"
  | "open-notifications"
  | "open-reconciliation";

interface OverviewViewProps {
  readonly locale: LocaleCode;
  readonly dict: Dictionary;
  readonly apiBaseUrl: string;
  readonly isOnline?: boolean;
  readonly authSession: AuthSessionSnapshot;
  readonly authError: string | null;
  readonly authBusy: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly entityContext?: EntityContextData | null;
  readonly meWorkspaces?: MeWorkspacesResult | null;
  readonly salesInvoices?: readonly O2cSalesInvoice[];
  readonly supplierInvoices?: readonly P2pSupplierInvoice[];
  readonly expenses?: readonly Batch3ExpenseClaim[];
  readonly reconciliationReport?: SubledgerReconciliationReport | null;
  readonly customersCount?: number;
  readonly suppliersCount?: number;
  readonly itemsCount?: number;
  readonly unreadNotificationsCount?: number;
  readonly pendingApprovalsCount?: number;
  readonly isSyncing: boolean;
  readonly lastSyncMessage: string | null;
  readonly lastSyncedAtUtc?: string | null;
  readonly onUpdateConfig: (next: {
    apiBaseUrl: string;
    tenantContext: ActiveTenantContext;
  }) => void;
  readonly onSignInEmail: (email: string, password: string) => Promise<void>;
  readonly onSignUpEmail?: (email: string, password: string) => Promise<void>;
  readonly onSignInGoogle?: () => Promise<void>;
  readonly onSendPasswordReset?: (email: string) => Promise<{ ok: boolean; message: string }>;
  readonly onSignOut: () => Promise<void>;
  readonly onTriggerSync: () => void;
  readonly onNavigateSection: (section: WorkspaceSectionId) => void;
  readonly onQuickAction?: (action: QuickActionId) => void;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  locale,
  dict,
  apiBaseUrl,
  isOnline = true,
  authSession,
  authError,
  authBusy,
  tenantContext,
  entityContext = null,
  meWorkspaces = null,
  salesInvoices = [],
  supplierInvoices = [],
  expenses = [],
  reconciliationReport = null,
  customersCount = 0,
  suppliersCount = 0,
  itemsCount = 0,
  unreadNotificationsCount = 0,
  pendingApprovalsCount = 0,
  isSyncing,
  lastSyncMessage,
  lastSyncedAtUtc = null,
  onSignInEmail,
  onSignUpEmail,
  onSignInGoogle,
  onSendPasswordReset,
  onSignOut,
  onTriggerSync,
  onNavigateSection,
  onQuickAction,
}) => {
  const isAr = locale === "ar";
  const [isSignUp, setIsSignUp] = useState(false);
  const [isResetMode, setIsResetMode] = useState(false);
  const [resetNotice, setResetNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [useRoleFocus, setUseRoleFocus] = useState(true);

  const ArrowIcon = isAr ? ArrowLeft : ArrowRight;

  const hasEntity = Boolean(
    tenantContext.accountingEntityId.trim() ||
      (meWorkspaces && meWorkspaces.workspaces.some((w) => w.entities.length > 0))
  );

  const activePeriodLabel = useMemo(() => {
    if (!tenantContext.fiscalPeriodId) return isAr ? "غير محددة" : "Not selected";
    const found = entityContext?.fiscal_periods.find(
      (p) => p.id === tenantContext.fiscalPeriodId
    );
    if (found) return found.period_code;
    return isAr ? "الفترة الحالية" : "Active period";
  }, [entityContext?.fiscal_periods, tenantContext.fiscalPeriodId, isAr]);

  const entityDisplayName =
    tenantContext.accountingEntityName ||
    entityContext?.accounting_entity_name ||
    (isAr ? "لم يتم اختيار منشأة بعد" : "No company selected yet");

  const currencyLabel = tenantContext.currencyCode
    ? tenantContext.currencyCode
    : isAr
      ? "غير محددة"
      : "Not set";

  const connectionStatusLabel = !isOnline
    ? isAr
      ? "غير متصل"
      : "Offline"
    : !authSession.signedIn
      ? isAr
        ? "يلزم تسجيل الدخول"
        : "Sign-in required"
      : !apiBaseUrl.trim()
        ? isAr
          ? "بانتظار ربط الخادم"
          : "Pending setup"
        : isAr
          ? "متصل"
          : "Connected";

  const kpis = useMemo(
    () =>
      computeExecutiveKpis({
        currencyCode: tenantContext.currencyCode,
        currencyScale: tenantContext.currencyScale,
        salesInvoices,
        supplierInvoices,
        expenses,
        reconciliationReport,
        customersCount,
        suppliersCount,
        itemsCount,
      }),
    [
      tenantContext.currencyCode,
      tenantContext.currencyScale,
      salesInvoices,
      supplierInvoices,
      expenses,
      reconciliationReport,
      customersCount,
      suppliersCount,
      itemsCount,
    ]
  );

  const analytics = useMemo(
    () =>
      computeExecutiveAnalytics({
        kpis,
        salesInvoices,
        supplierInvoices,
        expenses,
      }),
    [kpis, salesInvoices, supplierInvoices, expenses]
  );

  const detectedRoleFocus = useMemo(
    () => resolveRoleDashboardFocus(tenantContext.actorRoleCode),
    [tenantContext.actorRoleCode]
  );
  const activeRoleFocus = useRoleFocus ? detectedRoleFocus : "executive";
  const roleMeta = useMemo(
    () => getRoleFocusMetadata(activeRoleFocus, locale),
    [activeRoleFocus, locale]
  );

  const formatKpiMoney = (minor: bigint | null): string => {
    if (minor === null) return "0";
    if (!kpis.currencyCode || kpis.currencyScale === null) {
      return minor === 0n ? "0" : minor.toString();
    }
    return formatMinorBigInt(minor, kpis.currencyScale, kpis.currencyCode);
  };

  const triggerQuickAction = (action: QuickActionId, fallbackSection: WorkspaceSectionId) => {
    if (onQuickAction) {
      onQuickAction(action);
      return;
    }
    onNavigateSection(fallbackSection);
  };

  const setupSteps = [
    {
      num: "1",
      title: isAr ? "إنشاء المنشأة وتحديد العملة" : "Create your company & currency",
      desc: isAr
        ? "اختر اسم المنشأة ونمط العمل وعملتك الأساسية لتهيئة الدفاتر تلقائياً."
        : "Set your company name, business mode, and base currency to initialize ledgers.",
      actionLabel: isAr ? "تهيئة المنشأة" : "Set up company",
      done: hasEntity,
      onClick: () => triggerQuickAction("setup-entity", "onboarding"),
    },
    {
      num: "2",
      title: isAr ? "مراجعة دليل الحسابات" : "Review chart of accounts",
      desc: isAr
        ? "تأكد من توافق حسابات الأصول والإيرادات والمصروفات مع نشاطك."
        : "Confirm asset, revenue, and expense accounts fit your business.",
      actionLabel: isAr ? "دليل الحسابات" : "Open accounts",
      done: Boolean(entityContext && entityContext.ledger_accounts.length > 0),
      onClick: () => triggerQuickAction("review-coa", "ledger"),
    },
    {
      num: "3",
      title: isAr ? "إضافة عميل أو صنف" : "Add a customer or item",
      desc: isAr
        ? "أضف أول عميل أو صنف مخزني لتصبح جاهزاً للفوترة والمبيعات."
        : "Add your first customer or inventory item to start selling.",
      actionLabel: isAr ? "إضافة عميل" : "Add customer",
      done: customersCount > 0 || itemsCount > 0,
      onClick: () => triggerQuickAction("add-customer", "commercial"),
    },
    {
      num: "4",
      title: isAr ? "إصدار أول فاتورة أو قيد" : "Issue first invoice or journal",
      desc: isAr
        ? "ابدأ تسجيل عملياتك اليومية ومتابعة الأرصدة والتقارير فوراً."
        : "Start recording daily operations and track balances live.",
      actionLabel: isAr ? "فاتورة جديدة" : "New invoice",
      done: salesInvoices.length > 0 || supplierInvoices.length > 0,
      onClick: () => triggerQuickAction("new-sales-invoice", "commercial"),
    },
  ];

  const showGuidedSetup = !hasEntity || !kpis.hasAnyOperationalData;

  const urgentItems = [
    {
      id: "unread-notifications",
      label: isAr ? "إشعارات غير مقروءة" : "Unread notifications",
      count: unreadNotificationsCount,
      hint: isAr
        ? "تنبيهات المخزون والصلاحية والأمان"
        : "Inventory, expiry, and security alerts",
      onClick: () => triggerQuickAction("open-notifications", "notifications"),
      icon: Bell,
    },
    {
      id: "pending-approvals",
      label: isAr ? "اعتمادات بانتظار المراجعة" : "Approvals pending review",
      count: pendingApprovalsCount,
      hint: isAr
        ? "مستندات تتطلب موافقة المسؤول"
        : "Documents waiting for manager sign-off",
      onClick: () => triggerQuickAction("open-approvals", "governance"),
      icon: ClipboardCheck,
    },
    {
      id: "draft-sales",
      label: isAr ? "فواتير مبيعات مسودة" : "Draft sales invoices",
      count: kpis.draftSalesCount,
      hint: isAr
        ? "فواتير جاهزة للمراجعة والترحيل"
        : "Invoices ready to review and post",
      onClick: () => triggerQuickAction("new-sales-invoice", "commercial"),
      icon: ReceiptText,
    },
    {
      id: "draft-bills",
      label: isAr ? "فواتير شراء مسودة" : "Draft supplier bills",
      count: kpis.draftSupplierInvoiceCount,
      hint: isAr
        ? "مشتريات لم تُعتمد بعد"
        : "Supplier invoices awaiting posting",
      onClick: () => onNavigateSection("inventory"),
      icon: Warehouse,
    },
    {
      id: "submitted-expenses",
      label: isAr ? "مطالبات مصروفات مرسلة" : "Submitted expense claims",
      count: kpis.submittedExpensesCount,
      hint: isAr
        ? "مصروفات بانتظار الاعتماد والصرف"
        : "Expenses waiting for approval",
      onClick: () => onNavigateSection("expenses"),
      icon: Wallet,
    },
    {
      id: "reconciliation-issues",
      label: isAr ? "دفاتر تحتاج مطابقة" : "Subledgers needing reconciliation",
      count: kpis.unreconciledSubledgersCount,
      hint: isAr
        ? "مراجعة الفروق مع الأستاذ العام"
        : "Review variances against general ledger",
      onClick: () => triggerQuickAction("open-reconciliation", "reconciliation"),
      icon: Scale,
    },
  ];

  const totalUrgentCount = urgentItems.reduce((acc, item) => acc + item.count, 0);

  return (
    <div data-testid="executive-dashboard" className="space-y-8">
      {/* Executive Welcome & Context Header */}
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-2 min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
              <Building2 className="w-4 h-4 text-[#881C2D] dark:text-[#F06478] shrink-0" />
              <span className="truncate max-w-xs sm:max-w-md">{entityDisplayName}</span>
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <span>
              {dict.contextPeriod}: <strong className="font-semibold text-slate-800 dark:text-slate-200">{activePeriodLabel}</strong>
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <span>
              {isAr ? "العملة" : "Currency"}: <strong className="font-semibold text-slate-800 dark:text-slate-200">{currencyLabel}</strong>
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
            <span
              className={`font-medium ${
                !isOnline
                  ? "text-rose-700 dark:text-rose-400"
                  : !authSession.signedIn
                    ? "text-amber-700 dark:text-amber-400"
                    : "text-emerald-700 dark:text-emerald-400"
              }`}
            >
              {connectionStatusLabel}
            </span>
          </div>

          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
            {isAr ? "لوحة القيادة التنفيذية" : "Executive Dashboard"}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl">
            {roleMeta.subtitle}
          </p>
          {lastSyncedAtUtc && (
            <div
              data-testid="overview-last-sync-time"
              className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5"
            >
              <span>{isAr ? "آخر مزامنة ناجحة من الخادم:" : "Last successful server sync:"}</span>
              <span dir="ltr" className="font-mono-tabular font-semibold text-slate-700 dark:text-slate-200">
                {lastSyncedAtUtc.replace("T", " ").slice(0, 19)} UTC
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 shrink-0 w-full sm:w-auto">
          <button
            type="button"
            data-testid="dashboard-role-focus-toggle"
            onClick={() => setUseRoleFocus((prev) => !prev)}
            className="w-full sm:w-auto min-h-[44px] lg:min-h-[40px] inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold whitespace-nowrap"
          >
            <span>
              {useRoleFocus && detectedRoleFocus !== "executive"
                ? isAr
                  ? "عرض شامل"
                  : "Full View"
                : isAr
                  ? "حسب دوري"
                  : "Role Focus"}
            </span>
          </button>
          {authSession.signedIn && (
            <button
              type="button"
              onClick={() => {
                void onSignOut();
              }}
              disabled={authBusy}
              className="w-full sm:w-auto min-h-[44px] lg:min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-medium whitespace-nowrap"
            >
              <LogOut className="w-4 h-4" />
              <span>{isAr ? "تسجيل الخروج" : "Sign Out"}</span>
            </button>
          )}
          <button
            type="button"
            data-testid="dashboard-refresh-btn"
            onClick={onTriggerSync}
            disabled={isSyncing || !isOnline || !authSession.signedIn}
            className="w-full sm:w-auto min-h-[44px] lg:min-h-[40px] inline-flex items-center justify-center gap-2 px-5 py-2 rounded-md bg-[#881C2D] hover:bg-[#6B1221] disabled:opacity-50 text-white text-sm font-semibold whitespace-nowrap transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${isSyncing ? "animate-spin" : ""}`} />
            <span>{dict.connectAndRefresh}</span>
          </button>
        </div>
      </section>

      {lastSyncMessage && (
        <div
          role="status"
          className="px-4 py-3 rounded-lg bg-slate-100/80 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-700 dark:text-slate-300"
        >
          {lastSyncMessage}
        </div>
      )}

      {/* Commercial Authentication Panel (Shown prominently when signed out) */}
      {!authSession.signedIn && (
        <section className="bg-white dark:bg-[#1A222E] border border-[#E6E2DB] dark:border-[#293444] rounded-xl overflow-hidden">
          <div className="bg-[#881C2D] dark:bg-[#5A1220] px-6 py-4 border-b-2 border-[#F2C14E] flex flex-wrap items-center justify-between gap-3">
            <MizanBrandLogo
              variant="horizontal"
              size="md"
              onDark
              showTagline
              tagline={dict.appSubtitle}
            />
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F2C14E]">
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isAr ? "اتصال محمي" : "Secure Access"}</span>
            </span>
          </div>
          <div className="p-6 lg:p-8 max-w-xl space-y-6">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-lg bg-[#FCEBEF] dark:bg-[#5A1220] text-[#881C2D] dark:text-[#F06478] shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h2 className="text-lg font-bold text-[#1D2430] dark:text-[#F4F3F1]">
                  {isSignUp ? dict.signUpTitle : dict.signInTitle}
                </h2>
                <p className="text-sm text-[#525C6A] dark:text-[#B4BCC8]">
                  {isAr
                    ? "سجّل الدخول بحساب العمل الخاص بك للوصول الآمن إلى بيانات منشأتك ودفاترك المحاسبية."
                    : "Sign in with your business account to securely access your company books and records."}
                </p>
              </div>
            </div>

            {!authSession.configured ? (
              <div
                role="alert"
                data-testid="auth-unconfigured-notice"
                className="p-4 rounded-md bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-sm text-amber-900 dark:text-amber-200 space-y-2"
              >
                <p className="font-semibold">
                  {isAr
                    ? "خدمة تسجيل الدخول غير مفعّلة في هذه البيئة حالياً."
                    : "Sign-in is not enabled in this environment yet."}
                </p>
                <p className="text-sm text-amber-800 dark:text-amber-300">
                  {isAr
                    ? "يرجى التواصل مع مسؤول النظام لاستكمال إعداد الحسابات أو مراجعة الإعدادات."
                    : "Please contact your system administrator to complete setup or check Settings."}
                </p>
                <button
                  type="button"
                  onClick={() => onNavigateSection("settings")}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-amber-950 dark:text-amber-100 underline underline-offset-4"
                >
                  <Settings className="w-4 h-4" />
                  <span>{isAr ? "فتح الإعدادات" : "Open Settings"}</span>
                </button>
              </div>
            ) : isResetMode ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!onSendPasswordReset) return;
                  void onSendPasswordReset(email).then((res) => setResetNotice(res));
                }}
                className="space-y-4"
              >
                <div className="space-y-1.5">
                  <label
                    htmlFor="mizan-auth-reset-email"
                    className="block text-sm font-semibold text-slate-800 dark:text-slate-200"
                  >
                    {isAr ? "البريد الإلكتروني لاستعادة كلمة المرور" : "Account Email Address"}
                  </label>
                  <input
                    id="mizan-auth-reset-email"
                    type="email"
                    data-testid="auth-email-input"
                    dir="ltr"
                    required
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@company.com"
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#881C2D] dark:focus:ring-[#F06478]"
                  />
                </div>

                {resetNotice && (
                  <div
                    role="status"
                    data-testid="auth-reset-notice"
                    className={`p-3 rounded-md border text-sm break-words ${
                      resetNotice.ok
                        ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200"
                        : "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200"
                    }`}
                  >
                    {resetNotice.message}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                  <button
                    type="submit"
                    data-testid="auth-reset-submit-btn"
                    disabled={authBusy || !isOnline || !onSendPasswordReset}
                    className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-md bg-[#881C2D] hover:bg-[#6B1221] disabled:opacity-50 text-white text-sm font-semibold transition-colors"
                  >
                    <span>
                      {authBusy
                        ? isAr
                          ? "جارٍ الإرسال..."
                          : "Sending..."
                        : isAr
                          ? "إرسال رابط إعادة التعيين"
                          : "Send Reset Link"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsResetMode(false);
                      setResetNotice(null);
                    }}
                    className="min-h-[44px] lg:min-h-[36px] inline-flex items-center justify-center text-sm text-[#881C2D] hover:underline dark:text-[#F06478] font-medium"
                  >
                    {isAr ? "العودة لتسجيل الدخول" : "Back to Sign In"}
                  </button>
                </div>
              </form>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (isSignUp && onSignUpEmail) {
                    void onSignUpEmail(email, password).then(() => setPassword(""));
                  } else {
                    void onSignInEmail(email, password).then(() => setPassword(""));
                  }
                }}
                className="space-y-4"
              >
                <div className="space-y-1.5">
                  <label
                    htmlFor="mizan-auth-email"
                    className="block text-sm font-semibold text-slate-800 dark:text-slate-200"
                  >
                    {isAr ? "البريد الإلكتروني" : "Email address"}
                  </label>
                  <input
                    id="mizan-auth-email"
                    type="email"
                    data-testid="auth-email-input"
                    dir="ltr"
                    required
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@company.com"
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#881C2D] dark:focus:ring-[#F06478]"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="mizan-auth-password"
                      className="block text-sm font-semibold text-slate-800 dark:text-slate-200"
                    >
                      {isAr ? "كلمة المرور" : "Password"}
                    </label>
                    {!isSignUp && onSendPasswordReset && (
                      <button
                        type="button"
                        data-testid="auth-forgot-password-btn"
                        onClick={() => {
                          setIsResetMode(true);
                          setResetNotice(null);
                        }}
                        className="min-h-[44px] lg:min-h-[36px] inline-flex items-center text-xs font-medium text-[#881C2D] hover:underline dark:text-[#F06478]"
                      >
                        {isAr ? "نسيت كلمة المرور؟" : "Forgot password?"}
                      </button>
                    )}
                  </div>
                  <input
                    id="mizan-auth-password"
                    type="password"
                    data-testid="auth-password-input"
                    dir="ltr"
                    required
                    autoComplete={isSignUp ? "new-password" : "current-password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={isAr ? "أدخل كلمة المرور" : "Enter your password"}
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#881C2D] dark:focus:ring-[#F06478]"
                  />
                </div>

                {authError && (
                  <div
                    role="alert"
                    className="p-3 rounded-md bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-sm text-rose-800 dark:text-rose-200 break-words"
                  >
                    {authError}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                    <button
                      type="submit"
                      data-testid="auth-submit-btn"
                      disabled={authBusy}
                      className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-md bg-[#881C2D] hover:bg-[#6B1221] disabled:opacity-50 text-white text-sm font-semibold transition-colors"
                    >
                      <LogIn className="w-4 h-4" />
                      <span>
                        {authBusy
                          ? isAr
                            ? "جارٍ التحقق..."
                            : "Please wait..."
                          : isSignUp
                            ? dict.signUpTitle
                            : dict.signInTitle}
                      </span>
                    </button>

                    {onSignInGoogle && (
                      <button
                        type="button"
                        data-testid="auth-google-btn"
                        disabled={authBusy || !isOnline}
                        onClick={() => {
                          void onSignInGoogle();
                        }}
                        className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-slate-800 dark:text-slate-100 text-sm font-semibold transition-colors"
                      >
                        <span>{isAr ? "الدخول بحساب Google" : "Sign in with Google"}</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setIsSignUp((prev) => !prev)}
                    className="min-h-[44px] lg:min-h-[36px] inline-flex items-center justify-center text-sm text-[#881C2D] hover:underline dark:text-[#F06478] font-medium"
                  >
                    {isSignUp ? dict.toggleSignIn : dict.toggleSignUp}
                  </button>
                </div>
              </form>
            )}
          </div>
        </section>
      )}

      {/* Signed-in subtle confirmation for session verification & user clarity */}
      {authSession.signedIn && (
        <div
          data-testid="auth-signed-in"
          className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-700 dark:text-slate-300"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>
            {isAr ? "مرحباً" : "Signed in as"}{" "}
            <strong dir="ltr" className="font-semibold text-slate-900 dark:text-white">
              {authSession.displayName || authSession.email}
            </strong>
          </span>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
          <span
            className={
              authSession.emailVerified
                ? "text-emerald-700 dark:text-emerald-400 font-medium"
                : "text-amber-700 dark:text-amber-400 font-medium"
            }
          >
            {authSession.emailVerified ? dict.emailVerifiedBadge : dict.emailUnverifiedBadge}
          </span>
        </div>
      )}

      {/* Quick Daily Actions */}
      <section aria-labelledby="quick-actions-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="quick-actions-heading"
            className="text-base font-bold text-slate-900 dark:text-white"
          >
            {isAr ? "اختصارات المهام اليومية" : "Quick Actions"}
          </h2>
          <span
            data-testid="dashboard-role-focus-badge"
            className="text-xs font-medium text-[#881C2D] dark:text-[#F06478]"
          >
            {roleMeta.badgeLabel}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
          {(() => {
            const actionSpecs = {
              "new-sales-invoice": {
                testId: "quick-action-sales-invoice",
                section: "commercial" as WorkspaceSectionId,
                Icon: FilePlus2,
                label: isAr ? "فاتورة مبيعات جديدة" : "New Sales Invoice",
                primary: true,
              },
              "new-journal-entry": {
                testId: "quick-action-journal",
                section: "ledger" as WorkspaceSectionId,
                Icon: BookOpen,
                label: isAr ? "قيد يومية" : "Journal Entry",
                primary: false,
              },
              "new-cash-receipt": {
                testId: "quick-action-receipt",
                section: "commercial" as WorkspaceSectionId,
                Icon: Wallet,
                label: isAr ? "سند قبض" : "Cash Receipt",
                primary: false,
              },
              "add-customer": {
                testId: "quick-action-customer",
                section: "commercial" as WorkspaceSectionId,
                Icon: UserPlus,
                label: isAr ? "إضافة عميل" : "Add Customer",
                primary: false,
              },
              "add-item": {
                testId: "quick-action-item",
                section: "commercial" as WorkspaceSectionId,
                Icon: PackagePlus,
                label: isAr ? "إضافة صنف" : "Add Item",
                primary: false,
              },
              "stock-movement": {
                testId: "quick-action-stock-movement",
                section: "inventory" as WorkspaceSectionId,
                Icon: Warehouse,
                label: isAr ? "حركة مخزون" : "Stock Movement",
                primary: false,
              },
            };
            return roleMeta.prioritizedActions.map((actionKey, idx) => {
              const spec = actionSpecs[actionKey];
              const Icon = spec.Icon;
              const highlight = idx === 0;
              return (
                <button
                  key={actionKey}
                  type="button"
                  data-testid={spec.testId}
                  onClick={() => triggerQuickAction(actionKey, spec.section)}
                  className={
                    highlight
                      ? "flex flex-col items-start gap-2 p-4 rounded-lg bg-[#881C2D] hover:bg-[#6B1221] text-white text-start transition-colors border border-[#881C2D]"
                      : "flex flex-col items-start gap-2 p-4 rounded-lg bg-white dark:bg-[#1A222E] border border-[#E6E2DB] dark:border-[#293444] hover:border-[#881C2D] dark:hover:border-[#F06478] text-[#1D2430] dark:text-[#F4F3F1] text-start transition-colors"
                  }
                >
                  <Icon
                    className={`w-5 h-5 shrink-0 ${highlight ? "text-[#F2C14E]" : "text-[#881C2D] dark:text-[#F06478]"}`}
                  />
                  <span className="text-sm font-semibold">{spec.label}</span>
                </button>
              );
            });
          })()}
        </div>
      </section>

      {/* Executive KPI Summary Strip */}
      <section aria-labelledby="kpi-heading" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="kpi-heading" className="text-base font-bold text-slate-900 dark:text-white">
            {isAr ? "مؤشرات الأداء الرئيسية" : "Key Performance Indicators"}
          </h2>
          {!kpis.hasAnyOperationalData && (
            <span className="text-sm text-slate-500 dark:text-slate-400">
              {isAr
                ? "لا توجد حركات مالية بعد — ستظهر الأرقام الحقيقية تلقائياً عند تسجيل العمليات."
                : "No transactions yet — real figures will appear automatically as you record entries."}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {roleMeta.prioritizedKpis.map((kpiKey) => {
            if (kpiKey === "sales") {
              return (
                <div
                  key="sales"
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-2"
                >
                  <div className="text-sm font-medium text-slate-600 dark:text-slate-400">
                    {isAr ? "المبيعات المرحلة" : "Posted Sales"}
                  </div>
                  <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums" dir="ltr">
                    {formatKpiMoney(kpis.postedSalesTotalMinor)}
                  </div>
                  <div className="text-sm text-slate-500 dark:text-slate-400 tabular-nums">
                    {kpis.postedSalesCount} {isAr ? "فاتورة مرحلة" : "posted"}
                    {" · "}
                    {isAr ? "المستحق:" : "Open:"} {formatKpiMoney(kpis.openReceivablesMinor)}
                  </div>
                </div>
              );
            }
            if (kpiKey === "payables") {
              return (
                <div
                  key="payables"
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-2"
                >
                  <div className="text-sm font-medium text-slate-600 dark:text-slate-400">
                    {isAr ? "مستحقات الموردين" : "Open Payables"}
                  </div>
                  <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums" dir="ltr">
                    {formatKpiMoney(kpis.openPayablesMinor)}
                  </div>
                  <div className="text-sm text-slate-500 dark:text-slate-400 tabular-nums">
                    {kpis.postedSupplierInvoiceCount} {isAr ? "فاتورة شراء" : "bills posted"}
                    {" · "}
                    {suppliersCount} {isAr ? "مورد" : "suppliers"}
                  </div>
                </div>
              );
            }
            if (kpiKey === "liquidity") {
              return (
                <div
                  key="liquidity"
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-2"
                >
                  <div className="text-sm font-medium text-slate-600 dark:text-slate-400">
                    {isAr ? "السيولة النقدية والبنكية" : "Cash & Bank Liquidity"}
                  </div>
                  <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums" dir="ltr">
                    {formatKpiMoney(kpis.cashAndBankMinor)}
                  </div>
                  <div className="text-sm text-slate-500 dark:text-slate-400">
                    {kpis.cashAndBankMinor === null
                      ? isAr
                        ? "اضغط تحديث البيانات لقراءة الرصيد الفعلي"
                        : "Refresh data to read current balance"
                      : isAr
                        ? "وفق آخر مطابقة من الخادم"
                        : "Based on latest server reconciliation"}
                  </div>
                </div>
              );
            }
            return (
              <div
                key="inventory"
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-2"
              >
                <div className="text-sm font-medium text-slate-600 dark:text-slate-400">
                  {isAr ? "قيمة المخزون والأصناف" : "Inventory Valuation"}
                </div>
                <div className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums" dir="ltr">
                  {formatKpiMoney(kpis.inventoryValueMinor)}
                </div>
                <div className="text-sm text-slate-500 dark:text-slate-400 tabular-nums">
                  {itemsCount} {isAr ? "صنف مسجّل" : "items"}
                  {" · "}
                  {customersCount} {isAr ? "عميل" : "customers"}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Executive Charts & Visual Financial Position */}
      <ExecutiveChartsPanel locale={locale} analytics={analytics} />

      {/* Guided Setup Card (Shown when new company or empty dataset) */}
      {showGuidedSetup && (
        <section
          data-testid="guided-setup-card"
          aria-labelledby="guided-setup-heading"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-5"
        >
          <div className="space-y-1">
            <h2
              id="guided-setup-heading"
              className="text-base font-bold text-slate-900 dark:text-white"
            >
              {isAr ? "دليل البدء السريع للمنشأة" : "Guided Setup Checklist"}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {isAr
                ? "اتبع هذه الخطوات الأربع لتجهيز منشأتك والبدء في إصدار الفواتير ومتابعة الحسابات."
                : "Follow these four steps to prepare your company and start issuing invoices."}
            </p>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {setupSteps.map((step) => (
              <div
                key={step.num}
                className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span
                    className={`w-7 h-7 rounded-full inline-flex items-center justify-center text-sm font-bold shrink-0 ${
                      step.done
                        ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                        : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    }`}
                  >
                    {step.done ? <CheckCircle2 className="w-4 h-4" /> : step.num}
                  </span>
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {step.title}
                    </div>
                    <div className="text-sm text-slate-600 dark:text-slate-400">
                      {step.desc}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={step.onClick}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0 self-start sm:self-center"
                >
                  <span>{step.actionLabel}</span>
                  <ArrowIcon className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Urgent Tasks & Alerts Panel */}
      <section
        data-testid="urgent-action-center"
        aria-labelledby="urgent-tasks-heading"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
            <h2
              id="urgent-tasks-heading"
              className="text-base font-bold text-slate-900 dark:text-white"
            >
              {isAr ? "المهام العاجلة والتنبيهات" : "Urgent Tasks & Alerts"}
            </h2>
          </div>
          <span className="text-sm text-slate-600 dark:text-slate-400 tabular-nums">
            {totalUrgentCount > 0
              ? isAr
                ? `${totalUrgentCount} عنصر يتطلب متابعة`
                : `${totalUrgentCount} items need attention`
              : isAr
                ? "لا توجد مهام معلقة حالياً"
                : "All caught up"}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 divide-y md:divide-y-0 md:gap-px bg-slate-100 dark:bg-slate-800">
          {urgentItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                className="bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 p-5 text-start flex items-start justify-between gap-3 transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <Icon
                    className={`w-5 h-5 shrink-0 mt-0.5 ${
                      item.count > 0
                        ? "text-[#881C2D] dark:text-[#F06478]"
                        : "text-slate-400 dark:text-slate-500"
                    }`}
                  />
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {item.label}
                    </div>
                    <div className="text-sm text-slate-500 dark:text-slate-400">
                      {item.hint}
                    </div>
                  </div>
                </div>
                <span
                  className={`text-lg font-bold tabular-nums shrink-0 ${
                    item.count > 0
                      ? "text-amber-700 dark:text-amber-400"
                      : "text-slate-400 dark:text-slate-500"
                  }`}
                >
                  {item.count}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Calm Security Notice: Online-Only Ephemeral Session State */}
      <div
        data-testid="session-security-note"
        className="flex items-start gap-2.5 px-4 py-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-600 dark:text-slate-400"
      >
        <Lock className="w-4 h-4 text-[#881C2D] dark:text-[#F06478] shrink-0 mt-0.5" aria-hidden="true" />
        <span>
          {isAr
            ? "لحماية سرية سجلاتك المحاسبية، يعمل MIZANCOM ERP360 بالاتصال المباشر دون حفظ دفاتر مالية محلياً؛ عند إعادة تحميل الصفحة يُطلب تحديث سياق المنشأة من الخادم."
            : "To protect financial confidentiality, MIZANCOM ERP360 operates strictly online without caching accounting ledgers locally; reloading the page refreshes entity context from the server."}
        </span>
      </div>
    </div>
  );
};
