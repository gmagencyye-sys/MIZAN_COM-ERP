import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, BarChart3, CheckCircle2, Lock, Plus, RefreshCw, ShieldCheck, Trash2, XCircle } from "lucide-react";
import type { LocaleCode } from "../../domain/i18n";
import { formatMinorBigInt } from "../../domain/monetary";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import type {
  BudgetEnforcementMode,
  BudgetItem,
  BudgetVarianceResponse,
  BudgetVarianceStatus,
  CostCenterItem,
  EntityContextData,
  MizanWebApiClient,
} from "../../api/mizanApiClient";
import { EmptyOrErrorState } from "../ui/EmptyOrErrorState";

interface BudgetsViewProps {
  readonly locale: LocaleCode;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly entityContext?: EntityContextData | null;
  readonly apiClient: MizanWebApiClient;
}

interface DraftBudgetLineState {
  readonly fiscal_period_id: string;
  readonly account_id: string;
  readonly cost_center_id: string;
  readonly budgeted_minor: string;
  readonly notes: string;
}

function formatMoneySafe(
  minorStr: string,
  scale: number | null,
  currencyCode: string | null
): string {
  try {
    const val = BigInt(minorStr);
    if (scale !== null && currencyCode) {
      return formatMinorBigInt(val, scale, currencyCode);
    }
    return currencyCode ? `${val.toString()} ${currencyCode}` : val.toString();
  } catch {
    return minorStr;
  }
}

/**
 * Formats integer basis points (`utilization_bps`) as percentage string using pure BigInt math (AUD-09: ZERO floats).
 */
export function formatUtilizationPctFromBps(
  utilizationBps: string | null,
  varianceStatus: BudgetVarianceStatus,
  isAr: boolean
): string {
  if (utilizationBps === null || varianceStatus === "over_zero_budget") {
    return isAr ? "تجاوز موازنة صفرية" : "Over Zero Budget";
  }
  try {
    const bps = BigInt(utilizationBps);
    const sign = bps < 0n ? "-" : "";
    const absBps = bps < 0n ? -bps : bps;
    const whole = absBps / 100n;
    const frac = (absBps % 100n).toString().padStart(2, "0");
    return `${sign}${whole.toString()}.${frac}%`;
  } catch {
    return "—";
  }
}

export const BudgetsView: React.FC<BudgetsViewProps> = ({
  locale,
  isOnline,
  tenantContext,
  entityContext,
  apiClient,
}) => {
  const isAr = locale === "ar";
  const aeId = tenantContext.accountingEntityId.trim();
  const perms = useMemo(
    () => new Set(entityContext?.actor.permissions ?? []),
    [entityContext?.actor.permissions]
  );
  const hasPerm = useCallback(
    (perm: string) => (entityContext ? perms.has(perm) : true),
    [entityContext, perms]
  );
  const canRead = hasPerm("report.financial.read");
  const canCreate = hasPerm("journal_draft.create");
  const canApprove = hasPerm("approval.approve");
  const canLock = hasPerm("fiscal_period.lock");

  const [budgets, setBudgets] = useState<readonly BudgetItem[]>([]);
  const [costCenters, setCostCenters] = useState<readonly CostCenterItem[]>([]);
  const [selectedBudgetId, setSelectedBudgetId] = useState<string>("");
  const [variance, setVariance] = useState<BudgetVarianceResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [varianceLoading, setVarianceLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Create budget form state
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [fiscalYearLabel, setFiscalYearLabel] = useState("2026");
  const [enforcementMode, setEnforcementMode] = useState<BudgetEnforcementMode>("block_over_budget");
  const [notes, setNotes] = useState("");
  const [draftLines, setDraftLines] = useState<readonly DraftBudgetLineState[]>([
    {
      fiscal_period_id: tenantContext.fiscalPeriodId || "",
      account_id: "",
      cost_center_id: "",
      budgeted_minor: "0",
      notes: "",
    },
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [transitionId, setTransitionId] = useState<string | null>(null);

  const postableAccounts = useMemo(
    () => (entityContext?.ledger_accounts ?? []).filter((a) => a.is_postable),
    [entityContext]
  );
  const periods = entityContext?.fiscal_periods ?? [];
  const scale = entityContext?.base_currency?.minor_unit_scale ?? tenantContext.currencyScale;
  const entityCurrency = entityContext?.base_currency?.code ?? tenantContext.currencyCode;

  const loadVariance = useCallback(
    async (budgetId: string) => {
      if (!aeId || !isOnline || !canRead || !budgetId) return;
      setVarianceLoading(true);
      try {
        const res = await apiClient.getBudgetVariance(aeId, budgetId);
        if (res.ok && res.data) {
          setVariance(res.data);
        } else {
          setError(`HTTP ${res.status}: ${res.errorMessage ?? res.errorCode ?? "Variance load failed"}`);
        }
      } finally {
        setVarianceLoading(false);
      }
    },
    [aeId, isOnline, canRead, apiClient]
  );

  const loadBudgets = useCallback(async () => {
    if (!aeId || !isOnline || !canRead) return;
    setLoading(true);
    setError(null);
    try {
      const [budRes, ccRes] = await Promise.all([
        apiClient.listBudgets(aeId),
        hasPerm("account.read")
          ? apiClient.listCostCenters(aeId, false)
          : Promise.resolve(null),
      ]);
      if (!budRes.ok) {
        setError(`HTTP ${budRes.status}: ${budRes.errorMessage ?? budRes.errorCode ?? "Error"}`);
        return;
      }
      const list = budRes.data?.items ?? [];
      setBudgets(list);
      if (ccRes && ccRes.ok && ccRes.data) {
        setCostCenters(ccRes.data.items);
      }
      const targetId =
        selectedBudgetId && list.some((b) => b.id === selectedBudgetId)
          ? selectedBudgetId
          : list[0]?.id ?? "";
      if (targetId) {
        setSelectedBudgetId(targetId);
        await loadVariance(targetId);
      } else {
        setVariance(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load budgets");
    } finally {
      setLoading(false);
    }
  }, [aeId, isOnline, canRead, hasPerm, apiClient, selectedBudgetId, loadVariance]);

  useEffect(() => {
    void loadBudgets();
  }, [loadBudgets]);

  const updateLine = (index: number, patch: Partial<DraftBudgetLineState>) => {
    setDraftLines((prev) => prev.map((l, idx) => (idx === index ? { ...l, ...patch } : l)));
  };

  const addLine = () => {
    setDraftLines((prev) => [
      ...prev,
      {
        fiscal_period_id: tenantContext.fiscalPeriodId || periods[0]?.id || "",
        account_id: "",
        cost_center_id: "",
        budgeted_minor: "0",
        notes: "",
      },
    ]);
  };

  const removeLine = (index: number) => {
    setDraftLines((prev) => (prev.length > 1 ? prev.filter((_, idx) => idx !== index) : prev));
  };

  const handleCreateBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aeId || !isOnline || !canCreate) return;
    if (!code.trim() || !name.trim()) return;
    for (let i = 0; i < draftLines.length; i++) {
      const l = draftLines[i];
      if (!l?.fiscal_period_id || !l.account_id || !/^\d+$/.test(l.budgeted_minor.trim())) {
        setError(
          isAr
            ? `السطر ${i + 1}: يجب تحديد الفترة المالية والحساب ومبلغ موازنة صحيح غير سالب (وحدات صغرى).`
            : `Line ${i + 1}: select period, account, and a non-negative integer budgeted minor amount.`
        );
        return;
      }
    }

    if (!entityCurrency) {
      setError(
        isAr
          ? "عملة الأساس للمنشأة غير محمّلة بعد. يرجى مزامنة سياق المنشأة أولاً."
          : "Entity base currency is not loaded yet. Sync entity context first."
      );
      return;
    }

    setSubmitting(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await apiClient.createBudget(aeId, {
        code: code.trim().toUpperCase(),
        name: name.trim(),
        fiscal_year_label: fiscalYearLabel.trim(),
        currency_code: entityCurrency,
        enforcement_mode: enforcementMode,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        lines: draftLines.map((l) => ({
          fiscal_period_id: l.fiscal_period_id.trim(),
          account_id: l.account_id.trim(),
          cost_center_id: l.cost_center_id.trim() ? l.cost_center_id.trim() : null,
          budgeted_minor: l.budgeted_minor.trim(),
          ...(l.notes.trim() ? { notes: l.notes.trim() } : {}),
        })),
      });
      if (!res.ok || !res.data) {
        setError(
          `HTTP ${res.status}${res.conflictReason ? ` (${res.conflictReason})` : ""}: ${
            res.errorMessage ?? res.errorCode ?? "Failed to create budget"
          }`
        );
        return;
      }
      setCode("");
      setName("");
      setNotes("");
      setSelectedBudgetId(res.data.id);
      setStatusMsg(isAr ? "تم إنشاء مسودة الموازنة بنجاح." : "Draft budget created.");
      await loadBudgets();
    } finally {
      setSubmitting(false);
    }
  };

  const handleApproveBudget = async (b: BudgetItem) => {
    if (!aeId || !isOnline || !canApprove) return;
    setTransitionId(b.id);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await apiClient.approveBudget(aeId, b.id);
      if (!res.ok) {
        setError(
          `HTTP ${res.status}${res.conflictReason ? ` (${res.conflictReason})` : ""}: ${
            res.errorMessage ?? res.errorCode ?? "Approve failed"
          }`
        );
        return;
      }
      setStatusMsg(
        isAr
          ? `تم اعتماد الموازنة ${b.code} وتجميد بنودها.`
          : `Budget ${b.code} approved and lines frozen.`
      );
      setSelectedBudgetId(b.id);
      await loadBudgets();
    } finally {
      setTransitionId(null);
    }
  };

  const handleLockBudget = async (b: BudgetItem) => {
    if (!aeId || !isOnline || !canLock) return;
    setTransitionId(b.id);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await apiClient.lockBudget(aeId, b.id);
      if (!res.ok) {
        setError(
          `HTTP ${res.status}${res.conflictReason ? ` (${res.conflictReason})` : ""}: ${
            res.errorMessage ?? res.errorCode ?? "Lock failed"
          }`
        );
        return;
      }
      setStatusMsg(
        isAr ? `تم إقفال الموازنة ${b.code}.` : `Budget ${b.code} locked.`
      );
      setSelectedBudgetId(b.id);
      await loadBudgets();
    } finally {
      setTransitionId(null);
    }
  };

  if (!aeId) {
    return (
      <EmptyOrErrorState
        state="no_context"
        locale={locale}
        title={isAr ? "لم يتم اختيار منشأة محاسبية" : "No accounting entity selected"}
        description={
          isAr
            ? "حدّد المنشأة النشطة أولاً لعرض وإدارة الموازنات التقديرية."
            : "Select an active accounting entity to manage budgets and variance control."
        }
      />
    );
  }

  if (!canRead) {
    return (
      <EmptyOrErrorState
        state="error"
        locale={locale}
        title={isAr ? "صلاحية غير متوفرة" : "Permission required"}
        description={
          isAr
            ? "يتطلب عرض الموازنات والانحرافات صلاحية القراءة المالية (report.financial.read)."
            : "Viewing budgets & variance requires the 'report.financial.read' permission."
        }
      />
    );
  }

  return (
    <div data-testid="budgets-view" className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-[#881C2D]" />
              {isAr
                ? "الموازنات التقديرية والتحكم بالانحرافات (M36)"
                : "Budgets & Variance Control (M36)"}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {isAr
                ? "مقارنة المخطط مقابل الفعلي بدقة BigInt وحماية القيود من تجاوز الموازنة المعتمدة (block_over_budget)."
                : "Compare planned vs actual in exact BigInt minor units with transactional block_over_budget enforcement."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadBudgets()}
            disabled={!isOnline || loading}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            {isAr ? "تحديث" : "Refresh"}
          </button>
        </div>

        {error && (
          <div
            data-testid="budget-error-banner"
            className="mt-4 p-3 rounded-md bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2"
          >
            <XCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {statusMsg && (
          <div
            data-testid="budget-status-banner"
            className="mt-4 p-3 rounded-md bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}
      </div>

      {/* Create Draft Budget Form */}
      {canCreate && (
        <form
          data-testid="budget-create-form"
          onSubmit={(e) => void handleCreateBudget(e)}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
        >
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {isAr ? "إنشاء مسودة موازنة جديدة" : "Create New Draft Budget"}
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isAr ? "الرمز" : "Budget Code"}
              </label>
              <input
                type="text"
                dir="ltr"
                data-testid="budget-code-input"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="BUD-2026-Q1"
                required
                className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isAr ? "اسم الموازنة" : "Budget Name"}
              </label>
              <input
                type="text"
                data-testid="budget-name-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={isAr ? "موازنة المصروفات التشغيلية" : "Operating Expenses Budget"}
                required
                className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isAr ? "السنة المالية" : "Fiscal Year"}
              </label>
              <input
                type="text"
                dir="ltr"
                data-testid="budget-fy-input"
                value={fiscalYearLabel}
                onChange={(e) => setFiscalYearLabel(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isAr ? "سياسة الرقابة" : "Enforcement Mode"}
              </label>
              <select
                data-testid="budget-mode-select"
                value={enforcementMode}
                onChange={(e) => setEnforcementMode(e.target.value as BudgetEnforcementMode)}
                className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="block_over_budget">
                  {isAr ? "منع التجاوز (block_over_budget)" : "Block Over Budget (block_over_budget)"}
                </option>
                <option value="advisory">
                  {isAr ? "استشاري مع تنبيه (advisory)" : "Advisory Warning (advisory)"}
                </option>
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {isAr ? "بنود الموازنة (وحدات صغرى BigInt)" : "Budget Lines (BigInt minor units)"}
              </span>
              <button
                type="button"
                data-testid="budget-add-line"
                onClick={addLine}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50"
              >
                <Plus className="w-3.5 h-3.5" />
                {isAr ? "إضافة بند" : "Add Line"}
              </button>
            </div>

            <div className="space-y-2">
              {draftLines.map((line, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 md:grid-cols-12 gap-2 items-end p-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50"
                >
                  <div className="md:col-span-3">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      {isAr ? "الفترة المالية" : "Fiscal Period"}
                    </label>
                    <select
                      data-testid={`budget-line-period-${idx}`}
                      value={line.fiscal_period_id}
                      onChange={(e) => updateLine(idx, { fiscal_period_id: e.target.value })}
                      className="w-full px-2.5 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="">{isAr ? "— اختر الفترة —" : "— Select Period —"}</option>
                      {periods.map((fp) => (
                        <option key={fp.id} value={fp.id}>
                          {fp.period_code} ({fp.start_date} .. {fp.end_date})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="md:col-span-3">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      {isAr ? "الحساب" : "Account"}
                    </label>
                    <select
                      data-testid={`budget-line-account-${idx}`}
                      value={line.account_id}
                      onChange={(e) => updateLine(idx, { account_id: e.target.value })}
                      className="w-full px-2.5 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="">{isAr ? "— اختر الحساب —" : "— Select Account —"}</option>
                      {postableAccounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.code} - {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="md:col-span-3">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      {isAr ? "مركز التكلفة (اختياري)" : "Cost Center (optional)"}
                    </label>
                    <select
                      data-testid={`budget-line-cc-${idx}`}
                      value={line.cost_center_id}
                      onChange={(e) => updateLine(idx, { cost_center_id: e.target.value })}
                      className="w-full px-2.5 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="">{isAr ? "— كل المراكز —" : "— Any / All —"}</option>
                      {costCenters.map((cc) => (
                        <option key={cc.id} value={cc.id}>
                          {cc.code} - {cc.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      {isAr ? "المخطط (صغرى)" : "Budget (Minor)"}
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      inputMode="numeric"
                      data-testid={`budget-line-amount-${idx}`}
                      value={line.budgeted_minor}
                      onChange={(e) => updateLine(idx, { budgeted_minor: e.target.value })}
                      className="w-full px-2.5 py-2 text-xs text-end font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="md:col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => removeLine(idx)}
                      disabled={draftLines.length <= 1}
                      aria-label={isAr ? "حذف البند" : "Remove line"}
                      className="p-2 rounded text-rose-600 hover:bg-rose-50 disabled:opacity-30"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <button
            type="submit"
            data-testid="budget-create-submit"
            disabled={!isOnline || submitting}
            className="min-h-[40px] px-4 py-2 rounded-md bg-[#881C2D] text-white text-xs font-semibold hover:bg-[#6E1624] disabled:opacity-50"
          >
            {submitting
              ? isAr
                ? "جارٍ الحفظ..."
                : "Saving..."
              : isAr
                ? "حفظ مسودة الموازنة"
                : "Save Draft Budget"}
          </button>
        </form>
      )}

      {/* Budgets List */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          {isAr ? "سجل الموازنات المعتمدة والمسودات" : "Budgets Register"}
        </h3>
        {budgets.length === 0 ? (
          <EmptyOrErrorState
            state="empty"
            locale={locale}
            title={isAr ? "لا توجد موازنات مسجلة" : "No budgets created yet"}
            description={
              isAr
                ? "أنشئ أول موازنة لتفعيل متابعة الانحرافات وضبط الصرف."
                : "Create a budget to track planned vs actual variance and spending controls."
            }
          />
        ) : (
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
            <table data-testid="budgets-table" className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                  <th className="py-2.5 px-3 text-start">{isAr ? "الرمز" : "Code"}</th>
                  <th className="py-2.5 px-3 text-start">{isAr ? "الاسم" : "Name"}</th>
                  <th className="py-2.5 px-3 text-start">{isAr ? "السياسة" : "Mode"}</th>
                  <th className="py-2.5 px-3 text-start">{isAr ? "الحالة" : "Status"}</th>
                  <th className="py-2.5 px-3 text-end">{isAr ? "الإجراءات" : "Actions"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {budgets.map((b) => (
                  <tr
                    key={b.id}
                    data-testid={`budget-row-${b.code}`}
                    className={
                      selectedBudgetId === b.id
                        ? "bg-amber-50/40 dark:bg-amber-950/20"
                        : ""
                    }
                  >
                    <td className="py-2.5 px-3 font-mono-tabular font-semibold">{b.code}</td>
                    <td className="py-2.5 px-3">{b.name}</td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          b.enforcement_mode === "block_over_budget"
                            ? "bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-200"
                            : "bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-200"
                        }`}
                      >
                        {b.enforcement_mode}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          b.status === "locked"
                            ? "bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200"
                            : b.status === "approved"
                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
                              : "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
                        }`}
                      >
                        {b.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-end space-x-2 space-x-reverse">
                      <button
                        type="button"
                        data-testid={`budget-view-variance-${b.code}`}
                        onClick={() => {
                          setSelectedBudgetId(b.id);
                          void loadVariance(b.id);
                        }}
                        className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-50 text-[11px] font-semibold"
                      >
                        {isAr ? "تقرير الانحراف" : "Variance"}
                      </button>
                      {canApprove && b.status === "draft" && (
                        <button
                          type="button"
                          data-testid={`budget-approve-${b.code}`}
                          disabled={!isOnline || transitionId === b.id}
                          onClick={() => void handleApproveBudget(b)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#155E59] text-white text-[11px] font-semibold hover:bg-[#114945] disabled:opacity-50"
                        >
                          <ShieldCheck className="w-3 h-3" />
                          {isAr ? "اعتماد" : "Approve"}
                        </button>
                      )}
                      {canLock && b.status === "approved" && (
                        <button
                          type="button"
                          data-testid={`budget-lock-${b.code}`}
                          disabled={!isOnline || transitionId === b.id}
                          onClick={() => void handleLockBudget(b)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-400 text-slate-800 dark:text-slate-200 text-[11px] font-semibold disabled:opacity-50"
                        >
                          <Lock className="w-3 h-3" />
                          {isAr ? "إقفال" : "Lock"}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Live Variance Comparison */}
      {variance && (
        <div
          data-testid="budget-variance-panel"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {isAr
                ? `المقارنة الحية والانحراف: ${variance.budget.code} — ${variance.budget.name}`
                : `Live Variance Comparison: ${variance.budget.code} — ${variance.budget.name}`}
            </h3>
            {varianceLoading && (
              <span className="text-xs text-slate-400">{isAr ? "جارٍ التحديث..." : "Refreshing..."}</span>
            )}
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500">{isAr ? "المخطط" : "Planned (Budget)"}</div>
              <div data-testid="variance-total-budgeted" className="text-sm font-bold font-mono-tabular mt-1" dir="ltr">
                {formatMoneySafe(variance.totals.budgeted_minor, scale, variance.budget.currency_code)}
              </div>
            </div>
            <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500">{isAr ? "الفعلي" : "Actual"}</div>
              <div data-testid="variance-total-actual" className="text-sm font-bold font-mono-tabular mt-1" dir="ltr">
                {formatMoneySafe(variance.totals.actual_amount_minor, scale, variance.budget.currency_code)}
              </div>
            </div>
            <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500">{isAr ? "الانحراف" : "Variance"}</div>
              <div
                data-testid="variance-total-variance"
                className={`text-sm font-bold font-mono-tabular mt-1 ${
                  BigInt(variance.totals.variance_minor) < 0n
                    ? "text-rose-600"
                    : "text-emerald-700 dark:text-emerald-400"
                }`}
                dir="ltr"
              >
                {formatMoneySafe(variance.totals.variance_minor, scale, variance.budget.currency_code)}
              </div>
            </div>
            <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500">{isAr ? "نسبة الاستهلاك %" : "Utilization %"}</div>
              <div data-testid="variance-total-utilization" className="text-sm font-bold font-mono-tabular mt-1" dir="ltr">
                {formatUtilizationPctFromBps(
                  variance.totals.utilization_bps,
                  variance.totals.variance_status,
                  isAr
                )}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
            <table data-testid="budget-variance-table" className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                  <th className="py-2.5 px-3 text-start">{isAr ? "الفترة" : "Period"}</th>
                  <th className="py-2.5 px-3 text-start">{isAr ? "الحساب" : "Account"}</th>
                  <th className="py-2.5 px-3 text-start">{isAr ? "مركز التكلفة" : "Cost Center"}</th>
                  <th className="py-2.5 px-3 text-end">{isAr ? "المخطط" : "Budgeted"}</th>
                  <th className="py-2.5 px-3 text-end">{isAr ? "الفعلي" : "Actual"}</th>
                  <th className="py-2.5 px-3 text-end">{isAr ? "الانحراف" : "Variance"}</th>
                  <th className="py-2.5 px-3 text-end">{isAr ? "نسبة الاستهلاك %" : "Utilization %"}</th>
                  <th className="py-2.5 px-3 text-start">{isAr ? "الحالة" : "Status"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {variance.lines.map((line) => (
                  <tr key={line.id} data-testid={`variance-line-${line.line_no}`}>
                    <td className="py-2.5 px-3 font-mono-tabular">{line.fiscal_period_code}</td>
                    <td className="py-2.5 px-3">
                      <span className="font-mono-tabular font-semibold">{line.account_code}</span> —{" "}
                      {line.account_name}
                    </td>
                    <td className="py-2.5 px-3 text-slate-500">
                      {line.cost_center_code ? `${line.cost_center_code} — ${line.cost_center_name ?? ""}` : isAr ? "الكل" : "All"}
                    </td>
                    <td className="py-2.5 px-3 text-end font-mono-tabular" dir="ltr">
                      {formatMoneySafe(line.budgeted_minor, scale, variance.budget.currency_code)}
                    </td>
                    <td className="py-2.5 px-3 text-end font-mono-tabular" dir="ltr">
                      {formatMoneySafe(line.actual_amount_minor, scale, variance.budget.currency_code)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-end font-mono-tabular font-semibold ${
                        BigInt(line.variance_minor) < 0n
                          ? "text-rose-600"
                          : "text-emerald-700 dark:text-emerald-400"
                      }`}
                      dir="ltr"
                    >
                      {formatMoneySafe(line.variance_minor, scale, variance.budget.currency_code)}
                    </td>
                    <td className="py-2.5 px-3 text-end font-mono-tabular" dir="ltr">
                      {formatUtilizationPctFromBps(line.utilization_bps, line.variance_status, isAr)}
                    </td>
                    <td className="py-2.5 px-3">
                      {line.variance_status === "over_zero_budget" ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
                          <AlertTriangle className="w-3 h-3" />
                          {isAr ? "تجاوز موازنة صفرية" : "over_zero_budget"}
                        </span>
                      ) : line.variance_status === "over_budget" ? (
                        <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
                          {isAr ? "متجاوز للموازنة" : "over_budget"}
                        </span>
                      ) : line.variance_status === "on_budget" ? (
                        <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
                          {isAr ? "مطابق للموازنة" : "on_budget"}
                        </span>
                      ) : (
                        <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200">
                          {isAr ? "ضمن الموازنة" : "under_budget"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
