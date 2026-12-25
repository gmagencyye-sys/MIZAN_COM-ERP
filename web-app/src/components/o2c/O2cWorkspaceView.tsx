import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Columns3,
  CreditCard,
  FileText,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Split,
  Trash2,
  Users,
} from "lucide-react";
import type { LocaleCode } from "../../domain/i18n";
import { formatMinorBigInt } from "../../domain/monetary";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import { DocumentStatusBadge } from "../ui/DocumentStatusBadge";
import { WorkflowNextStepBar } from "../ui/WorkflowNextStepBar";
import {
  InlineFieldError,
  PrePostingReviewCard,
  PrerequisiteGuidance,
} from "../ui/FormSectionCard";
import {
  MobileRecordCard,
  MobileRecordField,
  ResponsiveDataList,
} from "../ui/ResponsiveDataList";
import type {
  ApiHttpResult,
  EntityContextData,
  MizanWebApiClient,
  O2cAllocation,
  O2cCashReceipt,
  O2cCustomer,
  O2cItem,
  O2cSalesInvoice,
  O2cSalesReturn,
  O2cUom,
  O2cWarehouse,
} from "../../api/mizanApiClient";

export type O2cTabId =
  | "customers"
  | "catalog"
  | "invoices"
  | "returns"
  | "receipts"
  | "allocations";

export interface O2cDataBundle {
  readonly customers: readonly O2cCustomer[];
  readonly uoms: readonly O2cUom[];
  readonly items: readonly O2cItem[];
  readonly warehouses: readonly O2cWarehouse[];
  readonly salesInvoices: readonly O2cSalesInvoice[];
  readonly salesReturns: readonly O2cSalesReturn[];
  readonly cashReceipts: readonly O2cCashReceipt[];
  readonly allocations: readonly O2cAllocation[];
}

export const EMPTY_O2C_BUNDLE: O2cDataBundle = {
  customers: [],
  uoms: [],
  items: [],
  warehouses: [],
  salesInvoices: [],
  salesReturns: [],
  cashReceipts: [],
  allocations: [],
};

interface O2cWorkspaceViewProps {
  readonly locale: LocaleCode;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly entityContext: EntityContextData | null;
  readonly apiClient: MizanWebApiClient;
  readonly data: O2cDataBundle;
  readonly isLoading: boolean;
  readonly onRefreshAll: () => Promise<void>;
  readonly requestedTab?: { readonly tab: O2cTabId; readonly nonce: number } | null;
}

interface FeedbackBanner {
  readonly kind: "success" | "error";
  readonly text: string;
}

export interface DraftInvoiceLineForm {
  item_id: string;
  warehouse_id: string;
  description: string;
  quantity_scaled: string;
  unit_scale: number | null;
  unit_price_minor: string;
  tax_rate_bps: number | null;
  tax_rate_id?: string | null;
  tax_category?: "exempt" | "zero_rated" | "out_of_scope" | null;
}

function formatMoneySafe(
  minor: string | bigint,
  scale: number | null,
  currencyCode: string | null
): string {
  if (scale === null || !currencyCode) {
    return `${String(minor)} minor`;
  }
  try {
    return formatMinorBigInt(minor, scale, currencyCode);
  } catch {
    return `${String(minor)} ${currencyCode}`;
  }
}

function safePositiveBigInt(raw: string): bigint | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  try {
    return BigInt(trimmed);
  } catch {
    return null;
  }
}

export function estimateInvoiceTotalsMinor(lines: readonly DraftInvoiceLineForm[]): {
  subtotalMinor: bigint;
  taxMinor: bigint | null;
  grandTotalMinor: bigint | null;
  hasInvalidNumber: boolean;
  hasMissingTax: boolean;
} {
  let subtotalMinor = 0n;
  let taxMinor = 0n;
  let hasInvalidNumber = false;
  let hasMissingTax = false;
  for (const line of lines) {
    const qty = safePositiveBigInt(line.quantity_scaled);
    const price = line.unit_price_minor.trim() === "" ? 0n : safePositiveBigInt(line.unit_price_minor);
    if (qty === null || price === null || line.unit_scale === null) {
      hasInvalidNumber = true;
      continue;
    }
    const scaleFactor = 10n ** BigInt(Math.max(0, Math.min(6, line.unit_scale)));
    const lineSub = (qty * price) / scaleFactor;
    subtotalMinor += lineSub;
    const explicitlyZeroRated = line.tax_category === "exempt" ||
      line.tax_category === "zero_rated" ||
      line.tax_category === "out_of_scope";
    if (line.tax_rate_bps === null && !explicitlyZeroRated) {
      hasMissingTax = true;
      continue;
    }
    if (line.tax_rate_bps !== null && (
      !Number.isFinite(line.tax_rate_bps) || line.tax_rate_bps < 0
    )) {
      hasMissingTax = true;
      continue;
    }
    const rateBps = explicitlyZeroRated ? 0n : BigInt(Math.round(line.tax_rate_bps ?? 0));
    const lineTax = (lineSub * rateBps) / 10000n;
    taxMinor += lineTax;
  }
  if (hasMissingTax || hasInvalidNumber) {
    return {
      subtotalMinor,
      taxMinor: null,
      grandTotalMinor: null,
      hasInvalidNumber,
      hasMissingTax,
    };
  }
  return {
    subtotalMinor,
    taxMinor,
    grandTotalMinor: subtotalMinor + taxMinor,
    hasInvalidNumber,
    hasMissingTax,
  };
}

function formatApiError(res: ApiHttpResult<unknown>, locale: LocaleCode): string {
  const code = res.errorCode ?? `HTTP_${res.status}`;
  const msg = res.errorMessage ?? "";
  if (res.status === 401) {
    return locale === "ar"
      ? `غير مصادق عليه (401 ${code}): سجل الدخول بحساب Firebase أولاً. ${msg}`
      : `Unauthenticated (401 ${code}): Sign in with Firebase first. ${msg}`;
  }
  if (res.status === 403) {
    return locale === "ar"
      ? `غير مخوّل (403 ${code}): لا تملك صلاحية تنفيذ هذه العملية. ${msg}`
      : `Forbidden (403 ${code}): Missing required RBAC permission. ${msg}`;
  }
  if (res.status === 409) {
    return locale === "ar"
      ? `تعارض إصدار أو حالة (409 ${code}): أعد التحديث وحاول مجدداً. ${msg}`
      : `Conflict (409 ${code}): Refresh latest state and retry. ${msg}`;
  }
  return `HTTP ${res.status} (${code}): ${msg}`;
}

export const O2cWorkspaceView: React.FC<O2cWorkspaceViewProps> = ({
  locale,
  isOnline,
  tenantContext,
  entityContext,
  apiClient,
  data,
  isLoading,
  onRefreshAll,
  requestedTab,
}) => {
  const [activeTab, setActiveTab] = useState<O2cTabId>(requestedTab?.tab ?? "customers");
  useEffect(() => {
    if (requestedTab) {
      setActiveTab(requestedTab.tab);
    }
  }, [requestedTab]);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);
  const [hiddenInvCols, setHiddenInvCols] = useState<Set<string>>(() => new Set());
  const [invColsOpen, setInvColsOpen] = useState(false);
  const toggleInvCol = (key: string) => {
    setHiddenInvCols((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // Confirm-before-post state (never auto-posts silently)
  const [pendingPostAction, setPendingPostAction] = useState<{
    readonly kind: "invoice" | "return" | "receipt";
    readonly id: string;
    readonly label: string;
  } | null>(null);
  const [confirmPostChecked, setConfirmPostChecked] = useState(false);

  // Customer form
  const [custCode, setCustCode] = useState("");
  const [custName, setCustName] = useState("");
  const [custRole, setCustRole] = useState<"customer" | "both">("customer");
  const [custTaxNo, setCustTaxNo] = useState("");
  const [custPhone, setCustPhone] = useState("");
  const [custCreditLimit, setCustCreditLimit] = useState("0");
  const [editingCustomerId, setEditingCustomerId] = useState<string | null>(null);
  const [editingCustomerVersion, setEditingCustomerVersion] = useState<number>(1);

  // UOM / Item / Warehouse forms
  const [uomCode, setUomCode] = useState("");
  const [uomName, setUomName] = useState("");
  const [uomScale, setUomScale] = useState<number | null>(null);

  const [itemSku, setItemSku] = useState("");
  const [itemName, setItemName] = useState("");
  const [itemType, setItemType] = useState<"stock" | "service">("stock");
  const [itemUomId, setItemUomId] = useState("");
  const [itemPriceMinor, setItemPriceMinor] = useState("0");
  const [itemRevenueAccId, setItemRevenueAccId] = useState("");
  const [itemInventoryAccId, setItemInventoryAccId] = useState("");
  const [itemCogsAccId, setItemCogsAccId] = useState("");

  const [whCode, setWhCode] = useState("");
  const [whName, setWhName] = useState("");
  const [whStatus, setWhStatus] = useState<"draft" | "active">("active");

  // Sales Invoice form & detail
  const [invPartyId, setInvPartyId] = useState("");
  const [invIssueDate, setInvIssueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [invDueDate, setInvDueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [invNotes, setInvNotes] = useState("");
  const [invLines, setInvLines] = useState<DraftInvoiceLineForm[]>([
    {
      item_id: "",
      warehouse_id: "",
      description: "",
      quantity_scaled: "100",
      unit_scale: null,
      unit_price_minor: "",
      tax_rate_bps: null,
      tax_rate_id: null,
      tax_category: null,
    },
  ]);
  const [selectedInvoiceDetail, setSelectedInvoiceDetail] = useState<O2cSalesInvoice | null>(null);
  const [editingInvoiceId, setEditingInvoiceId] = useState<string | null>(null);
  const [editingInvoiceVersion, setEditingInvoiceVersion] = useState<number>(1);

  // Sales Return form
  const [retInvoiceId, setRetInvoiceId] = useState("");
  const [retDate, setRetDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [retReason, setRetReason] = useState("");
  const [retLineId, setRetLineId] = useState("");
  const [retQtyScaled, setRetQtyScaled] = useState("");
  const [retInvoiceDetail, setRetInvoiceDetail] = useState<O2cSalesInvoice | null>(null);

  // Cash Receipt form
  const [rcptPartyId, setRcptPartyId] = useState("");
  const [rcptDate, setRcptDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [rcptAmountMinor, setRcptAmountMinor] = useState("");
  const [rcptChannel, setRcptChannel] = useState<"cash" | "bank">("cash");
  const [rcptAccountId, setRcptAccountId] = useState("");
  const [rcptRef, setRcptRef] = useState("");
  const [editingReceiptId, setEditingReceiptId] = useState<string | null>(null);
  const [editingReceiptVersion, setEditingReceiptVersion] = useState<number>(1);

  // Allocation form (supports multi-invoice atomic allocation)
  const [allocReceiptId, setAllocReceiptId] = useState("");
  const [allocTargets, setAllocTargets] = useState<
    { sales_invoice_id: string; allocated_minor: string }[]
  >([{ sales_invoice_id: "", allocated_minor: "" }]);

  const aeId = tenantContext.accountingEntityId.trim();
  const baseCurrencyCode = entityContext?.base_currency?.code ?? tenantContext.currencyCode;
  const baseCurrencyScale =
    entityContext?.base_currency?.minor_unit_scale ?? tenantContext.currencyScale;
  const openPeriodId = useMemo(() => {
    if (tenantContext.fiscalPeriodId.trim()) return tenantContext.fiscalPeriodId.trim();
    return entityContext?.fiscal_periods.find((p) => p.status === "open")?.id ?? "";
  }, [tenantContext.fiscalPeriodId, entityContext]);

  const permissionSet = useMemo(
    () => new Set(entityContext?.actor.permissions ?? tenantContext.actorPermissions),
    [entityContext, tenantContext.actorPermissions]
  );

  const hasPerm = (key: string): boolean => {
    if (!entityContext) return false;
    return permissionSet.has(key);
  };

  const contextReady = Boolean(aeId && entityContext && baseCurrencyCode && baseCurrencyScale !== null);

  const revenueAccounts = useMemo(
    () => (entityContext?.ledger_accounts ?? []).filter((a) => a.account_class === "revenue" && a.is_postable),
    [entityContext]
  );
  const assetAccounts = useMemo(
    () => (entityContext?.ledger_accounts ?? []).filter((a) => a.account_class === "asset" && a.is_postable),
    [entityContext]
  );
  const expenseAccounts = useMemo(
    () => (entityContext?.ledger_accounts ?? []).filter((a) => a.account_class === "expense" && a.is_postable),
    [entityContext]
  );

  const runMutation = async (
    action: () => Promise<ApiHttpResult<unknown>>,
    successMsgAr: string,
    successMsgEn: string,
    onSuccess?: () => void
  ) => {
    if (!isOnline || !contextReady) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await action();
      if (!res.ok) {
        setFeedback({ kind: "error", text: formatApiError(res, locale) });
        return;
      }
      setFeedback({ kind: "success", text: locale === "ar" ? successMsgAr : successMsgEn });
      onSuccess?.();
      await onRefreshAll();
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Operation failed",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmPost = async () => {
    if (!pendingPostAction || !confirmPostChecked) return;
    const target = pendingPostAction;
    setPendingPostAction(null);
    setConfirmPostChecked(false);

    if (target.kind === "invoice") {
      await runMutation(
        () => apiClient.postSalesInvoice(aeId, target.id, { confirm_post: true }),
        `تم ترحيل فاتورة المبيعات ${target.label} بنجاح إلى الأستاذ العام والمخزون.`,
        `Sales Invoice ${target.label} posted to GL & Inventory.`,
        () => setSelectedInvoiceDetail(null)
      );
    } else if (target.kind === "return") {
      await runMutation(
        () => apiClient.postSalesReturn(aeId, target.id),
        `تم ترحيل مرتجع المبيعات ${target.label} بقيد عكسي مستقل واستعادة المخزون.`,
        `Sales Return ${target.label} posted with independent reversal & return_in stock.`
      );
    } else if (target.kind === "receipt") {
      await runMutation(
        () => apiClient.postCashReceipt(aeId, target.id),
        `تم ترحيل سند القبض ${target.label} بنجاح إلى الأستاذ العام.`,
        `Cash Receipt ${target.label} posted to General Ledger.`
      );
    }
  };

  const tabs: readonly {
    readonly id: O2cTabId;
    readonly labelAr: string;
    readonly labelEn: string;
    readonly count: number;
    readonly icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: "customers", labelAr: "العملاء", labelEn: "Customers", count: data.customers.length, icon: Users },
    {
      id: "catalog",
      labelAr: "الأصناف والمستودعات",
      labelEn: "Items & Warehouses",
      count: data.items.length + data.warehouses.length,
      icon: Package,
    },
    { id: "invoices", labelAr: "فواتير المبيعات", labelEn: "Sales Invoices", count: data.salesInvoices.length, icon: FileText },
    { id: "returns", labelAr: "مرتجعات المبيعات", labelEn: "Sales Returns", count: data.salesReturns.length, icon: RotateCcw },
    { id: "receipts", labelAr: "سندات القبض", labelEn: "Cash Receipts", count: data.cashReceipts.length, icon: CreditCard },
    { id: "allocations", labelAr: "تخصيص التحصيلات", labelEn: "Allocations", count: data.allocations.length, icon: Split },
  ];

  return (
    <div className="space-y-5">
      {/* Header & Refresh */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            {locale === "ar"
              ? "دورة المبيعات والتحصيل الكاملة (O2C — V1.0)"
              : "Order-to-Cash Operational Cycle (O2C — V1.0)"}
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            {locale === "ar"
              ? "العملاء ← الأصناف والمستودعات ← فواتير المبيعات (مسودة/تحقق/ترحيل) ← المرتجعات ← سندات القبض ← التخصيص الذري"
              : "Customers -> Items & Warehouses -> Sales Invoices (Draft/Validate/Post) -> Returns -> Cash Receipts -> Atomic Allocations"}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            void onRefreshAll();
          }}
          disabled={!isOnline || !aeId || isLoading || busy}
          className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-md bg-[#155E59] hover:bg-[#0F4C48] disabled:opacity-40 text-white text-xs font-medium whitespace-nowrap"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
          <span>{locale === "ar" ? "تحديث بيانات O2C" : "Refresh O2C Data"}</span>
        </button>
      </div>

      {/* Fail-Closed Context Guard (Zero USD Defaults) */}
      {!contextReady && (
        <div
          role="alert"
          className="p-4 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200"
        >
          <ShieldAlert className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold">
              {locale === "ar"
                ? "يلزم تحميل سياق المنشأة المعتمد من الخادم أولاً (CON-13: لا توجد عملة افتراضية)"
                : "Authoritative Entity Context Required (CON-13: Zero Currency/Tax Defaults)"}
            </div>
            <p className="mt-1">
              {locale === "ar"
                ? "انتقل إلى المركز التشغيلي، سجّل الدخول عبر Firebase، أدخل معرّف المنشأة المحاسبية، ثم اضغط تحديث لتحميل العملة الأساسية والفترات والصلاحيات."
                : "Go to Operations Hub, sign in via Firebase Authentication, specify Accounting Entity UUID, and sync to load authoritative base currency, periods, and RBAC permissions."}
            </p>
          </div>
        </div>
      )}

      {/* Feedback Banner */}
      {feedback && (
        <div
          role={feedback.kind === "error" ? "alert" : "status"}
          data-testid={`o2c-feedback-${feedback.kind}`}
          className={`p-3 rounded-md border text-xs flex items-start gap-2.5 ${
            feedback.kind === "error"
              ? "bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-200"
              : "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200"
          }`}
        >
          {feedback.kind === "error" ? (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span className="font-mono-tabular break-all">{feedback.text}</span>
        </div>
      )}

      {/* Explicit Confirm-Before-Post Dialog Banner */}
      {pendingPostAction && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="o2c-confirm-post-dialog"
          className="p-4 rounded-lg bg-slate-900 text-white border border-teal-500 space-y-3"
        >
          <div className="text-sm font-semibold">
            {locale === "ar"
              ? `تأكيد الترحيل المحاسبي النهائي: ${pendingPostAction.label}`
              : `Confirm Final Accounting Posting: ${pendingPostAction.label}`}
          </div>
          <p className="text-xs text-slate-300">
            {locale === "ar"
              ? "الترحيل ينشئ قيداً محاسبياً غير قابل للتعديل (Append-Only) في PostgreSQL ويحدّث الأستاذ المساعد والمخزون. لا يمكن التراجع إلا بعكس محاسبي."
              : "Posting creates an immutable Append-Only journal entry in PostgreSQL and updates subledgers/stock. Corrections require an accounting reversal."}
          </p>
          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              data-testid="o2c-confirm-post-checkbox"
              checked={confirmPostChecked}
              onChange={(e) => setConfirmPostChecked(e.target.checked)}
              className="rounded"
            />
            <span>
              {locale === "ar"
                ? "أقرّ بمراجعة المبالغ والعملة وأؤكد الترحيل النهائي"
                : "I have verified all lines, amounts, and currency and confirm final posting"}
            </span>
          </label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="o2c-confirm-post-btn"
              disabled={!confirmPostChecked || busy}
              onClick={() => {
                void handleConfirmPost();
              }}
              className="px-3.5 py-1.5 rounded bg-teal-600 hover:bg-teal-500 disabled:opacity-40 text-xs font-semibold"
            >
              {locale === "ar" ? "تنفيذ الترحيل الآن" : "Confirm & Post"}
            </button>
            <button
              type="button"
              onClick={() => {
                setPendingPostAction(null);
                setConfirmPostChecked(false);
              }}
              className="px-3.5 py-1.5 rounded bg-slate-700 hover:bg-slate-600 text-xs"
            >
              {locale === "ar" ? "إلغاء" : "Cancel"}
            </button>
          </div>
        </div>
      )}

      {/* Sub-Navigation Tabs */}
      <div className="w-full min-w-0 flex items-center gap-1.5 overflow-x-auto max-w-full border-b border-slate-200 dark:border-slate-800 pb-3">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              data-testid={`o2c-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-3 py-2 min-h-[44px] lg:min-h-[36px] whitespace-nowrap shrink-0 rounded-md text-xs font-medium transition-colors ${
                active
                  ? "bg-[#155E59] text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{locale === "ar" ? tab.labelAr : tab.labelEn}</span>
              <span dir="ltr" className="font-mono-tabular text-[11px] opacity-80 inline-block">({tab.count})</span>
            </button>
          );
        })}
      </div>

      <WorkflowNextStepBar
        testId="o2c-workflow-bar"
        locale={locale}
        title={locale === "ar" ? "مسار دورة المبيعات:" : "Order-to-Cash Flow:"}
        steps={[
          {
            id: "customers",
            label: locale === "ar" ? "العملاء" : "Customers",
            active: activeTab === "customers",
            completed: data.customers.length > 0,
            onClick: () => setActiveTab("customers"),
          },
          {
            id: "catalog",
            label: locale === "ar" ? "الأصناف والمستودعات" : "Catalog & Warehouses",
            active: activeTab === "catalog",
            completed: data.items.length > 0,
            onClick: () => setActiveTab("catalog"),
          },
          {
            id: "invoices",
            label: locale === "ar" ? "فواتير المبيعات" : "Sales Invoices",
            active: activeTab === "invoices",
            completed: data.salesInvoices.length > 0,
            onClick: () => setActiveTab("invoices"),
          },
          {
            id: "returns",
            label: locale === "ar" ? "المرتجعات" : "Sales Returns",
            active: activeTab === "returns",
            onClick: () => setActiveTab("returns"),
          },
          {
            id: "receipts",
            label: locale === "ar" ? "سندات القبض" : "Cash Receipts",
            active: activeTab === "receipts",
            completed: data.cashReceipts.length > 0,
            onClick: () => setActiveTab("receipts"),
          },
          {
            id: "allocations",
            label: locale === "ar" ? "التخصيصات" : "Allocations",
            active: activeTab === "allocations",
            completed: data.allocations.length > 0,
            onClick: () => setActiveTab("allocations"),
          },
        ]}
      />

      {/* =================================================================== */}
      {/* TAB 1: CUSTOMERS                                                    */}
      {/* =================================================================== */}
      {activeTab === "customers" && (
        <div className="space-y-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (editingCustomerId) {
                void runMutation(
                  () =>
                    apiClient.updateCustomer(aeId, editingCustomerId, editingCustomerVersion, {
                      code: custCode.trim(),
                      display_name: custName.trim(),
                      party_role: custRole,
                      tax_number: custTaxNo.trim() || null,
                      phone: custPhone.trim() || null,
                      credit_limit_minor: custCreditLimit.trim() || "0",
                    }),
                  "تم تحديث بيانات العميل بنجاح.",
                  "Customer updated successfully.",
                  () => {
                    setEditingCustomerId(null);
                    setCustCode("");
                    setCustName("");
                    setCustRole("customer");
                    setCustTaxNo("");
                    setCustPhone("");
                    setCustCreditLimit("0");
                  }
                );
              } else {
                void runMutation(
                  () =>
                    apiClient.createCustomer(aeId, {
                      code: custCode.trim(),
                      display_name: custName.trim(),
                      party_role: custRole,
                      tax_number: custTaxNo.trim() || null,
                      phone: custPhone.trim() || null,
                      credit_limit_minor: custCreditLimit.trim() || "0",
                    }),
                  "تم إنشاء العميل وربطه بالمنشأة بنجاح.",
                  "Customer created and linked to entity.",
                  () => {
                    setCustCode("");
                    setCustName("");
                    setCustRole("customer");
                    setCustTaxNo("");
                    setCustPhone("");
                    setCustCreditLimit("0");
                  }
                );
              }
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                {editingCustomerId
                  ? locale === "ar"
                    ? "تعديل بيانات عميل"
                    : "Edit Customer"
                  : locale === "ar"
                    ? "إضافة عميل جديد (M06)"
                    : "Create Customer (M06)"}
              </h2>
              {editingCustomerId && (
                <button
                  type="button"
                  onClick={() => setEditingCustomerId(null)}
                  className="text-xs text-slate-500 hover:underline"
                >
                  {locale === "ar" ? "إلغاء التعديل" : "Cancel Edit"}
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <div>
                <label htmlFor="o2c-cust-code" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {locale === "ar" ? "رمز العميل *" : "Code *"}
                </label>
                <input
                  id="o2c-cust-code"
                  type="text"
                  data-testid="cust-code-input"
                  required
                  value={custCode}
                  onChange={(e) => setCustCode(e.target.value)}
                  placeholder={locale === "ar" ? "مثال: CUST-01" : "e.g. CUST-01"}
                  className="w-full px-3 py-2 text-sm font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label htmlFor="o2c-cust-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {locale === "ar" ? "اسم العميل *" : "Customer Name *"}
                </label>
                <input
                  id="o2c-cust-name"
                  type="text"
                  data-testid="cust-name-input"
                  required
                  value={custName}
                  onChange={(e) => setCustName(e.target.value)}
                  placeholder={locale === "ar" ? "الاسم التجاري أو الشخصي" : "Display Name"}
                  className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label htmlFor="o2c-cust-role" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {locale === "ar" ? "الدور (M06)" : "Role (M06)"}
                </label>
                <select
                  id="o2c-cust-role"
                  data-testid="cust-role-select"
                  value={custRole}
                  onChange={(e) => setCustRole(e.target.value as "customer" | "both")}
                  className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="customer">{locale === "ar" ? "عميل فقط" : "Customer only"}</option>
                  <option value="both">{locale === "ar" ? "عميل ومورد معاً (Both)" : "Customer & Supplier (Both)"}</option>
                </select>
              </div>
              <div>
                <label htmlFor="o2c-cust-tax" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {locale === "ar" ? "الرقم الضريبي (اختياري)" : "Tax ID (Optional)"}
                </label>
                <input
                  id="o2c-cust-tax"
                  type="text"
                  data-testid="cust-tax-input"
                  dir="ltr"
                  value={custTaxNo}
                  onChange={(e) => setCustTaxNo(e.target.value)}
                  placeholder={locale === "ar" ? "اختياري" : "Optional"}
                  className="w-full px-3 py-2 text-sm font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label htmlFor="o2c-cust-phone" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {locale === "ar" ? "رقم الهاتف (اختياري)" : "Phone (Optional)"}
                </label>
                <input
                  id="o2c-cust-phone"
                  type="text"
                  data-testid="cust-phone-input"
                  dir="ltr"
                  value={custPhone}
                  onChange={(e) => setCustPhone(e.target.value)}
                  placeholder={locale === "ar" ? "اختياري" : "Optional"}
                  className="w-full px-3 py-2 text-sm font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label htmlFor="o2c-cust-credit" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {locale === "ar" ? "حد الائتمان (وحدة صغرى)" : "Credit Limit (Minor)"}
                </label>
                <input
                  id="o2c-cust-credit"
                  type="text"
                  data-testid="cust-credit-input"
                  dir="ltr"
                  inputMode="numeric"
                  value={custCreditLimit}
                  onChange={(e) => setCustCreditLimit(e.target.value)}
                  placeholder="0"
                  className="w-full px-3 py-2 text-sm font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
            <button
              type="submit"
              data-testid="cust-submit-btn"
              disabled={
                !isOnline ||
                !contextReady ||
                busy ||
                !hasPerm(editingCustomerId ? "party_link.update" : "party_link.create")
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#155E59] hover:bg-[#0F4C48] disabled:opacity-40 text-white text-xs font-medium"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>
                {editingCustomerId
                  ? locale === "ar"
                    ? "حفظ التعديلات"
                    : "Save Changes"
                  : locale === "ar"
                    ? "إنشاء العميل"
                    : "Create Customer"}
              </span>
            </button>
          </form>

          <ResponsiveDataList
            locale={locale}
            items={data.customers}
            getKey={(c) => c.id}
            mobileListTestId="mobile-list-o2c-customers"
            emptyState={
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 text-center text-xs text-slate-500">
                {locale === "ar" ? "لا يوجد عملاء محمّلون حالياً." : "No customers loaded."}
              </div>
            }
            renderTable={() => (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                      <th className="py-2.5 px-3 text-start">{locale === "ar" ? "الرمز" : "Code"}</th>
                      <th className="py-2.5 px-3 text-start">{locale === "ar" ? "الاسم" : "Name"}</th>
                      <th className="py-2.5 px-3 text-end">{locale === "ar" ? "حد الائتمان" : "Credit Limit"}</th>
                      <th className="py-2.5 px-3 text-start">{locale === "ar" ? "الحالة" : "Status"}</th>
                      <th className="py-2.5 px-3 text-end">{locale === "ar" ? "إجراءات" : "Actions"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.customers.map((c) => (
                      <tr key={c.id}>
                        <td className="py-2.5 px-3 font-mono-tabular font-semibold">{c.code ?? "—"}</td>
                        <td className="py-2.5 px-3">{c.display_name}</td>
                        <td className="py-2.5 px-3 text-end font-mono-tabular">
                          {formatMoneySafe(c.credit_limit_minor, baseCurrencyScale, baseCurrencyCode)}
                        </td>
                        <td className="py-2.5 px-3 font-mono-tabular">
                          {c.is_active
                            ? locale === "ar"
                              ? "نشط"
                              : "ACTIVE"
                            : locale === "ar"
                              ? "مؤرشف"
                              : "ARCHIVED"}
                        </td>
                        <td className="py-2.5 px-3 text-end space-x-2 rtl:space-x-reverse">
                          <button
                            type="button"
                            disabled={!hasPerm("party_link.update")}
                            onClick={() => {
                              setEditingCustomerId(c.id);
                              setEditingCustomerVersion(c.version);
                              setCustCode(c.code ?? "");
                              setCustName(c.display_name);
                              setCustRole(c.party_role === "both" ? "both" : "customer");
                              setCustTaxNo(c.tax_number ?? "");
                              setCustPhone(c.phone ?? "");
                              setCustCreditLimit(c.credit_limit_minor);
                            }}
                            className="text-[#155E59] hover:underline disabled:opacity-40"
                          >
                            {locale === "ar" ? "تعديل" : "Edit"}
                          </button>
                          {c.is_active ? (
                            <button
                              type="button"
                              disabled={!hasPerm("party_link.update") || busy}
                              onClick={() => {
                                void runMutation(
                                  () => apiClient.archiveCustomer(aeId, c.id, "Archived from Web ERP"),
                                  "تم أرشفة العميل.",
                                  "Customer archived."
                                );
                              }}
                              className="text-amber-700 hover:underline disabled:opacity-40"
                            >
                              {locale === "ar" ? "أرشفة" : "Archive"}
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={!hasPerm("party_link.update") || busy}
                              onClick={() => {
                                void runMutation(
                                  () => apiClient.activateCustomer(aeId, c.id, "Reactivated from Web ERP"),
                                  "تم تنشيط العميل.",
                                  "Customer reactivated."
                                );
                              }}
                              className="text-emerald-700 hover:underline disabled:opacity-40"
                            >
                              {locale === "ar" ? "تنشيط" : "Activate"}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            renderCard={(c) => (
              <MobileRecordCard
                testId={`mobile-card-o2c-cust-${c.code ?? c.id}`}
                title={c.display_name}
                subtitle={c.code ?? "—"}
                subtitleLtr
                badge={
                  <DocumentStatusBadge
                    status={c.is_active ? "active" : "archived"}
                    locale={locale}
                  />
                }
                highlightLabel={locale === "ar" ? "حد الائتمان" : "Credit Limit"}
                highlightAmount={formatMoneySafe(c.credit_limit_minor, baseCurrencyScale, baseCurrencyCode)}
                footer={
                  <>
                    <button
                      type="button"
                      disabled={!hasPerm("party_link.update")}
                      onClick={() => {
                        setEditingCustomerId(c.id);
                        setEditingCustomerVersion(c.version);
                        setCustCode(c.code ?? "");
                        setCustName(c.display_name);
                        setCustRole(c.party_role === "both" ? "both" : "customer");
                        setCustTaxNo(c.tax_number ?? "");
                        setCustPhone(c.phone ?? "");
                        setCustCreditLimit(c.credit_limit_minor);
                      }}
                      className="flex-1 px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium text-[#155E59] dark:text-teal-400 disabled:opacity-40"
                    >
                      {locale === "ar" ? "تعديل" : "Edit"}
                    </button>
                    {c.is_active ? (
                      <button
                        type="button"
                        disabled={!hasPerm("party_link.update") || busy}
                        onClick={() => {
                          void runMutation(
                            () => apiClient.archiveCustomer(aeId, c.id, "Archived from Web ERP"),
                            "تم أرشفة العميل.",
                            "Customer archived."
                          );
                        }}
                        className="flex-1 px-3 py-2 rounded-md border border-amber-300 dark:border-amber-800 text-xs font-medium text-amber-700 dark:text-amber-400 disabled:opacity-40"
                      >
                        {locale === "ar" ? "أرشفة" : "Archive"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={!hasPerm("party_link.update") || busy}
                        onClick={() => {
                          void runMutation(
                            () => apiClient.activateCustomer(aeId, c.id, "Reactivated from Web ERP"),
                            "تم تنشيط العميل.",
                            "Customer reactivated."
                          );
                        }}
                        className="flex-1 px-3 py-2 rounded-md border border-emerald-300 dark:border-emerald-800 text-xs font-medium text-emerald-700 dark:text-emerald-400 disabled:opacity-40"
                      >
                        {locale === "ar" ? "تنشيط" : "Activate"}
                      </button>
                    )}
                  </>
                }
              >
                {c.tax_number && (
                  <MobileRecordField
                    label={locale === "ar" ? "الرقم الضريبي" : "Tax ID"}
                    value={c.tax_number}
                    ltr
                  />
                )}
                {c.phone && (
                  <MobileRecordField
                    label={locale === "ar" ? "الهاتف" : "Phone"}
                    value={c.phone}
                    ltr
                  />
                )}
              </MobileRecordCard>
            )}
          />
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: UOMs, ITEMS & WAREHOUSES                                     */}
      {/* =================================================================== */}
      {activeTab === "catalog" && (
        <div className="space-y-6">
          {/* UOM Quick Create */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (
                uomScale === null ||
                !Number.isInteger(uomScale) ||
                uomScale < 0 ||
                uomScale > 6
              ) {
                setFeedback({
                  kind: "error",
                  text:
                    locale === "ar"
                      ? "يرجى اختيار مقياس وحدة القياس (0..6) صراحةً قبل الحفظ."
                      : "Select a unit scale (0..6) explicitly before saving.",
                });
                return;
              }
              const explicitScale = uomScale;
              void runMutation(
                () =>
                  apiClient.createUom(aeId, {
                    code: uomCode.trim(),
                    name: uomName.trim(),
                    unit_scale: explicitScale,
                  }),
                "تمت إضافة وحدة القياس بنجاح.",
                "UOM created.",
                () => {
                  setUomCode("");
                  setUomName("");
                  setUomScale(null);
                }
              );
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3"
          >
            <h2 className="text-sm font-semibold">
              {locale === "ar" ? "وحدات القياس (UOM)" : "Units of Measure (UOM)"} ({data.uoms.length})
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input
                type="text"
                data-testid="uom-code-input"
                required
                value={uomCode}
                onChange={(e) => setUomCode(e.target.value)}
                placeholder={locale === "ar" ? "الرمز (PCS / KG)" : "Code (PCS / KG)"}
                className="px-3 py-2 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                type="text"
                data-testid="uom-name-input"
                required
                value={uomName}
                onChange={(e) => setUomName(e.target.value)}
                placeholder={locale === "ar" ? "الاسم" : "Unit Name"}
                className="px-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <select
                data-testid="uom-scale-select"
                required
                aria-label={locale === "ar" ? "مقياس الوحدة" : "Unit Scale"}
                value={uomScale === null ? "" : String(uomScale)}
                onChange={(e) =>
                  setUomScale(e.target.value === "" ? null : Number(e.target.value))
                }
                className="px-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">
                  {locale === "ar" ? "— اختر المقياس (0..6) * —" : "— Select Scale (0..6) * —"}
                </option>
                {[0, 1, 2, 3, 4, 5, 6].map((s) => (
                  <option key={s} value={s}>
                    scale {s}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                data-testid="uom-submit-btn"
                disabled={!isOnline || !contextReady || busy || !hasPerm("uom.create")}
                className="px-3 py-2 rounded bg-[#155E59] hover:bg-[#0F4C48] disabled:opacity-40 text-white text-xs font-medium"
              >
                {locale === "ar" ? "إضافة وحدة" : "Add UOM"}
              </button>
            </div>
          </form>

          {/* Items Create + Table */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runMutation(
                () =>
                  apiClient.createItem(aeId, {
                    sku: itemSku.trim(),
                    name: itemName.trim(),
                    item_type: itemType,
                    uom_id: itemUomId,
                    valuation_method: "fifo",
                    default_unit_price_minor: itemPriceMinor.trim() || "0",
                    revenue_account_id: itemRevenueAccId,
                    ...(itemType === "stock" && itemInventoryAccId
                      ? { inventory_account_id: itemInventoryAccId }
                      : {}),
                    ...(itemType === "stock" && itemCogsAccId
                      ? { cogs_account_id: itemCogsAccId }
                      : {}),
                  }),
                "تم إنشاء الصنف بنجاح.",
                "Item created successfully.",
                () => {
                  setItemSku("");
                  setItemName("");
                  setItemPriceMinor("0");
                }
              );
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3"
          >
            <h2 className="text-sm font-semibold">
              {locale === "ar" ? "الأصناف (M07)" : "Items Catalog (M07)"} ({data.items.length})
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <input
                type="text"
                data-testid="item-sku-input"
                required
                value={itemSku}
                onChange={(e) => setItemSku(e.target.value)}
                placeholder="SKU"
                className="px-3 py-2 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                type="text"
                data-testid="item-name-input"
                required
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                placeholder={locale === "ar" ? "اسم الصنف" : "Item Name"}
                className="px-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <select
                data-testid="item-type-select"
                value={itemType}
                onChange={(e) => setItemType(e.target.value as "stock" | "service")}
                className="px-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="stock">{locale === "ar" ? "مخزني (FIFO)" : "Stock (FIFO)"}</option>
                <option value="service">{locale === "ar" ? "خدمي" : "Service"}</option>
              </select>
              <select
                data-testid="item-uom-select"
                required
                value={itemUomId}
                onChange={(e) => setItemUomId(e.target.value)}
                className="px-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">{locale === "ar" ? "اختر وحدة القياس" : "Select UOM"}</option>
                {data.uoms.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.code} — {u.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                data-testid="item-price-input"
                dir="ltr"
                inputMode="numeric"
                value={itemPriceMinor}
                onChange={(e) => setItemPriceMinor(e.target.value)}
                placeholder={locale === "ar" ? "سعر البيع (وحدة صغرى)" : "Default Price (Minor)"}
                className="px-3 py-2 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <select
                data-testid="item-rev-acc-select"
                required
                value={itemRevenueAccId}
                onChange={(e) => setItemRevenueAccId(e.target.value)}
                className="px-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">{locale === "ar" ? "حساب الإيرادات *" : "Revenue Account *"}</option>
                {revenueAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} — {a.name}
                  </option>
                ))}
              </select>
              {itemType === "stock" && (
                <>
                  <select
                    data-testid="item-inv-acc-select"
                    value={itemInventoryAccId}
                    onChange={(e) => setItemInventoryAccId(e.target.value)}
                    className="px-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">{locale === "ar" ? "حساب المخزون" : "Inventory Account"}</option>
                    {assetAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.code} — {a.name}
                      </option>
                    ))}
                  </select>
                  <select
                    data-testid="item-cogs-acc-select"
                    value={itemCogsAccId}
                    onChange={(e) => setItemCogsAccId(e.target.value)}
                    className="px-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">{locale === "ar" ? "حساب تكلفة المبيعات (COGS)" : "COGS Account"}</option>
                    {expenseAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.code} — {a.name}
                      </option>
                    ))}
                  </select>
                </>
              )}
            </div>
            <button
              type="submit"
              data-testid="item-submit-btn"
              disabled={!isOnline || !contextReady || busy || !hasPerm("item.create")}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#155E59] hover:bg-[#0F4C48] disabled:opacity-40 text-white text-xs font-medium"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{locale === "ar" ? "إنشاء صنف" : "Create Item"}</span>
            </button>
          </form>

          <ResponsiveDataList
            locale={locale}
            items={data.items}
            getKey={(item) => item.id}
            mobileListTestId="mobile-list-o2c-items"
            emptyState={
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 text-center text-xs text-slate-500">
                {locale === "ar" ? "لا توجد أصناف مسجلة بعد." : "No items created yet."}
              </div>
            }
            renderTable={() => (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                      <th className="py-2 px-3 text-start">SKU</th>
                      <th className="py-2 px-3 text-start">{locale === "ar" ? "الصنف" : "Name"}</th>
                      <th className="py-2 px-3 text-start">{locale === "ar" ? "النوع" : "Type"}</th>
                      <th className="py-2 px-3 text-end">{locale === "ar" ? "السعر" : "Default Price"}</th>
                      <th className="py-2 px-3 text-end">{locale === "ar" ? "إجراء" : "Action"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.items.map((item) => (
                      <tr key={item.id}>
                        <td className="py-2 px-3 font-mono-tabular font-semibold">{item.sku}</td>
                        <td className="py-2 px-3">{item.name}</td>
                        <td className="py-2 px-3 font-mono-tabular">{item.item_type} / {item.valuation_method}</td>
                        <td className="py-2 px-3 text-end font-mono-tabular">
                          {formatMoneySafe(item.default_unit_price_minor, baseCurrencyScale, baseCurrencyCode)}
                        </td>
                        <td className="py-2 px-3 text-end">
                          {item.is_active && (
                            <button
                              type="button"
                              disabled={!hasPerm("item.deactivate") || busy}
                              onClick={() => {
                                void runMutation(
                                  () => apiClient.deactivateItem(aeId, item.id, "Deactivated via Web ERP"),
                                  "تم تعطيل الصنف.",
                                  "Item deactivated."
                                );
                              }}
                              className="text-amber-700 hover:underline disabled:opacity-40"
                            >
                              {locale === "ar" ? "تعطيل" : "Deactivate"}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            renderCard={(item) => (
              <MobileRecordCard
                testId={`mobile-card-o2c-item-${item.sku}`}
                title={item.name}
                subtitle={item.sku}
                subtitleLtr
                badge={
                  <DocumentStatusBadge
                    status={item.is_active ? "active" : "archived"}
                    locale={locale}
                  />
                }
                highlightLabel={locale === "ar" ? "السعر الافتراضي" : "Default Price"}
                highlightAmount={formatMoneySafe(item.default_unit_price_minor, baseCurrencyScale, baseCurrencyCode)}
                footer={
                  item.is_active ? (
                    <button
                      type="button"
                      disabled={!hasPerm("item.deactivate") || busy}
                      onClick={() => {
                        void runMutation(
                          () => apiClient.deactivateItem(aeId, item.id, "Deactivated via Web ERP"),
                          "تم تعطيل الصنف.",
                          "Item deactivated."
                        );
                      }}
                      className="flex-1 min-h-[44px] px-3 py-2 rounded-md border border-amber-300 dark:border-amber-800 text-xs font-medium text-amber-700 dark:text-amber-400 disabled:opacity-40"
                    >
                      {locale === "ar" ? "تعطيل الصنف" : "Deactivate Item"}
                    </button>
                  ) : undefined
                }
              >
                <MobileRecordField
                  label={locale === "ar" ? "النوع" : "Type"}
                  value={item.item_type}
                  ltr
                />
                <MobileRecordField
                  label={locale === "ar" ? "التقييم" : "Valuation"}
                  value={item.valuation_method}
                  ltr
                />
              </MobileRecordCard>
            )}
          />

          {/* Warehouses Create + Lifecycle */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runMutation(
                () =>
                  apiClient.createWarehouse(aeId, {
                    code: whCode.trim(),
                    name: whName.trim(),
                    status: whStatus,
                    allow_negative_stock: false,
                  }),
                "تم إنشاء المستودع بنجاح.",
                "Warehouse created.",
                () => {
                  setWhCode("");
                  setWhName("");
                }
              );
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3"
          >
            <h2 className="text-sm font-semibold">
              {locale === "ar" ? "المستودعات (CON-05)" : "Warehouses (CON-05)"} ({data.warehouses.length})
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input
                type="text"
                data-testid="wh-code-input"
                required
                value={whCode}
                onChange={(e) => setWhCode(e.target.value)}
                placeholder={locale === "ar" ? "رمز المستودع (WH-01)" : "Warehouse Code"}
                className="px-3 py-2 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                type="text"
                data-testid="wh-name-input"
                required
                value={whName}
                onChange={(e) => setWhName(e.target.value)}
                placeholder={locale === "ar" ? "اسم المستودع" : "Warehouse Name"}
                className="px-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <select
                data-testid="wh-status-select"
                value={whStatus}
                onChange={(e) => setWhStatus(e.target.value as "draft" | "active")}
                className="px-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="active">{locale === "ar" ? "نشط" : "Active"}</option>
                <option value="draft">{locale === "ar" ? "مسودة" : "Draft"}</option>
              </select>
              <button
                type="submit"
                data-testid="wh-submit-btn"
                disabled={!isOnline || !contextReady || busy || !hasPerm("warehouse.create")}
                className="px-3 py-2 rounded bg-[#155E59] hover:bg-[#0F4C48] disabled:opacity-40 text-white text-xs font-medium"
              >
                {locale === "ar" ? "إنشاء مستودع" : "Create Warehouse"}
              </button>
            </div>

            {data.warehouses.length > 0 && (
              <div className="pt-2">
                <ResponsiveDataList
                  locale={locale}
                  items={data.warehouses}
                  getKey={(w) => w.id}
                  mobileListTestId="mobile-list-o2c-warehouses"
                  renderTable={() => (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                            <th className="py-2 px-3 text-start">{locale === "ar" ? "الرمز" : "Code"}</th>
                            <th className="py-2 px-3 text-start">{locale === "ar" ? "المستودع" : "Warehouse"}</th>
                            <th className="py-2 px-3 text-start">{locale === "ar" ? "الحالة" : "Status"}</th>
                            <th className="py-2 px-3 text-end">{locale === "ar" ? "دورة الحياة" : "Lifecycle"}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {data.warehouses.map((w) => (
                            <tr key={w.id}>
                              <td className="py-2 px-3 font-mono-tabular font-semibold">{w.code}</td>
                              <td className="py-2 px-3">{w.name}</td>
                              <td className="py-2 px-3">
                                <DocumentStatusBadge status={w.status} locale={locale} />
                              </td>
                              <td className="py-2 px-3 text-end space-x-2 rtl:space-x-reverse">
                                {w.status !== "active" && w.status !== "closed" && (
                                  <button
                                    type="button"
                                    disabled={!hasPerm("warehouse.activate") || busy}
                                    onClick={() => {
                                      void runMutation(
                                        () => apiClient.transitionWarehouseLifecycle(aeId, w.id, "active"),
                                        "تم تنشيط المستودع.",
                                        "Warehouse activated."
                                      );
                                    }}
                                    className="text-emerald-700 hover:underline disabled:opacity-40"
                                  >
                                    {locale === "ar" ? "تنشيط" : "Activate"}
                                  </button>
                                )}
                                {w.status === "active" && (
                                  <button
                                    type="button"
                                    disabled={!hasPerm("warehouse.suspend") || busy}
                                    onClick={() => {
                                      void runMutation(
                                        () => apiClient.transitionWarehouseLifecycle(aeId, w.id, "suspended", "Suspended"),
                                        "تم تعليق المستودع.",
                                        "Warehouse suspended."
                                      );
                                    }}
                                    className="text-amber-700 hover:underline disabled:opacity-40"
                                  >
                                    {locale === "ar" ? "تعليق" : "Suspend"}
                                  </button>
                                )}
                                {w.status !== "closed" && (
                                  <button
                                    type="button"
                                    disabled={!hasPerm("warehouse.close") || busy}
                                    onClick={() => {
                                      void runMutation(
                                        () => apiClient.transitionWarehouseLifecycle(aeId, w.id, "closed", "Closed"),
                                        "تم إغلاق المستودع.",
                                        "Warehouse closed."
                                      );
                                    }}
                                    className="text-rose-700 hover:underline disabled:opacity-40"
                                  >
                                    {locale === "ar" ? "إغلاق" : "Close"}
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  renderCard={(w) => (
                    <MobileRecordCard
                      testId={`mobile-card-o2c-wh-${w.code}`}
                      title={w.name}
                      subtitle={w.code}
                      subtitleLtr
                      badge={<DocumentStatusBadge status={w.status} locale={locale} />}
                      footer={
                        <>
                          {w.status !== "active" && w.status !== "closed" && (
                            <button
                              type="button"
                              disabled={!hasPerm("warehouse.activate") || busy}
                              onClick={() => {
                                void runMutation(
                                  () => apiClient.transitionWarehouseLifecycle(aeId, w.id, "active"),
                                  "تم تنشيط المستودع.",
                                  "Warehouse activated."
                                );
                              }}
                              className="flex-1 min-h-[44px] px-3 py-2 rounded-md border border-emerald-300 dark:border-emerald-800 text-xs font-medium text-emerald-700 dark:text-emerald-400 disabled:opacity-40"
                            >
                              {locale === "ar" ? "تنشيط" : "Activate"}
                            </button>
                          )}
                          {w.status === "active" && (
                            <button
                              type="button"
                              disabled={!hasPerm("warehouse.suspend") || busy}
                              onClick={() => {
                                void runMutation(
                                  () => apiClient.transitionWarehouseLifecycle(aeId, w.id, "suspended", "Suspended"),
                                  "تم تعليق المستودع.",
                                  "Warehouse suspended."
                                );
                              }}
                              className="flex-1 min-h-[44px] px-3 py-2 rounded-md border border-amber-300 dark:border-amber-800 text-xs font-medium text-amber-700 dark:text-amber-400 disabled:opacity-40"
                            >
                              {locale === "ar" ? "تعليق" : "Suspend"}
                            </button>
                          )}
                          {w.status !== "closed" && (
                            <button
                              type="button"
                              disabled={!hasPerm("warehouse.close") || busy}
                              onClick={() => {
                                void runMutation(
                                  () => apiClient.transitionWarehouseLifecycle(aeId, w.id, "closed", "Closed"),
                                  "تم إغلاق المستودع.",
                                  "Warehouse closed."
                                );
                              }}
                              className="flex-1 min-h-[44px] px-3 py-2 rounded-md border border-rose-300 dark:border-rose-800 text-xs font-medium text-rose-700 dark:text-rose-400 disabled:opacity-40"
                            >
                              {locale === "ar" ? "إغلاق" : "Close"}
                            </button>
                          )}
                        </>
                      }
                    />
                  )}
                />
              </div>
            )}
          </form>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: SALES INVOICES (Draft -> Validate -> Confirm & Post)         */}
      {/* =================================================================== */}
      {activeTab === "invoices" && (
        <div className="space-y-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!baseCurrencyCode || !openPeriodId) return;
              if (invLines.some((l) => l.unit_scale === null)) {
                setFeedback({
                  kind: "error",
                  text:
                    locale === "ar"
                      ? "يرجى تحديد الصنف أو مقياس وحدة القياس لكل سطر قبل الحفظ."
                      : "Select an item or unit scale for every line before saving.",
                });
                return;
              }
              if (invLines.some((l) => !l.tax_rate_id && !l.tax_category)) {
                setFeedback({
                  kind: "error",
                  text:
                    locale === "ar"
                      ? "يرجى اختيار معدل الضريبة (أو «بلا ضريبة / معفى 0%») لكل سطر قبل الحفظ."
                      : "Select a tax rate (or «No Tax / Exempt (0%)») for every line before saving.",
                });
                return;
              }
              const mappedLines = invLines.map((l) => ({
                ...(l.item_id ? { item_id: l.item_id } : {}),
                ...(l.warehouse_id ? { warehouse_id: l.warehouse_id } : {}),
                description: l.description.trim(),
                quantity_scaled: l.quantity_scaled.trim(),
                unit_scale: l.unit_scale as number,
                unit_price_minor: l.unit_price_minor.trim(),
                ...(l.tax_rate_id ? { tax_rate_id: l.tax_rate_id } : { tax_category: l.tax_category ?? "exempt" }),
              }));

              if (editingInvoiceId) {
                void runMutation(
                  () =>
                    apiClient.updateSalesInvoiceDraft(aeId, editingInvoiceId, editingInvoiceVersion, {
                      party_id: invPartyId,
                      fiscal_period_id: openPeriodId,
                      issue_date: invIssueDate,
                      due_date: invDueDate,
                      currency_code: baseCurrencyCode,
                      exchange_rate: "1",
                      notes: invNotes.trim() || null,
                      lines: mappedLines,
                    }),
                  "تم تحديث مسودة فاتورة المبيعات.",
                  "Sales invoice draft updated.",
                  () => setEditingInvoiceId(null)
                );
              } else {
                void runMutation(
                  () =>
                    apiClient.createSalesInvoiceDraft(aeId, {
                      party_id: invPartyId,
                      fiscal_period_id: openPeriodId,
                      issue_date: invIssueDate,
                      due_date: invDueDate,
                      currency_code: baseCurrencyCode,
                      exchange_rate: "1",
                      lines: mappedLines,
                    }),
                  "تم إنشاء مسودة فاتورة المبيعات بنجاح.",
                  "Sales invoice draft created.",
                  () => {
                    setInvNotes("");
                    setInvLines([
                      {
                        item_id: "",
                        warehouse_id: "",
                        description: "",
                        quantity_scaled: "100",
                        unit_scale: null,
                        unit_price_minor: "",
                        tax_rate_bps: null,
                        tax_rate_id: null,
                        tax_category: null,
      },
                    ]);
                  }
                );
              }
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">
                {editingInvoiceId
                  ? locale === "ar"
                    ? "تعديل مسودة فاتورة مبيعات"
                    : "Edit Draft Sales Invoice"
                  : locale === "ar"
                    ? "إنشاء مسودة فاتورة مبيعات (M14)"
                    : "Create Sales Invoice Draft (M14)"}
              </h2>
              {editingInvoiceId && (
                <button
                  type="button"
                  onClick={() => setEditingInvoiceId(null)}
                  className="text-xs text-slate-500 hover:underline"
                >
                  {locale === "ar" ? "إلغاء التعديل" : "Cancel Edit"}
                </button>
              )}
            </div>

            {data.customers.filter((c) => c.is_active).length === 0 && (
              <PrerequisiteGuidance
                testId="o2c-inv-customer-prerequisite"
                locale={locale}
                title={locale === "ar" ? "لا يوجد عملاء نشطون بعد" : "No active customers yet"}
                description={
                  locale === "ar"
                    ? "أضف عميلاً واحداً على الأقل لتتمكن من إصدار فاتورة مبيعات."
                    : "Add at least one customer before issuing a sales invoice."
                }
                actionLabel={locale === "ar" ? "الانتقال إلى العملاء" : "Go to Customers"}
                onAction={() => setActiveTab("customers")}
              />
            )}

            {data.customers.filter((c) => c.is_active).length > 0 &&
              (data.items.length === 0 || data.warehouses.length === 0) && (
                <PrerequisiteGuidance
                  testId="o2c-inv-catalog-prerequisite"
                  locale={locale}
                  title={
                    locale === "ar"
                      ? "الأصناف أو المستودعات غير مكتملة"
                      : "Items or warehouses are missing"
                  }
                  description={
                    locale === "ar"
                      ? "للفوترة المخزنية التلقائية، أضف صنفاً ومستودعاً نشطاً من تبويب الأصناف والمستودعات."
                      : "For automatic inventory deduction, add an item and active warehouse under Catalog."
                  }
                  actionLabel={locale === "ar" ? "فتح الأصناف والمستودعات" : "Open Catalog"}
                  onAction={() => setActiveTab("catalog")}
                />
              )}

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div>
                <label htmlFor="o2c-inv-party" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {locale === "ar" ? "العميل *" : "Customer *"}
                </label>
                <select
                  id="o2c-inv-party"
                  data-testid="inv-party-select"
                  required
                  value={invPartyId}
                  onChange={(e) => setInvPartyId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">{locale === "ar" ? "— اختر العميل —" : "— Select Customer —"}</option>
                  {data.customers
                    .filter((c) => c.is_active)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code ? `${c.code} — ` : ""}
                        {c.display_name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label htmlFor="o2c-inv-issue-date" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {locale === "ar" ? "تاريخ الإصدار *" : "Issue Date *"}
                </label>
                <input
                  id="o2c-inv-issue-date"
                  type="date"
                  data-testid="inv-issue-date-input"
                  dir="ltr"
                  required
                  value={invIssueDate}
                  onChange={(e) => setInvIssueDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label htmlFor="o2c-inv-due-date" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {locale === "ar" ? "تاريخ الاستحقاق *" : "Due Date *"}
                </label>
                <input
                  id="o2c-inv-due-date"
                  type="date"
                  data-testid="inv-due-date-input"
                  dir="ltr"
                  required
                  value={invDueDate}
                  onChange={(e) => setInvDueDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label htmlFor="o2c-inv-notes" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {locale === "ar" ? "ملاحظات (اختياري)" : "Notes (Optional)"}
                </label>
                <input
                  id="o2c-inv-notes"
                  type="text"
                  data-testid="inv-notes-input"
                  value={invNotes}
                  onChange={(e) => setInvNotes(e.target.value)}
                  placeholder={locale === "ar" ? "ملاحظة اختيارية" : "Optional notes"}
                  className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
            {invIssueDate && invDueDate && invDueDate < invIssueDate && (
              <InlineFieldError
                message={
                  locale === "ar"
                    ? "تاريخ الاستحقاق يجب أن يكون بعد تاريخ الإصدار أو مساوياً له."
                    : "Due date must be on or after the issue date."
                }
              />
            )}

            {/* Invoice Lines */}
            <div className="space-y-2">
              {invLines.map((line, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 md:grid-cols-8 gap-2 p-2.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50"
                >
                  <select
                    data-testid={`inv-line-item-select-${idx}`}
                    value={line.item_id}
                    onChange={(e) => {
                      const picked = data.items.find((i) => i.id === e.target.value);
                      const pickedUomScale = picked
                        ? (picked.unit_scale ??
                            data.uoms.find((u) => u.id === picked.uom_id)?.unit_scale ??
                            entityContext?.uoms.find((u) => u.id === picked.uom_id)?.unit_scale ??
                            null)
                        : null;
                      setInvLines((prev) =>
                        prev.map((l, i) =>
                          i === idx
                            ? {
                                ...l,
                                item_id: e.target.value,
                                description: picked ? picked.name : l.description,
                                unit_price_minor: picked ? picked.default_unit_price_minor : l.unit_price_minor,
                                unit_scale: picked ? pickedUomScale : l.unit_scale,
                              }
                            : l
                        )
                      );
                    }}
                    className="px-2 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">{locale === "ar" ? "صنف (اختياري)" : "Item (Optional)"}</option>
                    {data.items
                      .filter((i) => i.is_active)
                      .map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.sku} — {it.name}
                        </option>
                      ))}
                  </select>
                  <select
                    data-testid={`inv-line-wh-select-${idx}`}
                    value={line.warehouse_id}
                    onChange={(e) =>
                      setInvLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, warehouse_id: e.target.value } : l))
                      )
                    }
                    className="px-2 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">{locale === "ar" ? "المستودع" : "Warehouse"}</option>
                    {data.warehouses
                      .filter((w) => w.status === "active")
                      .map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.code} — {w.name}
                        </option>
                      ))}
                  </select>
                  <input
                    type="text"
                    data-testid={`inv-line-desc-input-${idx}`}
                    required
                    value={line.description}
                    onChange={(e) =>
                      setInvLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, description: e.target.value } : l))
                      )
                    }
                    placeholder={locale === "ar" ? "الوصف *" : "Description *"}
                    className="px-2 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <input
                    type="text"
                    data-testid={`inv-line-qty-input-${idx}`}
                    dir="ltr"
                    required
                    inputMode="numeric"
                    value={line.quantity_scaled}
                    onChange={(e) =>
                      setInvLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, quantity_scaled: e.target.value } : l))
                      )
                    }
                    placeholder={locale === "ar" ? "الكمية (مضاعفة)" : "Qty Scaled"}
                    className="px-2 py-1.5 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <select
                    data-testid={`inv-line-unit-scale-select-${idx}`}
                    aria-label={locale === "ar" ? "مقياس الوحدة" : "Unit Scale"}
                    value={line.unit_scale === null ? "" : String(line.unit_scale)}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setInvLines((prev) =>
                        prev.map((l, i) =>
                          i === idx
                            ? { ...l, unit_scale: raw === "" ? null : Number(raw) }
                            : l
                        )
                      );
                    }}
                    className="px-2 py-1.5 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">{locale === "ar" ? "المقياس *" : "Scale *"}</option>
                    {Array.from(
                      new Map(
                        (data.uoms.length > 0 ? data.uoms : entityContext?.uoms ?? []).map((u) => [
                          u.unit_scale,
                          u,
                        ])
                      ).values()
                    ).map((u) => (
                      <option key={u.id} value={u.unit_scale}>
                        {u.code} (10^{u.unit_scale})
                      </option>
                    ))}
                    {line.unit_scale !== null &&
                      !(data.uoms.length > 0 ? data.uoms : entityContext?.uoms ?? []).some(
                        (u) => u.unit_scale === line.unit_scale
                      ) && (
                        <option value={line.unit_scale}>
                          10^{line.unit_scale}
                        </option>
                      )}
                  </select>
                  <input
                    type="text"
                    data-testid={`inv-line-price-input-${idx}`}
                    dir="ltr"
                    required
                    inputMode="numeric"
                    value={line.unit_price_minor}
                    onChange={(e) =>
                      setInvLines((prev) =>
                        prev.map((l, i) => (i === idx ? { ...l, unit_price_minor: e.target.value } : l))
                      )
                    }
                    placeholder={locale === "ar" ? "سعر الوحدة (صغرى)" : "Unit Price (Minor)"}
                    className="px-2 py-1.5 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <select
                    data-testid={`inv-line-tax-select-${idx}`}
                    required
                    aria-label={locale === "ar" ? "الضريبة" : "Tax Rate"}
                    value={line.tax_rate_id ? "rate:" + line.tax_rate_id : line.tax_category ? "category:" + line.tax_category : ""}
                    onChange={(e) => {
                      const raw = e.target.value;
                      const selectedRate = (entityContext?.tax_rates ?? []).find((t) => t.id === raw.replace(/^rate:/, ""));
                      setInvLines((prev) =>
                        prev.map((l, i) =>
                          i !== idx ? l : raw.startsWith("rate:") && selectedRate
                            ? { ...l, tax_rate_id: selectedRate.id, tax_category: null, tax_rate_bps: selectedRate.rate_bps }
                            : raw === "category:exempt"
                              ? { ...l, tax_rate_id: null, tax_category: "exempt", tax_rate_bps: null }
                              : { ...l, tax_rate_id: null, tax_category: null, tax_rate_bps: null }
                        )
                      );
                    }}
                    className="px-2 py-1.5 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">
                      {locale === "ar" ? "— اختر الضريبة * —" : "— Select Tax * —"}
                    </option>
                    {(entityContext?.tax_rates ?? [])
                      .filter((t) => t.is_active)
                      .map((t) => (
                        <option key={t.id} value={"rate:" + t.id}>
                          {t.code} ({(t.rate_bps / 100).toFixed(2)}%)
                        </option>
                      ))}
                    <option value="category:exempt">
                      {locale === "ar" ? "بلا ضريبة / معفى (0%)" : "No Tax / Exempt (0%)"}
                    </option>
                  </select>
                  <div className="flex items-center justify-end">
                    {invLines.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setInvLines((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1.5 text-slate-400 hover:text-rose-600"
                        aria-label="Remove invoice line"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {(() => {
              const est = estimateInvoiceTotalsMinor(invLines);
              const selectedCustomer = data.customers.find((c) => c.id === invPartyId);
              return (
                <PrePostingReviewCard
                  testId="o2c-invoice-review-summary"
                  title={locale === "ar" ? "ملخص الفاتورة قبل الحفظ" : "Invoice Summary Before Saving"}
                  tone={est.hasInvalidNumber || est.hasMissingTax ? "warning" : "neutral"}
                  items={[
                    {
                      label: locale === "ar" ? "العميل" : "Customer",
                      value: selectedCustomer
                        ? selectedCustomer.display_name
                        : locale === "ar"
                          ? "غير محدد"
                          : "Not selected",
                      tone: selectedCustomer ? "default" : "warning",
                    },
                    {
                      label: locale === "ar" ? "عدد السطور" : "Line Count",
                      value: String(invLines.length),
                    },
                    {
                      label: locale === "ar" ? "الضريبة التقديرية" : "Estimated Tax",
                      value:
                        est.taxMinor === null
                          ? locale === "ar"
                            ? "— (اختر الضريبة)"
                            : "— (Select Tax)"
                          : formatMoneySafe(est.taxMinor, baseCurrencyScale, baseCurrencyCode),
                      tone: est.taxMinor === null ? "warning" : "default",
                      ltr: est.taxMinor !== null,
                    },
                    {
                      label: locale === "ar" ? "الإجمالي التقديري" : "Estimated Total",
                      value:
                        est.grandTotalMinor === null
                          ? locale === "ar"
                            ? "— (غير مكتمل)"
                            : "— (Incomplete)"
                          : formatMoneySafe(est.grandTotalMinor, baseCurrencyScale, baseCurrencyCode),
                      tone:
                        est.grandTotalMinor === null
                          ? "warning"
                          : est.grandTotalMinor > 0n
                            ? "success"
                            : "default",
                      ltr: est.grandTotalMinor !== null,
                    },
                  ]}
                  note={
                    locale === "ar"
                      ? "تُحفظ الفاتورة كمسودة أولاً، وعند الترحيل تُثبت المديونية على العميل (مدين: ذمم مدينة / دائن: إيرادات المبيعات والضريبة إن وجدت)."
                      : "Saved as a draft first. Upon posting, it debits Accounts Receivable and credits Sales Revenue (plus tax if applicable)."
                  }
                />
              );
            })()}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() =>
                  setInvLines((prev) => [
                    ...prev,
                    {
                      item_id: "",
                      warehouse_id: "",
                      description: "",
                      quantity_scaled: "100",
                      unit_scale: null,
                      unit_price_minor: "",
                      tax_rate_bps: null,
                      tax_rate_id: null,
                      tax_category: null,
      },
                  ])
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{locale === "ar" ? "إضافة سطر" : "Add Line"}</span>
              </button>
              <button
                type="submit"
                data-testid="inv-submit-btn"
                disabled={
                  !isOnline ||
                  !contextReady ||
                  !openPeriodId ||
                  busy ||
                  !hasPerm(editingInvoiceId ? "sales_invoice.update" : "sales_invoice.create")
                }
                className="px-5 py-2.5 rounded-md bg-[#155E59] hover:bg-[#0F4C48] disabled:opacity-40 text-white text-sm font-semibold transition-colors"
              >
                {editingInvoiceId
                  ? locale === "ar"
                    ? "حفظ المسودة"
                    : "Save Draft"
                  : locale === "ar"
                    ? "إنشاء مسودة فاتورة"
                    : "Create Draft Invoice"}
              </button>
            </div>
          </form>

          {/* Invoices Responsive List */}
          <div className="no-print flex items-center justify-end">
            <div className="relative">
              <button
                type="button"
                data-testid="o2c-invoices-columns-btn"
                aria-expanded={invColsOpen}
                onClick={() => setInvColsOpen((prev) => !prev)}
                className="min-h-[44px] lg:min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                <Columns3 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{locale === "ar" ? "الأعمدة" : "Columns"}</span>
              </button>
              {invColsOpen && (
                <div className="absolute z-30 mt-1.5 end-0 min-w-[170px] rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-2 space-y-1 text-xs">
                  {[
                    { key: "status", label: locale === "ar" ? "الحالة" : "Status" },
                    { key: "date", label: locale === "ar" ? "التاريخ" : "Date" },
                    { key: "total", label: locale === "ar" ? "الإجمالي" : "Grand Total" },
                    { key: "outstanding", label: locale === "ar" ? "المتبقي (AR)" : "Outstanding" },
                  ].map((col) => (
                    <label key={col.key} className="flex items-center gap-2 px-2 py-1 rounded hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!hiddenInvCols.has(col.key)}
                        onChange={() => toggleInvCol(col.key)}
                        className="rounded border-slate-300 text-[#155E59]"
                      />
                      <span>{col.label}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          </div>
          <ResponsiveDataList
            locale={locale}
            items={data.salesInvoices}
            getKey={(inv) => inv.id}
            mobileListTestId="mobile-list-o2c-invoices"
            emptyState={
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 text-center text-xs text-slate-500">
                {locale === "ar" ? "لا توجد فواتير مبيعات محمّلة." : "No sales invoices loaded."}
              </div>
            }
            renderTable={() => (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                      <th className="py-2.5 px-3 text-start">{locale === "ar" ? "الرقم" : "Doc #"}</th>
                      {!hiddenInvCols.has("status") && <th className="py-2.5 px-3 text-start">{locale === "ar" ? "الحالة" : "Status"}</th>}
                      {!hiddenInvCols.has("date") && <th className="py-2.5 px-3 text-start">{locale === "ar" ? "التاريخ" : "Date"}</th>}
                      {!hiddenInvCols.has("total") && <th className="py-2.5 px-3 text-end">{locale === "ar" ? "الإجمالي" : "Grand Total"}</th>}
                      {!hiddenInvCols.has("outstanding") && <th className="py-2.5 px-3 text-end">{locale === "ar" ? "المتبقي (AR)" : "Outstanding"}</th>}
                      <th className="py-2.5 px-3 text-end">{locale === "ar" ? "إجراءات" : "Actions"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.salesInvoices.map((inv) => (
                      <tr key={inv.id} data-testid={`inv-row-${inv.document_number}`}>
                        <td className="py-2.5 px-3 font-mono-tabular font-semibold">{inv.document_number}</td>
                        {!hiddenInvCols.has("status") && (
                          <td className="py-2.5 px-3">
                            <DocumentStatusBadge
                              status={inv.status === "draft" && inv.is_validated ? "validated" : inv.status}
                              locale={locale}
                            />
                            <span className="hidden" aria-hidden="true">
                              {inv.status === "draft" && inv.is_validated ? "draft validated" : inv.status}
                            </span>
                          </td>
                        )}
                        {!hiddenInvCols.has("date") && <td className="py-2.5 px-3 font-mono-tabular">{inv.issue_date}</td>}
                        {!hiddenInvCols.has("total") && (
                          <td className="py-2.5 px-3 text-end font-mono-tabular">
                            {formatMoneySafe(inv.grand_total_minor, baseCurrencyScale, inv.currency_code)}
                          </td>
                        )}
                        {!hiddenInvCols.has("outstanding") && (
                          <td className="py-2.5 px-3 text-end font-mono-tabular font-semibold">
                            {formatMoneySafe(inv.outstanding_minor, baseCurrencyScale, inv.currency_code)}
                          </td>
                        )}
                        <td className="py-2.5 px-3 text-end space-x-2 rtl:space-x-reverse">
                          <button
                            type="button"
                            data-testid={`inv-inspect-${inv.document_number}`}
                            onClick={async () => {
                              const res = await apiClient.getSalesInvoice(aeId, inv.id);
                              if (res.ok && res.data) {
                                setSelectedInvoiceDetail(res.data);
                              } else {
                                setFeedback({ kind: "error", text: formatApiError(res, locale) });
                              }
                            }}
                            className="text-slate-700 dark:text-slate-300 hover:underline"
                          >
                            {locale === "ar" ? "تفاصيل" : "Inspect"}
                          </button>
                          {inv.status === "draft" && (
                            <button
                              type="button"
                              disabled={!hasPerm("sales_invoice.update") || busy}
                              onClick={async () => {
                                const res = await apiClient.getSalesInvoice(aeId, inv.id);
                                if (res.ok && res.data) {
                                  setEditingInvoiceId(res.data.id);
                                  setEditingInvoiceVersion(res.data.version);
                                  setInvPartyId(res.data.party_id);
                                  setInvIssueDate(res.data.issue_date);
                                  setInvDueDate(res.data.due_date);
                                  setInvNotes(res.data.notes ?? "");
                                  if (res.data.lines && res.data.lines.length > 0) {
                                    setInvLines(
                                      res.data.lines.map((l) => ({
                                        item_id: l.item_id ?? "",
                                        warehouse_id: l.warehouse_id ?? "",
                                        description: l.description,
                                        quantity_scaled: l.quantity_scaled,
                                        unit_scale: l.unit_scale,
                                        unit_price_minor: l.unit_price_minor,
                                        tax_rate_bps: l.tax_rate_bps,
                                        tax_rate_id: l.tax_rate_id ?? null,
                                        tax_category: l.tax_category_snapshot && l.tax_category_snapshot !== "standard" ? l.tax_category_snapshot : null,
                                      }))
                                    );
                                  }
                                }
                              }}
                              className="text-slate-700 dark:text-slate-300 hover:underline disabled:opacity-40"
                            >
                              {locale === "ar" ? "تعديل" : "Edit"}
                            </button>
                          )}
                          {inv.status === "draft" && !inv.is_validated && (
                            <button
                              type="button"
                              data-testid={`inv-validate-${inv.document_number}`}
                              disabled={!hasPerm("sales_invoice.update") || busy}
                              onClick={() => {
                                void runMutation(
                                  () => apiClient.validateSalesInvoice(aeId, inv.id),
                                  `تم اعتماد/التحقق من المسودة ${inv.document_number}.`,
                                  `Invoice ${inv.document_number} validated.`
                                );
                              }}
                              className="text-indigo-700 dark:text-indigo-400 hover:underline disabled:opacity-40"
                            >
                              {locale === "ar" ? "تحقق" : "Validate"}
                            </button>
                          )}
                          {inv.status === "draft" && (
                            <button
                              type="button"
                              data-testid={`inv-post-${inv.document_number}`}
                              disabled={!hasPerm("sales_invoice.post") || busy}
                              onClick={() => {
                                setConfirmPostChecked(false);
                                setPendingPostAction({
                                  kind: "invoice",
                                  id: inv.id,
                                  label: inv.document_number,
                                });
                              }}
                              className="text-[#155E59] dark:text-teal-400 font-semibold hover:underline disabled:opacity-40"
                            >
                              {locale === "ar" ? "ترحيل" : "Post"}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            renderCard={(inv) => (
              <MobileRecordCard
                testId={`mobile-card-o2c-inv-${inv.document_number}`}
                title={<span dir="ltr" className="font-mono-tabular inline-block">{inv.document_number}</span>}
                subtitle={inv.issue_date}
                subtitleLtr
                badge={
                  <DocumentStatusBadge
                    status={inv.status === "draft" && inv.is_validated ? "validated" : inv.status}
                    locale={locale}
                  />
                }
                highlightLabel={locale === "ar" ? "الإجمالي" : "Grand Total"}
                highlightAmount={formatMoneySafe(inv.grand_total_minor, baseCurrencyScale, inv.currency_code)}
                footer={
                  <>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await apiClient.getSalesInvoice(aeId, inv.id);
                        if (res.ok && res.data) {
                          setSelectedInvoiceDetail(res.data);
                        } else {
                          setFeedback({ kind: "error", text: formatApiError(res, locale) });
                        }
                      }}
                      className="flex-1 px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
                    >
                      {locale === "ar" ? "تفاصيل" : "Inspect"}
                    </button>
                    {inv.status === "draft" && (
                      <button
                        type="button"
                        disabled={!hasPerm("sales_invoice.update") || busy}
                        onClick={async () => {
                          const res = await apiClient.getSalesInvoice(aeId, inv.id);
                          if (res.ok && res.data) {
                            setEditingInvoiceId(res.data.id);
                            setEditingInvoiceVersion(res.data.version);
                            setInvPartyId(res.data.party_id);
                            setInvIssueDate(res.data.issue_date);
                            setInvDueDate(res.data.due_date);
                            setInvNotes(res.data.notes ?? "");
                            if (res.data.lines && res.data.lines.length > 0) {
                              setInvLines(
                                res.data.lines.map((l) => ({
                                  item_id: l.item_id ?? "",
                                  warehouse_id: l.warehouse_id ?? "",
                                  description: l.description,
                                  quantity_scaled: l.quantity_scaled,
                                  unit_scale: l.unit_scale,
                                  unit_price_minor: l.unit_price_minor,
                                  tax_rate_bps: l.tax_rate_bps,
                                  tax_rate_id: l.tax_rate_id ?? null,
                                  tax_category: l.tax_category_snapshot && l.tax_category_snapshot !== "standard" ? l.tax_category_snapshot : null,
                                }))
                              );
                            }
                          }
                        }}
                        className="flex-1 px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40"
                      >
                        {locale === "ar" ? "تعديل" : "Edit"}
                      </button>
                    )}
                    {inv.status === "draft" && !inv.is_validated && (
                      <button
                        type="button"
                        disabled={!hasPerm("sales_invoice.update") || busy}
                        onClick={() => {
                          void runMutation(
                            () => apiClient.validateSalesInvoice(aeId, inv.id),
                            `تم اعتماد/التحقق من المسودة ${inv.document_number}.`,
                            `Invoice ${inv.document_number} validated.`
                          );
                        }}
                        className="flex-1 px-3 py-2 rounded-md border border-indigo-300 dark:border-indigo-800 text-xs font-medium text-indigo-700 dark:text-indigo-400 disabled:opacity-40"
                      >
                        {locale === "ar" ? "تحقق" : "Validate"}
                      </button>
                    )}
                    {inv.status === "draft" && (
                      <button
                        type="button"
                        disabled={!hasPerm("sales_invoice.post") || busy}
                        onClick={() => {
                          setConfirmPostChecked(false);
                          setPendingPostAction({
                            kind: "invoice",
                            id: inv.id,
                            label: inv.document_number,
                          });
                        }}
                        className="flex-1 px-3 py-2 rounded-md bg-[#155E59] hover:bg-[#0F4C48] text-white text-xs font-semibold disabled:opacity-40"
                      >
                        {locale === "ar" ? "ترحيل" : "Post"}
                      </button>
                    )}
                  </>
                }
              >
                <MobileRecordField
                  label={locale === "ar" ? "المتبقي (AR)" : "Outstanding"}
                  value={formatMoneySafe(inv.outstanding_minor, baseCurrencyScale, inv.currency_code)}
                  ltr
                  valueClassName="font-semibold text-slate-900 dark:text-white"
                />
                <MobileRecordField
                  label={locale === "ar" ? "تاريخ الإصدار" : "Issue Date"}
                  value={inv.issue_date}
                  ltr
                />
              </MobileRecordCard>
            )}
          />

          {selectedInvoiceDetail && (
            <div data-testid="inv-detail-panel" className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold font-mono-tabular" dir="ltr">
                    {selectedInvoiceDetail.document_number}
                  </span>
                  <DocumentStatusBadge status={selectedInvoiceDetail.status} locale={locale} />
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedInvoiceDetail(null)}
                  className="text-slate-500 hover:underline"
                >
                  {locale === "ar" ? "إغلاق" : "Close"}
                </button>
              </div>
              <div className="font-mono-tabular text-slate-600 dark:text-slate-400">
                JE: {selectedInvoiceDetail.journal_entry_id ?? "—"} | Returned:{" "}
                {formatMoneySafe(
                  selectedInvoiceDetail.returned_total_minor,
                  baseCurrencyScale,
                  selectedInvoiceDetail.currency_code
                )}{" "}
                | Allocated:{" "}
                {formatMoneySafe(
                  selectedInvoiceDetail.allocated_total_minor,
                  baseCurrencyScale,
                  selectedInvoiceDetail.currency_code
                )}
              </div>
              {(selectedInvoiceDetail.lines ?? []).map((ln) => (
                <div key={ln.id} className="flex items-center justify-between border-t border-slate-200 dark:border-slate-800 pt-1.5">
                  <span>
                    #{ln.line_no} {ln.description} (qty_scaled: {ln.quantity_scaled})
                  </span>
                  <span className="font-mono-tabular">
                    {formatMoneySafe(ln.line_gross_minor, baseCurrencyScale, selectedInvoiceDetail.currency_code)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 4: SALES RETURNS                                                */}
      {/* =================================================================== */}
      {activeTab === "returns" && (
        <div className="space-y-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!openPeriodId || !retInvoiceId || !retLineId || !retQtyScaled.trim()) return;
              void runMutation(
                () =>
                  apiClient.createSalesReturnDraft(aeId, {
                    sales_invoice_id: retInvoiceId,
                    fiscal_period_id: openPeriodId,
                    return_date: retDate,
                    reason: retReason.trim(),
                    lines: [
                      {
                        sales_invoice_line_id: retLineId,
                        quantity_scaled: retQtyScaled.trim(),
                      },
                    ],
                  }),
                "تم إنشاء مسودة مرتجع المبيعات.",
                "Sales return draft created.",
                () => {
                  setRetReason("");
                  setRetQtyScaled("");
                }
              );
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3"
          >
            <h2 className="text-sm font-semibold">
              {locale === "ar" ? "إنشاء مرتجع مبيعات (M16)" : "Create Sales Return Draft (M16)"}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
              <select
                data-testid="ret-invoice-select"
                required
                value={retInvoiceId}
                onChange={async (e) => {
                  const id = e.target.value;
                  setRetInvoiceId(id);
                  setRetLineId("");
                  setRetInvoiceDetail(null);
                  if (id && aeId) {
                    const res = await apiClient.getSalesInvoice(aeId, id);
                    if (res.ok && res.data) {
                      setRetInvoiceDetail(res.data);
                    }
                  }
                }}
                className="px-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">{locale === "ar" ? "اختر فاتورة مرحّلة *" : "Select Posted Invoice *"}</option>
                {data.salesInvoices
                  .filter((inv) => inv.status === "posted")
                  .map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.document_number}
                    </option>
                  ))}
              </select>
              <select
                data-testid="ret-line-select"
                required
                value={retLineId}
                onChange={(e) => setRetLineId(e.target.value)}
                className="px-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">{locale === "ar" ? "اختر سطر الفاتورة *" : "Select Invoice Line *"}</option>
                {(retInvoiceDetail?.lines ?? []).map((ln) => (
                  <option key={ln.id} value={ln.id}>
                    #{ln.line_no} {ln.description} (rem: {ln.remaining_returnable_qty_scaled ?? ln.quantity_scaled})
                  </option>
                ))}
              </select>
              <input
                type="text"
                data-testid="ret-qty-input"
                dir="ltr"
                required
                inputMode="numeric"
                value={retQtyScaled}
                onChange={(e) => setRetQtyScaled(e.target.value)}
                placeholder={locale === "ar" ? "الكمية المرتجعة (scaled)" : "Return Qty Scaled"}
                className="px-3 py-2 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                type="date"
                data-testid="ret-date-input"
                dir="ltr"
                required
                value={retDate}
                onChange={(e) => setRetDate(e.target.value)}
                className="px-3 py-2 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                type="text"
                data-testid="ret-reason-input"
                required
                minLength={3}
                value={retReason}
                onChange={(e) => setRetReason(e.target.value)}
                placeholder={locale === "ar" ? "سبب المرتجع *" : "Return Reason *"}
                className="px-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <button
              type="submit"
              data-testid="ret-submit-btn"
              disabled={!isOnline || !contextReady || !openPeriodId || busy || !hasPerm("sales_return.create")}
              className="px-4 py-2 rounded-md bg-[#155E59] hover:bg-[#0F4C48] disabled:opacity-40 text-white text-xs font-medium"
            >
              {locale === "ar" ? "إنشاء مسودة مرتجع" : "Create Return Draft"}
            </button>
          </form>

          <ResponsiveDataList
            locale={locale}
            items={data.salesReturns}
            getKey={(sr) => sr.id}
            mobileListTestId="mobile-list-o2c-returns"
            emptyState={
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 text-center text-xs text-slate-500">
                {locale === "ar" ? "لا توجد مرتجعات مبيعات." : "No sales returns loaded."}
              </div>
            }
            renderTable={() => (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                      <th className="py-2 px-3 text-start">{locale === "ar" ? "الرقم" : "Doc #"}</th>
                      <th className="py-2 px-3 text-start">{locale === "ar" ? "الحالة" : "Status"}</th>
                      <th className="py-2 px-3 text-start">{locale === "ar" ? "السبب" : "Reason"}</th>
                      <th className="py-2 px-3 text-end">{locale === "ar" ? "الإجمالي" : "Total"}</th>
                      <th className="py-2 px-3 text-end">{locale === "ar" ? "إجراء" : "Action"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.salesReturns.map((sr) => (
                      <tr key={sr.id} data-testid={`ret-row-${sr.document_number}`}>
                        <td className="py-2 px-3 font-mono-tabular font-semibold">{sr.document_number}</td>
                        <td className="py-2 px-3">
                          <DocumentStatusBadge status={sr.status} locale={locale} />
                          <span className="hidden" aria-hidden="true">{sr.status}</span>
                        </td>
                        <td className="py-2 px-3">{sr.reason}</td>
                        <td className="py-2 px-3 text-end font-mono-tabular">
                          {formatMoneySafe(sr.total_minor, baseCurrencyScale, sr.currency_code)}
                        </td>
                        <td className="py-2 px-3 text-end">
                          {sr.status === "draft" && (
                            <button
                              type="button"
                              data-testid={`ret-post-${sr.document_number}`}
                              disabled={!hasPerm("sales_return.post") || busy}
                              onClick={() => {
                                setConfirmPostChecked(false);
                                setPendingPostAction({
                                  kind: "return",
                                  id: sr.id,
                                  label: sr.document_number,
                                });
                              }}
                              className="text-[#155E59] font-semibold hover:underline disabled:opacity-40"
                            >
                              {locale === "ar" ? "ترحيل" : "Post"}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            renderCard={(sr) => (
              <MobileRecordCard
                testId={`mobile-card-o2c-ret-${sr.document_number}`}
                title={<span dir="ltr" className="font-mono-tabular inline-block">{sr.document_number}</span>}
                subtitle={sr.reason}
                badge={<DocumentStatusBadge status={sr.status} locale={locale} />}
                highlightLabel={locale === "ar" ? "الإجمالي" : "Total"}
                highlightAmount={formatMoneySafe(sr.total_minor, baseCurrencyScale, sr.currency_code)}
                footer={
                  sr.status === "draft" ? (
                    <button
                      type="button"
                      disabled={!hasPerm("sales_return.post") || busy}
                      onClick={() => {
                        setConfirmPostChecked(false);
                        setPendingPostAction({
                          kind: "return",
                          id: sr.id,
                          label: sr.document_number,
                        });
                      }}
                      className="flex-1 min-h-[44px] px-3 py-2 rounded-md bg-[#155E59] hover:bg-[#0F4C48] text-white text-xs font-semibold disabled:opacity-40"
                    >
                      {locale === "ar" ? "ترحيل المرتجع" : "Post Return"}
                    </button>
                  ) : undefined
                }
              />
            )}
          />
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 5: CASH RECEIPTS                                                */}
      {/* =================================================================== */}
      {activeTab === "receipts" && (
        <div className="space-y-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!baseCurrencyCode || !openPeriodId || !rcptAccountId) return;
              const payload: Record<string, unknown> = {
                party_id: rcptPartyId,
                fiscal_period_id: openPeriodId,
                receipt_date: rcptDate,
                currency_code: baseCurrencyCode,
                exchange_rate: "1",
                amount_minor: rcptAmountMinor.trim(),
                cash_account_id: rcptChannel === "cash" ? rcptAccountId : null,
                bank_account_id: rcptChannel === "bank" ? rcptAccountId : null,
                reference: rcptRef.trim() || null,
              };

              if (editingReceiptId) {
                void runMutation(
                  () =>
                    apiClient.updateCashReceiptDraft(aeId, editingReceiptId, editingReceiptVersion, payload),
                  "تم تحديث مسودة سند القبض.",
                  "Cash receipt draft updated.",
                  () => {
                    setEditingReceiptId(null);
                    setRcptAmountMinor("");
                    setRcptRef("");
                  }
                );
              } else {
                void runMutation(
                  () => apiClient.createCashReceiptDraft(aeId, payload),
                  "تم إنشاء مسودة سند القبض بنجاح.",
                  "Cash receipt draft created.",
                  () => {
                    setRcptAmountMinor("");
                    setRcptRef("");
                  }
                );
              }
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3"
          >
            <h2 className="text-sm font-semibold">
              {locale === "ar" ? "سندات قبض العملاء (M20)" : "Customer Cash Receipts (M20)"}
            </h2>
            {data.customers.length === 0 && (
              <PrerequisiteGuidance
                testId="o2c-rcpt-customer-prerequisite"
                locale={locale}
                title={locale === "ar" ? "لا يوجد عملاء بعد" : "No customers yet"}
                description={
                  locale === "ar"
                    ? "أضف عميلاً أولاً لتسجيل سند قبض."
                    : "Add a customer first to record a cash receipt."
                }
                actionLabel={locale === "ar" ? "الانتقال إلى العملاء" : "Go to Customers"}
                onAction={() => setActiveTab("customers")}
              />
            )}
            <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-3">
              <div>
                <label htmlFor="o2c-rcpt-party" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {locale === "ar" ? "العميل *" : "Customer *"}
                </label>
                <select
                  id="o2c-rcpt-party"
                  data-testid="rcpt-party-select"
                  required
                  value={rcptPartyId}
                  onChange={(e) => setRcptPartyId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">{locale === "ar" ? "— العميل —" : "— Customer —"}</option>
                  {data.customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.display_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="o2c-rcpt-channel" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {locale === "ar" ? "طريقة القبض" : "Channel"}
                </label>
                <select
                  id="o2c-rcpt-channel"
                  data-testid="rcpt-channel-select"
                  value={rcptChannel}
                  onChange={(e) => {
                    setRcptChannel(e.target.value as "cash" | "bank");
                    setRcptAccountId("");
                  }}
                  className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="cash">{locale === "ar" ? "صندوق نقدي" : "Cash Box"}</option>
                  <option value="bank">{locale === "ar" ? "حساب بنكي" : "Bank Account"}</option>
                </select>
              </div>
              <div>
                <label htmlFor="o2c-rcpt-account" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {locale === "ar" ? "الحساب *" : "Account *"}
                </label>
                <select
                  id="o2c-rcpt-account"
                  data-testid="rcpt-account-select"
                  required
                  value={rcptAccountId}
                  onChange={(e) => setRcptAccountId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">{locale === "ar" ? "— اختر الحساب —" : "— Select Account —"}</option>
                  {rcptChannel === "cash"
                    ? (entityContext?.cash_accounts ?? [])
                        .filter((a) => a.is_active)
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.code} — {a.name} ({a.currency_code})
                          </option>
                        ))
                    : (entityContext?.bank_accounts ?? [])
                        .filter((a) => a.is_active)
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.code} — {a.name} ({a.currency_code})
                          </option>
                        ))}
                </select>
              </div>
              <div>
                <label htmlFor="o2c-rcpt-date" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {locale === "ar" ? "التاريخ *" : "Date *"}
                </label>
                <input
                  id="o2c-rcpt-date"
                  type="date"
                  data-testid="rcpt-date-input"
                  dir="ltr"
                  required
                  value={rcptDate}
                  onChange={(e) => setRcptDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label htmlFor="o2c-rcpt-amount" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {locale === "ar" ? "المبلغ (صغرى) *" : "Amount (Minor) *"}
                </label>
                <input
                  id="o2c-rcpt-amount"
                  type="text"
                  data-testid="rcpt-amount-input"
                  dir="ltr"
                  required
                  inputMode="numeric"
                  value={rcptAmountMinor}
                  onChange={(e) => setRcptAmountMinor(e.target.value)}
                  placeholder="0"
                  className="w-full px-3 py-2 text-sm font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label htmlFor="o2c-rcpt-ref" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {locale === "ar" ? "المرجع (اختياري)" : "Reference (Optional)"}
                </label>
                <input
                  id="o2c-rcpt-ref"
                  type="text"
                  data-testid="rcpt-ref-input"
                  value={rcptRef}
                  onChange={(e) => setRcptRef(e.target.value)}
                  placeholder={locale === "ar" ? "رقم الحوالة / الإيصال" : "Optional ref"}
                  className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
            {(() => {
              const cust = data.customers.find((c) => c.id === rcptPartyId);
              const amt = safePositiveBigInt(rcptAmountMinor);
              return (
                <PrePostingReviewCard
                  testId="o2c-receipt-review-summary"
                  title={locale === "ar" ? "ملخص سند القبض قبل الحفظ" : "Receipt Summary Before Saving"}
                  items={[
                    {
                      label: locale === "ar" ? "العميل" : "Customer",
                      value: cust ? cust.display_name : locale === "ar" ? "غير محدد" : "Not selected",
                    },
                    {
                      label: locale === "ar" ? "القناة" : "Channel",
                      value: rcptChannel === "cash" ? (locale === "ar" ? "صندوق نقدي" : "Cash Box") : (locale === "ar" ? "حساب بنكي" : "Bank Account"),
                    },
                    {
                      label: locale === "ar" ? "المبلغ" : "Amount",
                      value: amt !== null ? formatMoneySafe(amt, baseCurrencyScale, baseCurrencyCode) : "—",
                      tone: amt !== null && amt > 0n ? "success" : "default",
                      ltr: true,
                    },
                    {
                      label: locale === "ar" ? "التاريخ" : "Date",
                      value: rcptDate || "—",
                      ltr: true,
                    },
                  ]}
                  note={
                    locale === "ar"
                      ? "عند الترحيل يُثبت التحصيل (مدين: الصندوق أو البنك / دائن: ذمم العملاء)، ويمكن تخصيصه بعدها على فاتورة أو عدة فواتير."
                      : "Posting debits Cash/Bank and credits Accounts Receivable. You can then allocate it across one or more invoices."
                  }
                />
              );
            })()}
            <button
              type="submit"
              data-testid="rcpt-submit-btn"
              disabled={!isOnline || !contextReady || !openPeriodId || busy || !hasPerm("cash_receipt.create")}
              className="px-5 py-2.5 rounded-md bg-[#155E59] hover:bg-[#0F4C48] disabled:opacity-40 text-white text-sm font-semibold transition-colors"
            >
              {editingReceiptId
                ? locale === "ar"
                  ? "حفظ التعديل"
                  : "Save Draft"
                : locale === "ar"
                  ? "إنشاء مسودة سند قبض"
                  : "Create Receipt Draft"}
            </button>
          </form>

          <ResponsiveDataList
            locale={locale}
            items={data.cashReceipts}
            getKey={(r) => r.id}
            mobileListTestId="mobile-list-o2c-receipts"
            emptyState={
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 text-center text-xs text-slate-500">
                {locale === "ar" ? "لا توجد سندات قبض محمّلة." : "No cash receipts loaded."}
              </div>
            }
            renderTable={() => (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                      <th className="py-2 px-3 text-start">{locale === "ar" ? "الرقم" : "Doc #"}</th>
                      <th className="py-2 px-3 text-start">{locale === "ar" ? "الحالة" : "Status"}</th>
                      <th className="py-2 px-3 text-end">{locale === "ar" ? "المبلغ" : "Amount"}</th>
                      <th className="py-2 px-3 text-end">{locale === "ar" ? "غير مخصص" : "Unallocated"}</th>
                      <th className="py-2 px-3 text-end">{locale === "ar" ? "إجراءات" : "Actions"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.cashReceipts.map((r) => (
                      <tr key={r.id} data-testid={`rcpt-row-${r.document_number}`}>
                        <td className="py-2 px-3 font-mono-tabular font-semibold">{r.document_number}</td>
                        <td className="py-2 px-3">
                          <DocumentStatusBadge status={r.status} locale={locale} />
                          <span className="hidden" aria-hidden="true">{r.status}</span>
                        </td>
                        <td className="py-2 px-3 text-end font-mono-tabular">
                          {formatMoneySafe(r.amount_minor, baseCurrencyScale, r.currency_code)}
                        </td>
                        <td className="py-2 px-3 text-end font-mono-tabular font-semibold">
                          {formatMoneySafe(r.unallocated_minor, baseCurrencyScale, r.currency_code)}
                        </td>
                        <td className="py-2 px-3 text-end space-x-2 rtl:space-x-reverse">
                          {r.status === "draft" && (
                            <>
                              <button
                                type="button"
                                disabled={!hasPerm("cash_receipt.create") || busy}
                                onClick={() => {
                                  setEditingReceiptId(r.id);
                                  setEditingReceiptVersion(r.version);
                                  setRcptPartyId(r.party_id ?? "");
                                  setRcptDate(r.receipt_date);
                                  setRcptAmountMinor(r.amount_minor);
                                  if (r.bank_account_id) {
                                    setRcptChannel("bank");
                                    setRcptAccountId(r.bank_account_id);
                                  } else {
                                    setRcptChannel("cash");
                                    setRcptAccountId(r.cash_account_id ?? "");
                                  }
                                  setRcptRef(r.reference ?? "");
                                }}
                                className="text-slate-700 dark:text-slate-300 hover:underline disabled:opacity-40"
                              >
                                {locale === "ar" ? "تعديل" : "Edit"}
                              </button>
                              <button
                                type="button"
                                data-testid={`rcpt-post-${r.document_number}`}
                                disabled={!hasPerm("cash_receipt.post") || busy}
                                onClick={() => {
                                  setConfirmPostChecked(false);
                                  setPendingPostAction({
                                    kind: "receipt",
                                    id: r.id,
                                    label: r.document_number,
                                  });
                                }}
                                className="text-[#155E59] font-semibold hover:underline disabled:opacity-40"
                              >
                                {locale === "ar" ? "ترحيل" : "Post"}
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            renderCard={(r) => (
              <MobileRecordCard
                testId={`mobile-card-o2c-rcpt-${r.document_number}`}
                title={<span dir="ltr" className="font-mono-tabular inline-block">{r.document_number}</span>}
                subtitle={r.receipt_date}
                subtitleLtr
                badge={<DocumentStatusBadge status={r.status} locale={locale} />}
                highlightLabel={locale === "ar" ? "المبلغ" : "Amount"}
                highlightAmount={formatMoneySafe(r.amount_minor, baseCurrencyScale, r.currency_code)}
                footer={
                  r.status === "draft" ? (
                    <>
                      <button
                        type="button"
                        disabled={!hasPerm("cash_receipt.create") || busy}
                        onClick={() => {
                          setEditingReceiptId(r.id);
                          setEditingReceiptVersion(r.version);
                          setRcptPartyId(r.party_id ?? "");
                          setRcptDate(r.receipt_date);
                          setRcptAmountMinor(r.amount_minor);
                          if (r.bank_account_id) {
                            setRcptChannel("bank");
                            setRcptAccountId(r.bank_account_id);
                          } else {
                            setRcptChannel("cash");
                            setRcptAccountId(r.cash_account_id ?? "");
                          }
                          setRcptRef(r.reference ?? "");
                        }}
                        className="flex-1 min-h-[44px] px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40"
                      >
                        {locale === "ar" ? "تعديل" : "Edit"}
                      </button>
                      <button
                        type="button"
                        disabled={!hasPerm("cash_receipt.post") || busy}
                        onClick={() => {
                          setConfirmPostChecked(false);
                          setPendingPostAction({
                            kind: "receipt",
                            id: r.id,
                            label: r.document_number,
                          });
                        }}
                        className="flex-1 min-h-[44px] px-3 py-2 rounded-md bg-[#155E59] hover:bg-[#0F4C48] text-white text-xs font-semibold disabled:opacity-40"
                      >
                        {locale === "ar" ? "ترحيل" : "Post"}
                      </button>
                    </>
                  ) : undefined
                }
              >
                <MobileRecordField
                  label={locale === "ar" ? "غير مخصص" : "Unallocated"}
                  value={formatMoneySafe(r.unallocated_minor, baseCurrencyScale, r.currency_code)}
                  ltr
                  valueClassName="font-semibold text-slate-900 dark:text-white"
                />
                {r.reference && (
                  <MobileRecordField
                    label={locale === "ar" ? "المرجع" : "Reference"}
                    value={r.reference}
                    ltr
                  />
                )}
              </MobileRecordCard>
            )}
          />
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 6: ALLOCATIONS (Atomic Partial / Multi-Invoice)                 */}
      {/* =================================================================== */}
      {activeTab === "allocations" && (
        <div className="space-y-5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!allocReceiptId) return;
              const cleanAllocations = allocTargets
                .filter((a) => a.sales_invoice_id && a.allocated_minor.trim())
                .map((a) => ({
                  sales_invoice_id: a.sales_invoice_id,
                  allocated_minor: a.allocated_minor.trim(),
                }));
              if (cleanAllocations.length === 0) return;

              void runMutation(
                () =>
                  apiClient.applyAllocations(aeId, {
                    cash_receipt_id: allocReceiptId,
                    allocations: cleanAllocations,
                  }),
                "تم تطبيق التخصيص الذري على الفواتير بنجاح.",
                "Atomic receipt allocations applied.",
                () => setAllocTargets([{ sales_invoice_id: "", allocated_minor: "" }])
              );
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3"
          >
            <h2 className="text-sm font-semibold">
              {locale === "ar"
                ? "تخصيص سند قبض مرحّل على فاتورة أو عدة فواتير (ذري)"
                : "Allocate Posted Cash Receipt Across One or Multiple Invoices (Atomic)"}
            </h2>
            <select
              data-testid="alloc-receipt-select"
              required
              value={allocReceiptId}
              onChange={(e) => setAllocReceiptId(e.target.value)}
              className="w-full md:w-96 px-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">{locale === "ar" ? "اختر سند قبض مرحّل *" : "Select Posted Receipt *"}</option>
              {data.cashReceipts
                .filter((r) => r.status === "posted" && BigInt(r.unallocated_minor || "0") > 0n)
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.document_number} — Unallocated:{" "}
                    {formatMoneySafe(r.unallocated_minor, baseCurrencyScale, r.currency_code)}
                  </option>
                ))}
            </select>

            <div className="space-y-2">
              {allocTargets.map((row, idx) => (
                <div key={idx} className="flex flex-col sm:flex-row gap-2">
                  <select
                    data-testid={`alloc-inv-select-${idx}`}
                    required
                    value={row.sales_invoice_id}
                    onChange={(e) =>
                      setAllocTargets((prev) =>
                        prev.map((t, i) => (i === idx ? { ...t, sales_invoice_id: e.target.value } : t))
                      )
                    }
                    className="flex-1 px-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">{locale === "ar" ? "اختر فاتورة مستحقة *" : "Select Open Invoice *"}</option>
                    {data.salesInvoices
                      .filter((inv) => inv.status === "posted" && BigInt(inv.outstanding_minor || "0") > 0n)
                      .map((inv) => (
                        <option key={inv.id} value={inv.id}>
                          {inv.document_number} — Open:{" "}
                          {formatMoneySafe(inv.outstanding_minor, baseCurrencyScale, inv.currency_code)}
                        </option>
                      ))}
                  </select>
                  <input
                    type="text"
                    data-testid={`alloc-amount-input-${idx}`}
                    dir="ltr"
                    required
                    inputMode="numeric"
                    value={row.allocated_minor}
                    onChange={(e) =>
                      setAllocTargets((prev) =>
                        prev.map((t, i) => (i === idx ? { ...t, allocated_minor: e.target.value } : t))
                      )
                    }
                    placeholder={locale === "ar" ? "المبلغ المخصص (وحدة صغرى)" : "Allocated Minor"}
                    className="w-48 px-3 py-2 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  {allocTargets.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setAllocTargets((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-2 text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between">
              <button
                type="button"
                data-testid="alloc-add-row-btn"
                onClick={() =>
                  setAllocTargets((prev) => [...prev, { sales_invoice_id: "", allocated_minor: "" }])
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 text-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{locale === "ar" ? "إضافة فاتورة للتخصيص" : "Add Invoice Row"}</span>
              </button>
              <button
                type="submit"
                data-testid="alloc-submit-btn"
                disabled={!isOnline || !contextReady || busy || !hasPerm("allocation.apply")}
                className="px-4 py-2 rounded-md bg-[#155E59] hover:bg-[#0F4C48] disabled:opacity-40 text-white text-xs font-medium"
              >
                {locale === "ar" ? "تطبيق التخصيص" : "Apply Allocations"}
              </button>
            </div>
          </form>

          <ResponsiveDataList
            locale={locale}
            items={data.allocations}
            getKey={(a) => a.id}
            mobileListTestId="mobile-list-o2c-allocations"
            emptyState={
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 text-center text-xs text-slate-500">
                {locale === "ar" ? "لا توجد تخصيصات مسجلة." : "No allocations recorded."}
              </div>
            }
            renderTable={() => (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                      <th className="py-2 px-3 text-start">{locale === "ar" ? "سند القبض" : "Cash Receipt"}</th>
                      <th className="py-2 px-3 text-start">{locale === "ar" ? "الفاتورة" : "Sales Invoice"}</th>
                      <th className="py-2 px-3 text-end">{locale === "ar" ? "المبلغ المخصص" : "Allocated"}</th>
                      <th className="py-2 px-3 text-start">{locale === "ar" ? "التوقيت" : "Created At"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.allocations.map((a) => (
                      <tr key={a.id}>
                        <td className="py-2 px-3 font-mono-tabular">
                          {a.cash_receipt_number ?? a.cash_receipt_id.slice(0, 8)}
                        </td>
                        <td className="py-2 px-3 font-mono-tabular">
                          {a.sales_invoice_number ?? a.sales_invoice_id.slice(0, 8)}
                        </td>
                        <td className="py-2 px-3 text-end font-mono-tabular font-semibold">
                          {formatMoneySafe(a.allocated_minor, baseCurrencyScale, baseCurrencyCode)}
                        </td>
                        <td className="py-2 px-3 font-mono-tabular text-slate-500">{a.created_at_utc}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            renderCard={(a) => (
              <MobileRecordCard
                testId={`mobile-card-o2c-alloc-${a.id}`}
                title={
                  <span dir="ltr" className="font-mono-tabular inline-block">
                    {a.cash_receipt_number ?? a.cash_receipt_id.slice(0, 8)} →{" "}
                    {a.sales_invoice_number ?? a.sales_invoice_id.slice(0, 8)}
                  </span>
                }
                subtitle={a.created_at_utc}
                subtitleLtr
                highlightLabel={locale === "ar" ? "المبلغ المخصص" : "Allocated"}
                highlightAmount={formatMoneySafe(a.allocated_minor, baseCurrencyScale, baseCurrencyCode)}
              />
            )}
          />
        </div>
      )}
    </div>
  );
};
