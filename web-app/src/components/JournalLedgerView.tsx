import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Eye, Plus, Printer, RefreshCw, Search, Send, Trash2 } from "lucide-react";
import type { Dictionary, LocaleCode } from "../domain/i18n";
import {
  formatMinorBigInt,
  validateBalancedJournalLines,
  type DraftJournalLine,
} from "../domain/monetary";
import { buildSafeCsv, triggerCsvDownload } from "../domain/csvSanitizer";
import type {
  EntityContextData,
  MizanWebApiClient,
  TrialBalanceRow,
  Wave3JournalEntryDetail,
  Wave3JournalRegisterItem,
} from "../api/mizanApiClient";
import type { ActiveTenantContext } from "../domain/onlineOnlyGuard";

interface JournalLedgerViewProps {
  readonly locale: LocaleCode;
  readonly dict: Dictionary;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly entityContext?: EntityContextData | null;
  readonly apiClient?: MizanWebApiClient;
  readonly trialBalanceRows: readonly TrialBalanceRow[];
  readonly onPostJournal: (payload: Record<string, unknown>) => Promise<string>;
}

export const JournalLedgerView: React.FC<JournalLedgerViewProps> = ({
  locale,
  dict,
  isOnline,
  tenantContext,
  entityContext,
  apiClient,
  trialBalanceRows,
  onPostJournal,
}) => {
  const isAr = locale === "ar";
  const aeId = tenantContext.accountingEntityId.trim();
  const postableAccounts = useMemo(
    () => (entityContext?.ledger_accounts ?? []).filter((a) => a.is_postable),
    [entityContext]
  );

  const [entryDate, setEntryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [journalId, setJournalId] = useState("");
  const [description, setDescription] = useState("");
  const [lines, setLines] = useState<DraftJournalLine[]>([
    { account_id: "", debit_minor: "0", credit_minor: "0", description: "" },
    { account_id: "", debit_minor: "0", credit_minor: "0", description: "" },
  ]);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // M01 Journal Register state
  const [regSearch, setRegSearch] = useState("");
  const [regStatus, setRegStatus] = useState<"" | "posted" | "reversal" | "reversed">("");
  const [regOffset, setRegOffset] = useState(0);
  const regLimit = 20;
  const [regItems, setRegItems] = useState<Wave3JournalRegisterItem[]>([]);
  const [regTotal, setRegTotal] = useState(0);
  const [regLoading, setRegLoading] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);
  const [detail, setDetail] = useState<Wave3JournalEntryDetail | null>(null);

  const loadRegister = useCallback(async () => {
    if (!apiClient || !aeId || !isOnline) return;
    setRegLoading(true);
    setRegError(null);
    try {
      const res = await apiClient.listJournalEntries(aeId, {
        ...(regSearch.trim() ? { search: regSearch.trim() } : {}),
        ...(regStatus ? { status: regStatus } : {}),
        limit: regLimit,
        offset: regOffset,
      });
      if (res.ok && res.data) {
        setRegItems([...res.data.items]);
        setRegTotal(res.data.total_count);
      } else {
        setRegError(`HTTP ${res.status} ${res.errorCode ?? ""}: ${res.errorMessage ?? ""}`);
      }
    } finally {
      setRegLoading(false);
    }
  }, [apiClient, aeId, isOnline, regSearch, regStatus, regOffset]);

  useEffect(() => {
    void loadRegister();
  }, [loadRegister]);

  const openDetail = async (entryId: string) => {
    if (!apiClient || !aeId || !isOnline) return;
    const res = await apiClient.getJournalEntryDetail(aeId, entryId);
    if (res.ok && res.data) setDetail(res.data);
  };

  const summary = useMemo(() => validateBalancedJournalLines(lines), [lines]);

  const updateLine = (idx: number, patch: Partial<DraftJournalLine>) => {
    setLines((prev) => prev.map((line, i) => (i === idx ? { ...line, ...patch } : line)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline || !summary.isBalanced) return;
    if (!tenantContext.currencyCode || tenantContext.currencyScale === null) {
      setSubmitMessage("ENTITY_BASE_CURRENCY_REQUIRED: Sync /context before posting.");
      return;
    }
    setSubmitting(true);
    try {
      const result = await onPostJournal({
        journal_id: journalId.trim(),
        fiscal_period_id: tenantContext.fiscalPeriodId.trim(),
        entry_date: entryDate,
        currency_code: tenantContext.currencyCode,
        exchange_rate: "1",
        description: description.trim(),
        lines: lines.map((l) => ({
          account_id: l.account_id.trim(),
          debit_minor: l.debit_minor.trim() || "0",
          credit_minor: l.credit_minor.trim() || "0",
          description: l.description?.trim() || undefined,
        })),
      });
      setSubmitMessage(result);
      await loadRegister();
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportTrialBalanceCsv = () => {
    const headers = [
      "Account Code",
      "Account Name",
      "Normal Side",
      "Total Debit (Minor)",
      "Total Credit (Minor)",
      "Net (Minor)",
    ];
    const rows = trialBalanceRows.map((r) => [
      r.account_code,
      r.account_name,
      r.normal_side,
      r.total_debit_minor,
      r.total_credit_minor,
      r.net_minor,
    ]);
    triggerCsvDownload("mizan-trial-balance.csv", buildSafeCsv(headers, rows));
  };

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-slate-200 dark:border-slate-800">
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          {dict.journalHeading}
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          {dict.journalSubtitle}
        </p>
      </div>

      {/* Double-Entry Journal Composer */}
      <form
        onSubmit={handleSubmit}
        className="no-print bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {isAr ? "معرّف اليومية (Journal UUID)" : "Journal UUID"}
            </label>
            <input
              type="text"
              dir="ltr"
              required
              value={journalId}
              onChange={(e) => setJournalId(e.target.value)}
              placeholder="00000000-0000-4000-8000-000000000010"
              className="w-full px-3 py-2 text-xs font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {isAr ? "تاريخ القيد" : "Entry Date"}
            </label>
            <input
              type="date"
              dir="ltr"
              required
              value={entryDate}
              onChange={(e) => setEntryDate(e.target.value)}
              className="w-full px-3 py-2 text-xs font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {isAr ? "البيان / الوصف" : "Description"}
            </label>
            <input
              type="text"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                isAr
                  ? "تسوية قيد تشغيلي معتمد"
                  : "Authorized operational ledger entry"
              }
              className="w-full px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                <th className="py-2 px-3 text-start">
                  {isAr ? "الحساب" : "Account"}
                </th>
                <th className="py-2 px-3 text-start">
                  {isAr ? "البيان" : "Memo"}
                </th>
                <th className="py-2 px-3 text-end w-40">
                  {isAr ? "مدين (وحدة صغرى)" : "Debit (Minor)"}
                </th>
                <th className="py-2 px-3 text-end w-40">
                  {isAr ? "دائن (وحدة صغرى)" : "Credit (Minor)"}
                </th>
                <th className="py-2 px-2 w-10" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {lines.map((line, idx) => (
                <tr key={idx}>
                  <td className="p-2">
                    {postableAccounts.length > 0 ? (
                      <select
                        data-testid={`journal-line-account-${idx}`}
                        value={line.account_id}
                        onChange={(e) => updateLine(idx, { account_id: e.target.value })}
                        className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="">
                          {isAr ? "— اختر حساباً قابلاً للترحيل —" : "— Select postable account —"}
                        </option>
                        {postableAccounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.code} - {a.name} ({a.currency_code})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        dir="ltr"
                        data-testid={`journal-line-account-${idx}`}
                        value={line.account_id}
                        onChange={(e) => updateLine(idx, { account_id: e.target.value })}
                        placeholder="UUID"
                        className="w-full px-2 py-1.5 font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    )}
                  </td>
                  <td className="p-2">
                    <input
                      type="text"
                      value={line.description ?? ""}
                      onChange={(e) => updateLine(idx, { description: e.target.value })}
                      className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </td>
                  <td className="p-2">
                    <input
                      type="text"
                      dir="ltr"
                      inputMode="numeric"
                      value={line.debit_minor}
                      onChange={(e) => updateLine(idx, { debit_minor: e.target.value })}
                      className="w-full px-2 py-1.5 text-end font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </td>
                  <td className="p-2">
                    <input
                      type="text"
                      dir="ltr"
                      inputMode="numeric"
                      value={line.credit_minor}
                      onChange={(e) => updateLine(idx, { credit_minor: e.target.value })}
                      className="w-full px-2 py-1.5 text-end font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </td>
                  <td className="p-2 text-center">
                    {lines.length > 2 && (
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1 text-slate-400 hover:text-rose-600"
                        aria-label="Remove line"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
          <div className="flex flex-wrap items-center gap-4 text-xs font-mono-tabular">
            <button
              type="button"
              onClick={() =>
                setLines((prev) => [
                  ...prev,
                  { account_id: "", debit_minor: "0", credit_minor: "0", description: "" },
                ])
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 font-sans font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{dict.addLineBtn}</span>
            </button>

            <span>
              DR:{" "}
              {tenantContext.currencyScale !== null && tenantContext.currencyCode
                ? formatMinorBigInt(
                    summary.totalDebitMinor,
                    tenantContext.currencyScale,
                    tenantContext.currencyCode
                  )
                : `${summary.totalDebitMinor.toString()} minor`}
            </span>
            <span>
              CR:{" "}
              {tenantContext.currencyScale !== null && tenantContext.currencyCode
                ? formatMinorBigInt(
                    summary.totalCreditMinor,
                    tenantContext.currencyScale,
                    tenantContext.currencyCode
                  )
                : `${summary.totalCreditMinor.toString()} minor`}
            </span>
            <span
              className={`font-sans font-semibold ${
                summary.isBalanced
                  ? "text-emerald-700 dark:text-emerald-400"
                  : "text-amber-700 dark:text-amber-400"
              }`}
            >
              {summary.isBalanced ? dict.balancedLabel : dict.unbalancedLabel}
            </span>
          </div>

          <button
            type="submit"
            disabled={!isOnline || !summary.isBalanced || submitting}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#155E59] hover:bg-[#0F4C48] disabled:opacity-40 text-white text-xs font-medium whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{dict.postJournalBtn}</span>
          </button>
        </div>

        {submitMessage && (
          <div className="p-3 rounded-md bg-slate-100 dark:bg-slate-800 text-xs font-mono-tabular text-slate-800 dark:text-slate-200">
            {submitMessage}
          </div>
        )}
      </form>

      {/* M01 — Posted Journal Register (Append-Only, Read-Only) */}
      <section
        data-testid="journal-register-section"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden"
      >
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            {isAr ? "سجل القيود اليومية المرحّلة (للقراءة فقط)" : "Posted Journal Register (Append-Only)"}
          </h2>
          <div className="no-print flex flex-wrap items-center gap-2 text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute top-2 start-2.5 pointer-events-none" />
              <input
                type="search"
                data-testid="journal-register-search"
                value={regSearch}
                onChange={(e) => {
                  setRegSearch(e.target.value);
                  setRegOffset(0);
                }}
                placeholder={isAr ? "رقم المستند أو البيان..." : "Doc # or description..."}
                className="ps-8 pe-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 w-52"
              />
            </div>
            <select
              value={regStatus}
              onChange={(e) => {
                setRegStatus(e.target.value as "" | "posted" | "reversal" | "reversed");
                setRegOffset(0);
              }}
              className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">{isAr ? "كل الحالات" : "All Statuses"}</option>
              <option value="posted">posted</option>
              <option value="reversed">reversed</option>
              <option value="reversal">reversal</option>
            </select>
            <button
              type="button"
              onClick={() => void loadRegister()}
              disabled={!isOnline || regLoading || !apiClient}
              className="p-1.5 rounded border border-slate-300 dark:border-slate-700"
              aria-label="Refresh journal register"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${regLoading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        {regError && (
          <div className="m-4 p-2.5 rounded bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300 font-mono-tabular">
            {regError}
          </div>
        )}

        {regItems.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            {isAr ? "لا توجد قيود مرحّلة مطابقة." : "No posted journal entries found."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                  <th className="py-2 px-3 text-start">{isAr ? "رقم القيد" : "Document #"}</th>
                  <th className="py-2 px-3 text-start">{isAr ? "التاريخ" : "Date"}</th>
                  <th className="py-2 px-3 text-start">{isAr ? "البيان" : "Description"}</th>
                  <th className="py-2 px-3 text-end">{isAr ? "مدين (أساس)" : "Debit (Base)"}</th>
                  <th className="py-2 px-3 text-start">{isAr ? "الحالة" : "Status"}</th>
                  <th className="py-2 px-3 text-end">{isAr ? "عرض" : "View"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {regItems.map((je) => (
                  <tr key={je.id}>
                    <td className="py-2 px-3 font-mono-tabular font-semibold">{je.document_number}</td>
                    <td className="py-2 px-3 font-mono-tabular">{je.entry_date}</td>
                    <td className="py-2 px-3">{je.description}</td>
                    <td className="py-2 px-3 text-end font-mono-tabular">{je.total_debit_base_minor}</td>
                    <td className="py-2 px-3 uppercase font-semibold">{je.status}</td>
                    <td className="py-2 px-3 text-end">
                      <button
                        type="button"
                        onClick={() => void openDetail(je.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px]"
                      >
                        <Eye className="w-3 h-3" />
                        <span>{isAr ? "التفاصيل" : "Detail"}</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {regTotal > regLimit && (
          <div className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <span>{`${regOffset + 1} - ${Math.min(regOffset + regLimit, regTotal)} / ${regTotal}`}</span>
            <div className="space-x-2">
              <button
                type="button"
                disabled={regOffset === 0}
                onClick={() => setRegOffset(Math.max(0, regOffset - regLimit))}
                className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
              >
                {isAr ? "السابق" : "Prev"}
              </button>
              <button
                type="button"
                disabled={regOffset + regLimit >= regTotal}
                onClick={() => setRegOffset(regOffset + regLimit)}
                className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
              >
                {isAr ? "التالي" : "Next"}
              </button>
            </div>
          </div>
        )}
      </section>

      {detail && (
        <section
          data-testid="journal-detail-panel"
          className="bg-white dark:bg-slate-900 border border-[#155E59]/40 rounded-lg p-5 space-y-3 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold text-sm font-mono-tabular">
              {detail.document_number} — {detail.entry_date} ({detail.status.toUpperCase()})
            </h3>
            <button type="button" onClick={() => setDetail(null)} className="text-slate-500 hover:underline">
              {isAr ? "إغلاق" : "Close"}
            </button>
          </div>
          <p className="text-slate-600 dark:text-slate-300">{detail.description}</p>
          {(detail.reversal_of_id || detail.reversed_by_id) && (
            <div className="flex flex-wrap gap-3 text-[11px]">
              {detail.reversal_of_id && (
                <button
                  type="button"
                  onClick={() => void openDetail(detail.reversal_of_id!)}
                  className="text-[#155E59] underline"
                >
                  {isAr ? "عرض القيد الأصلي المعكوس" : "View Original Reversed Entry"}
                </button>
              )}
              {detail.reversed_by_id && (
                <button
                  type="button"
                  onClick={() => void openDetail(detail.reversed_by_id!)}
                  className="text-amber-700 dark:text-amber-300 underline"
                >
                  {isAr
                    ? `معكوس بواسطة: ${detail.reversed_by_document_number ?? detail.reversed_by_id}`
                    : `Reversed by: ${detail.reversed_by_document_number ?? detail.reversed_by_id}`}
                </button>
              )}
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-1.5 px-2 text-start">#</th>
                  <th className="py-1.5 px-2 text-start">{isAr ? "الحساب" : "Account"}</th>
                  <th className="py-1.5 px-2 text-start">{isAr ? "العملة" : "CCY"}</th>
                  <th className="py-1.5 px-2 text-end">{isAr ? "المبلغ" : "Amount"}</th>
                  <th className="py-1.5 px-2 text-end">{isAr ? "بالأساس" : "Base Amount"}</th>
                  <th className="py-1.5 px-2 text-start">{isAr ? "ملاحظة" : "Memo"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {detail.lines.map((l) => (
                  <tr key={l.id}>
                    <td className="py-1.5 px-2 font-mono-tabular">{l.line_no}</td>
                    <td className="py-1.5 px-2">{l.account_code} - {l.account_name}</td>
                    <td className="py-1.5 px-2 font-mono-tabular">{l.currency_code}</td>
                    <td className="py-1.5 px-2 text-end font-mono-tabular">{l.amount_minor}</td>
                    <td className="py-1.5 px-2 text-end font-mono-tabular font-semibold">{l.base_amount_minor}</td>
                    <td className="py-1.5 px-2">{l.memo}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Live Trial Balance Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            {dict.trialBalanceHeading}
          </h2>
          <div className="no-print flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportTrialBalanceCsv}
              disabled={trialBalanceRows.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{dict.exportCsvBtn}</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{dict.printBtn}</span>
            </button>
          </div>
        </div>

        {trialBalanceRows.length === 0 ? (
          <div className="p-8 text-center">
            <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              {dict.noDataEmptyTitle}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {dict.noDataEmptyBody}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                  <th className="py-2.5 px-4 text-start">
                    {isAr ? "الرمز" : "Code"}
                  </th>
                  <th className="py-2.5 px-4 text-start">
                    {isAr ? "الحساب" : "Account"}
                  </th>
                  <th className="py-2.5 px-4 text-end">
                    {isAr ? "إجمالي مدين" : "Total Debit"}
                  </th>
                  <th className="py-2.5 px-4 text-end">
                    {isAr ? "إجمالي دائن" : "Total Credit"}
                  </th>
                  <th className="py-2.5 px-4 text-end">
                    {isAr ? "الصافي" : "Net Balance"}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {trialBalanceRows.map((row) => (
                  <tr key={row.account_id}>
                    <td className="py-2.5 px-4 font-mono-tabular font-semibold">
                      {row.account_code}
                    </td>
                    <td className="py-2.5 px-4">{row.account_name}</td>
                    <td className="py-2.5 px-4 text-end font-mono-tabular">
                      {tenantContext.currencyScale !== null
                        ? formatMinorBigInt(row.total_debit_minor, tenantContext.currencyScale)
                        : row.total_debit_minor}
                    </td>
                    <td className="py-2.5 px-4 text-end font-mono-tabular">
                      {tenantContext.currencyScale !== null
                        ? formatMinorBigInt(row.total_credit_minor, tenantContext.currencyScale)
                        : row.total_credit_minor}
                    </td>
                    <td className="py-2.5 px-4 text-end font-mono-tabular font-semibold">
                      {tenantContext.currencyScale !== null && tenantContext.currencyCode
                        ? formatMinorBigInt(
                            row.net_minor,
                            tenantContext.currencyScale,
                            tenantContext.currencyCode
                          )
                        : `${row.net_minor} minor`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
