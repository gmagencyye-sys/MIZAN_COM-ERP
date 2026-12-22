import React, { useMemo, useState } from "react";
import { Globe2, RefreshCw, RotateCcw } from "lucide-react";
import {
  formatDomainCodeLabel,
  getDictionary,
  type LocaleCode,
} from "../../domain/i18n";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import type {
  Batch3ExchangeRate,
  Batch3ExchangeRateProposal,
  Batch3FxRevaluationBatch,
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
  formatApiError,
  formatMoneySafe,
  hasPerm,
  resolveDefaultPeriodDate,
  useBusyAction,
  type Batch3Feedback,
} from "./Batch3Shared";

interface FxRatesRevalViewProps {
  readonly locale: LocaleCode;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly entityContext: EntityContextData | null;
  readonly apiClient: MizanWebApiClient;
  readonly exchangeRates: readonly Batch3ExchangeRate[];
  readonly proposals: readonly Batch3ExchangeRateProposal[];
  readonly revaluations: readonly Batch3FxRevaluationBatch[];
  readonly isLoading?: boolean;
  readonly loadError?: string | null;
  readonly onRefreshAll: () => Promise<void>;
}

const PAGE_SIZE = 20;

export const FxRatesRevalView: React.FC<FxRatesRevalViewProps> = ({
  locale,
  isOnline,
  tenantContext,
  entityContext,
  apiClient,
  exchangeRates,
  proposals,
  revaluations,
  isLoading = false,
  loadError = null,
  onRefreshAll,
}) => {
  const dict = getDictionary(locale);
  const isAr = locale === "ar";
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
  const foreignCurrencies = useMemo(
    () => (entityContext?.currencies ?? []).filter((c) => !c.is_base),
    [entityContext]
  );

  // Proposal Form
  const [fromCurr, setFromCurr] = useState("");
  const [effDate, setEffDate] = useState("");
  const [propRate, setPropRate] = useState("1.150000");
  const [propSource, setPropSource] = useState("");
  const [reviewNote, setReviewNote] = useState("");

  // Revaluation Batch Form
  const [revalPeriodId, setRevalPeriodId] = useState("");
  const [revalDate, setRevalDate] = useState("");
  const [revalPolicy, setRevalPolicy] = useState<
    "manual_or_explicit" | "next_period_auto_reverse"
  >("manual_or_explicit");
  const [selectedBatch, setSelectedBatch] = useState<Batch3FxRevaluationBatch | null>(null);
  const [revReason, setRevReason] = useState("");

  // Table Filters & Pagination
  const [propSearch, setPropSearch] = useState("");
  const [propStatus, setPropStatus] = useState("");
  const [propPage, setPropPage] = useState(1);

  const [revalSearch, setRevalSearch] = useState("");
  const [revalStatus, setRevalStatus] = useState("");
  const [revalPage, setRevalPage] = useState(1);

  const [rateSearch, setRateSearch] = useState("");
  const [ratePage, setRatePage] = useState(1);

  const propStatusOptions = useMemo(
    () => Array.from(new Set(proposals.map((p) => p.status).filter(Boolean))).sort(),
    [proposals]
  );
  const filteredProposals = useMemo(() => {
    const q = propSearch.trim().toLowerCase();
    return proposals.filter((p) => {
      if (propStatus && p.status !== propStatus) return false;
      if (!q) return true;
      return (
        p.document_number.toLowerCase().includes(q) ||
        `${p.from_currency}/${p.to_currency}`.toLowerCase().includes(q) ||
        p.effective_date.toLowerCase().includes(q)
      );
    });
  }, [proposals, propSearch, propStatus]);
  const pagedProposals = useMemo(
    () => filteredProposals.slice((propPage - 1) * PAGE_SIZE, propPage * PAGE_SIZE),
    [filteredProposals, propPage]
  );

  const revalStatusOptions = useMemo(
    () => Array.from(new Set(revaluations.map((b) => b.status).filter(Boolean))).sort(),
    [revaluations]
  );
  const filteredRevaluations = useMemo(() => {
    const q = revalSearch.trim().toLowerCase();
    return revaluations.filter((b) => {
      if (revalStatus && b.status !== revalStatus) return false;
      if (!q) return true;
      return (
        b.document_number.toLowerCase().includes(q) ||
        b.revaluation_date.toLowerCase().includes(q)
      );
    });
  }, [revaluations, revalSearch, revalStatus]);
  const pagedRevaluations = useMemo(
    () => filteredRevaluations.slice((revalPage - 1) * PAGE_SIZE, revalPage * PAGE_SIZE),
    [filteredRevaluations, revalPage]
  );

  const filteredRates = useMemo(() => {
    const q = rateSearch.trim().toLowerCase();
    if (!q) return exchangeRates;
    return exchangeRates.filter(
      (r) =>
        r.document_number.toLowerCase().includes(q) ||
        `${r.from_currency}/${r.to_currency}`.toLowerCase().includes(q) ||
        r.effective_date.toLowerCase().includes(q) ||
        r.source.toLowerCase().includes(q)
    );
  }, [exchangeRates, rateSearch]);
  const pagedRates = useMemo(
    () => filteredRates.slice((ratePage - 1) * PAGE_SIZE, ratePage * PAGE_SIZE),
    [filteredRates, ratePage]
  );

  const disabledReasonCommon = !isOnline
    ? dict.reasonOffline
    : !hasContext
      ? dict.reasonNoEntity
      : busy
        ? dict.reasonBusy
        : null;

  const proposeDisabledReason =
    disabledReasonCommon ??
    (foreignCurrencies.length === 0
      ? isAr
        ? "أضف عملة أجنبية واحدة على الأقل في إعدادات المنشأة لاقتراح سعر صرف."
        : "Add at least one foreign currency in entity settings to propose an exchange rate."
      : null);

  const renderDataState = (
    count: number,
    isFiltered: boolean,
    onClear: () => void,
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
    if (count === 0) {
      return (
        <EmptyOrErrorState
          state="empty"
          locale={locale}
          isFiltered={isFiltered}
          onClearFilters={onClear}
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
      <div className="pb-4 border-b border-slate-200 dark:border-slate-800">
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
          <Globe2 className="w-5 h-5 text-[#155E59]" />
          <span>
            {isAr
              ? "أسعار الصرف وإعادة تقييم العملات"
              : "FX Governance & Monetary Revaluation"}
          </span>
        </h1>
        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
          {isAr
            ? "مقترحات أسعار الصرف ثنائية الاعتماد، دفتر أسعار الصرف غير القابل للتعديل، وإعادة تقييم الحسابات النقدية فقط."
            : "Dual-approval FX proposals, append-only rate revisions, and monetary-only unrealized FX revaluation batches."}
        </p>
      </div>

      <Batch3FeedbackBanner feedback={feedback} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Propose FX Rate */}
        {hasPerm(tenantContext, "exchange_rate.append") && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await runAction(
                () =>
                  apiClient.proposeExchangeRate(aeId, {
                    from_currency: fromCurr || foreignCurrencies[0]?.code || baseCurrency,
                    to_currency: baseCurrency,
                    effective_date: effDate || defaultDate,
                    proposed_rate: propRate.trim(),
                    source: propSource.trim() || (isAr ? "مرجع الإغلاق الرسمي" : "Official Closing"),
                  }),
                isAr ? "تم إرسال مقترح سعر الصرف للمراجعة" : "FX rate proposal submitted"
              );
            }}
          >
            <FormSectionCard
              title={isAr ? "اقتراح سعر صرف جديد" : "Propose Exchange Rate"}
              subtitle={isAr ? "مقترح خاضع للاعتماد قبل التثبيت." : "Proposal submitted for dual-approval review."}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="fx-from-currency-select" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {isAr ? "زوج العملات" : "Currency Pair"}
                  </label>
                  <select
                    id="fx-from-currency-select"
                    data-testid="fx-from-currency-select"
                    value={fromCurr || foreignCurrencies[0]?.code || ""}
                    onChange={(e) => setFromCurr(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {foreignCurrencies.length === 0 ? (
                      <option value="">
                        {isAr ? "لا توجد عملات أجنبية مفعّلة" : "No foreign currencies configured"}
                      </option>
                    ) : (
                      foreignCurrencies.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code} → {baseCurrency}
                        </option>
                      ))
                    )}
                  </select>
                </div>
                <div>
                  <label htmlFor="fx-effective-date-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {isAr ? "تاريخ السريان" : "Effective Date"}
                  </label>
                  <input
                    id="fx-effective-date-input"
                    type="date"
                    dir="ltr"
                    data-testid="fx-effective-date-input"
                    value={effDate || defaultDate}
                    onChange={(e) => setEffDate(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label htmlFor="fx-rate-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {isAr ? "سعر الصرف المقترح" : "Proposed Rate"}
                  </label>
                  <input
                    id="fx-rate-input"
                    data-testid="fx-rate-input"
                    required
                    dir="ltr"
                    value={propRate}
                    onChange={(e) => setPropRate(e.target.value)}
                    placeholder="1.200000"
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label htmlFor="fx-source-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {isAr ? "مصدر السعر" : "Rate Source"}
                  </label>
                  <input
                    id="fx-source-input"
                    data-testid="fx-source-input"
                    required
                    value={propSource}
                    onChange={(e) => setPropSource(e.target.value)}
                    placeholder={isAr ? "مرجع السوق / البنك المركزي" : "Rate source"}
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>
              <ActionHintButton
                type="submit"
                testId="submit-fx-proposal-btn"
                disabled={!isOnline || busy || !hasContext || foreignCurrencies.length === 0}
                disabledReason={proposeDisabledReason}
                wrapperClassName="w-full sm:w-auto"
                className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-md bg-[#155E59] hover:bg-[#0F4C48] text-white text-xs font-semibold disabled:opacity-40"
              >
                {isAr ? "إرسال المقترح" : "Submit FX Proposal"}
              </ActionHintButton>
            </FormSectionCard>
          </form>
        )}

        {/* Create FX Revaluation Batch */}
        {hasPerm(tenantContext, "journal_entry.post") && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const pId = revalPeriodId || defaultPeriodId;
              const p = entityContext?.fiscal_periods.find((x) => x.id === pId);
              const d = revalDate || p?.end_date || defaultDate;
              await runAction(
                () =>
                  apiClient.createFxRevaluation(aeId, {
                    fiscal_period_id: pId,
                    revaluation_date: d,
                    exchange_rate_date: d,
                    reversal_policy: revalPolicy,
                  }),
                isAr ? "تم إنشاء معاينة إعادة التقييم" : "FX revaluation preview generated"
              );
            }}
          >
            <FormSectionCard
              title={isAr ? "تشغيل إعادة تقييم العملات الأجنبية" : "Create FX Revaluation Batch"}
              subtitle={isAr ? "توليد معاينة إعادة تقييم الأرصدة النقدية بالعملات الأجنبية." : "Preview unrealized FX revaluation on monetary balances."}
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="fx-reval-period-select" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {isAr ? "الفترة المالية" : "Fiscal Period"}
                  </label>
                  <select
                    id="fx-reval-period-select"
                    data-testid="fx-reval-period-select"
                    value={revalPeriodId || defaultPeriodId}
                    onChange={(e) => setRevalPeriodId(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {openPeriods.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.period_code} ({p.end_date})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="fx-reval-date-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {isAr ? "تاريخ التقييم" : "Revaluation Date"}
                  </label>
                  <input
                    id="fx-reval-date-input"
                    type="date"
                    dir="ltr"
                    data-testid="fx-reval-date-input"
                    value={
                      revalDate ||
                      entityContext?.fiscal_periods.find((p) => p.id === (revalPeriodId || defaultPeriodId))
                        ?.end_date ||
                      defaultDate
                    }
                    onChange={(e) => setRevalDate(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label htmlFor="fx-reval-policy-select" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {isAr ? "سياسة العكس" : "Reversal Policy"}
                  </label>
                  <select
                    id="fx-reval-policy-select"
                    value={revalPolicy}
                    onChange={(e) => setRevalPolicy(e.target.value as typeof revalPolicy)}
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="manual_or_explicit">
                      {formatDomainCodeLabel("manual_or_explicit", locale)}
                    </option>
                    <option value="next_period_auto_reverse">
                      {formatDomainCodeLabel("next_period_auto_reverse", locale)}
                    </option>
                  </select>
                </div>
              </div>
              <ActionHintButton
                type="submit"
                testId="create-fx-reval-btn"
                disabled={!isOnline || busy || !hasContext}
                disabledReason={disabledReasonCommon}
                wrapperClassName="w-full sm:w-auto"
                className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-md bg-[#155E59] hover:bg-[#0F4C48] text-white text-xs font-semibold disabled:opacity-40"
              >
                {isAr ? "معاينة إعادة التقييم النقدي" : "Preview Monetary Revaluation"}
              </ActionHintButton>
            </FormSectionCard>
          </form>
        )}
      </div>

      {/* Proposals Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">
            {isAr ? "مقترحات أسعار الصرف" : "FX Rate Proposals"}
          </h3>
          <input
            value={reviewNote}
            onChange={(e) => setReviewNote(e.target.value)}
            placeholder={isAr ? "ملاحظة الاعتماد أو الرفض..." : "Review note..."}
            className="px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
        </div>

        <DataTableToolbar
          testId="fx-proposals-toolbar"
          locale={locale}
          searchValue={propSearch}
          onSearchChange={(val) => {
            setPropSearch(val);
            setPropPage(1);
          }}
          statusOptions={propStatusOptions}
          statusValue={propStatus}
          onStatusChange={(val) => {
            setPropStatus(val);
            setPropPage(1);
          }}
          hasActiveFilters={Boolean(propSearch.trim() || propStatus)}
          onClearFilters={() => {
            setPropSearch("");
            setPropStatus("");
            setPropPage(1);
          }}
        />

        {proposals.length > 0 && (
          <TableSummaryBar
            testId="fx-proposals-summary"
            locale={locale}
            loadedCount={proposals.length}
            filteredCount={filteredProposals.length}
            pageStart={(propPage - 1) * PAGE_SIZE + 1}
            pageEnd={Math.min(propPage * PAGE_SIZE, filteredProposals.length)}
          />
        )}

        {renderDataState(
          filteredProposals.length,
          Boolean(propSearch.trim() || propStatus),
          () => {
            setPropSearch("");
            setPropStatus("");
            setPropPage(1);
          },
          isAr ? "لا توجد مقترحات أسعار صرف حالياً" : "No FX rate proposals yet",
          isAr
            ? "اقترح سعر صرف جديداً أعلاه ليظهر هنا بانتظار الاعتماد."
            : "Submit a new FX rate proposal above for independent approval.",
          "fx-proposals"
        ) ?? (
          <div>
            <ResponsiveDataList
              items={pagedProposals}
              getKey={(p) => p.id}
              tableContent={
                <table className="w-full text-xs border-collapse">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2 px-3 text-start">{dict.colDocNumber}</th>
                      <th className="py-2 px-3 text-start">{dict.colPair}</th>
                      <th className="py-2 px-3 text-start">{dict.colEffectiveDate}</th>
                      <th className="py-2 px-3 text-end">{dict.colRate}</th>
                      <th className="py-2 px-3 text-start">{dict.colStatus}</th>
                      <th className="py-2 px-3 text-end">{dict.colActions}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {pagedProposals.map((p) => (
                      <tr key={p.id}>
                        <td dir="ltr" className="py-2 px-3 font-mono-tabular font-semibold text-start">
                          {p.document_number}
                        </td>
                        <td dir="ltr" className="py-2 px-3 font-mono-tabular text-start">
                          {p.from_currency}/{p.to_currency}
                        </td>
                        <td dir="ltr" className="py-2 px-3 font-mono-tabular text-start">
                          {p.effective_date}
                        </td>
                        <td dir="ltr" className="py-2 px-3 text-end font-mono-tabular">
                          {p.proposed_rate}
                        </td>
                        <td className="py-2 px-3">
                          <DocumentStatusBadge status={p.status} locale={locale} />
                        </td>
                        <td className="py-2 px-3 text-end">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {p.status === "pending" && hasPerm(tenantContext, "approval.approve") && (
                              <>
                                <ActionHintButton
                                  type="button"
                                  testId={`approve-fx-${p.document_number}`}
                                  disabled={!isOnline || busy}
                                  disabledReason={disabledReasonCommon}
                                  wrapperClassName="inline-flex flex-col items-end gap-0.5"
                                  onClick={() =>
                                    void runAction(
                                      () =>
                                        apiClient.reviewExchangeRateProposal(aeId, p.id, {
                                          decision: "approved",
                                          review_note: reviewNote.trim() || "Approved",
                                        }),
                                      isAr ? `تم اعتماد ${p.document_number}` : `${p.document_number} approved`
                                    )
                                  }
                                  className="px-2 py-1 rounded bg-[#155E59] text-white disabled:opacity-40 text-[11px] font-semibold"
                                >
                                  {dict.actionApprove}
                                </ActionHintButton>
                                <ActionHintButton
                                  type="button"
                                  testId={`reject-fx-${p.document_number}`}
                                  disabled={!isOnline || busy}
                                  disabledReason={disabledReasonCommon}
                                  wrapperClassName="inline-flex flex-col items-end gap-0.5"
                                  onClick={() =>
                                    void runAction(
                                      () =>
                                        apiClient.reviewExchangeRateProposal(aeId, p.id, {
                                          decision: "rejected",
                                          review_note: reviewNote.trim() || "Rejected",
                                        }),
                                      isAr ? `تم رفض ${p.document_number}` : `${p.document_number} rejected`
                                    )
                                  }
                                  className="px-2 py-1 rounded border border-rose-300 text-rose-700 dark:text-rose-300 disabled:opacity-40 text-[11px] font-semibold"
                                >
                                  {dict.actionReject}
                                </ActionHintButton>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              }
              renderMobileCard={(p) => (
                <MobileRecordCard
                  testId={`mobile-card-fx-prop-${p.document_number}`}
                  title={
                    <span dir="ltr" className="font-mono-tabular inline-block">
                      {p.document_number}
                    </span>
                  }
                  subtitle={
                    <span dir="ltr" className="font-mono-tabular inline-block">
                      {p.from_currency}/{p.to_currency}
                    </span>
                  }
                  badge={<DocumentStatusBadge status={p.status} locale={locale} />}
                  footer={
                    p.status === "pending" && hasPerm(tenantContext, "approval.approve") ? (
                      <>
                        <button
                          type="button"
                          disabled={!isOnline || busy}
                          onClick={() =>
                            void runAction(
                              () =>
                                apiClient.reviewExchangeRateProposal(aeId, p.id, {
                                  decision: "approved",
                                  review_note: reviewNote.trim() || "Approved",
                                }),
                              isAr ? `تم اعتماد ${p.document_number}` : `${p.document_number} approved`
                            )
                          }
                          className="min-h-[44px] px-3 rounded bg-[#155E59] text-white text-xs font-semibold disabled:opacity-40"
                        >
                          {dict.actionApprove}
                        </button>
                        <button
                          type="button"
                          disabled={!isOnline || busy}
                          onClick={() =>
                            void runAction(
                              () =>
                                apiClient.reviewExchangeRateProposal(aeId, p.id, {
                                  decision: "rejected",
                                  review_note: reviewNote.trim() || "Rejected",
                                }),
                              isAr ? `تم رفض ${p.document_number}` : `${p.document_number} rejected`
                            )
                          }
                          className="min-h-[44px] px-3 rounded border border-rose-300 text-rose-700 dark:text-rose-300 text-xs font-semibold disabled:opacity-40"
                        >
                          {dict.actionReject}
                        </button>
                      </>
                    ) : undefined
                  }
                >
                  <MobileRecordField label={dict.colEffectiveDate} value={p.effective_date} ltr mono />
                  <MobileRecordField label={dict.colRate} value={p.proposed_rate} ltr mono />
                </MobileRecordCard>
              )}
            />
            <LocalPaginationBar
              locale={locale}
              page={propPage}
              pageSize={PAGE_SIZE}
              totalItems={filteredProposals.length}
              onPageChange={setPropPage}
            />
          </div>
        )}
      </section>

      {/* Revaluation Batches Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">
            {isAr ? "دفعات إعادة تقييم العملات" : "FX Revaluation Batches"}
          </h3>
          <input
            value={revReason}
            onChange={(e) => setRevReason(e.target.value)}
            placeholder={isAr ? "سبب العكس..." : "Reversal reason..."}
            className="px-2.5 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
        </div>

        <InlineImpactNote
          tone="info"
          text={
            isAr
              ? "يقتصر ترحيل إعادة التقييم على الأرصدة النقدية بالعملات الأجنبية ويُنشئ قيد فروق تقييم غير محققة."
              : "Revaluation posting applies to monetary foreign-currency balances only and records unrealized FX deltas."
          }
        />

        <DataTableToolbar
          testId="fx-revals-toolbar"
          locale={locale}
          searchValue={revalSearch}
          onSearchChange={(val) => {
            setRevalSearch(val);
            setRevalPage(1);
          }}
          statusOptions={revalStatusOptions}
          statusValue={revalStatus}
          onStatusChange={(val) => {
            setRevalStatus(val);
            setRevalPage(1);
          }}
          hasActiveFilters={Boolean(revalSearch.trim() || revalStatus)}
          onClearFilters={() => {
            setRevalSearch("");
            setRevalStatus("");
            setRevalPage(1);
          }}
        />

        {revaluations.length > 0 && (
          <TableSummaryBar
            testId="fx-revals-summary"
            locale={locale}
            loadedCount={revaluations.length}
            filteredCount={filteredRevaluations.length}
            pageStart={(revalPage - 1) * PAGE_SIZE + 1}
            pageEnd={Math.min(revalPage * PAGE_SIZE, filteredRevaluations.length)}
            amountLabel={isAr ? "صافي فروق التقييم" : "Net Unrealized"}
            currencyAmounts={
              baseCurrency
                ? filteredRevaluations.map((b) => ({
                    currencyCode: baseCurrency,
                    minor: b.total_gain_loss_base_minor,
                    scale: baseScale,
                  }))
                : undefined
            }
          />
        )}

        {renderDataState(
          filteredRevaluations.length,
          Boolean(revalSearch.trim() || revalStatus),
          () => {
            setRevalSearch("");
            setRevalStatus("");
            setRevalPage(1);
          },
          isAr ? "لا توجد دفعات إعادة تقييم بعد" : "No FX revaluation batches yet",
          isAr
            ? "أنشئ معاينة إعادة تقييم لفترة مفتوحة لعرض الفروق غير المحققة."
            : "Generate a revaluation preview for an open period to inspect unrealized deltas.",
          "fx-reval"
        ) ?? (
          <div>
            <ResponsiveDataList
              items={pagedRevaluations}
              getKey={(b) => b.id}
              tableContent={
                <table className="w-full text-xs border-collapse">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2 px-3 text-start">{dict.colDocNumber}</th>
                      <th className="py-2 px-3 text-start">{dict.colDate}</th>
                      <th className="py-2 px-3 text-start">{dict.colStatus}</th>
                      <th className="py-2 px-3 text-end">
                        {isAr ? "أرباح/خسائر غير محققة" : "Unrealized Gain/Loss"}
                      </th>
                      <th className="py-2 px-3 text-end">{dict.colActions}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {pagedRevaluations.map((b) => (
                      <tr key={b.id}>
                        <td dir="ltr" className="py-2 px-3 font-mono-tabular font-semibold text-start">
                          {b.document_number}
                        </td>
                        <td dir="ltr" className="py-2 px-3 font-mono-tabular text-start">
                          {b.revaluation_date}
                        </td>
                        <td className="py-2 px-3">
                          <DocumentStatusBadge status={b.status} locale={locale} />
                        </td>
                        <td dir="ltr" className="py-2 px-3 text-end font-mono-tabular">
                          {formatMoneySafe(b.total_gain_loss_base_minor, baseScale, baseCurrency)}
                        </td>
                        <td className="py-2 px-3 text-end">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await apiClient.getFxRevaluation(aeId, b.id);
                                if (res.ok && res.data) setSelectedBatch(res.data);
                                else setFeedback({ kind: "error", text: formatApiError(res, locale) });
                              }}
                              className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px] font-medium"
                            >
                              {isAr ? "السطور" : "Lines"}
                            </button>
                            {(b.status === "calculated" || b.status === "preview") &&
                              hasPerm(tenantContext, "journal_entry.post") && (
                                <ActionHintButton
                                  type="button"
                                  testId={`review-fx-batch-${b.document_number}`}
                                  disabled={!isOnline || busy}
                                  disabledReason={disabledReasonCommon}
                                  wrapperClassName="inline-flex flex-col items-end gap-0.5"
                                  onClick={() =>
                                    void runAction(
                                      () =>
                                        apiClient.transitionFxRevaluation(aeId, b.id, {
                                          action: "review",
                                        }),
                                      isAr ? `تمت مراجعة ${b.document_number}` : `${b.document_number} reviewed`
                                    )
                                  }
                                  className="px-2 py-1 rounded bg-slate-700 text-white disabled:opacity-40 text-[11px] font-semibold"
                                >
                                  {dict.actionReview}
                                </ActionHintButton>
                              )}
                            {b.status === "reviewed" && hasPerm(tenantContext, "approval.approve") && (
                              <ActionHintButton
                                type="button"
                                testId={`approve-fx-batch-${b.document_number}`}
                                disabled={!isOnline || busy}
                                disabledReason={disabledReasonCommon}
                                wrapperClassName="inline-flex flex-col items-end gap-0.5"
                                onClick={() =>
                                  void runAction(
                                    () =>
                                      apiClient.transitionFxRevaluation(aeId, b.id, {
                                        action: "approve",
                                      }),
                                    isAr ? `تم اعتماد ${b.document_number}` : `${b.document_number} approved`
                                  )
                                }
                                className="px-2 py-1 rounded bg-[#155E59] text-white disabled:opacity-40 text-[11px] font-semibold"
                              >
                                {dict.actionApprove}
                              </ActionHintButton>
                            )}
                            {b.status === "approved" && hasPerm(tenantContext, "journal_entry.post") && (
                              <ActionHintButton
                                type="button"
                                testId={`post-fx-batch-${b.document_number}`}
                                disabled={!isOnline || busy}
                                disabledReason={disabledReasonCommon}
                                wrapperClassName="inline-flex flex-col items-end gap-0.5"
                                onClick={() =>
                                  void runAction(
                                    () =>
                                      apiClient.transitionFxRevaluation(aeId, b.id, {
                                        action: "post",
                                        confirm_post: true,
                                      }),
                                    isAr ? `تم ترحيل ${b.document_number}` : `${b.document_number} posted`
                                  )
                                }
                                className="px-2 py-1 rounded bg-indigo-700 text-white disabled:opacity-40 text-[11px] font-semibold"
                              >
                                {dict.actionPost}
                              </ActionHintButton>
                            )}
                            {b.status === "posted" &&
                              !b.reversal_of_id &&
                              hasPerm(tenantContext, "journal_entry.reverse") && (
                                <ActionHintButton
                                  type="button"
                                  disabled={!isOnline || busy}
                                  disabledReason={disabledReasonCommon}
                                  wrapperClassName="inline-flex flex-col items-end gap-0.5"
                                  onClick={() =>
                                    void runAction(
                                      () =>
                                        apiClient.reverseFxRevaluation(aeId, b.id, {
                                          reversal_date: b.revaluation_date,
                                          reason: revReason.trim() || "FX revaluation reversal",
                                        }),
                                      isAr ? `تم عكس ${b.document_number}` : `${b.document_number} reversed`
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
                    ))}
                  </tbody>
                </table>
              }
              renderMobileCard={(b) => (
                <MobileRecordCard
                  testId={`mobile-card-fx-reval-${b.document_number}`}
                  title={
                    <span dir="ltr" className="font-mono-tabular inline-block">
                      {b.document_number}
                    </span>
                  }
                  badge={<DocumentStatusBadge status={b.status} locale={locale} />}
                  footer={
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await apiClient.getFxRevaluation(aeId, b.id);
                        if (res.ok && res.data) setSelectedBatch(res.data);
                        else setFeedback({ kind: "error", text: formatApiError(res, locale) });
                      }}
                      className="min-h-[44px] px-3 rounded border border-slate-300 dark:border-slate-700 text-xs font-medium"
                    >
                      {isAr ? "السطور" : "Lines"}
                    </button>
                  }
                >
                  <MobileRecordField label={dict.colDate} value={b.revaluation_date} ltr mono />
                  <MobileRecordField
                    label={isAr ? "أرباح/خسائر غير محققة" : "Unrealized Gain/Loss"}
                    ltr
                    mono
                    value={formatMoneySafe(b.total_gain_loss_base_minor, baseScale, baseCurrency)}
                  />
                </MobileRecordCard>
              )}
            />
            <LocalPaginationBar
              locale={locale}
              page={revalPage}
              pageSize={PAGE_SIZE}
              totalItems={filteredRevaluations.length}
              onPageChange={setRevalPage}
            />
          </div>
        )}

        {selectedBatch?.lines && (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
            <h4 className="text-xs font-semibold mb-2">
              <span dir="ltr" className="font-mono-tabular">
                {selectedBatch.document_number}
              </span>{" "}
              —{" "}
              {isAr
                ? "سطور الحسابات النقدية (تُستبعد الحسابات غير النقدية)"
                : "Monetary Account Lines (Non-monetary excluded)"}
            </h4>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                    <th className="py-1.5 px-2 text-start">{dict.colAccount}</th>
                    <th className="py-1.5 px-2 text-start">{dict.colClass}</th>
                    <th className="py-1.5 px-2 text-start">{dict.colCurrency}</th>
                    <th className="py-1.5 px-2 text-end">{isAr ? "الرصيد الأجنبي" : "Foreign"}</th>
                    <th className="py-1.5 px-2 text-end">{isAr ? "القيمة الدفترية" : "Carrying Base"}</th>
                    <th className="py-1.5 px-2 text-end">{isAr ? "سعر الإغلاق" : "Closing Rate"}</th>
                    <th className="py-1.5 px-2 text-end">{isAr ? "فرق التقييم" : "Delta Base"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {selectedBatch.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="py-1.5 px-2">
                        <span dir="ltr" className="font-mono-tabular">
                          {l.account_code}
                        </span>{" "}
                        - {l.account_name}
                      </td>
                      <td className="py-1.5 px-2">{formatDomainCodeLabel(l.account_class, locale)}</td>
                      <td dir="ltr" className="py-1.5 px-2 font-mono-tabular text-start">
                        {l.currency_code}
                      </td>
                      <td dir="ltr" className="py-1.5 px-2 text-end font-mono-tabular">
                        {l.foreign_balance_minor}
                      </td>
                      <td dir="ltr" className="py-1.5 px-2 text-end font-mono-tabular">
                        {l.carrying_base_minor}
                      </td>
                      <td dir="ltr" className="py-1.5 px-2 text-end font-mono-tabular">
                        {l.closing_rate}
                      </td>
                      <td dir="ltr" className="py-1.5 px-2 text-end font-mono-tabular font-semibold">
                        {l.unrealized_delta_base_minor}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Immutable Exchange Rates Ledger */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">
            {isAr ? "دفتر أسعار الصرف المعتمد" : "Approved Exchange Rates (Append-Only)"}
          </h3>
          <ActionHintButton
            type="button"
            disabled={!isOnline || busy}
            disabledReason={disabledReasonCommon}
            wrapperClassName="inline-flex flex-col items-end gap-0.5"
            onClick={() => void onRefreshAll()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 text-xs font-medium"
          >
            <RefreshCw className="w-3 h-3" />
            <span>{dict.actionRefresh}</span>
          </ActionHintButton>
        </div>

        <DataTableToolbar
          testId="fx-rates-toolbar"
          locale={locale}
          searchValue={rateSearch}
          onSearchChange={(val) => {
            setRateSearch(val);
            setRatePage(1);
          }}
          hasActiveFilters={Boolean(rateSearch.trim())}
          onClearFilters={() => {
            setRateSearch("");
            setRatePage(1);
          }}
        />

        {exchangeRates.length > 0 && (
          <TableSummaryBar
            testId="fx-rates-summary"
            locale={locale}
            loadedCount={exchangeRates.length}
            filteredCount={filteredRates.length}
            pageStart={(ratePage - 1) * PAGE_SIZE + 1}
            pageEnd={Math.min(ratePage * PAGE_SIZE, filteredRates.length)}
          />
        )}

        {renderDataState(
          filteredRates.length,
          Boolean(rateSearch.trim()),
          () => {
            setRateSearch("");
            setRatePage(1);
          },
          isAr ? "لا توجد أسعار صرف معتمدة بعد" : "No approved exchange rates yet",
          isAr
            ? "بعد اعتماد مقترح سعر صرف سيظهر هنا ضمن السجل التاريخي."
            : "Approved FX rate proposals appear here as immutable revisions.",
          "fx-rates"
        ) ?? (
          <div>
            <ResponsiveDataList
              items={pagedRates}
              getKey={(r) => r.id}
              tableContent={
                <table className="w-full text-xs border-collapse">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-1.5 px-3 text-start">{dict.colDocNumber}</th>
                      <th className="py-1.5 px-3 text-start">{dict.colPair}</th>
                      <th className="py-1.5 px-3 text-start">{dict.colEffectiveDate}</th>
                      <th className="py-1.5 px-3 text-end">{dict.colRate}</th>
                      <th className="py-1.5 px-3 text-start">{dict.colSource}</th>
                      <th className="py-1.5 px-3 text-end">{dict.colRevision}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {pagedRates.map((r) => (
                      <tr key={r.id}>
                        <td dir="ltr" className="py-1.5 px-3 font-mono-tabular text-start">
                          {r.document_number}
                        </td>
                        <td dir="ltr" className="py-1.5 px-3 font-mono-tabular text-start">
                          {r.from_currency}/{r.to_currency}
                        </td>
                        <td dir="ltr" className="py-1.5 px-3 font-mono-tabular text-start">
                          {r.effective_date}
                        </td>
                        <td dir="ltr" className="py-1.5 px-3 text-end font-mono-tabular font-semibold">
                          {r.rate}
                        </td>
                        <td className="py-1.5 px-3">{r.source}</td>
                        <td dir="ltr" className="py-1.5 px-3 text-end font-mono-tabular">
                          {r.revision}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              }
              renderMobileCard={(r) => (
                <MobileRecordCard
                  testId={`mobile-card-fx-rate-${r.document_number}`}
                  title={
                    <span dir="ltr" className="font-mono-tabular inline-block">
                      {r.from_currency}/{r.to_currency}
                    </span>
                  }
                  subtitle={
                    <span dir="ltr" className="font-mono-tabular inline-block">
                      {r.document_number}
                    </span>
                  }
                >
                  <MobileRecordField label={dict.colRate} value={r.rate} ltr mono />
                  <MobileRecordField label={dict.colEffectiveDate} value={r.effective_date} ltr mono />
                  <MobileRecordField label={dict.colSource} value={r.source} />
                  <MobileRecordField label={dict.colRevision} value={String(r.revision)} ltr mono />
                </MobileRecordCard>
              )}
            />
            <LocalPaginationBar
              locale={locale}
              page={ratePage}
              pageSize={PAGE_SIZE}
              totalItems={filteredRates.length}
              onPageChange={setRatePage}
            />
          </div>
        )}
      </section>
    </div>
  );
};
