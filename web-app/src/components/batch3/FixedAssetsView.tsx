import React, { useMemo, useState } from "react";
import { Boxes, Calculator, CheckCircle2, RotateCcw } from "lucide-react";
import {
  formatDomainCodeLabel,
  getDictionary,
  type LocaleCode,
} from "../../domain/i18n";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import type {
  Batch3BankAccount,
  Batch3CashAccount,
  Batch3DepreciationRun,
  Batch3FixedAsset,
  Batch3FixedAssetCategory,
  Batch3FixedAssetsReconReport,
  EntityContextData,
  MizanWebApiClient,
} from "../../api/mizanApiClient";
import { DocumentStatusBadge } from "../ui/DocumentStatusBadge";
import { EmptyOrErrorState } from "../ui/EmptyOrErrorState";
import { FormSectionCard } from "../ui/FormSectionCard";
import { TableSummaryBar } from "../ui/TableSummaryBar";
import { DataTableToolbar, LocalPaginationBar } from "../ui/DataTableToolbar";
import { ActionHintButton, InlineImpactNote } from "../ui/ActionHintButton";
import {
  MobileRecordCard,
  MobileRecordField,
  ResponsiveDataList,
} from "../ui/ResponsiveDataList";
import {
  Batch3FeedbackBanner,
  formatMoneySafe,
  hasPerm,
  resolveDefaultPeriodDate,
  useBusyAction,
  type Batch3Feedback,
} from "./Batch3Shared";

interface FixedAssetsViewProps {
  readonly locale: LocaleCode;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly entityContext: EntityContextData | null;
  readonly apiClient: MizanWebApiClient;
  readonly categories: readonly Batch3FixedAssetCategory[];
  readonly assets: readonly Batch3FixedAsset[];
  readonly depreciationRuns: readonly Batch3DepreciationRun[];
  readonly reconReport: Batch3FixedAssetsReconReport | null;
  readonly cashAccounts: readonly Batch3CashAccount[];
  readonly bankAccounts: readonly Batch3BankAccount[];
  readonly isLoading?: boolean;
  readonly loadError?: string | null;
  readonly onRefreshAll: () => Promise<void>;
}

const PAGE_SIZE = 20;

export const FixedAssetsView: React.FC<FixedAssetsViewProps> = ({
  locale,
  isOnline,
  tenantContext,
  entityContext,
  apiClient,
  categories,
  assets,
  depreciationRuns,
  reconReport,
  cashAccounts,
  bankAccounts,
  isLoading = false,
  loadError = null,
  onRefreshAll,
}) => {
  const dict = getDictionary(locale);
  const isAr = locale === "ar";
  const [subTab, setSubTab] = useState<"register" | "depreciation">("register");
  const [feedback, setFeedback] = useState<Batch3Feedback | null>(null);
  const { busy, runAction } = useBusyAction(setFeedback, onRefreshAll, locale);

  const aeId = tenantContext.accountingEntityId.trim();
  const hasContext = Boolean(aeId);
  const baseCurrency = entityContext?.base_currency?.code ?? tenantContext.currencyCode ?? "";
  const baseScale = entityContext?.base_currency?.minor_unit_scale ?? tenantContext.currencyScale ?? null;
  const openPeriods = useMemo(
    () => (entityContext?.fiscal_periods ?? []).filter((p) => p.status === "open"),
    [entityContext]
  );
  const defaultPeriodId = tenantContext.fiscalPeriodId || openPeriods[0]?.id || "";
  const defaultDate = resolveDefaultPeriodDate(entityContext, defaultPeriodId);

  const postableAccounts = useMemo(
    () => (entityContext?.ledger_accounts ?? []).filter((a) => a.is_postable),
    [entityContext]
  );

  // Category Form
  const [catCode, setCatCode] = useState("");
  const [catName, setCatName] = useState("");
  const [catLife, setCatLife] = useState("12");
  const [catAssetAcc, setCatAssetAcc] = useState("");
  const [catAccumAcc, setCatAccumAcc] = useState("");
  const [catDeprAcc, setCatDeprAcc] = useState("");
  const [catDispAcc, setCatDispAcc] = useState("");

  // Asset Form
  const [assetCode, setAssetCode] = useState("");
  const [assetName, setAssetName] = useState("");
  const [assetCatId, setAssetCatId] = useState("");
  const [assetAcqDate, setAssetAcqDate] = useState("");
  const [assetCostMinor, setAssetCostMinor] = useState("");
  const [assetSalvageMinor, setAssetSalvageMinor] = useState("0");
  const [assetLifeMonths, setAssetLifeMonths] = useState("12");
  const [assetSourceType, setAssetSourceType] = useState<
    "manual_cash" | "manual_bank" | "supplier_invoice_line" | "cip" | "opening"
  >("manual_cash");
  const [assetSourceId, setAssetSourceId] = useState("");

  // Capitalize & Dispose Controls
  const [capCashId, setCapCashId] = useState("");
  const [capPeriodId, setCapPeriodId] = useState("");
  const [dispProceedsMinor, setDispProceedsMinor] = useState("0");
  const [dispBankId, setDispBankId] = useState("");
  const [dispReason, setDispReason] = useState("");

  // Depreciation Run
  const [depPeriodId, setDepPeriodId] = useState("");
  const [depDate, setDepDate] = useState("");
  const [depRevReason, setDepRevReason] = useState("");

  // Table Filters & Pagination — Assets
  const [assetSearch, setAssetSearch] = useState("");
  const [assetStatusFilter, setAssetStatusFilter] = useState("");
  const [assetSort, setAssetSort] = useState("code_asc");
  const [assetPage, setAssetPage] = useState(1);

  // Table Filters & Pagination — Depreciation
  const [deprSearch, setDeprSearch] = useState("");
  const [deprStatusFilter, setDeprStatusFilter] = useState("");
  const [deprSort, setDeprSort] = useState("date_desc");
  const [deprPage, setDeprPage] = useState(1);

  const assetStatusOptions = useMemo(
    () => Array.from(new Set(assets.map((a) => a.status).filter(Boolean))).sort(),
    [assets]
  );

  const filteredAssets = useMemo(() => {
    const q = assetSearch.trim().toLowerCase();
    const list = assets.filter((fa) => {
      if (assetStatusFilter && fa.status !== assetStatusFilter) return false;
      if (!q) return true;
      return (
        fa.asset_code.toLowerCase().includes(q) ||
        fa.name.toLowerCase().includes(q) ||
        fa.status.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (assetSort === "code_desc") return b.asset_code.localeCompare(a.asset_code);
      if (assetSort === "name_asc") return a.name.localeCompare(b.name);
      return a.asset_code.localeCompare(b.asset_code);
    });
  }, [assets, assetSearch, assetStatusFilter, assetSort]);

  const pagedAssets = useMemo(
    () => filteredAssets.slice((assetPage - 1) * PAGE_SIZE, assetPage * PAGE_SIZE),
    [filteredAssets, assetPage]
  );

  const deprStatusOptions = useMemo(
    () =>
      Array.from(
        new Set(depreciationRuns.map((d) => d.workflow_status ?? d.status).filter(Boolean))
      ).sort(),
    [depreciationRuns]
  );

  const filteredDepr = useMemo(() => {
    const q = deprSearch.trim().toLowerCase();
    const list = depreciationRuns.filter((dr) => {
      const st = dr.workflow_status ?? dr.status;
      if (deprStatusFilter && st !== deprStatusFilter) return false;
      if (!q) return true;
      return (
        dr.document_number.toLowerCase().includes(q) ||
        dr.run_date.toLowerCase().includes(q) ||
        st.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (deprSort === "date_asc") return a.run_date.localeCompare(b.run_date);
      return b.run_date.localeCompare(a.run_date);
    });
  }, [depreciationRuns, deprSearch, deprStatusFilter, deprSort]);

  const pagedDepr = useMemo(
    () => filteredDepr.slice((deprPage - 1) * PAGE_SIZE, deprPage * PAGE_SIZE),
    [filteredDepr, deprPage]
  );

  const disabledReasonCommon = !isOnline
    ? dict.reasonOffline
    : !hasContext
      ? dict.reasonNoEntity
      : busy
        ? dict.reasonBusy
        : null;

  const assetHasFilters = Boolean(assetSearch.trim() || assetStatusFilter);
  const deprHasFilters = Boolean(deprSearch.trim() || deprStatusFilter);

  const renderDataState = (
    itemsCount: number,
    isFiltered: boolean,
    onClearFilters: () => void,
    emptyTitle: string,
    emptyDesc: string,
    testIdPrefix: string
  ) => {
    if (isLoading) {
      return <EmptyOrErrorState state="loading" locale={locale} testId={`${testIdPrefix}-loading`} />;
    }
    if (loadError) {
      return (
        <EmptyOrErrorState
          state="error"
          locale={locale}
          errorMessage={loadError}
          onRetry={() => void onRefreshAll()}
          testId={`${testIdPrefix}-error`}
        />
      );
    }
    if (!hasContext) {
      return <EmptyOrErrorState state="no_context" locale={locale} testId={`${testIdPrefix}-no-context`} />;
    }
    if (itemsCount === 0) {
      return (
        <EmptyOrErrorState
          state="empty"
          locale={locale}
          isFiltered={isFiltered}
          onClearFilters={onClearFilters}
          title={isFiltered ? dict.stateFilteredEmptyTitle : emptyTitle}
          description={isFiltered ? dict.stateFilteredEmptyBody : emptyDesc}
          testId={`${testIdPrefix}-empty`}
        />
      );
    }
    return null;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <Boxes className="w-5 h-5 text-[#155E59]" />
            <span>
              {isAr
                ? "الأصول الثابتة والإهلاك والاستبعاد"
                : "Fixed Assets, Depreciation & Disposal"}
            </span>
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            {isAr
              ? "فئات الأصول، الرسملة الموثّقة دون تكرار، الإهلاك بالقسط الثابت مع اعتماد ثنائي، والاستبعاد والمطابقة مع الأستاذ العام."
              : "Asset categories, deduplicated capitalization, dual-approval straight-line depreciation, disposal NBV/gain-loss, and GL reconciliation."}
          </p>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto max-w-full pb-1">
          <button
            type="button"
            data-testid="assets-tab-register"
            onClick={() => setSubTab("register")}
            className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 ${
              subTab === "register"
                ? "bg-[#155E59] text-white"
                : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
            }`}
          >
            {isAr ? "سجل الأصول والرسملة" : "Asset Register"}
          </button>
          <button
            type="button"
            data-testid="assets-tab-depreciation"
            onClick={() => setSubTab("depreciation")}
            className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 ${
              subTab === "depreciation"
                ? "bg-[#155E59] text-white"
                : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
            }`}
          >
            {isAr ? "تشغيل الإهلاك" : "Depreciation Runs"}
          </button>
        </div>
      </div>

      {/* FA Recon Strip */}
      {reconReport && (
        <div
          data-testid="fa-reconciliation-card"
          className="grid grid-cols-2 sm:grid-cols-5 gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 text-xs"
        >
          <div>
            <div className="text-slate-500">{isAr ? "إجمالي التكلفة" : "Gross Cost"}</div>
            <div dir="ltr" className="font-mono-tabular font-bold text-start">
              {formatMoneySafe(reconReport.gross_cost_minor, baseScale, baseCurrency)}
            </div>
          </div>
          <div>
            <div className="text-slate-500">{dict.colAccumDepr}</div>
            <div dir="ltr" className="font-mono-tabular font-bold text-start">
              {formatMoneySafe(reconReport.accum_depr_minor, baseScale, baseCurrency)}
            </div>
          </div>
          <div>
            <div className="text-slate-500">{isAr ? "صافي الدفتر المساعد" : "Subledger NBV"}</div>
            <div dir="ltr" className="font-mono-tabular font-bold text-start">
              {formatMoneySafe(reconReport.subledger_minor, baseScale, baseCurrency)}
            </div>
          </div>
          <div>
            <div className="text-slate-500">{isAr ? "رصيد الأستاذ العام" : "GL Balance"}</div>
            <div dir="ltr" className="font-mono-tabular font-bold text-start">
              {formatMoneySafe(reconReport.gl_minor, baseScale, baseCurrency)}
            </div>
          </div>
          <div>
            <div className="text-slate-500">{isAr ? "الفرق والمطابقة" : "Variance"}</div>
            <div className="font-mono-tabular font-bold flex items-center gap-1">
              <span dir="ltr" data-testid="fa-reconciliation-variance">
                {reconReport.variance_minor}
              </span>
              {reconReport.reconciled && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
            </div>
          </div>
        </div>
      )}

      <Batch3FeedbackBanner feedback={feedback} />

      {subTab === "register" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Create Category */}
            {hasPerm(tenantContext, "fixed_asset.create") && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const ok = await runAction(
                    () =>
                      apiClient.createFixedAssetCategory(aeId, {
                        code: catCode.trim(),
                        name: catName.trim(),
                        default_useful_life_months: Number(catLife || "12"),
                        asset_account_id: catAssetAcc,
                        accum_depr_account_id: catAccumAcc,
                        depr_expense_account_id: catDeprAcc,
                        disposal_gain_loss_account_id: catDispAcc,
                      }),
                    isAr ? "تم إنشاء فئة الأصول الثابتة بنجاح" : "Fixed asset category created"
                  );
                  if (ok) {
                    setCatCode("");
                    setCatName("");
                  }
                }}
              >
                <FormSectionCard
                  title={isAr ? "فئة أصول جديدة" : "Create Asset Category"}
                  subtitle={isAr ? "ربط حسابات التكلفة ومجمع الإهلاك والمصروف." : "Link asset cost, accumulated depreciation, and expense accounts."}
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label htmlFor="fa-cat-code-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        {isAr ? "رمز الفئة" : "Category Code"}
                      </label>
                      <input
                        id="fa-cat-code-input"
                        data-testid="fa-cat-code-input"
                        required
                        dir="ltr"
                        value={catCode}
                        onChange={(e) => setCatCode(e.target.value)}
                        placeholder={isAr ? "رمز الفئة (IT-EQ)" : "Code (IT-EQ)"}
                        className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                    <div>
                      <label htmlFor="fa-cat-name-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        {isAr ? "اسم الفئة" : "Category Name"}
                      </label>
                      <input
                        id="fa-cat-name-input"
                        data-testid="fa-cat-name-input"
                        required
                        value={catName}
                        onChange={(e) => setCatName(e.target.value)}
                        placeholder={isAr ? "اسم الفئة" : "Category Name"}
                        className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                    <div>
                      <label htmlFor="fa-cat-life-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        {isAr ? "العمر (أشهر)" : "Life (Months)"}
                      </label>
                      <input
                        id="fa-cat-life-input"
                        data-testid="fa-cat-life-input"
                        type="number"
                        min={1}
                        dir="ltr"
                        value={catLife}
                        onChange={(e) => setCatLife(e.target.value)}
                        placeholder={isAr ? "العمر (أشهر)" : "Months"}
                        className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label htmlFor="fa-cat-asset-acc" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        {isAr ? "حساب تكلفة الأصل" : "Asset Cost GL"}
                      </label>
                      <select
                        id="fa-cat-asset-acc"
                        required
                        data-testid="fa-cat-asset-acc"
                        value={catAssetAcc}
                        onChange={(e) => setCatAssetAcc(e.target.value)}
                        className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="">{isAr ? "حساب تكلفة الأصل..." : "Asset Cost GL..."}</option>
                        {postableAccounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.code} - {a.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="fa-cat-accum-acc" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        {isAr ? "حساب مجمع الإهلاك" : "Accum. Depr GL"}
                      </label>
                      <select
                        id="fa-cat-accum-acc"
                        required
                        data-testid="fa-cat-accum-acc"
                        value={catAccumAcc}
                        onChange={(e) => setCatAccumAcc(e.target.value)}
                        className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="">{isAr ? "حساب مجمع الإهلاك..." : "Accum. Depr GL..."}</option>
                        {postableAccounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.code} - {a.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="fa-cat-depr-acc" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        {isAr ? "حساب مصروف الإهلاك" : "Depr Expense GL"}
                      </label>
                      <select
                        id="fa-cat-depr-acc"
                        required
                        data-testid="fa-cat-depr-acc"
                        value={catDeprAcc}
                        onChange={(e) => setCatDeprAcc(e.target.value)}
                        className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="">{isAr ? "حساب مصروف الإهلاك..." : "Depr Expense GL..."}</option>
                        {postableAccounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.code} - {a.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="fa-cat-disp-acc" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        {isAr ? "حساب أرباح/خسائر الاستبعاد" : "Disposal Gain/Loss GL"}
                      </label>
                      <select
                        id="fa-cat-disp-acc"
                        required
                        data-testid="fa-cat-disp-acc"
                        value={catDispAcc}
                        onChange={(e) => setCatDispAcc(e.target.value)}
                        className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="">
                          {isAr ? "حساب أرباح/خسائر الاستبعاد..." : "Disposal Gain/Loss GL..."}
                        </option>
                        {postableAccounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.code} - {a.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <ActionHintButton
                    type="submit"
                    testId="create-fa-cat-btn"
                    disabled={!isOnline || busy || !hasContext}
                    disabledReason={disabledReasonCommon}
                    className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-md bg-[#155E59] hover:bg-[#0F4C48] disabled:opacity-40 text-white text-xs font-semibold"
                  >
                    {isAr ? "إضافة الفئة" : "Create Category"}
                  </ActionHintButton>
                </FormSectionCard>
              </form>
            )}

            {/* Create Fixed Asset */}
            {hasPerm(tenantContext, "fixed_asset.create") && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const ok = await runAction(
                    () =>
                      apiClient.createFixedAsset(aeId, {
                        asset_code: assetCode.trim(),
                        name: assetName.trim(),
                        category_id: assetCatId || categories[0]?.id,
                        acquisition_date: assetAcqDate || defaultDate,
                        in_service_date: assetAcqDate || defaultDate,
                        currency_code: baseCurrency,
                        exchange_rate: "1.000000",
                        acquisition_cost_minor: assetCostMinor.trim(),
                        salvage_value_minor: assetSalvageMinor.trim() || "0",
                        useful_life_months: Number(assetLifeMonths || "12"),
                        depreciation_method: "straight_line",
                        source_type: assetSourceType,
                        source_id: assetSourceId.trim() || undefined,
                      }),
                    isAr ? "تم تسجيل الأصل الثابت بنجاح" : "Fixed asset registered"
                  );
                  if (ok) {
                    setAssetCode("");
                    setAssetName("");
                    setAssetCostMinor("");
                  }
                }}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
              >
                <h2 className="text-sm font-semibold">
                  {isAr ? "تسجيل أصل ثابت" : "Register Fixed Asset"}
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    data-testid="fa-code-input"
                    required
                    dir="ltr"
                    value={assetCode}
                    onChange={(e) => setAssetCode(e.target.value)}
                    placeholder={isAr ? "رمز الأصل (FA-01)" : "Asset Code (FA-01)"}
                    className="px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <input
                    data-testid="fa-name-input"
                    required
                    value={assetName}
                    onChange={(e) => setAssetName(e.target.value)}
                    placeholder={isAr ? "اسم الأصل" : "Asset Name"}
                    className="px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <select
                    data-testid="fa-category-select"
                    value={assetCatId || categories[0]?.id || ""}
                    onChange={(e) => setAssetCatId(e.target.value)}
                    className="px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">{isAr ? "اختر الفئة..." : "Category..."}</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} - {c.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="date"
                    dir="ltr"
                    data-testid="fa-acq-date-input"
                    value={assetAcqDate || defaultDate}
                    onChange={(e) => setAssetAcqDate(e.target.value)}
                    className="px-2.5 py-1.5 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <input
                    data-testid="fa-cost-input"
                    required
                    dir="ltr"
                    inputMode="numeric"
                    value={assetCostMinor}
                    onChange={(e) => setAssetCostMinor(e.target.value)}
                    placeholder={isAr ? "تكلفة الشراء (وحدة صغرى)" : "Acquisition Cost Minor"}
                    className="px-2.5 py-1.5 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <input
                    data-testid="fa-salvage-input"
                    dir="ltr"
                    inputMode="numeric"
                    value={assetSalvageMinor}
                    onChange={(e) => setAssetSalvageMinor(e.target.value)}
                    placeholder={isAr ? "قيمة الخردة (وحدة صغرى)" : "Salvage Minor"}
                    className="px-2.5 py-1.5 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <input
                    data-testid="fa-life-input"
                    type="number"
                    min={1}
                    dir="ltr"
                    value={assetLifeMonths}
                    onChange={(e) => setAssetLifeMonths(e.target.value)}
                    placeholder={isAr ? "العمر الإنتاجي (أشهر)" : "Useful Life Months"}
                    className="px-2.5 py-1.5 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <div className="flex gap-1.5">
                    <select
                      data-testid="fa-source-type-select"
                      value={assetSourceType}
                      onChange={(e) => setAssetSourceType(e.target.value as typeof assetSourceType)}
                      className="px-2 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="manual_cash">{formatDomainCodeLabel("manual_cash", locale)}</option>
                      <option value="manual_bank">{formatDomainCodeLabel("manual_bank", locale)}</option>
                      <option value="supplier_invoice_line">{formatDomainCodeLabel("supplier_invoice_line", locale)}</option>
                      <option value="cip">{formatDomainCodeLabel("cip", locale)}</option>
                      <option value="opening">{formatDomainCodeLabel("opening", locale)}</option>
                    </select>
                    <input
                      data-testid="fa-source-id-input"
                      dir="ltr"
                      value={assetSourceId}
                      onChange={(e) => setAssetSourceId(e.target.value)}
                      placeholder={isAr ? "مرجع المصدر (منع التكرار)" : "Source Ref (Dedup)"}
                      className="flex-1 px-2 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                </div>
                <ActionHintButton
                  type="submit"
                  testId="create-fa-btn"
                  disabled={!isOnline || busy || !hasContext}
                  disabledReason={disabledReasonCommon}
                  className="px-3.5 py-1.5 rounded bg-[#155E59] hover:bg-[#0F4C48] disabled:opacity-40 text-white text-xs font-semibold"
                >
                  {isAr ? "تسجيل الأصل" : "Register Asset"}
                </ActionHintButton>
              </form>
            )}
          </div>

          {/* Assets Table */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">
                {isAr ? "سجل الأصول الثابتة" : "Fixed Assets Register"}
              </h3>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  data-testid="fa-cap-period-select"
                  value={capPeriodId || defaultPeriodId}
                  onChange={(e) => setCapPeriodId(e.target.value)}
                  className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {openPeriods.map((p) => (
                    <option key={p.id} value={p.id}>
                      {isAr ? `الفترة: ${p.period_code}` : `Period: ${p.period_code}`}
                    </option>
                  ))}
                </select>
                <select
                  data-testid="fa-cap-cash-select"
                  value={capCashId || cashAccounts[0]?.id || ""}
                  onChange={(e) => setCapCashId(e.target.value)}
                  className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {cashAccounts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {isAr ? `صندوق الرسملة: ${c.code}` : `Cap Cash: ${c.code}`}
                    </option>
                  ))}
                </select>
                <select
                  data-testid="fa-disp-bank-select"
                  value={dispBankId || bankAccounts[0]?.id || ""}
                  onChange={(e) => setDispBankId(e.target.value)}
                  className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {isAr ? `بنك المتحصلات: ${b.code}` : `Proceeds Bank: ${b.code}`}
                    </option>
                  ))}
                </select>
                <input
                  data-testid="fa-disp-proceeds-input"
                  dir="ltr"
                  inputMode="numeric"
                  value={dispProceedsMinor}
                  onChange={(e) => setDispProceedsMinor(e.target.value)}
                  placeholder={isAr ? "متحصلات الاستبعاد" : "Disposal Proceeds Minor"}
                  className="w-32 px-2 py-1 font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  value={dispReason}
                  onChange={(e) => setDispReason(e.target.value)}
                  placeholder={isAr ? "سبب الاستبعاد" : "Disposal reason"}
                  className="w-36 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <InlineImpactNote
              tone="info"
              text={
                isAr
                  ? "الرسملة والاستبعاد ينشئان قيوداً مرحّلة دائمة في الأستاذ العام؛ يُرجى التحقق من الفترة والحساب قبل التنفيذ."
                  : "Capitalization and disposal post permanent entries to the general ledger; verify period and settlement account first."
              }
            />

            <DataTableToolbar
              locale={locale}
              searchValue={assetSearch}
              onSearchChange={(val) => {
                setAssetSearch(val);
                setAssetPage(1);
              }}
              statusOptions={assetStatusOptions}
              statusValue={assetStatusFilter}
              onStatusChange={(val) => {
                setAssetStatusFilter(val);
                setAssetPage(1);
              }}
              sortOptions={[
                { value: "code_asc", label: isAr ? "الرمز (تصاعدي)" : "Code (A–Z)" },
                { value: "code_desc", label: isAr ? "الرمز (تنازلي)" : "Code (Z–A)" },
                { value: "name_asc", label: isAr ? "الاسم (أ–ي)" : "Name (A–Z)" },
              ]}
              sortValue={assetSort}
              onSortChange={setAssetSort}
              hasActiveFilters={assetHasFilters}
              onClearFilters={() => {
                setAssetSearch("");
                setAssetStatusFilter("");
                setAssetPage(1);
              }}
            />

            {assets.length > 0 && (
              <TableSummaryBar
                locale={locale}
                loadedCount={assets.length}
                filteredCount={filteredAssets.length}
                pageStart={(assetPage - 1) * PAGE_SIZE + 1}
                pageEnd={Math.min(assetPage * PAGE_SIZE, filteredAssets.length)}
                amountLabel={isAr ? "إجمالي التكلفة" : "Total Cost"}
                currencyAmounts={
                  baseCurrency
                    ? filteredAssets.map((fa) => ({
                        currencyCode: baseCurrency,
                        minor: fa.acquisition_cost_base_minor,
                        scale: baseScale,
                      }))
                    : undefined
                }
              />
            )}

            {renderDataState(
              filteredAssets.length,
              assetHasFilters,
              () => {
                setAssetSearch("");
                setAssetStatusFilter("");
                setAssetPage(1);
              },
              isAr ? "لا توجد أصول ثابتة مسجّلة بعد" : "No fixed assets registered yet",
              isAr
                ? "أنشئ فئة أصول ثم سجّل أول أصل ثابت ليظهر في هذا السجل."
                : "Create an asset category and register your first fixed asset to populate this register.",
              "fa-assets"
            ) ?? (
              <div>
                <ResponsiveDataList
                  items={pagedAssets}
                  getKey={(fa) => fa.id}
                  tableContent={
                    <table className="w-full text-xs border-collapse">
                      <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="py-2 px-3 text-start">{dict.colCode}</th>
                          <th className="py-2 px-3 text-start">{dict.colName}</th>
                          <th className="py-2 px-3 text-start">{dict.colStatus}</th>
                          <th className="py-2 px-3 text-end">{dict.colCost}</th>
                          <th className="py-2 px-3 text-end">{dict.colAccumDepr}</th>
                          <th className="py-2 px-3 text-end">{dict.colActions}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {pagedAssets.map((fa) => (
                          <tr key={fa.id}>
                            <td dir="ltr" className="py-2 px-3 font-mono-tabular font-semibold text-start">
                              {fa.asset_code}
                            </td>
                            <td className="py-2 px-3">{fa.name}</td>
                            <td className="py-2 px-3">
                              <DocumentStatusBadge status={fa.status} locale={locale} />
                            </td>
                            <td dir="ltr" className="py-2 px-3 text-end font-mono-tabular">
                              {formatMoneySafe(fa.acquisition_cost_base_minor, baseScale, baseCurrency)}
                            </td>
                            <td dir="ltr" className="py-2 px-3 text-end font-mono-tabular">
                              {formatMoneySafe(fa.accumulated_depreciation_base_minor, baseScale, baseCurrency)}
                            </td>
                            <td className="py-2 px-3 text-end">
                              <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                {fa.status === "proposed" && hasPerm(tenantContext, "fixed_asset.capitalize") && (
                                  <ActionHintButton
                                    type="button"
                                    testId={`capitalize-fa-${fa.asset_code}`}
                                    disabled={!isOnline || busy}
                                    disabledReason={disabledReasonCommon}
                                    wrapperClassName="inline-flex flex-col items-end gap-0.5"
                                    onClick={() =>
                                      void runAction(
                                        () =>
                                          apiClient.capitalizeFixedAsset(aeId, fa.id, {
                                            fiscal_period_id: capPeriodId || defaultPeriodId,
                                            capitalization_date: resolveDefaultPeriodDate(
                                              entityContext,
                                              capPeriodId || defaultPeriodId
                                            ),
                                            in_service_date: fa.in_service_date || fa.acquisition_date,
                                            payment_source: "cash",
                                            cash_account_id: capCashId || cashAccounts[0]?.id,
                                          }),
                                        isAr ? `تمت رسملة ${fa.asset_code}` : `${fa.asset_code} capitalized`
                                      )
                                    }
                                    className="px-2 py-1 rounded bg-[#155E59] hover:bg-[#0F4C48] disabled:opacity-40 text-white text-[11px] font-semibold"
                                  >
                                    {dict.actionCapitalize}
                                  </ActionHintButton>
                                )}
                                {fa.status !== "proposed" &&
                                  fa.status !== "disposed" &&
                                  hasPerm(tenantContext, "fixed_asset.dispose") && (
                                    <ActionHintButton
                                      type="button"
                                      testId={`dispose-fa-${fa.asset_code}`}
                                      disabled={!isOnline || busy}
                                      disabledReason={disabledReasonCommon}
                                      wrapperClassName="inline-flex flex-col items-end gap-0.5"
                                      onClick={() => {
                                        const proceeds = dispProceedsMinor.trim() || "0";
                                        const pId = capPeriodId || defaultPeriodId;
                                        const payload: Record<string, unknown> = {
                                          fiscal_period_id: pId,
                                          disposal_date: resolveDefaultPeriodDate(entityContext, pId),
                                          disposal_type: proceeds === "0" ? "scrap" : "sale",
                                          currency_code: baseCurrency,
                                          exchange_rate: "1.000000",
                                          proceeds_minor: proceeds,
                                          reason: dispReason.trim() || "Asset retirement",
                                        };
                                        if (proceeds !== "0") {
                                          payload.proceeds_account_type = "bank";
                                          payload.bank_account_id = dispBankId || bankAccounts[0]?.id;
                                        }
                                        void runAction(
                                          () => apiClient.disposeFixedAsset(aeId, fa.id, payload),
                                          isAr ? `تم استبعاد ${fa.asset_code}` : `${fa.asset_code} disposed`
                                        );
                                      }}
                                      className="px-2 py-1 rounded border border-rose-300 text-rose-700 dark:text-rose-300 hover:bg-rose-50 disabled:opacity-40 text-[11px] font-semibold"
                                    >
                                      {dict.actionDispose}
                                    </ActionHintButton>
                                  )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  }
                  renderMobileCard={(fa) => (
                    <MobileRecordCard
                      testId={`mobile-card-fa-${fa.asset_code}`}
                      title={fa.name}
                      subtitle={
                        <span dir="ltr" className="font-mono-tabular inline-block">
                          {fa.asset_code}
                        </span>
                      }
                      badge={<DocumentStatusBadge status={fa.status} locale={locale} />}
                      footer={
                        <>
                          {fa.status === "proposed" && hasPerm(tenantContext, "fixed_asset.capitalize") && (
                            <button
                              type="button"
                              disabled={!isOnline || busy}
                              onClick={() =>
                                void runAction(
                                  () =>
                                    apiClient.capitalizeFixedAsset(aeId, fa.id, {
                                      fiscal_period_id: capPeriodId || defaultPeriodId,
                                      capitalization_date: resolveDefaultPeriodDate(
                                        entityContext,
                                        capPeriodId || defaultPeriodId
                                      ),
                                      in_service_date: fa.in_service_date || fa.acquisition_date,
                                      payment_source: "cash",
                                      cash_account_id: capCashId || cashAccounts[0]?.id,
                                    }),
                                  isAr ? `تمت رسملة ${fa.asset_code}` : `${fa.asset_code} capitalized`
                                )
                              }
                              className="min-h-[44px] px-3 rounded bg-[#155E59] text-white text-xs font-semibold disabled:opacity-40"
                            >
                              {dict.actionCapitalize}
                            </button>
                          )}
                          {fa.status !== "proposed" &&
                            fa.status !== "disposed" &&
                            hasPerm(tenantContext, "fixed_asset.dispose") && (
                              <button
                                type="button"
                                disabled={!isOnline || busy}
                                onClick={() => {
                                  const proceeds = dispProceedsMinor.trim() || "0";
                                  const pId = capPeriodId || defaultPeriodId;
                                  const payload: Record<string, unknown> = {
                                    fiscal_period_id: pId,
                                    disposal_date: resolveDefaultPeriodDate(entityContext, pId),
                                    disposal_type: proceeds === "0" ? "scrap" : "sale",
                                    currency_code: baseCurrency,
                                    exchange_rate: "1.000000",
                                    proceeds_minor: proceeds,
                                    reason: dispReason.trim() || "Asset retirement",
                                  };
                                  if (proceeds !== "0") {
                                    payload.proceeds_account_type = "bank";
                                    payload.bank_account_id = dispBankId || bankAccounts[0]?.id;
                                  }
                                  void runAction(
                                    () => apiClient.disposeFixedAsset(aeId, fa.id, payload),
                                    isAr ? `تم استبعاد ${fa.asset_code}` : `${fa.asset_code} disposed`
                                  );
                                }}
                                className="min-h-[44px] px-3 rounded border border-rose-300 text-rose-700 dark:text-rose-300 text-xs font-semibold disabled:opacity-40"
                              >
                                {dict.actionDispose}
                              </button>
                            )}
                        </>
                      }
                    >
                      <MobileRecordField
                        label={dict.colCost}
                        ltr
                        mono
                        value={formatMoneySafe(fa.acquisition_cost_base_minor, baseScale, baseCurrency)}
                      />
                      <MobileRecordField
                        label={dict.colAccumDepr}
                        ltr
                        mono
                        value={formatMoneySafe(fa.accumulated_depreciation_base_minor, baseScale, baseCurrency)}
                      />
                    </MobileRecordCard>
                  )}
                />
                <LocalPaginationBar
                  locale={locale}
                  page={assetPage}
                  pageSize={PAGE_SIZE}
                  totalItems={filteredAssets.length}
                  onPageChange={setAssetPage}
                />
              </div>
            )}
          </section>
        </div>
      )}

      {subTab === "depreciation" && (
        <div className="space-y-6">
          {hasPerm(tenantContext, "depreciation.preview") && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const pId = depPeriodId || defaultPeriodId;
                const p = entityContext?.fiscal_periods.find((x) => x.id === pId);
                await runAction(
                  () =>
                    apiClient.createDepreciationRun(aeId, {
                      fiscal_period_id: pId,
                      run_date: depDate || p?.end_date || defaultDate,
                    }),
                  isAr ? "تم احتساب دفعة الإهلاك بنجاح" : "Depreciation run calculated"
                );
              }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-wrap items-center gap-3"
            >
              <Calculator className="w-4 h-4 text-[#155E59]" />
              <select
                data-testid="depr-period-select"
                value={depPeriodId || defaultPeriodId}
                onChange={(e) => setDepPeriodId(e.target.value)}
                className="px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {openPeriods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.period_code} ({p.end_date})
                  </option>
                ))}
              </select>
              <input
                type="date"
                dir="ltr"
                data-testid="depr-run-date-input"
                value={
                  depDate ||
                  entityContext?.fiscal_periods.find((p) => p.id === (depPeriodId || defaultPeriodId))
                    ?.end_date ||
                  defaultDate
                }
                onChange={(e) => setDepDate(e.target.value)}
                className="px-3 py-1.5 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <ActionHintButton
                type="submit"
                testId="create-depr-run-btn"
                disabled={!isOnline || busy || !hasContext}
                disabledReason={disabledReasonCommon}
                className="px-4 py-1.5 rounded bg-[#155E59] hover:bg-[#0F4C48] disabled:opacity-40 text-white text-xs font-semibold"
              >
                {isAr ? "احتساب الإهلاك الدوري" : "Calculate Depreciation Run"}
              </ActionHintButton>
            </form>
          )}

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">
                {isAr ? "دفعات الإهلاك" : "Depreciation Runs"}
              </h3>
              <input
                value={depRevReason}
                onChange={(e) => setDepRevReason(e.target.value)}
                placeholder={isAr ? "سبب العكس..." : "Reversal reason..."}
                className="px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <DataTableToolbar
              locale={locale}
              searchValue={deprSearch}
              onSearchChange={(val) => {
                setDeprSearch(val);
                setDeprPage(1);
              }}
              statusOptions={deprStatusOptions}
              statusValue={deprStatusFilter}
              onStatusChange={(val) => {
                setDeprStatusFilter(val);
                setDeprPage(1);
              }}
              sortOptions={[
                { value: "date_desc", label: isAr ? "الأحدث أولاً" : "Newest first" },
                { value: "date_asc", label: isAr ? "الأقدم أولاً" : "Oldest first" },
              ]}
              sortValue={deprSort}
              onSortChange={setDeprSort}
              hasActiveFilters={deprHasFilters}
              onClearFilters={() => {
                setDeprSearch("");
                setDeprStatusFilter("");
                setDeprPage(1);
              }}
            />

            {depreciationRuns.length > 0 && (
              <TableSummaryBar
                locale={locale}
                loadedCount={depreciationRuns.length}
                filteredCount={filteredDepr.length}
                pageStart={(deprPage - 1) * PAGE_SIZE + 1}
                pageEnd={Math.min(deprPage * PAGE_SIZE, filteredDepr.length)}
                amountLabel={isAr ? "إجمالي الإهلاك" : "Total Depreciation"}
                currencyAmounts={
                  baseCurrency
                    ? filteredDepr.map((dr) => ({
                        currencyCode: baseCurrency,
                        minor: dr.total_depreciation_minor,
                        scale: baseScale,
                      }))
                    : undefined
                }
              />
            )}

            {renderDataState(
              filteredDepr.length,
              deprHasFilters,
              () => {
                setDeprSearch("");
                setDeprStatusFilter("");
                setDeprPage(1);
              },
              isAr ? "لا توجد دفعات إهلاك مسجّلة بعد" : "No depreciation runs yet",
              isAr
                ? "اختر الفترة المالية واضغط «احتساب الإهلاك الدوري» لإنشاء أول دفعة."
                : "Select a fiscal period and calculate depreciation to create your first run.",
              "fa-depr"
            ) ?? (
              <div>
                <ResponsiveDataList
                  items={pagedDepr}
                  getKey={(dr) => dr.id}
                  tableContent={
                    <table className="w-full text-xs border-collapse">
                      <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="py-2 px-3 text-start">{dict.colDocNumber}</th>
                          <th className="py-2 px-3 text-start">{dict.colRunDate}</th>
                          <th className="py-2 px-3 text-start">{dict.colStatus}</th>
                          <th className="py-2 px-3 text-end">{dict.colTotal}</th>
                          <th className="py-2 px-3 text-end">{dict.colActions}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {pagedDepr.map((dr) => {
                          const drStatus = dr.workflow_status ?? dr.status;
                          return (
                            <tr key={dr.id}>
                              <td dir="ltr" className="py-2 px-3 font-mono-tabular font-semibold text-start">
                                {dr.document_number}
                              </td>
                              <td dir="ltr" className="py-2 px-3 font-mono-tabular text-start">
                                {dr.run_date}
                              </td>
                              <td className="py-2 px-3">
                                <DocumentStatusBadge status={drStatus} locale={locale} />
                              </td>
                              <td dir="ltr" className="py-2 px-3 text-end font-mono-tabular">
                                {formatMoneySafe(dr.total_depreciation_minor, baseScale, baseCurrency)}
                              </td>
                              <td className="py-2 px-3 text-end">
                                <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                  {drStatus === "calculated" && hasPerm(tenantContext, "depreciation.post") && (
                                    <ActionHintButton
                                      type="button"
                                      testId={`review-depr-${dr.document_number}`}
                                      disabled={!isOnline || busy}
                                      disabledReason={disabledReasonCommon}
                                      wrapperClassName="inline-flex flex-col items-end gap-0.5"
                                      onClick={() =>
                                        void runAction(
                                          () =>
                                            apiClient.transitionDepreciationRun(aeId, dr.id, {
                                              action: "review",
                                            }),
                                          isAr
                                            ? `تمت مراجعة ${dr.document_number}`
                                            : `${dr.document_number} reviewed`
                                        )
                                      }
                                      className="px-2 py-1 rounded bg-slate-700 text-white disabled:opacity-40 text-[11px] font-semibold"
                                    >
                                      {dict.actionReview}
                                    </ActionHintButton>
                                  )}
                                  {drStatus === "reviewed" && hasPerm(tenantContext, "approval.approve") && (
                                    <ActionHintButton
                                      type="button"
                                      testId={`approve-depr-${dr.document_number}`}
                                      disabled={!isOnline || busy}
                                      disabledReason={disabledReasonCommon}
                                      wrapperClassName="inline-flex flex-col items-end gap-0.5"
                                      onClick={() =>
                                        void runAction(
                                          () =>
                                            apiClient.transitionDepreciationRun(aeId, dr.id, {
                                              action: "approve",
                                            }),
                                          isAr
                                            ? `تم اعتماد ${dr.document_number}`
                                            : `${dr.document_number} approved`
                                        )
                                      }
                                      className="px-2 py-1 rounded bg-[#155E59] text-white disabled:opacity-40 text-[11px] font-semibold"
                                    >
                                      {dict.actionApprove}
                                    </ActionHintButton>
                                  )}
                                  {drStatus === "approved" && hasPerm(tenantContext, "depreciation.post") && (
                                    <ActionHintButton
                                      type="button"
                                      testId={`post-depr-${dr.document_number}`}
                                      disabled={!isOnline || busy}
                                      disabledReason={disabledReasonCommon}
                                      wrapperClassName="inline-flex flex-col items-end gap-0.5"
                                      onClick={() =>
                                        void runAction(
                                          () =>
                                            apiClient.transitionDepreciationRun(aeId, dr.id, {
                                              action: "post",
                                              confirm_post: true,
                                            }),
                                          isAr
                                            ? `تم ترحيل ${dr.document_number}`
                                            : `${dr.document_number} posted`
                                        )
                                      }
                                      className="px-2 py-1 rounded bg-indigo-700 text-white disabled:opacity-40 text-[11px] font-semibold"
                                    >
                                      {dict.actionPost}
                                    </ActionHintButton>
                                  )}
                                  {drStatus === "posted" &&
                                    !dr.reversal_of_id &&
                                    hasPerm(tenantContext, "depreciation.reverse") && (
                                      <ActionHintButton
                                        type="button"
                                        disabled={!isOnline || busy}
                                        disabledReason={disabledReasonCommon}
                                        wrapperClassName="inline-flex flex-col items-end gap-0.5"
                                        onClick={() =>
                                          void runAction(
                                            () =>
                                              apiClient.reverseDepreciationRun(aeId, dr.id, {
                                                reversal_date: dr.run_date,
                                                reason: depRevReason.trim() || "Depreciation reversal",
                                              }),
                                            isAr
                                              ? `تم عكس ${dr.document_number}`
                                              : `${dr.document_number} reversed`
                                          )
                                        }
                                        className="inline-flex items-center gap-0.5 px-2 py-1 rounded border border-rose-300 text-rose-700 dark:text-rose-300 disabled:opacity-40 text-[11px] font-semibold"
                                      >
                                        <RotateCcw className="w-3 h-3" />
                                        <span>{dict.actionReverse}</span>
                                      </ActionHintButton>
                                    )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  }
                  renderMobileCard={(dr) => {
                    const drStatus = dr.workflow_status ?? dr.status;
                    return (
                      <MobileRecordCard
                        testId={`mobile-card-depr-${dr.document_number}`}
                        title={
                          <span dir="ltr" className="font-mono-tabular inline-block">
                            {dr.document_number}
                          </span>
                        }
                        badge={<DocumentStatusBadge status={drStatus} locale={locale} />}
                      >
                        <MobileRecordField label={dict.colRunDate} value={dr.run_date} ltr mono />
                        <MobileRecordField
                          label={dict.colTotal}
                          ltr
                          mono
                          value={formatMoneySafe(dr.total_depreciation_minor, baseScale, baseCurrency)}
                        />
                      </MobileRecordCard>
                    );
                  }}
                />
                <LocalPaginationBar
                  locale={locale}
                  page={deprPage}
                  pageSize={PAGE_SIZE}
                  totalItems={filteredDepr.length}
                  onPageChange={setDeprPage}
                />
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
