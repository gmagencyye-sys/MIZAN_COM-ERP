import React, { useMemo, useState } from "react";
import { AlertTriangle, CalendarCheck2, CheckCircle2, Lock, Plus, Unlock } from "lucide-react";
import {
  formatDomainCodeLabel,
  getDictionary,
  type LocaleCode,
} from "../../domain/i18n";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import type {
  Batch3FiscalPeriodDetail,
  Batch3PeriodClosePreview,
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
  hasPerm,
  useBusyAction,
  type Batch3Feedback,
} from "./Batch3Shared";

interface PeriodCloseViewProps {
  readonly locale: LocaleCode;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly apiClient: MizanWebApiClient;
  readonly periods: readonly Batch3FiscalPeriodDetail[];
  readonly isLoading?: boolean;
  readonly loadError?: string | null;
  readonly onRefreshAll: () => Promise<void>;
}

const PAGE_SIZE = 20;

export const PeriodCloseView: React.FC<PeriodCloseViewProps> = ({
  locale,
  isOnline,
  tenantContext,
  apiClient,
  periods,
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
  const [preview, setPreview] = useState<Batch3PeriodClosePreview | null>(null);
  const [overrideReason, setOverrideReason] = useState("");
  const [reopenReason, setReopenReason] = useState("");
  const [annualDesc, setAnnualDesc] = useState("");
  const [newCode, setNewCode] = useState("");
  const [newName, setNewName] = useState("");
  const [newStart, setNewStart] = useState("");
  const [newEnd, setNewEnd] = useState("");

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [sortOrder, setSortOrder] = useState("start_desc");
  const [page, setPage] = useState(1);
  const [hiddenCols, setHiddenCols] = useState<Set<string>>(() => new Set());
  const toggleCol = (key: string) => {
    setHiddenCols((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const statusOptions = useMemo(
    () => Array.from(new Set(periods.map((p) => p.status).filter(Boolean))).sort(),
    [periods]
  );

  const filteredPeriods = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = periods.filter((p) => {
      if (statusFilter && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.code.toLowerCase().includes(q) ||
        p.start_date.toLowerCase().includes(q) ||
        p.end_date.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) =>
      sortOrder === "start_asc"
        ? a.start_date.localeCompare(b.start_date)
        : b.start_date.localeCompare(a.start_date)
    );
  }, [periods, search, statusFilter, sortOrder]);

  const pagedPeriods = useMemo(
    () => filteredPeriods.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filteredPeriods, page]
  );

  const disabledReasonCommon = !isOnline
    ? dict.reasonOffline
    : !hasContext
      ? dict.reasonNoEntity
      : busy
        ? dict.reasonBusy
        : null;

  const loadPreview = async (periodId: string) => {
    if (!aeId) return;
    const res = await apiClient.previewFiscalPeriodClose(aeId, periodId);
    if (res.ok && res.data) {
      setPreview(res.data);
    } else {
      setFeedback({ kind: "error", text: formatApiError(res, locale) });
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-slate-200 dark:border-slate-800">
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
          <CalendarCheck2 className="w-5 h-5 text-[#155E59]" />
          <span>
            {isAr
              ? "إغلاق الفترات المالية والإقفال السنوي"
              : "Fiscal Period Close, Annual Close & Lock"}
          </span>
        </h1>
        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
          {isAr
            ? "قائمة التحقق الإلزامية قبل الإغلاق، الإقفال السنوي للأرباح المبقاة، طلب وإعادة الفتح الموثّق، والقفل النهائي للمالك."
            : "Pre-close audit checklist, retained-earnings annual close, dual-approval audited reopen, and owner-only irreversible period lock."}
        </p>
      </div>

      <Batch3FeedbackBanner feedback={feedback} />

      {hasPerm(tenantContext, "fiscal_period.create") && (
        <form
          data-testid="create-fiscal-period-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!aeId || !newCode.trim() || !newName.trim() || !newStart || !newEnd) return;
            const ok = await runAction(
              () =>
                apiClient.createFiscalPeriod(aeId, {
                  code: newCode.trim(),
                  name: newName.trim(),
                  start_date: newStart,
                  end_date: newEnd,
                }),
              isAr
                ? `تم إنشاء الفترة المالية ${newCode.trim()}`
                : `Created fiscal period ${newCode.trim()}`
            );
            if (ok) {
              setNewCode("");
              setNewName("");
              setNewStart("");
              setNewEnd("");
            }
          }}
        >
          <FormSectionCard
            title={isAr ? "إضافة فترة مالية جديدة" : "New Fiscal Period"}
            subtitle={
              isAr
                ? "عرّف رمز الفترة ونطاق التواريخ لفتحها للترحيل."
                : "Define the period code and date boundaries to open it for posting."
            }
          >
            <div className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
              <div>
                <label htmlFor="fp-code-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? "رمز الفترة" : "Period Code"}
                </label>
                <input
                  id="fp-code-input"
                  data-testid="fp-code-input"
                  required
                  dir="ltr"
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value)}
                  placeholder={isAr ? "مثال: 2027-01" : "e.g. 2027-01"}
                  className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-tabular"
                />
              </div>
              <div>
                <label htmlFor="fp-name-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? "اسم الفترة" : "Period Name"}
                </label>
                <input
                  id="fp-name-input"
                  data-testid="fp-name-input"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={isAr ? "الربع الأول" : "Period Name"}
                  className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label htmlFor="fp-start-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? "تاريخ البداية" : "Start Date"}
                </label>
                <input
                  id="fp-start-input"
                  type="date"
                  dir="ltr"
                  data-testid="fp-start-input"
                  required
                  value={newStart}
                  onChange={(e) => setNewStart(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-tabular"
                />
              </div>
              <div>
                <label htmlFor="fp-end-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? "تاريخ النهاية" : "End Date"}
                </label>
                <input
                  id="fp-end-input"
                  type="date"
                  dir="ltr"
                  data-testid="fp-end-input"
                  required
                  value={newEnd}
                  onChange={(e) => setNewEnd(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-tabular"
                />
              </div>
              <ActionHintButton
                type="submit"
                testId="fp-create-btn"
                disabled={!isOnline || busy || !hasContext}
                disabledReason={disabledReasonCommon}
                wrapperClassName="flex flex-col gap-0.5 w-full md:w-auto"
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-[#155E59] hover:bg-[#0F4C48] text-white text-xs font-semibold disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isAr ? "إنشاء فترة" : "Create Period"}</span>
              </ActionHintButton>
            </div>
          </FormSectionCard>
        </form>
      )}

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">
            {isAr ? "الفترات المالية" : "Fiscal Periods"}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="period-reopen-reason-input" className="sr-only">
              {isAr ? "سبب إعادة الفتح" : "Reopen reason"}
            </label>
            <input
              id="period-reopen-reason-input"
              data-testid="period-reopen-reason-input"
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
              placeholder={isAr ? "سبب إعادة الفتح (5+ أحرف)" : "Reopen reason (min 5 chars)..."}
              className="min-h-[44px] lg:min-h-[36px] px-3 py-1.5 text-base sm:text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <label htmlFor="period-annual-desc-input" className="sr-only">
              {isAr ? "وصف الإقفال السنوي" : "Annual close description"}
            </label>
            <input
              id="period-annual-desc-input"
              value={annualDesc}
              onChange={(e) => setAnnualDesc(e.target.value)}
              placeholder={isAr ? "وصف الإقفال السنوي..." : "Annual close description"}
              className="min-h-[44px] lg:min-h-[36px] px-3 py-1.5 text-base sm:text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
        </div>

        <InlineImpactNote
          tone="warning"
          text={
            isAr
              ? "إغلاق الفترة يمنع ترحيل قيود جديدة عليها. القفل النهائي للمالك غير قابل للعكس لحماية سلامة التدقيق."
              : "Closing a period blocks new postings. Owner-only period locking is permanent and irreversible."
          }
        />

        <DataTableToolbar
          locale={locale}
          searchValue={search}
          onSearchChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          statusOptions={statusOptions}
          statusValue={statusFilter}
          onStatusChange={(val) => {
            setStatusFilter(val);
            setPage(1);
          }}
          sortOptions={[
            { value: "start_desc", label: isAr ? "الأحدث أولاً" : "Newest first" },
            { value: "start_asc", label: isAr ? "الأقدم أولاً" : "Oldest first" },
          ]}
          sortValue={sortOrder}
          onSortChange={setSortOrder}
          columns={[
            { key: "range", label: dict.colRange },
            { key: "closeVersion", label: dict.colCloseVersion },
          ]}
          hiddenColumnKeys={hiddenCols}
          onToggleColumn={toggleCol}
          columnsBtnTestId="period-columns-btn"
          hasActiveFilters={Boolean(search.trim() || statusFilter)}
          onClearFilters={() => {
            setSearch("");
            setStatusFilter("");
            setPage(1);
          }}
        />

        {periods.length > 0 && (
          <TableSummaryBar
            locale={locale}
            loadedCount={periods.length}
            filteredCount={filteredPeriods.length}
            pageStart={(page - 1) * PAGE_SIZE + 1}
            pageEnd={Math.min(page * PAGE_SIZE, filteredPeriods.length)}
          />
        )}

        {isLoading ? (
          <EmptyOrErrorState state="loading" locale={locale} testId="periods-loading" />
        ) : loadError ? (
          <EmptyOrErrorState
            state="error"
            locale={locale}
            errorMessage={loadError}
            onRetry={() => void onRefreshAll()}
            testId="periods-error"
          />
        ) : !hasContext ? (
          <EmptyOrErrorState state="no_context" locale={locale} testId="periods-no-context" />
        ) : filteredPeriods.length === 0 ? (
          <EmptyOrErrorState
            state="empty"
            locale={locale}
            isFiltered={Boolean(search.trim() || statusFilter)}
            onClearFilters={() => {
              setSearch("");
              setStatusFilter("");
              setPage(1);
            }}
            title={
              search.trim() || statusFilter
                ? dict.stateFilteredEmptyTitle
                : isAr
                  ? "لا توجد فترات مالية بعد"
                  : "No fiscal periods yet"
            }
            description={
              search.trim() || statusFilter
                ? dict.stateFilteredEmptyBody
                : isAr
                  ? "أنشئ أول فترة مالية أعلاه لبدء الترحيل والإغلاق الدوري."
                  : "Create your first fiscal period above to start posting and closing."
            }
            testId="periods-empty"
          />
        ) : (
          <div>
            <ResponsiveDataList
              items={pagedPeriods}
              getKey={(p) => p.id}
              tableContent={
                <table className="w-full text-xs border-collapse">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2 px-3 text-start">{dict.colCode}</th>
                      {!hiddenCols.has("range") && <th className="py-2 px-3 text-start">{dict.colRange}</th>}
                      <th className="py-2 px-3 text-start">{dict.colStatus}</th>
                      {!hiddenCols.has("closeVersion") && <th className="py-2 px-3 text-end">{dict.colCloseVersion}</th>}
                      <th className="py-2 px-3 text-end">{dict.colActions}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {pagedPeriods.map((p) => {
                      const pendingReq = p.pending_reopen_requests?.[0];
                      return (
                        <tr key={p.id}>
                          <td dir="ltr" className="py-2 px-3 font-mono-tabular font-semibold text-start">
                            {p.code}
                          </td>
                          {!hiddenCols.has("range") && (
                            <td dir="ltr" className="py-2 px-3 font-mono-tabular text-start">
                              {p.start_date} .. {p.end_date}
                            </td>
                          )}
                          <td className="py-2 px-3">
                            <div className="inline-flex items-center gap-1.5">
                              <DocumentStatusBadge status={p.status} locale={locale} />
                              <span
                                dir="ltr"
                                data-testid={`period-status-${p.code}`}
                                className="inline-flex items-center px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-mono-tabular font-semibold text-slate-600 dark:text-slate-300"
                              >
                                {p.status}
                              </span>
                            </div>
                          </td>
                          {!hiddenCols.has("closeVersion") && (
                            <td dir="ltr" className="py-2 px-3 text-end font-mono-tabular">
                              {p.close_version}
                            </td>
                          )}
                          <td className="py-2 px-3 text-end">
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                data-testid={`preview-close-${p.code}`}
                                onClick={() => void loadPreview(p.id)}
                                className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px] font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                              >
                                {dict.actionChecklist}
                              </button>

                              {p.status === "open" && hasPerm(tenantContext, "fiscal_period.close") && (
                                <>
                                  <ActionHintButton
                                    type="button"
                                    testId={`close-period-${p.code}`}
                                    disabled={!isOnline || busy}
                                    disabledReason={disabledReasonCommon}
                                    wrapperClassName="inline-flex flex-col items-end gap-0.5"
                                    onClick={async () => {
                                      const payload = overrideReason.trim()
                                        ? {
                                            exception_override: {
                                              reason: overrideReason.trim(),
                                              expires_at_utc: new Date(
                                                Date.now() + 24 * 60 * 60 * 1000
                                              ).toISOString(),
                                            },
                                          }
                                        : {};
                                      await runAction(
                                        () => apiClient.closeFiscalPeriod(aeId, p.id, payload),
                                        isAr ? `تم إغلاق الفترة ${p.code}` : `${p.code} closed`
                                      );
                                      await loadPreview(p.id);
                                    }}
                                    className="px-2 py-1 rounded bg-[#155E59] text-white disabled:opacity-40 text-[11px] font-semibold"
                                  >
                                    {dict.actionClosePeriod}
                                  </ActionHintButton>
                                  <ActionHintButton
                                    type="button"
                                    testId={`annual-close-${p.code}`}
                                    disabled={!isOnline || busy}
                                    disabledReason={disabledReasonCommon}
                                    wrapperClassName="inline-flex flex-col items-end gap-0.5"
                                    onClick={async () => {
                                      await runAction(
                                        () =>
                                          apiClient.annualCloseFiscalPeriod(aeId, p.id, {
                                            closing_date: p.end_date,
                                            description:
                                              annualDesc.trim() ||
                                              "Year-End Retained Earnings Closing",
                                          }),
                                        isAr
                                          ? `تم ترحيل الإقفال السنوي للفترة ${p.code}`
                                          : `${p.code} annual close posted`
                                      );
                                    }}
                                    className="px-2 py-1 rounded bg-indigo-700 text-white disabled:opacity-40 text-[11px] font-semibold"
                                  >
                                    {dict.actionAnnualClose}
                                  </ActionHintButton>
                                </>
                              )}

                              {p.status === "closed" && (
                                <>
                                  {hasPerm(tenantContext, "fiscal_period.close") && !pendingReq && (
                                    <ActionHintButton
                                      type="button"
                                      testId={`request-reopen-${p.code}`}
                                      disabled={!isOnline || busy}
                                      disabledReason={disabledReasonCommon}
                                      wrapperClassName="inline-flex flex-col items-end gap-0.5"
                                      onClick={() =>
                                        void runAction(
                                          () =>
                                            apiClient.requestReopenFiscalPeriod(
                                              aeId,
                                              p.id,
                                              reopenReason.trim() || "Post-close audit adjustment"
                                            ),
                                          isAr
                                            ? `تم إرسال طلب إعادة فتح ${p.code}`
                                            : `Reopen requested for ${p.code}`
                                        )
                                      }
                                      className="inline-flex items-center gap-0.5 px-2 py-1 rounded border border-amber-400 text-amber-800 dark:text-amber-300 disabled:opacity-40 text-[11px] font-semibold"
                                    >
                                      <Unlock className="w-3 h-3" />
                                      <span>{dict.actionRequestReopen}</span>
                                    </ActionHintButton>
                                  )}

                                  {hasPerm(tenantContext, "fiscal_period.reopen") && (
                                    <ActionHintButton
                                      type="button"
                                      testId={`approve-reopen-${p.code}`}
                                      disabled={!isOnline || busy}
                                      disabledReason={disabledReasonCommon}
                                      wrapperClassName="inline-flex flex-col items-end gap-0.5"
                                      onClick={() =>
                                        void runAction(
                                          () =>
                                            apiClient.reopenFiscalPeriod(aeId, p.id, {
                                              ...(pendingReq ? { reopen_request_id: pendingReq.id } : {}),
                                              reason:
                                                reopenReason.trim() || "Approved reopen for adjustment",
                                            }),
                                          isAr ? `تمت إعادة فتح ${p.code}` : `${p.code} reopened`
                                        )
                                      }
                                      className="px-2 py-1 rounded bg-amber-600 text-white disabled:opacity-40 text-[11px] font-semibold"
                                    >
                                      {pendingReq
                                        ? isAr
                                          ? "اعتماد إعادة الفتح"
                                          : "Approve Reopen"
                                        : dict.actionReopen}
                                    </ActionHintButton>
                                  )}

                                  {hasPerm(tenantContext, "fiscal_period.lock") && (
                                    <ActionHintButton
                                      type="button"
                                      testId={`lock-period-${p.code}`}
                                      disabled={!isOnline || busy}
                                      disabledReason={disabledReasonCommon}
                                      wrapperClassName="inline-flex flex-col items-end gap-0.5"
                                      onClick={() =>
                                        void runAction(
                                          () => apiClient.lockFiscalPeriod(aeId, p.id),
                                          isAr
                                            ? `تم قفل الفترة ${p.code} نهائياً`
                                            : `${p.code} locked irreversibly`
                                        )
                                      }
                                      className="inline-flex items-center gap-0.5 px-2 py-1 rounded bg-rose-700 text-white disabled:opacity-40 text-[11px] font-semibold"
                                    >
                                      <Lock className="w-3 h-3" />
                                      <span>{dict.actionLock}</span>
                                    </ActionHintButton>
                                  )}
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              }
              renderMobileCard={(p) => (
                <MobileRecordCard
                  testId={`mobile-card-period-${p.code}`}
                  title={
                    <span dir="ltr" className="font-mono-tabular inline-block">
                      {p.code}
                    </span>
                  }
                  badge={<DocumentStatusBadge status={p.status} locale={locale} />}
                  footer={
                    <>
                      <button
                        type="button"
                        onClick={() => void loadPreview(p.id)}
                        className="min-h-[44px] px-3 rounded border border-slate-300 dark:border-slate-700 text-xs font-medium"
                      >
                        {dict.actionChecklist}
                      </button>
                      {p.status === "open" && hasPerm(tenantContext, "fiscal_period.close") && (
                        <button
                          type="button"
                          disabled={!isOnline || busy}
                          onClick={async () => {
                            const payload = overrideReason.trim()
                              ? {
                                  exception_override: {
                                    reason: overrideReason.trim(),
                                    expires_at_utc: new Date(
                                      Date.now() + 24 * 60 * 60 * 1000
                                    ).toISOString(),
                                  },
                                }
                              : {};
                            await runAction(
                              () => apiClient.closeFiscalPeriod(aeId, p.id, payload),
                              isAr ? `تم إغلاق الفترة ${p.code}` : `${p.code} closed`
                            );
                            await loadPreview(p.id);
                          }}
                          className="min-h-[44px] px-3 rounded bg-[#155E59] text-white text-xs font-semibold disabled:opacity-40"
                        >
                          {dict.actionClosePeriod}
                        </button>
                      )}
                      {p.status === "closed" && hasPerm(tenantContext, "fiscal_period.lock") && (
                        <button
                          type="button"
                          disabled={!isOnline || busy}
                          onClick={() =>
                            void runAction(
                              () => apiClient.lockFiscalPeriod(aeId, p.id),
                              isAr
                                ? `تم قفل الفترة ${p.code} نهائياً`
                                : `${p.code} locked irreversibly`
                            )
                          }
                          className="min-h-[44px] inline-flex items-center gap-1 px-3 rounded bg-rose-700 text-white text-xs font-semibold disabled:opacity-40"
                        >
                          <Lock className="w-3.5 h-3.5" />
                          <span>{dict.actionLock}</span>
                        </button>
                      )}
                    </>
                  }
                >
                  <MobileRecordField
                    label={dict.colRange}
                    value={`${p.start_date} .. ${p.end_date}`}
                    ltr
                    mono
                  />
                  <MobileRecordField
                    label={dict.colCloseVersion}
                    value={String(p.close_version)}
                    ltr
                    mono
                  />
                </MobileRecordCard>
              )}
            />
            <LocalPaginationBar
              locale={locale}
              page={page}
              pageSize={PAGE_SIZE}
              totalItems={filteredPeriods.length}
              onPageChange={setPage}
            />
          </div>
        )}
      </section>

      {preview && (
        <section
          data-testid="period-close-checklist-card"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold flex items-center gap-2">
              {preview.ready_to_close ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-600" />
              )}
              <span data-testid="checklist-ready-status">
                {isAr ? "قائمة التحقق للإغلاق:" : "Close Checklist:"}{" "}
                <span dir="ltr" className="font-mono-tabular">
                  {preview.period.code}
                </span>{" "}
                —{" "}
                {preview.ready_to_close
                  ? isAr
                    ? "جاهزة للإغلاق"
                    : "Ready to Close"
                  : isAr
                    ? "موقوفة لوجود فروق مطابقة"
                    : "Blocked by Variances"}
              </span>
              {/* Hidden canonical checklist token retained for automated E2E assertions */}
              <span className="hidden" aria-hidden="true">
                {preview.ready_to_close ? "READY TO CLOSE" : "BLOCKED BY VARIANCES"}
              </span>
            </h3>
            <span dir="ltr" className="text-xs font-mono-tabular text-slate-500">
              {isAr ? "صافي ميزان المراجعة:" : "TB Net:"}{" "}
              {preview.checklist.trial_balance_net_minor} |{" "}
              {isAr ? "أصول بانتظار الإهلاك:" : "Pending Depr:"}{" "}
              {preview.checklist.pending_depreciation_assets_count} |{" "}
              {isAr ? "إعادة تقييم معلّقة:" : "FX Pending:"}{" "}
              {preview.checklist.fx_revaluation_complete
                ? isAr
                  ? "لا"
                  : "No"
                : isAr
                  ? "نعم"
                  : "Yes"}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
            {preview.checklist.subledger_reconciliations.map((row) => (
              <div
                key={row.subledger_code}
                className={`p-3 rounded border ${
                  row.reconciled
                    ? "border-emerald-200 bg-emerald-50/50 dark:border-emerald-800 dark:bg-emerald-950/30"
                    : "border-rose-200 bg-rose-50/50 dark:border-rose-800 dark:bg-rose-950/30"
                }`}
              >
                <div className="font-semibold">
                  {formatDomainCodeLabel(row.subledger_code, locale)}
                </div>
                <div dir="ltr" className="font-mono-tabular mt-1 text-start">
                  {isAr ? "الفرق:" : "Var:"} {row.variance_minor}
                </div>
              </div>
            ))}
          </div>

          {!preview.ready_to_close && (
            <div className="space-y-2 text-xs">
              <div className="font-semibold text-amber-700 dark:text-amber-300">
                {isAr
                  ? `فروق مانعة للإغلاق (${preview.variances.length}):`
                  : `Blocking Variances (${preview.variances.length}):`}
              </div>
              <details className="rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                <summary className="px-3 py-2 cursor-pointer font-medium text-slate-700 dark:text-slate-300">
                  {isAr ? "عرض تفاصيل الفروق التقنية" : "View technical variance details"}
                </summary>
                <pre dir="ltr" className="p-3 overflow-x-auto text-[11px] font-mono-tabular">
                  {JSON.stringify(preview.variances, null, 2)}
                </pre>
              </details>
              {(tenantContext.actorRoleCode === "owner" ||
                tenantContext.actorRoleCode === "admin") && (
                <input
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  placeholder={
                    isAr
                      ? "سبب تجاوز استثنائي اختياري للمالك أو المدير (5+ أحرف)..."
                      : "Optional Owner/Admin exception override reason (min 5 chars)..."
                  }
                  className="w-full px-3 py-1.5 text-xs rounded border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-950"
                />
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
