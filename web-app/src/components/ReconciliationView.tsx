import React, { useState } from "react";
import { AlertTriangle, CheckCircle2, Download, Printer, RefreshCw } from "lucide-react";
import {
  formatDomainCodeLabel,
  type Dictionary,
  type LocaleCode,
} from "../domain/i18n";
import { formatMinorBigInt } from "../domain/monetary";
import { buildSafeCsv, triggerCsvDownload } from "../domain/csvSanitizer";
import type { SubledgerReconciliationReport } from "../api/mizanApiClient";
import type { ActiveTenantContext } from "../domain/onlineOnlyGuard";
import { DocumentStatusBadge } from "./ui/DocumentStatusBadge";
import { EmptyOrErrorState } from "./ui/EmptyOrErrorState";
import { ActionHintButton } from "./ui/ActionHintButton";
import {
  MobileRecordCard,
  MobileRecordField,
  ResponsiveDataList,
} from "./ui/ResponsiveDataList";

interface ReconciliationViewProps {
  readonly locale: LocaleCode;
  readonly dict: Dictionary;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly report: SubledgerReconciliationReport | null;
  readonly isLoading?: boolean;
  readonly loadError?: string | null;
  readonly onRunReconciliation: (strict: boolean) => Promise<void>;
}

export const ReconciliationView: React.FC<ReconciliationViewProps> = ({
  locale,
  dict,
  isOnline,
  tenantContext,
  report,
  isLoading = false,
  loadError = null,
  onRunReconciliation,
}) => {
  const isAr = locale === "ar";
  const hasContext = Boolean(tenantContext.accountingEntityId.trim());
  const [strictMode, setStrictMode] = useState(false);
  const [running, setRunning] = useState(false);

  const handleRun = async () => {
    setRunning(true);
    try {
      await onRunReconciliation(strictMode);
    } finally {
      setRunning(false);
    }
  };

  const handleExportCsv = () => {
    if (!report) return;
    const headers = [
      "Subledger",
      "Control Account Mapped",
      "Subledger Minor",
      "GL Minor",
      "Variance Minor",
      "Reconciled",
      "Fail-Closed Reason",
    ];
    const rows = report.rows.map((r) => [
      r.subledger_code,
      String(r.control_account_mapped),
      r.subledger_minor,
      r.gl_minor,
      r.variance_minor,
      String(r.reconciled),
      r.fail_closed_reason ?? "",
    ]);
    triggerCsvDownload("mizan-subledger-reconciliation.csv", buildSafeCsv(headers, rows));
  };

  const exportDisabledReason = !report ? dict.reasonNoDataToExport : null;
  const runDisabledReason = !isOnline
    ? dict.reasonOffline
    : running
      ? dict.reasonBusy
      : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            {dict.reconciliationHeading}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {dict.reconciliationSubtitle}
          </p>
        </div>

        <div className="no-print flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-start gap-2 shrink-0 w-full sm:w-auto">
          <ActionHintButton
            type="button"
            testId="recon-export-csv-btn"
            onClick={handleExportCsv}
            disabled={!report}
            disabledReason={exportDisabledReason}
            wrapperClassName="inline-flex flex-col items-stretch sm:items-end gap-0.5"
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{dict.exportCsvBtn}</span>
          </ActionHintButton>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{dict.printBtn}</span>
          </button>
          <ActionHintButton
            type="button"
            testId="recon-refresh-btn"
            onClick={handleRun}
            disabled={!isOnline || running}
            disabledReason={runDisabledReason}
            wrapperClassName="inline-flex flex-col items-stretch sm:items-end gap-0.5"
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-4 py-2 rounded-md bg-[#155E59] hover:bg-[#0F4C48] disabled:opacity-40 text-white text-xs font-medium whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${running ? "animate-spin" : ""}`} />
            <span>{dict.refreshReconciliationBtn}</span>
          </ActionHintButton>
        </div>
      </div>

      <div className="no-print bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
        <label className="inline-flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={strictMode}
            onChange={(e) => setStrictMode(e.target.checked)}
            className="rounded border-slate-300 text-[#155E59] focus:ring-[#155E59]"
          />
          <span>{dict.strictModeLabel}</span>
        </label>

        {report && (
          <div data-testid="recon-overall-status" className="flex items-center gap-2 text-xs font-semibold">
            {report.overall_status === "RECONCILED" ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span className="text-emerald-700 dark:text-emerald-400">
                  {formatDomainCodeLabel("reconciled", locale)}
                </span>
                {/* Hidden canonical token retained for automated E2E assertions */}
                <span className="hidden" aria-hidden="true">
                  RECONCILED
                </span>
              </>
            ) : (
              <>
                <AlertTriangle className="w-4 h-4 text-rose-600" />
                <span className="text-rose-700 dark:text-rose-400">
                  {formatDomainCodeLabel("unreconciled_fail_closed", locale)}
                </span>
                {/* Hidden canonical token retained for automated E2E assertions */}
                <span className="hidden" aria-hidden="true">
                  UNRECONCILED_FAIL_CLOSED
                </span>
              </>
            )}
          </div>
        )}
      </div>

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        {isLoading || running ? (
          <div className="p-4">
            <EmptyOrErrorState state="loading" locale={locale} testId="recon-loading" />
          </div>
        ) : loadError ? (
          <div className="p-4">
            <EmptyOrErrorState
              state="error"
              locale={locale}
              errorMessage={loadError}
              onRetry={() => void handleRun()}
              testId="recon-error"
            />
          </div>
        ) : !hasContext ? (
          <div className="p-4">
            <EmptyOrErrorState state="no_context" locale={locale} testId="recon-no-context" />
          </div>
        ) : !report ? (
          <div className="p-4">
            <EmptyOrErrorState
              state="empty"
              locale={locale}
              title={dict.noDataEmptyTitle}
              description={
                isAr
                  ? "اضغط «تشغيل المطابقة» لمقارنة أرصدة الدفاتر المساعدة بحسابات الرقابة في الأستاذ العام."
                  : "Click Run Reconciliation to compare subledger balances against GL control accounts."
              }
              testId="recon-empty"
            />
          </div>
        ) : (
          <ResponsiveDataList
            items={report.rows}
            getKey={(row) => row.subledger_code}
            tableContent={
              <table className="w-full text-xs border-collapse">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                  <tr>
                    <th className="py-2.5 px-4 text-start">
                      {isAr ? "الأستاذ المساعد" : "Subledger"}
                    </th>
                    <th className="py-2.5 px-4 text-start">
                      {isAr ? "ربط حساب الرقابة" : "Control Account"}
                    </th>
                    <th className="py-2.5 px-4 text-end">
                      {isAr ? "رصيد الأستاذ المساعد" : "Subledger Balance"}
                    </th>
                    <th className="py-2.5 px-4 text-end">
                      {isAr ? "رصيد الأستاذ العام" : "GL Control Balance"}
                    </th>
                    <th className="py-2.5 px-4 text-end">
                      {isAr ? "الفرق" : "Variance"}
                    </th>
                    <th className="py-2.5 px-4 text-start">
                      {isAr ? "الحالة" : "Status"}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {report.rows.map((row) => (
                    <tr key={row.subledger_code} data-testid={`recon-row-${row.subledger_code}`}>
                      <td className="py-2.5 px-4 font-semibold">
                        {formatDomainCodeLabel(row.subledger_code, locale)}
                      </td>
                      <td className="py-2.5 px-4">
                        {row.control_account_mapped
                          ? isAr
                            ? "مربوط"
                            : "Mapped"
                          : isAr
                            ? "غير مربوط"
                            : "Unmapped"}
                      </td>
                      <td dir="ltr" className="py-2.5 px-4 text-end font-mono-tabular">
                        {tenantContext.currencyScale !== null
                          ? formatMinorBigInt(row.subledger_minor, tenantContext.currencyScale)
                          : row.subledger_minor}
                      </td>
                      <td dir="ltr" className="py-2.5 px-4 text-end font-mono-tabular">
                        {tenantContext.currencyScale !== null
                          ? formatMinorBigInt(row.gl_minor, tenantContext.currencyScale)
                          : row.gl_minor}
                      </td>
                      <td
                        dir="ltr"
                        className={`py-2.5 px-4 text-end font-mono-tabular font-semibold ${
                          row.variance_minor === "0"
                            ? "text-emerald-700 dark:text-emerald-400"
                            : "text-rose-700 dark:text-rose-400"
                        }`}
                      >
                        {tenantContext.currencyScale !== null && tenantContext.currencyCode
                          ? formatMinorBigInt(
                              row.variance_minor,
                              tenantContext.currencyScale,
                              tenantContext.currencyCode
                            )
                          : `${row.variance_minor} minor`}
                      </td>
                      <td className="py-2.5 px-4">
                        <DocumentStatusBadge
                          status={row.reconciled ? "reconciled" : "unreconciled_fail_closed"}
                          locale={locale}
                        />
                        {!row.reconciled && row.fail_closed_reason && (
                          <div className="mt-1 text-[11px] text-rose-700 dark:text-rose-300">
                            <span>{formatDomainCodeLabel(row.fail_closed_reason, locale)}</span>
                            {/* Hidden canonical token retained for automated invariant/E2E assertions */}
                            <span className="hidden" aria-hidden="true">
                              {row.fail_closed_reason}
                            </span>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            }
            mobileCardsClassName="md:hidden p-3 space-y-3"
            renderMobileCard={(row) => (
              <MobileRecordCard
                testId={`mobile-card-recon-${row.subledger_code}`}
                title={formatDomainCodeLabel(row.subledger_code, locale)}
                badge={
                  <DocumentStatusBadge
                    status={row.reconciled ? "reconciled" : "unreconciled_fail_closed"}
                    locale={locale}
                  />
                }
              >
                <MobileRecordField
                  label={isAr ? "ربط حساب الرقابة" : "Control Account"}
                  value={
                    row.control_account_mapped
                      ? isAr
                        ? "مربوط"
                        : "Mapped"
                      : isAr
                        ? "غير مربوط"
                        : "Unmapped"
                  }
                />
                <MobileRecordField
                  label={isAr ? "رصيد الأستاذ المساعد" : "Subledger Balance"}
                  ltr
                  mono
                  value={
                    tenantContext.currencyScale !== null
                      ? formatMinorBigInt(row.subledger_minor, tenantContext.currencyScale)
                      : row.subledger_minor
                  }
                />
                <MobileRecordField
                  label={isAr ? "رصيد الأستاذ العام" : "GL Control Balance"}
                  ltr
                  mono
                  value={
                    tenantContext.currencyScale !== null
                      ? formatMinorBigInt(row.gl_minor, tenantContext.currencyScale)
                      : row.gl_minor
                  }
                />
                <MobileRecordField
                  label={isAr ? "الفرق" : "Variance"}
                  ltr
                  mono
                  value={
                    <span
                      className={
                        row.variance_minor === "0"
                          ? "text-emerald-700 dark:text-emerald-400 font-semibold"
                          : "text-rose-700 dark:text-rose-400 font-semibold"
                      }
                    >
                      {tenantContext.currencyScale !== null && tenantContext.currencyCode
                        ? formatMinorBigInt(
                            row.variance_minor,
                            tenantContext.currencyScale,
                            tenantContext.currencyCode
                          )
                        : `${row.variance_minor} minor`}
                    </span>
                  }
                />
                {!row.reconciled && row.fail_closed_reason && (
                  <div className="col-span-2 text-xs text-rose-700 dark:text-rose-300 pt-1">
                    {formatDomainCodeLabel(row.fail_closed_reason, locale)}
                  </div>
                )}
              </MobileRecordCard>
            )}
          />
        )}
      </section>
    </div>
  );
};
