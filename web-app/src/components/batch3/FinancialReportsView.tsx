import React, { useMemo, useState } from "react";
import { AlertTriangle, BarChart3, CheckCircle2, Download, Printer, RefreshCw } from "lucide-react";
import type { LocaleCode } from "../../domain/i18n";
import { triggerCsvDownload } from "../../domain/csvSanitizer";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import type {
  Batch3BalanceSheetReport,
  Batch3CashFlowReport,
  Batch3ExtendedTrialBalanceReport,
  Batch3GeneralLedgerReport,
  Batch3IncomeStatementReport,
  EntityContextData,
  MizanWebApiClient,
  O2cCustomer,
  P2pSupplier,
  P2pSupplierStatement,
  Wave3CustomerStatement,
  Wave3UnifiedAgingReport,
} from "../../api/mizanApiClient";
import {
  Batch3FeedbackBanner,
  formatApiError,
  formatMoneySafe,
  hasPerm,
  resolveDefaultPeriodDate,
  type Batch3Feedback,
} from "./Batch3Shared";

type ReportTab =
  | "trial_balance"
  | "income_statement"
  | "balance_sheet"
  | "general_ledger"
  | "cash_flow"
  | "ar_aging"
  | "ap_aging"
  | "customer_statement"
  | "supplier_statement";

interface FinancialReportsViewProps {
  readonly locale: LocaleCode;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly entityContext: EntityContextData | null;
  readonly apiClient: MizanWebApiClient;
  readonly customers?: readonly O2cCustomer[];
  readonly suppliers?: readonly P2pSupplier[];
}

export const FinancialReportsView: React.FC<FinancialReportsViewProps> = ({
  locale,
  isOnline,
  tenantContext,
  entityContext,
  apiClient,
  customers = [],
  suppliers = [],
}) => {
  const [reportTab, setReportTab] = useState<ReportTab>("trial_balance");
  const [feedback, setFeedback] = useState<Batch3Feedback | null>(null);
  const [loading, setLoading] = useState(false);

  const aeId = tenantContext.accountingEntityId.trim();
  const baseCurrency = entityContext?.base_currency?.code ?? tenantContext.currencyCode ?? "";
  const baseScale = entityContext?.base_currency?.minor_unit_scale ?? tenantContext.currencyScale ?? null;
  const periods = entityContext?.fiscal_periods ?? [];
  const defaultPeriod = periods.find((p) => p.id === tenantContext.fiscalPeriodId) ?? periods[0];

  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [asOfDate, setAsOfDate] = useState("");
  const [accountId, setAccountId] = useState("");

  const [tb, setTb] = useState<Batch3ExtendedTrialBalanceReport | null>(null);
  const [isRep, setIsRep] = useState<Batch3IncomeStatementReport | null>(null);
  const [bs, setBs] = useState<Batch3BalanceSheetReport | null>(null);
  const [gl, setGl] = useState<Batch3GeneralLedgerReport | null>(null);
  const [cf, setCf] = useState<Batch3CashFlowReport | null>(null);
  const [arAging, setArAging] = useState<Wave3UnifiedAgingReport | null>(null);
  const [apAging, setApAging] = useState<Wave3UnifiedAgingReport | null>(null);
  const [customerId, setCustomerId] = useState("");
  const [customerStmt, setCustomerStmt] = useState<Wave3CustomerStatement | null>(null);
  const effCustomerId = customerId || customers[0]?.id || "";

  const [supplierId, setSupplierId] = useState("");
  const [supplierStmt, setSupplierStmt] = useState<P2pSupplierStatement | null>(null);
  const effSupplierId = supplierId || suppliers[0]?.id || "";

  const effStart = startDate || defaultPeriod?.start_date || resolveDefaultPeriodDate(entityContext, defaultPeriod?.id ?? "");
  const effEnd = endDate || defaultPeriod?.end_date || resolveDefaultPeriodDate(entityContext, defaultPeriod?.id ?? "");
  const effAsOf = asOfDate || defaultPeriod?.end_date || resolveDefaultPeriodDate(entityContext, defaultPeriod?.id ?? "");
  const postableAccounts = useMemo(
    () => (entityContext?.ledger_accounts ?? []).filter((a) => a.is_postable),
    [entityContext]
  );
  const effAccountId = accountId || postableAccounts[0]?.id || "";

  const loadReport = async (tab: ReportTab) => {
    if (!aeId || !isOnline) return;
    setLoading(true);
    setFeedback(null);
    try {
      if (tab === "trial_balance") {
        const res = await apiClient.getExtendedTrialBalance(aeId, { startDate: effStart, endDate: effEnd });
        if (res.ok && res.data) setTb(res.data);
        else setFeedback({ kind: "error", text: formatApiError(res, locale) });
      } else if (tab === "income_statement") {
        const res = await apiClient.getIncomeStatement(aeId, { startDate: effStart, endDate: effEnd });
        if (res.ok && res.data) setIsRep(res.data);
        else setFeedback({ kind: "error", text: formatApiError(res, locale) });
      } else if (tab === "balance_sheet") {
        const res = await apiClient.getBalanceSheet(aeId, { asOfDate: effAsOf });
        if (res.ok && res.data) setBs(res.data);
        else setFeedback({ kind: "error", text: formatApiError(res, locale) });
      } else if (tab === "general_ledger") {
        const res = await apiClient.getGeneralLedgerStatement(aeId, {
          accountId: effAccountId,
          startDate: effStart,
          endDate: effEnd,
        });
        if (res.ok && res.data) setGl(res.data);
        else setFeedback({ kind: "error", text: formatApiError(res, locale) });
      } else if (tab === "cash_flow") {
        const res = await apiClient.getCashFlowStatement(aeId, { startDate: effStart, endDate: effEnd });
        if (res.ok && res.data) setCf(res.data);
        else setFeedback({ kind: "error", text: formatApiError(res, locale) });
      } else if (tab === "ar_aging") {
        const res = await apiClient.getUnifiedAgingReport(aeId, { ledger_type: "ar", as_of_date: effAsOf });
        if (res.ok && res.data) setArAging(res.data);
        else setFeedback({ kind: "error", text: formatApiError(res, locale) });
      } else if (tab === "ap_aging") {
        const res = await apiClient.getUnifiedAgingReport(aeId, { ledger_type: "ap", as_of_date: effAsOf });
        if (res.ok && res.data) setApAging(res.data);
        else setFeedback({ kind: "error", text: formatApiError(res, locale) });
      } else if (tab === "customer_statement") {
        if (!effCustomerId) {
          setFeedback({
            kind: "error",
            text: locale === "ar" ? "يرجى اختيار عميل أولاً." : "Select a customer first.",
          });
          return;
        }
        const res = await apiClient.getCustomerStatement(aeId, effCustomerId, {
          from_date: effStart,
          to_date: effEnd,
        });
        if (res.ok && res.data) setCustomerStmt(res.data);
        else setFeedback({ kind: "error", text: formatApiError(res, locale) });
      } else if (tab === "supplier_statement") {
        if (!effSupplierId) {
          setFeedback({
            kind: "error",
            text: locale === "ar" ? "يرجى اختيار مورد أولاً." : "Select a supplier first.",
          });
          return;
        }
        const res = await apiClient.getSupplierStatement(aeId, effSupplierId);
        if (res.ok && res.data) setSupplierStmt(res.data);
        else setFeedback({ kind: "error", text: formatApiError(res, locale) });
      }
    } finally {
      setLoading(false);
    }
  };

  const handleExportCsv = async () => {
    if (!aeId || !isOnline) return;
    if (
      reportTab === "ar_aging" ||
      reportTab === "ap_aging" ||
      reportTab === "customer_statement" ||
      reportTab === "supplier_statement"
    ) {
      setFeedback({
        kind: "error",
        text: locale === "ar" ? "استخدم زر طباعة A4/PDF لهذا التقرير." : "Use A4/PDF print for this statement.",
      });
      return;
    }
    setLoading(true);
    setFeedback(null);
    try {
      const res = await apiClient.exportFinancialReportCsv(aeId, {
        report_type: reportTab,
        locale,
        ...(reportTab === "balance_sheet"
          ? { as_of_date: effAsOf }
          : { start_date: effStart, end_date: effEnd }),
        ...(reportTab === "general_ledger" && effAccountId ? { account_id: effAccountId } : {}),
      });
      if (res.ok && res.data) {
        triggerCsvDownload(res.data.filename, res.data.csv_content);
        setFeedback({
          kind: "success",
          text: `${res.data.filename} (${res.data.row_count} rows) exported safely with UTF-8 BOM & OWASP CWE-1236 neutralization`,
        });
      } else {
        setFeedback({ kind: "error", text: formatApiError(res, locale) });
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-[#155E59]" />
            <span>{locale === "ar" ? "التقارير المالية الأساسية وتصدير CSV (M52 / M58)" : "Core Financial Statements & Safe CSV (M52 / M58)"}</span>
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            {locale === "ar"
              ? "ميزان المراجعة الموسّع، قائمة الدخل، الميزانية العمومية، كشف الأستاذ العام، والتدفقات النقدية."
              : "Extended Trial Balance, Income Statement, Balance Sheet, General Ledger Statement, and Cash Flow Statement."}
          </p>
        </div>

        <div className="print-only print-header">
          <div className="font-bold text-base">
            {entityContext?.accounting_entity_name || tenantContext.accountingEntityName || "MIZANCOM ERP360"}
          </div>
          <div className="text-xs">
            {reportTab.replace(/_/g, " ").toUpperCase()} |{" "}
            {reportTab === "balance_sheet" || reportTab === "ar_aging" || reportTab === "ap_aging" || reportTab === "supplier_statement"
              ? `As of ${effAsOf}`
              : `${effStart} .. ${effEnd}`}{" "}
            | {baseCurrency || "MULTI-CCY"}
          </div>
        </div>

        <div className="no-print w-full max-w-full min-w-0 flex items-center gap-1.5 overflow-x-auto pb-1">
          {(
            [
              ["trial_balance", locale === "ar" ? "ميزان المراجعة" : "Extended TB"],
              ["income_statement", locale === "ar" ? "قائمة الدخل" : "Income Stmt"],
              ["balance_sheet", locale === "ar" ? "الميزانية" : "Balance Sheet"],
              ["general_ledger", locale === "ar" ? "الأستاذ العام" : "GL Statement"],
              ["cash_flow", locale === "ar" ? "التدفقات النقدية" : "Cash Flow"],
              ["ar_aging", locale === "ar" ? "أعمار الذمم المدينة" : "AR Aging"],
              ["ap_aging", locale === "ar" ? "أعمار الذمم الدائنة" : "AP Aging"],
              ["customer_statement", locale === "ar" ? "كشف حساب عميل" : "Customer Stmt"],
              ["supplier_statement", locale === "ar" ? "كشف حساب مورد" : "Supplier Stmt"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              data-testid={`report-tab-${id}`}
              onClick={() => setReportTab(id)}
              className={`min-h-[44px] lg:min-h-[34px] px-3 py-1.5 rounded text-xs font-semibold whitespace-nowrap shrink-0 ${
                reportTab === id
                  ? "bg-[#155E59] text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <Batch3FeedbackBanner feedback={feedback} />

      {/* Filter Bar */}
      <div className="no-print bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 flex flex-wrap items-center gap-3">
        {reportTab === "balance_sheet" || reportTab === "ar_aging" || reportTab === "ap_aging" ? (
          <div className="flex items-center gap-1.5">
            <label htmlFor="report-asof-date" className="text-xs text-slate-600 dark:text-slate-400 font-medium">
              {locale === "ar" ? "حتى تاريخ:" : "As of:"}
            </label>
            <input
              id="report-asof-date"
              type="date"
              data-testid="report-asof-date"
              value={effAsOf}
              onChange={(e) => setAsOfDate(e.target.value)}
              className="px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
        ) : reportTab === "supplier_statement" ? null : (
          <>
            <div className="flex items-center gap-1.5">
              <label htmlFor="report-start-date" className="text-xs text-slate-600 dark:text-slate-400 font-medium">
                {locale === "ar" ? "من تاريخ:" : "From:"}
              </label>
              <input
                id="report-start-date"
                type="date"
                data-testid="report-start-date"
                value={effStart}
                onChange={(e) => setStartDate(e.target.value)}
                className="px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <label htmlFor="report-end-date" className="text-xs text-slate-600 dark:text-slate-400 font-medium">
                {locale === "ar" ? "إلى تاريخ:" : "To:"}
              </label>
              <input
                id="report-end-date"
                type="date"
                data-testid="report-end-date"
                value={effEnd}
                onChange={(e) => setEndDate(e.target.value)}
                className="px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </>
        )}

        {reportTab === "general_ledger" && (
          <div className="flex items-center gap-1.5">
            <label htmlFor="report-gl-account-select" className="text-xs text-slate-600 dark:text-slate-400 font-medium">
              {locale === "ar" ? "الحساب:" : "Account:"}
            </label>
            <select
              id="report-gl-account-select"
              data-testid="report-gl-account-select"
              value={effAccountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {postableAccounts.map((a) => (
                <option key={a.id} value={a.id}>{a.code} - {a.name}</option>
              ))}
            </select>
          </div>
        )}

        {reportTab === "customer_statement" && (
          <div className="flex items-center gap-1.5">
            <label htmlFor="report-customer-select" className="text-xs text-slate-600 dark:text-slate-400 font-medium">
              {locale === "ar" ? "العميل:" : "Customer:"}
            </label>
            <select
              id="report-customer-select"
              data-testid="report-customer-select"
              value={effCustomerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {customers.length === 0 && (
                <option value="">{locale === "ar" ? "— لا يوجد عملاء —" : "— No customers —"}</option>
              )}
              {customers.map((c) => (
                <option key={c.id} value={c.id}>{c.code ? `${c.code} - ` : ""}{c.display_name}</option>
              ))}
            </select>
          </div>
        )}

        {reportTab === "supplier_statement" && (
          <div className="flex items-center gap-1.5">
            <label htmlFor="report-supplier-select" className="text-xs text-slate-600 dark:text-slate-400 font-medium">
              {locale === "ar" ? "المورد:" : "Supplier:"}
            </label>
            <select
              id="report-supplier-select"
              data-testid="report-supplier-select"
              value={effSupplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              className="px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {suppliers.length === 0 && (
                <option value="">{locale === "ar" ? "— لا يوجد موردون —" : "— No suppliers —"}</option>
              )}
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>{s.code ? `${s.code} - ` : ""}{s.display_name}</option>
              ))}
            </select>
          </div>
        )}

        <button
          type="button"
          data-testid="run-report-btn"
          disabled={!isOnline || loading}
          onClick={() => void loadReport(reportTab)}
          className="w-full sm:w-auto min-h-[44px] lg:min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded bg-[#155E59] text-white text-xs font-semibold disabled:opacity-40"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>{locale === "ar" ? "تشغيل التقرير" : "Generate Report"}</span>
        </button>

        {hasPerm(tenantContext, "export.csv") &&
          reportTab !== "ar_aging" &&
          reportTab !== "ap_aging" &&
          reportTab !== "customer_statement" &&
          reportTab !== "supplier_statement" && (
            <button
              type="button"
              data-testid="export-report-csv-btn"
              disabled={!isOnline || loading}
              onClick={() => void handleExportCsv()}
              className="w-full sm:w-auto min-h-[44px] lg:min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 text-xs font-semibold disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{locale === "ar" ? "تصدير CSV آمن" : "Audited Safe CSV"}</span>
            </button>
          )}

        {hasPerm(tenantContext, "export.pdf") && reportTab !== "cash_flow" && (
          <button
            type="button"
            data-testid="print-report-pdf-btn"
            onClick={() => window.print()}
            className="w-full sm:w-auto min-h-[44px] lg:min-h-[36px] inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 text-xs font-semibold"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{locale === "ar" ? "طباعة A4 / PDF" : "Print A4 / PDF"}</span>
          </button>
        )}
      </div>

      {/* Report Tables */}
      {reportTab === "trial_balance" && tb && (
        <section data-testid="report-tb-section" className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold">Extended Trial Balance ({tb.base_currency_code})</span>
            <span
              data-testid="report-tb-balance-status"
              className={`font-semibold ${tb.is_balanced ? "text-emerald-600" : "text-rose-600"}`}
            >
              {tb.is_balanced ? "BALANCED" : "UNBALANCED"}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-2 px-2 text-start">Code</th>
                  <th className="py-2 px-2 text-start">Account</th>
                  <th className="py-2 px-2 text-end">Open Dr</th>
                  <th className="py-2 px-2 text-end">Open Cr</th>
                  <th className="py-2 px-2 text-end">Mov Dr</th>
                  <th className="py-2 px-2 text-end">Mov Cr</th>
                  <th className="py-2 px-2 text-end">Close Dr</th>
                  <th className="py-2 px-2 text-end">Close Cr</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {tb.rows.map((r) => {
                  const openSigned = BigInt(r.opening_base_minor ?? "0");
                  const closeSigned = BigInt(r.closing_base_minor ?? "0");
                  const openDr = r.opening_debit_minor ?? (openSigned > 0n ? openSigned.toString() : "0");
                  const openCr = r.opening_credit_minor ?? (openSigned < 0n ? (-openSigned).toString() : "0");
                  const movDr = r.movement_debit_minor ?? r.period_debit_base_minor ?? "0";
                  const movCr = r.movement_credit_minor ?? r.period_credit_base_minor ?? "0";
                  const closeDr = r.closing_debit_minor ?? (closeSigned > 0n ? closeSigned.toString() : "0");
                  const closeCr = r.closing_credit_minor ?? (closeSigned < 0n ? (-closeSigned).toString() : "0");
                  return (
                    <tr key={r.account_id}>
                      <td className="py-1.5 px-2 font-mono-tabular">{r.account_code}</td>
                      <td className="py-1.5 px-2">{r.account_name}</td>
                      <td className="py-1.5 px-2 text-end font-mono-tabular">{openDr}</td>
                      <td className="py-1.5 px-2 text-end font-mono-tabular">{openCr}</td>
                      <td className="py-1.5 px-2 text-end font-mono-tabular">{movDr}</td>
                      <td className="py-1.5 px-2 text-end font-mono-tabular">{movCr}</td>
                      <td className="py-1.5 px-2 text-end font-mono-tabular font-semibold">{closeDr}</td>
                      <td className="py-1.5 px-2 text-end font-mono-tabular font-semibold">{closeCr}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {reportTab === "income_statement" && isRep && (
        <section data-testid="report-is-section" className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4 text-xs">
          {isRep.unclassified_accounts.length > 0 && (
            <div className="p-3 rounded bg-amber-50 border border-amber-200 text-amber-900 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Unclassified accounts detected: {isRep.unclassified_accounts.length}</span>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-3 rounded bg-slate-50 dark:bg-slate-950">
              <div className="text-slate-500">Total Revenue</div>
              <div dir="ltr" className="font-mono-tabular tabular-nums inline-block font-bold text-sm">{formatMoneySafe(isRep.total_revenue_minor, baseScale, baseCurrency)}</div>
            </div>
            <div className="p-3 rounded bg-slate-50 dark:bg-slate-950">
              <div className="text-slate-500">Total Expense</div>
              <div dir="ltr" className="font-mono-tabular tabular-nums inline-block font-bold text-sm">{formatMoneySafe(isRep.total_expense_minor, baseScale, baseCurrency)}</div>
            </div>
            <div className="p-3 rounded bg-slate-50 dark:bg-slate-950">
              <div className="text-slate-500">Net Income</div>
              <div dir="ltr" className="font-mono-tabular tabular-nums inline-block font-bold text-sm">{formatMoneySafe(isRep.net_income_minor, baseScale, baseCurrency)}</div>
            </div>
          </div>

          {/* Detailed Account Breakdown Tables for Income Statement */}
          {(() => {
            const revRows = isRep.revenues ?? isRep.revenue_accounts ?? [];
            if (revRows.length === 0) return null;
            return (
              <div className="space-y-2 pt-2">
                <h4 className="font-semibold text-slate-800 dark:text-slate-200">{locale === "ar" ? "تفاصيل الإيرادات" : "Revenue Accounts Breakdown"}</h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                        <th className="py-1.5 px-2 text-start">Code</th>
                        <th className="py-1.5 px-2 text-start">Account</th>
                        <th className="py-1.5 px-2 text-end">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {revRows.map((row, i) => (
                        <tr key={String(row.account_id ?? i)}>
                          <td className="py-1.5 px-2 font-mono-tabular">{String(row.account_code ?? row.code ?? "—")}</td>
                          <td className="py-1.5 px-2">{String(row.account_name ?? row.name ?? "—")}</td>
                          <td className="py-1.5 px-2 text-end font-mono-tabular">{formatMoneySafe(String(row.amount_minor ?? row.net_balance_minor ?? row.balance_minor ?? "0"), baseScale, baseCurrency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

          {(() => {
            const expRows = isRep.expenses ?? isRep.expense_accounts ?? [];
            if (expRows.length === 0) return null;
            return (
              <div className="space-y-2 pt-2">
                <h4 className="font-semibold text-slate-800 dark:text-slate-200">{locale === "ar" ? "تفاصيل المصروفات" : "Expense Accounts Breakdown"}</h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                        <th className="py-1.5 px-2 text-start">Code</th>
                        <th className="py-1.5 px-2 text-start">Account</th>
                        <th className="py-1.5 px-2 text-end">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {expRows.map((row, i) => (
                        <tr key={String(row.account_id ?? i)}>
                          <td className="py-1.5 px-2 font-mono-tabular">{String(row.account_code ?? row.code ?? "—")}</td>
                          <td className="py-1.5 px-2">{String(row.account_name ?? row.name ?? "—")}</td>
                          <td className="py-1.5 px-2 text-end font-mono-tabular">{formatMoneySafe(String(row.amount_minor ?? row.net_balance_minor ?? row.balance_minor ?? "0"), baseScale, baseCurrency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}
        </section>
      )}

      {reportTab === "balance_sheet" && bs && (
        <section data-testid="report-bs-section" className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold">Balance Sheet as of {bs.as_of_date}</span>
            <span className="inline-flex items-center gap-1 font-semibold text-emerald-600">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span data-testid="report-bs-balance-status">{bs.is_balanced ? "Assets = Liabilities + Equity + Current P&L" : "UNBALANCED"}</span>
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded bg-slate-50 dark:bg-slate-950">
              <div className="text-slate-500">Total Assets</div>
              <div className="font-mono-tabular font-bold">{formatMoneySafe(bs.total_assets_minor, baseScale, baseCurrency)}</div>
            </div>
            <div className="p-3 rounded bg-slate-50 dark:bg-slate-950">
              <div className="text-slate-500">Total Liabilities</div>
              <div className="font-mono-tabular font-bold">{formatMoneySafe(bs.total_liabilities_minor, baseScale, baseCurrency)}</div>
            </div>
            <div className="p-3 rounded bg-slate-50 dark:bg-slate-950">
              <div className="text-slate-500">Current P&amp;L</div>
              <div className="font-mono-tabular font-bold">
                {formatMoneySafe(bs.current_period_earnings_minor ?? bs.current_period_unclosed_earnings_minor ?? "0", baseScale, baseCurrency)}
              </div>
            </div>
            <div className="p-3 rounded bg-slate-50 dark:bg-slate-950">
              <div className="text-slate-500">Equity + P&amp;L</div>
              <div className="font-mono-tabular font-bold">
                {formatMoneySafe(bs.total_equity_including_current_pl_minor ?? bs.total_equity_minor ?? "0", baseScale, baseCurrency)}
              </div>
            </div>
          </div>

          {/* Detailed Account Breakdown Tables for Balance Sheet */}
          {(
            [
              { rows: bs.assets, labelAr: "تفاصيل الأصول", labelEn: "Assets Breakdown" },
              { rows: bs.liabilities, labelAr: "تفاصيل الالتزامات", labelEn: "Liabilities Breakdown" },
              { rows: bs.equity, labelAr: "تفاصيل حقوق الملكية", labelEn: "Equity Breakdown" },
            ] as const
          ).map(({ rows, labelAr, labelEn }) =>
            rows && rows.length > 0 ? (
              <div key={labelEn} className="space-y-2 pt-2">
                <h4 className="font-semibold text-slate-800 dark:text-slate-200">{locale === "ar" ? labelAr : labelEn}</h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                        <th className="py-1.5 px-2 text-start">Code</th>
                        <th className="py-1.5 px-2 text-start">Account</th>
                        <th className="py-1.5 px-2 text-end">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {rows.map((row, i) => (
                        <tr key={String(row.account_id ?? i)}>
                          <td className="py-1.5 px-2 font-mono-tabular">{String(row.account_code ?? row.code ?? "—")}</td>
                          <td className="py-1.5 px-2">{String(row.account_name ?? row.name ?? "—")}</td>
                          <td className="py-1.5 px-2 text-end font-mono-tabular">{formatMoneySafe(String(row.amount_minor ?? row.balance_minor ?? "0"), baseScale, baseCurrency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null
          )}
        </section>
      )}

      {reportTab === "general_ledger" && gl && (
        <section data-testid="report-gl-section" className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3 text-xs">
          <div className="flex justify-between font-mono-tabular">
            <span>Opening: {formatMoneySafe(gl.opening_balance_minor ?? gl.opening_balance_base_minor ?? "0", baseScale, baseCurrency)}</span>
            <span>Closing: {formatMoneySafe(gl.closing_balance_minor ?? gl.closing_balance_base_minor ?? "0", baseScale, baseCurrency)}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-1.5 px-2 text-start">Date</th>
                  <th className="py-1.5 px-2 text-start">JE #</th>
                  <th className="py-1.5 px-2 text-start">Memo</th>
                  <th className="py-1.5 px-2 text-end">Debit</th>
                  <th className="py-1.5 px-2 text-end">Credit</th>
                  <th className="py-1.5 px-2 text-end">Running Bal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {gl.lines.map((l, idx) => (
                  <tr key={idx}>
                    <td className="py-1.5 px-2 font-mono-tabular">{l.entry_date}</td>
                    <td className="py-1.5 px-2 font-mono-tabular">{l.document_number ?? l.je_document_number ?? "—"}</td>
                    <td className="py-1.5 px-2">{l.memo}</td>
                    <td className="py-1.5 px-2 text-end font-mono-tabular">{l.debit_minor ?? l.debit_base_minor ?? "0"}</td>
                    <td className="py-1.5 px-2 text-end font-mono-tabular">{l.credit_minor ?? l.credit_base_minor ?? "0"}</td>
                    <td className="py-1.5 px-2 text-end font-mono-tabular font-semibold">{l.running_balance_minor ?? l.running_balance_base_minor ?? "0"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {reportTab === "cash_flow" && cf && (
        <section data-testid="report-cf-section" className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">
              Cash Flow Statement (Internal transfers excluded: {cf.internal_transfers_excluded_count})
            </span>
            <span
              data-testid="report-cf-reconciled-status"
              className={`font-semibold ${cf.is_reconciled_to_gl ? "text-emerald-600" : "text-rose-600"}`}
            >
              {cf.is_reconciled_to_gl ? "RECONCILED TO GL CASH" : "VARIANCE DETECTED"}
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
            <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-950">
              <div className="text-slate-500">Opening Cash</div>
              <div className="font-mono-tabular font-bold">{formatMoneySafe(cf.opening_cash_minor, baseScale, baseCurrency)}</div>
            </div>
            <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-950">
              <div className="text-slate-500">Operating</div>
              <div className="font-mono-tabular font-bold">
                {formatMoneySafe(cf.operating_cash_minor ?? cf.operating_cash_flow_minor ?? "0", baseScale, baseCurrency)}
              </div>
            </div>
            <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-950">
              <div className="text-slate-500">Investing</div>
              <div className="font-mono-tabular font-bold">
                {formatMoneySafe(cf.investing_cash_minor ?? cf.investing_cash_flow_minor ?? "0", baseScale, baseCurrency)}
              </div>
            </div>
            <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-950">
              <div className="text-slate-500">Financing</div>
              <div className="font-mono-tabular font-bold">
                {formatMoneySafe(cf.financing_cash_minor ?? cf.financing_cash_flow_minor ?? "0", baseScale, baseCurrency)}
              </div>
            </div>
            <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-950">
              <div className="text-slate-500">Closing Cash</div>
              <div className="font-mono-tabular font-bold">{formatMoneySafe(cf.closing_cash_minor, baseScale, baseCurrency)}</div>
            </div>
            <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-950">
              <div className="text-slate-500">GL Cash Bal</div>
              <div className="font-mono-tabular font-bold">{formatMoneySafe(cf.closing_gl_cash_balance_minor, baseScale, baseCurrency)}</div>
            </div>
          </div>
        </section>
      )}

      {(reportTab === "ar_aging" || reportTab === "ap_aging") && (() => {
        const rep = reportTab === "ar_aging" ? arAging : apAging;
        if (!rep) return null;
        return (
          <section
            data-testid={reportTab === "ar_aging" ? "report-ar-aging-section" : "report-ap-aging-section"}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">
                {reportTab === "ar_aging"
                  ? locale === "ar" ? "أعمار الذمم المدينة" : "AR Aging"
                  : locale === "ar" ? "أعمار الذمم الدائنة" : "AP Aging"}{" "}
                ({rep.as_of_date})
              </span>
              <span
                className={`font-semibold ${
                  rep.reconciliation_status === "RECONCILED" ? "text-emerald-600" : "text-rose-600"
                }`}
              >
                {rep.reconciliation_status}
              </span>
            </div>

            {rep.by_currency.map((c) => (
              <div key={c.currency_code} className="p-3 rounded border border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex flex-wrap justify-between gap-2 font-mono-tabular">
                  <span className="font-bold">{c.currency_code}</span>
                  <span>
                    Subledger: {c.subledger_balance_minor} | GL: {c.gl_control_balance_minor ?? "UNMAPPED"} | Var: {c.variance_minor ?? "—"} ({c.status})
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center font-mono-tabular tabular-nums" dir="ltr">
                  <div className="p-1.5 rounded bg-slate-50 dark:bg-slate-950">Current<br />{c.buckets.current}</div>
                  <div className="p-1.5 rounded bg-slate-50 dark:bg-slate-950">1-30<br />{c.buckets.days_1_30}</div>
                  <div className="p-1.5 rounded bg-slate-50 dark:bg-slate-950">31-60<br />{c.buckets.days_31_60}</div>
                  <div className="p-1.5 rounded bg-slate-50 dark:bg-slate-950">61-90<br />{c.buckets.days_61_90}</div>
                  <div className="p-1.5 rounded bg-slate-50 dark:bg-slate-950 col-span-2 sm:col-span-1">91+<br />{c.buckets.days_91_plus}</div>
                </div>
              </div>
            ))}

            {rep.items.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                      <th className="py-1.5 px-2 text-start">Doc #</th>
                      <th className="py-1.5 px-2 text-start">Party</th>
                      <th className="py-1.5 px-2 text-start">Due</th>
                      <th className="py-1.5 px-2 text-start">CCY</th>
                      <th className="py-1.5 px-2 text-end">Outstanding</th>
                      <th className="py-1.5 px-2 text-start">Bucket</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {rep.items.map((it) => (
                      <tr key={it.document_id}>
                        <td className="py-1.5 px-2 font-mono-tabular">{it.document_number}</td>
                        <td className="py-1.5 px-2">{it.party_name}</td>
                        <td className="py-1.5 px-2 font-mono-tabular">{it.due_date}</td>
                        <td className="py-1.5 px-2 font-mono-tabular">{it.currency_code}</td>
                        <td className="py-1.5 px-2 text-end font-mono-tabular font-semibold">{it.outstanding_minor}</td>
                        <td className="py-1.5 px-2 font-mono-tabular">{it.aging_bucket}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })()}

      {reportTab === "customer_statement" && customerStmt && (
        <section
          data-testid="report-customer-statement-section"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4 text-xs"
        >
          <div className="font-semibold">
            {customerStmt.customer_name} ({customerStmt.from_date} .. {customerStmt.to_date})
          </div>
          {customerStmt.currencies.length === 0 ? (
            <div className="text-slate-500">
              {locale === "ar" ? "لا توجد حركات ضمن الفترة المحددة." : "No movements in the selected date range."}
            </div>
          ) : (
            customerStmt.currencies.map((sec) => (
              <div key={sec.currency_code} className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-3">
                <div className="flex flex-wrap justify-between font-mono-tabular font-semibold">
                  <span>{sec.currency_code}</span>
                  <span>
                    Opening: {sec.opening_balance_minor} | Closing: {sec.closing_balance_minor}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                        <th className="py-1.5 px-2 text-start">Date</th>
                        <th className="py-1.5 px-2 text-start">Type</th>
                        <th className="py-1.5 px-2 text-start">Doc #</th>
                        <th className="py-1.5 px-2 text-end">Debit</th>
                        <th className="py-1.5 px-2 text-end">Credit</th>
                        <th className="py-1.5 px-2 text-end">Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {sec.lines.map((l, idx) => (
                        <tr key={`${l.document_id}-${idx}`}>
                          <td className="py-1.5 px-2 font-mono-tabular">{l.date}</td>
                          <td className="py-1.5 px-2">{l.document_type}</td>
                          <td className="py-1.5 px-2 font-mono-tabular">{l.document_number}</td>
                          <td className="py-1.5 px-2 text-end font-mono-tabular">{l.debit_minor}</td>
                          <td className="py-1.5 px-2 text-end font-mono-tabular">{l.credit_minor}</td>
                          <td className="py-1.5 px-2 text-end font-mono-tabular font-semibold">{l.running_balance_minor}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))
          )}
        </section>
      )}

      {reportTab === "supplier_statement" && supplierStmt && (
        <section
          data-testid="report-supplier-statement-section"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4 text-xs"
        >
          <div className="flex flex-wrap justify-between items-center gap-2">
            <div className="font-semibold">
              {supplierStmt.supplier_name} ({supplierStmt.supplier_code})
            </div>
            <div className="font-mono-tabular font-semibold">
              {locale === "ar" ? "الرصيد الختامي:" : "Closing Payable:"}{" "}
              {formatMoneySafe(supplierStmt.closing_payable_minor, baseScale, supplierStmt.currency_code)}
            </div>
          </div>
          {supplierStmt.entries.length === 0 ? (
            <div className="text-slate-500">
              {locale === "ar" ? "لا توجد حركات للمورد المحدد." : "No movements for the selected supplier."}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                    <th className="py-1.5 px-2 text-start">Date</th>
                    <th className="py-1.5 px-2 text-start">Type</th>
                    <th className="py-1.5 px-2 text-start">Doc #</th>
                    <th className="py-1.5 px-2 text-start">Ref</th>
                    <th className="py-1.5 px-2 text-end">Debit</th>
                    <th className="py-1.5 px-2 text-end">Credit</th>
                    <th className="py-1.5 px-2 text-end">Running Payable</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {supplierStmt.entries.map((entry) => (
                    <tr key={entry.doc_id}>
                      <td className="py-1.5 px-2 font-mono-tabular">{entry.doc_date}</td>
                      <td className="py-1.5 px-2">{entry.doc_type}</td>
                      <td className="py-1.5 px-2 font-mono-tabular">{entry.document_number}</td>
                      <td className="py-1.5 px-2 text-slate-500">{entry.reference ?? "—"}</td>
                      <td className="py-1.5 px-2 text-end font-mono-tabular">{entry.debit_minor}</td>
                      <td className="py-1.5 px-2 text-end font-mono-tabular">{entry.credit_minor}</td>
                      <td className="py-1.5 px-2 text-end font-mono-tabular font-semibold">{entry.running_payable_minor}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
