import React, { useCallback, useEffect, useMemo, useState } from "react";
import { BookOpen, Columns3, Download, Eye, Plus, Printer, RefreshCw, RotateCcw, Search, Send, Trash2 } from "lucide-react";
import type { Dictionary, LocaleCode } from "../domain/i18n";
import type { WorkspaceSectionId } from "../domain/modulesCatalog";
import {
  formatMinorBigInt,
  validateBalancedJournalLines,
  type DraftJournalLine,
} from "../domain/monetary";
import { buildSafeCsv, triggerCsvDownload } from "../domain/csvSanitizer";
import type {
  CostCenterItem,
  EntityContextData,
  JournalItem,
  JournalType,
  MizanWebApiClient,
  TrialBalanceRow,
  Wave3JournalEntryDetail,
  Wave3JournalRegisterItem,
} from "../api/mizanApiClient";
import type { ActiveTenantContext } from "../domain/onlineOnlyGuard";
import { DocumentStatusBadge } from "./ui/DocumentStatusBadge";
import {
  FormSectionCard,
  InlineFieldError,
  PrePostingReviewCard,
  PrerequisiteGuidance,
} from "./ui/FormSectionCard";
import { EmptyOrErrorState } from "./ui/EmptyOrErrorState";
import { TableSummaryBar } from "./ui/TableSummaryBar";
import { ActionHintButton, InlineImpactNote } from "./ui/ActionHintButton";
import { WorkflowNextStepBar } from "./ui/WorkflowNextStepBar";
import {
  MobileRecordCard,
  MobileRecordField,
  ResponsiveDataList,
} from "./ui/ResponsiveDataList";

interface JournalLedgerViewProps {
  readonly locale: LocaleCode;
  readonly dict: Dictionary;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly entityContext?: EntityContextData | null;
  readonly apiClient?: MizanWebApiClient;
  readonly trialBalanceRows: readonly TrialBalanceRow[];
  readonly onPostJournal: (payload: Record<string, unknown>) => Promise<string>;
  readonly onOpenCoa?: () => void;
  readonly onNavigateSection?: (section: WorkspaceSectionId, subTab?: string) => void;
}

function formatAmountSafe(
  minor: bigint | string,
  scale: number | null,
  currencyCode: string | null
): string {
  if (scale !== null && currencyCode) {
    try {
      return formatMinorBigInt(minor, scale, currencyCode);
    } catch {
      return `${minor.toString()} ${currencyCode}`;
    }
  }
  return minor.toString();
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
  onOpenCoa,
  onNavigateSection,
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
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);
  const [submitIsError, setSubmitIsError] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // M03 Named Journals state
  const [journals, setJournals] = useState<JournalItem[]>([]);
  const [costCenters, setCostCenters] = useState<CostCenterItem[]>([]);
  const [journalsLoading, setJournalsLoading] = useState(false);
  const [showJournalsManager, setShowJournalsManager] = useState(false);
  const [newJournalCode, setNewJournalCode] = useState("");
  const [newJournalName, setNewJournalName] = useState("");
  const [newJournalType, setNewJournalType] = useState<JournalType>("general");
  const [newJournalActive, setNewJournalActive] = useState(true);
  const [journalSubmitting, setJournalSubmitting] = useState(false);
  const [journalManagerMessage, setJournalManagerMessage] = useState<string | null>(null);

  // Journal Reversal modal state
  const [reversalTarget, setReversalTarget] = useState<Wave3JournalRegisterItem | Wave3JournalEntryDetail | null>(null);
  const [reversalReason, setReversalReason] = useState("");
  const [reversalDate, setReversalDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reversing, setReversing] = useState(false);
  const [reversalMessage, setReversalMessage] = useState<string | null>(null);

  // Journal Register state
  const [regSearch, setRegSearch] = useState("");
  const [regStatus, setRegStatus] = useState<"" | "posted" | "reversal" | "reversed">("");
  const [regOffset, setRegOffset] = useState(0);
  const regLimit = 20;
  const [regItems, setRegItems] = useState<Wave3JournalRegisterItem[]>([]);
  const [regTotal, setRegTotal] = useState(0);
  const [regLoading, setRegLoading] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);
  const [detail, setDetail] = useState<Wave3JournalEntryDetail | null>(null);
  const [hiddenRegCols, setHiddenRegCols] = useState<Set<string>>(() => new Set());
  const [colsMenuOpen, setColsMenuOpen] = useState(false);
  const toggleRegCol = (key: string) => {
    setHiddenRegCols((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const loadJournals = useCallback(async () => {
    if (!apiClient || !aeId || !isOnline) return;
    setJournalsLoading(true);
    try {
      const res = await apiClient.listJournals(aeId);
      if (res.ok && res.data) {
        setJournals([...res.data.journals]);
      }
    } catch {
      // Ignore transient errors
    } finally {
      setJournalsLoading(false);
    }
  }, [apiClient, aeId, isOnline]);

  const loadCostCenters = useCallback(async () => {
    if (!apiClient || !aeId || !isOnline) return;
    try {
      const res = await apiClient.listCostCenters(aeId, false);
      if (res.ok && res.data) {
        setCostCenters([...res.data.items]);
      }
    } catch {
      // Ignore transient errors or 403 if role lacks account.read
    }
  }, [apiClient, aeId, isOnline]);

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
    void loadJournals();
    void loadCostCenters();
  }, [loadRegister, loadJournals, loadCostCenters]);

  const openDetail = async (entryId: string) => {
    if (!apiClient || !aeId || !isOnline) return;
    const res = await apiClient.getJournalEntryDetail(aeId, entryId);
    if (res.ok && res.data) setDetail(res.data);
  };

  const handleCreateJournal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiClient || !aeId || !newJournalCode.trim() || !newJournalName.trim()) return;
    setJournalSubmitting(true);
    setJournalManagerMessage(null);
    try {
      const res = await apiClient.createJournal(aeId, {
        code: newJournalCode.trim().toUpperCase(),
        name: newJournalName.trim(),
        journal_type: newJournalType,
        is_active: newJournalActive,
      });
      if (res.ok) {
        setJournalManagerMessage(
          isAr ? "تم إنشاء دفتر اليومية بنجاح." : "Journal created successfully."
        );
        setNewJournalCode("");
        setNewJournalName("");
        await loadJournals();
      } else {
        setJournalManagerMessage(
          `HTTP ${res.status}: ${res.errorMessage ?? "Failed to create journal"}`
        );
      }
    } catch (err) {
      setJournalManagerMessage(err instanceof Error ? err.message : "Error creating journal");
    } finally {
      setJournalSubmitting(false);
    }
  };

  const handleToggleJournalActive = async (j: JournalItem) => {
    if (!apiClient || !aeId) return;
    try {
      const res = await apiClient.updateJournal(aeId, j.id, j.version, {
        is_active: !j.is_active,
      });
      if (res.ok) {
        await loadJournals();
      }
    } catch {
      // Ignore
    }
  };

  const handleOpenReversal = (je: Wave3JournalRegisterItem | Wave3JournalEntryDetail) => {
    setReversalTarget(je);
    setReversalDate(new Date().toISOString().slice(0, 10));
    setReversalReason(isAr ? "تصحيح قيد محاسبي" : "Journal entry correction");
    setReversalMessage(null);
  };

  const handleConfirmReversal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!apiClient || !aeId || !reversalTarget) return;
    const fpId = tenantContext.fiscalPeriodId.trim();
    if (!fpId) {
      setReversalMessage(
        isAr ? "يرجى تحديد فترة مالية نشطة أولاً." : "Select an active fiscal period first."
      );
      return;
    }
    setReversing(true);
    setReversalMessage(null);
    try {
      const res = await apiClient.reverseJournalEntry(aeId, reversalTarget.id, {
        fiscal_period_id: fpId,
        reversal_date: reversalDate,
        reason: reversalReason.trim(),
      });
      if (res.ok) {
        setReversalMessage(
          isAr ? "تم ترحيل القيد العكسي بنجاح." : "Reversal entry posted successfully."
        );
        await loadRegister();
        if (detail && detail.id === reversalTarget.id) {
          await openDetail(reversalTarget.id);
        }
        setTimeout(() => {
          setReversalTarget(null);
          setReversalMessage(null);
        }, 1200);
      } else {
        setReversalMessage(`HTTP ${res.status}: ${res.errorMessage ?? "Reversal failed"}`);
      }
    } catch (err) {
      setReversalMessage(err instanceof Error ? err.message : "Error reversing journal entry");
    } finally {
      setReversing(false);
    }
  };

  const summary = useMemo(() => validateBalancedJournalLines(lines), [lines]);
  const hasAnyAmount = summary.totalDebitMinor > 0n || summary.totalCreditMinor > 0n;
  const absDiffMinor =
    summary.differenceMinor < 0n ? -summary.differenceMinor : summary.differenceMinor;

  const formattedDebit = formatAmountSafe(
    summary.totalDebitMinor,
    tenantContext.currencyScale,
    tenantContext.currencyCode
  );
  const formattedCredit = formatAmountSafe(
    summary.totalCreditMinor,
    tenantContext.currencyScale,
    tenantContext.currencyCode
  );
  const formattedDiff = formatAmountSafe(
    absDiffMinor,
    tenantContext.currencyScale,
    tenantContext.currencyCode
  );

  // Friendly inline field validation
  const fieldErrors = useMemo(() => {
    const errs: {
      journalId?: string;
      entryDate?: string;
      description?: string;
      balance?: string;
      lines?: string;
    } = {};

    if (attemptedSubmit && !entryDate) {
      errs.entryDate = isAr ? "حدد تاريخ القيد." : "Select an entry date.";
    }
    if (attemptedSubmit && description.trim().length < 2) {
      errs.description = isAr
        ? "أدخل بياناً واضحاً للقيد المحاسبي."
        : "Enter a clear description for the journal entry.";
    }
    if (hasAnyAmount && summary.differenceMinor !== 0n) {
      errs.balance = isAr
        ? `القيد غير متوازن حالياً — الفرق: ${formattedDiff}`
        : `Entry is currently unbalanced — difference: ${formattedDiff}`;
    } else if (attemptedSubmit && !summary.isBalanced) {
      errs.lines = isAr
        ? "تأكد من اختيار حساب صحيح لكل سطر وإدخال مبالغ موجبة متوازنة بين المدين والدائن."
        : "Ensure every line has a valid account selected and positive balanced debit/credit amounts.";
    }

    return errs;
  }, [
    attemptedSubmit,
    description,
    entryDate,
    formattedDiff,
    hasAnyAmount,
    isAr,
    summary.differenceMinor,
    summary.isBalanced,
  ]);

  const updateLine = (idx: number, patch: Partial<DraftJournalLine>) => {
    setLines((prev) => prev.map((line, i) => (i === idx ? { ...line, ...patch } : line)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttemptedSubmit(true);
    setSubmitMessage(null);
    setSubmitIsError(false);

    if (!isOnline) return;
    if (!entryDate || description.trim().length < 2 || !summary.isBalanced) {
      return;
    }
    if (!tenantContext.currencyCode || tenantContext.currencyScale === null) {
      setSubmitIsError(true);
      setSubmitMessage(
        isAr
          ? "يرجى تحديث بيانات المنشأة أولاً لقراءة عملة الأساس قبل ترحيل القيود."
          : "Please refresh entity data first to load the base currency before posting."
      );
      return;
    }
    setSubmitting(true);
    try {
      const formattedLines = lines.map((l) => {
        const debitBn = BigInt(l.debit_minor.trim() || "0");
        const creditBn = BigInt(l.credit_minor.trim() || "0");
        const signedAmountMinor = debitBn > 0n ? debitBn.toString() : (-creditBn).toString();
        const account = postableAccounts.find((a) => a.id === l.account_id.trim());
        const lineCurrency = account?.currency_code || tenantContext.currencyCode;
        return {
          account_id: l.account_id.trim(),
          currency_code: lineCurrency,
          amount_minor: signedAmountMinor,
          exchange_rate: "1",
          ...(l.cost_center_id?.trim() ? { cost_center_id: l.cost_center_id.trim() } : {}),
          memo: l.description?.trim() || undefined,
        };
      });

      const payload: Record<string, unknown> = {
        fiscal_period_id: tenantContext.fiscalPeriodId.trim(),
        entry_date: entryDate,
        description: description.trim(),
        lines: formattedLines,
      };
      if (journalId.trim()) {
        payload.journal_id = journalId.trim();
      }
      if (tenantContext.branchSiteId) {
        payload.site_id = tenantContext.branchSiteId;
      }

      const result = await onPostJournal(payload);
      setSubmitMessage(result);
      setSubmitIsError(!/POSTED|201|200/i.test(result));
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

      <WorkflowNextStepBar
        testId="ledger-workflow-bar"
        locale={locale}
        title={isAr ? "مسار العمل المحاسبي:" : "Accounting Workflow:"}
        steps={[
          {
            id: "coa",
            label: isAr ? "دليل الحسابات" : "Chart of Accounts",
            completed: postableAccounts.length > 0,
            onClick: () => {
              if (onOpenCoa) onOpenCoa();
              else onNavigateSection?.("ledger", "ledger:coa");
            },
          },
          {
            id: "journal",
            label: isAr ? "ترحيل قيد يومية" : "Post Journal Entry",
            active: true,
            onClick: () => onNavigateSection?.("ledger", "ledger:journal"),
          },
          {
            id: "recon",
            label: isAr ? "مطابقة الأستاذ المساعد" : "Subledger Reconciliation",
            onClick: () => onNavigateSection?.("reconciliation"),
          },
          {
            id: "close",
            label: isAr ? "إغلاق الفترة المالية" : "Period Close",
            onClick: () => onNavigateSection?.("period_close"),
          },
        ]}
      />

      {/* Prerequisite Notice when no postable accounts are synced */}
      {postableAccounts.length === 0 && (
        <PrerequisiteGuidance
          testId="journal-accounts-prerequisite"
          locale={locale}
          title={
            isAr
              ? "لا توجد حسابات قابلة للترحيل محمّلة حالياً"
              : "No postable accounts are loaded yet"
          }
          description={
            isAr
              ? "حدّث بيانات المنشأة أو أضف حسابات فرعية قابلة للترحيل في دليل الحسابات لتتمكن من اختيارها بسهولة."
              : "Refresh your company data or create postable accounts in the Chart of Accounts to select them directly."
          }
          actionLabel={onOpenCoa ? (isAr ? "فتح دليل الحسابات" : "Open Chart of Accounts") : undefined}
          onAction={onOpenCoa}
        />
      )}

      {/* Named Journals Manager (M03) */}
      <section
        data-testid="named-journals-manager"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 text-[#881C2D] dark:text-[#C59A45]" />
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <span>{isAr ? "دليل دفاتر اليومية المسماة (M03)" : "Named Journals Directory (M03)"}</span>
                {journalsLoading && (
                  <span className="text-[11px] font-normal text-slate-500 animate-pulse">
                    {isAr ? "جاري التحديث..." : "Loading..."}
                  </span>
                )}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isAr
                  ? "تنظيم وفصل القيود اليومية حسب نوع الدفتر (عام، مبيعات، مشتريات، نقد، بنك، تسويات)."
                  : "Organize and segment journal entries by journal book (general, sales, purchase, cash, bank, adjustment)."}
              </p>
            </div>
          </div>
          <button
            type="button"
            data-testid="toggle-journals-manager-btn"
            onClick={() => setShowJournalsManager((prev) => !prev)}
            className="min-h-[44px] lg:min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            {showJournalsManager
              ? isAr ? "إغلاق لوحة الدفاتر" : "Close Directory"
              : isAr ? "إدارة وإنشاء الدفاتر" : "Manage & Create Journals"}
          </button>
        </div>

        {showJournalsManager && (
          <div className="space-y-4 pt-3 border-t border-slate-100 dark:border-slate-800">
            <form onSubmit={handleCreateJournal} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label htmlFor="new-journal-code" className="block text-xs font-semibold mb-1">
                  {isAr ? "رمز الدفتر *" : "Code *"}
                </label>
                <input
                  id="new-journal-code"
                  data-testid="new-journal-code-input"
                  type="text"
                  dir="ltr"
                  required
                  placeholder={isAr ? "مثال: GEN" : "e.g. GEN"}
                  value={newJournalCode}
                  onChange={(e) => setNewJournalCode(e.target.value)}
                  className="w-full min-h-[44px] lg:min-h-[38px] px-3 py-1.5 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label htmlFor="new-journal-name" className="block text-xs font-semibold mb-1">
                  {isAr ? "اسم الدفتر *" : "Name *"}
                </label>
                <input
                  id="new-journal-name"
                  data-testid="new-journal-name-input"
                  type="text"
                  required
                  placeholder={isAr ? "اليومية العامة" : "General Journal"}
                  value={newJournalName}
                  onChange={(e) => setNewJournalName(e.target.value)}
                  className="w-full min-h-[44px] lg:min-h-[38px] px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label htmlFor="new-journal-type" className="block text-xs font-semibold mb-1">
                  {isAr ? "نوع اليومية *" : "Type *"}
                </label>
                <select
                  id="new-journal-type"
                  data-testid="new-journal-type-select"
                  value={newJournalType}
                  onChange={(e) => setNewJournalType(e.target.value as JournalType)}
                  className="w-full min-h-[44px] lg:min-h-[38px] px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="general">{isAr ? "عام (General)" : "General"}</option>
                  <option value="sales">{isAr ? "مبيعات (Sales)" : "Sales"}</option>
                  <option value="purchase">{isAr ? "مشتريات (Purchase)" : "Purchase"}</option>
                  <option value="cash">{isAr ? "نقدية (Cash)" : "Cash"}</option>
                  <option value="bank">{isAr ? "بنك (Bank)" : "Bank"}</option>
                  <option value="adjustment">{isAr ? "تسويات (Adjustment)" : "Adjustment"}</option>
                </select>
              </div>
              <div className="flex items-center gap-2 pt-5">
                <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newJournalActive}
                    onChange={(e) => setNewJournalActive(e.target.checked)}
                    className="rounded border-slate-300 text-[#881C2D]"
                  />
                  <span>{isAr ? "نشط للترحيل" : "Active for posting"}</span>
                </label>
              </div>
              <div className="pt-4 flex items-end">
                <button
                  type="submit"
                  data-testid="create-journal-btn"
                  disabled={journalSubmitting || !newJournalCode.trim() || !newJournalName.trim()}
                  className="w-full min-h-[44px] lg:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-md bg-[#881C2D] hover:bg-[#6b1624] text-white text-xs font-semibold disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isAr ? "إضافة الدفتر" : "Add Journal"}</span>
                </button>
              </div>
            </form>

            {journalManagerMessage && (
              <div className="p-2.5 rounded text-xs bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-mono-tabular">
                {journalManagerMessage}
              </div>
            )}

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                    <th className="py-2 px-3 text-start">{isAr ? "الرمز" : "Code"}</th>
                    <th className="py-2 px-3 text-start">{isAr ? "الاسم" : "Name"}</th>
                    <th className="py-2 px-3 text-start">{isAr ? "النوع" : "Type"}</th>
                    <th className="py-2 px-3 text-start">{isAr ? "الحالة" : "Status"}</th>
                    <th className="py-2 px-3 text-end">{isAr ? "الإجراء" : "Action"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {journals.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-4 text-center text-slate-500">
                        {isAr ? "لا توجد دفاتر يومية مسماة بعد. أضف الدفتر الأول أعلاه." : "No named journals yet. Create one above."}
                      </td>
                    </tr>
                  ) : (
                    journals.map((j) => (
                      <tr key={j.id}>
                        <td className="py-2 px-3 font-mono-tabular font-bold">{j.code}</td>
                        <td className="py-2 px-3">{j.name}</td>
                        <td className="py-2 px-3 uppercase font-mono-tabular text-[10px]">{j.journal_type}</td>
                        <td className="py-2 px-3">
                          <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-semibold ${j.is_active ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300" : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"}`}>
                            {j.is_active ? (isAr ? "نشط" : "ACTIVE") : (isAr ? "معطل" : "INACTIVE")}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-end">
                          <button
                            type="button"
                            onClick={() => void handleToggleJournalActive(j)}
                            className="text-xs font-semibold text-[#881C2D] dark:text-[#C59A45] hover:underline"
                          >
                            {j.is_active ? (isAr ? "تعطيل" : "Deactivate") : (isAr ? "تنشيط" : "Activate")}
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Double-Entry Journal Composer */}
      <form onSubmit={handleSubmit} noValidate className="no-print space-y-5">
        <FormSectionCard
          step={1}
          completed={Boolean(entryDate && description.trim().length >= 2)}
          title={isAr ? "البيانات الأساسية للقيد" : "Basic Entry Details"}
          subtitle={
            isAr
              ? "حدد دفتر اليومية وتاريخ القيد والبيان التوضيحي قبل إدخال أطراف القيد."
              : "Set the journal book, entry date, and memo before entering debit/credit lines."
          }
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="journal-entry-id"
                  className="block text-sm font-semibold text-slate-800 dark:text-slate-200"
                >
                  {isAr ? "دفتر اليومية (M03)" : "Named Journal (M03)"}
                </label>
                <button
                  type="button"
                  onClick={() => setShowJournalsManager((prev) => !prev)}
                  className="text-xs text-[#881C2D] dark:text-[#C59A45] hover:underline font-semibold"
                >
                  {isAr ? "+ إدارة الدفاتر" : "+ Manage"}
                </button>
              </div>
              <select
                id="journal-entry-id"
                data-testid="journal-select"
                value={journalId}
                onChange={(e) => setJournalId(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#881C2D]"
              >
                <option value="">
                  {isAr ? "— بدون دفتر محدد (اليومية العامة الافتراضية) —" : "— (None / General Default Journal) —"}
                </option>
                {journals
                  .filter((j) => j.is_active)
                  .map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.code} - {j.name} ({j.journal_type})
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="journal-entry-date"
                className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5"
              >
                {isAr ? "تاريخ القيد" : "Entry Date"}{" "}
                <span className="text-rose-600" aria-hidden="true">*</span>
              </label>
              <input
                id="journal-entry-date"
                type="date"
                dir="ltr"
                required
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                aria-invalid={Boolean(fieldErrors.entryDate)}
                className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#155E59]"
              />
              <InlineFieldError message={fieldErrors.entryDate} />
            </div>

            <div>
              <label
                htmlFor="journal-entry-description"
                className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5"
              >
                {isAr ? "البيان / الوصف" : "Description"}{" "}
                <span className="text-rose-600" aria-hidden="true">*</span>
              </label>
              <input
                id="journal-entry-description"
                type="text"
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                aria-invalid={Boolean(fieldErrors.description)}
                placeholder={
                  isAr
                    ? "تسوية قيد تشغيلي معتمد"
                    : "Authorized operational ledger entry"
                }
                className="w-full min-h-[44px] px-3.5 py-2.5 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#155E59]"
              />
              <InlineFieldError message={fieldErrors.description} />
            </div>
          </div>
        </FormSectionCard>

        <FormSectionCard
          step={2}
          completed={summary.isBalanced}
          title={isAr ? "سطور القيد المزدوج (مدين / دائن)" : "Double-Entry Lines (Debit / Credit)"}
          subtitle={
            isAr
              ? "أدخل المبالغ بالوحدة الصغرى الصحيحة وتأكد من تساوي إجمالي المدين مع إجمالي الدائن."
              : "Enter amounts in exact minor integer units and ensure total debits equal total credits."
          }
          headerRight={
            <button
              type="button"
              onClick={() =>
                setLines((prev) => [
                  ...prev,
                  { account_id: "", debit_minor: "0", credit_minor: "0", description: "" },
                ])
              }
              className="min-h-[44px] lg:min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{dict.addLineBtn}</span>
            </button>
          }
        >
          {/* Mobile stacked line editor (< md, distinct mobile-journal-line-* testIds) */}
          <div className="md:hidden space-y-3" data-testid="mobile-journal-lines-list">
            {lines.map((line, idx) => (
              <div
                key={`mobile-${idx}`}
                data-testid={`mobile-journal-line-card-${idx}`}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 p-3.5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300 tabular-nums">
                    {isAr ? `سطر القيد #${idx + 1}` : `Journal Line #${idx + 1}`}
                  </span>
                  {lines.length > 2 && (
                    <button
                      type="button"
                      data-testid={`mobile-journal-line-remove-${idx}`}
                      onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      className="min-h-[44px] px-3 inline-flex items-center gap-1.5 rounded-md border border-rose-200 dark:border-rose-900 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>{isAr ? "حذف" : "Remove"}</span>
                    </button>
                  )}
                </div>

                <div>
                  <label
                    htmlFor={`mobile-journal-line-account-${idx}`}
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {isAr ? "الحساب" : "Account"}
                  </label>
                  {postableAccounts.length > 0 ? (
                    <select
                      id={`mobile-journal-line-account-${idx}`}
                      data-testid={`mobile-journal-line-account-${idx}`}
                      value={line.account_id}
                      onChange={(e) => updateLine(idx, { account_id: e.target.value })}
                      className="w-full min-h-[44px] px-3 py-2 text-base rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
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
                      id={`mobile-journal-line-account-${idx}`}
                      type="text"
                      dir="ltr"
                      data-testid={`mobile-journal-line-account-${idx}`}
                      value={line.account_id}
                      onChange={(e) => updateLine(idx, { account_id: e.target.value })}
                      placeholder={isAr ? "معرّف الحساب" : "Account ID"}
                      className="w-full min-h-[44px] px-3 py-2 text-base font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  )}
                </div>

                <div>
                  <label
                    htmlFor={`mobile-journal-line-cc-${idx}`}
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {isAr ? "مركز التكلفة (اختياري)" : "Cost Center (Optional)"}
                  </label>
                  <select
                    id={`mobile-journal-line-cc-${idx}`}
                    data-testid={`mobile-journal-line-cost-center-${idx}`}
                    value={line.cost_center_id ?? ""}
                    onChange={(e) => updateLine(idx, { cost_center_id: e.target.value })}
                    className="w-full min-h-[44px] px-3 py-2 text-base rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="">{isAr ? "— بدون مركز —" : "— None —"}</option>
                    {costCenters.map((cc) => (
                      <option key={cc.id} value={cc.id}>
                        {cc.code} - {cc.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor={`mobile-journal-line-memo-${idx}`}
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {isAr ? "البيان" : "Memo"}
                  </label>
                  <input
                    id={`mobile-journal-line-memo-${idx}`}
                    type="text"
                    value={line.description ?? ""}
                    onChange={(e) => updateLine(idx, { description: e.target.value })}
                    placeholder={isAr ? "ملاحظة اختيارية" : "Optional memo"}
                    className="w-full min-h-[44px] px-3 py-2 text-base rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor={`mobile-journal-line-debit-${idx}`}
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {isAr ? "مدين (وحدة صغرى)" : "Debit (Minor)"}
                    </label>
                    <input
                      id={`mobile-journal-line-debit-${idx}`}
                      type="text"
                      dir="ltr"
                      inputMode="numeric"
                      value={line.debit_minor}
                      onChange={(e) => updateLine(idx, { debit_minor: e.target.value })}
                      className="w-full min-h-[44px] px-3 py-2 text-base text-end font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={`mobile-journal-line-credit-${idx}`}
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {isAr ? "دائن (وحدة صغرى)" : "Credit (Minor)"}
                    </label>
                    <input
                      id={`mobile-journal-line-credit-${idx}`}
                      type="text"
                      dir="ltr"
                      inputMode="numeric"
                      value={line.credit_minor}
                      onChange={(e) => updateLine(idx, { credit_minor: e.target.value })}
                      className="w-full min-h-[44px] px-3 py-2 text-base text-end font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop table line editor (>= md, preserves exact original testIds) */}
          <div className="hidden md:block overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 text-xs">
                  <th className="py-2.5 px-3 text-start">{isAr ? "الحساب" : "Account"}</th>
                  <th className="py-2.5 px-3 text-start">{isAr ? "مركز التكلفة" : "Cost Center"}</th>
                  <th className="py-2.5 px-3 text-start">{isAr ? "البيان" : "Memo"}</th>
                  <th className="py-2.5 px-3 text-end w-44">{isAr ? "مدين (وحدة صغرى)" : "Debit (Minor)"}</th>
                  <th className="py-2.5 px-3 text-end w-44">{isAr ? "دائن (وحدة صغرى)" : "Credit (Minor)"}</th>
                  <th className="py-2.5 px-2 w-12" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {lines.map((line, idx) => (
                  <tr key={idx}>
                    <td className="p-2.5 min-w-[200px]">
                      <label htmlFor={`journal-line-account-field-${idx}`} className="sr-only">
                        {isAr ? `حساب السطر ${idx + 1}` : `Line ${idx + 1} account`}
                      </label>
                      {postableAccounts.length > 0 ? (
                        <select
                          id={`journal-line-account-field-${idx}`}
                          data-testid={`journal-line-account-${idx}`}
                          value={line.account_id}
                          onChange={(e) => updateLine(idx, { account_id: e.target.value })}
                          className="w-full px-2.5 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#155E59]"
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
                          id={`journal-line-account-field-${idx}`}
                          type="text"
                          dir="ltr"
                          data-testid={`journal-line-account-${idx}`}
                          value={line.account_id}
                          onChange={(e) => updateLine(idx, { account_id: e.target.value })}
                          placeholder={isAr ? "معرّف الحساب" : "Account ID"}
                          className="w-full px-2.5 py-2 text-sm font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#155E59]"
                        />
                      )}
                    </td>
                    <td className="p-2.5 min-w-[150px]">
                      <label htmlFor={`journal-line-cc-field-${idx}`} className="sr-only">
                        {isAr ? `مركز تكلفة السطر ${idx + 1}` : `Line ${idx + 1} cost center`}
                      </label>
                      <select
                        id={`journal-line-cc-field-${idx}`}
                        data-testid={`journal-line-cost-center-${idx}`}
                        value={line.cost_center_id ?? ""}
                        onChange={(e) => updateLine(idx, { cost_center_id: e.target.value })}
                        className="w-full px-2.5 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#155E59]"
                      >
                        <option value="">{isAr ? "— بدون مركز —" : "— None —"}</option>
                        {costCenters.map((cc) => (
                          <option key={cc.id} value={cc.id}>
                            {cc.code} - {cc.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2.5 min-w-[160px]">
                      <label htmlFor={`journal-line-memo-${idx}`} className="sr-only">
                        {isAr ? `بيان السطر ${idx + 1}` : `Line ${idx + 1} memo`}
                      </label>
                      <input
                        id={`journal-line-memo-${idx}`}
                        type="text"
                        value={line.description ?? ""}
                        onChange={(e) => updateLine(idx, { description: e.target.value })}
                        placeholder={isAr ? "ملاحظة اختيارية" : "Optional memo"}
                        className="w-full px-2.5 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#155E59]"
                      />
                    </td>
                    <td className="p-2.5">
                      <label htmlFor={`journal-line-debit-${idx}`} className="sr-only">
                        {isAr ? `مدين السطر ${idx + 1}` : `Line ${idx + 1} debit`}
                      </label>
                      <input
                        id={`journal-line-debit-${idx}`}
                        type="text"
                        dir="ltr"
                        inputMode="numeric"
                        value={line.debit_minor}
                        onChange={(e) => updateLine(idx, { debit_minor: e.target.value })}
                        className="w-full px-2.5 py-2 text-sm text-end font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#155E59]"
                      />
                    </td>
                    <td className="p-2.5">
                      <label htmlFor={`journal-line-credit-${idx}`} className="sr-only">
                        {isAr ? `دائن السطر ${idx + 1}` : `Line ${idx + 1} credit`}
                      </label>
                      <input
                        id={`journal-line-credit-${idx}`}
                        type="text"
                        dir="ltr"
                        inputMode="numeric"
                        value={line.credit_minor}
                        onChange={(e) => updateLine(idx, { credit_minor: e.target.value })}
                        className="w-full px-2.5 py-2 text-sm text-end font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#155E59]"
                      />
                    </td>
                    <td className="p-2.5 text-center">
                      {lines.length > 2 && (
                        <button
                          type="button"
                          onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          aria-label={isAr ? `حذف السطر ${idx + 1}` : `Remove line ${idx + 1}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <InlineFieldError message={fieldErrors.balance ?? fieldErrors.lines} />
        </FormSectionCard>

        <FormSectionCard
          step={3}
          title={isAr ? "المراجعة النهائية قبل الترحيل" : "Pre-Posting Review & Submit"}
          subtitle={
            isAr
              ? "القيود المرحّلة تُحفظ بشكل دائم غير قابل للتعديل؛ ويتم أي تصحيح لاحق بقيد عكسي فقط."
              : "Posted journal entries are permanent and append-only; later corrections require a reversal entry."
          }
        >
          <PrePostingReviewCard
            testId="journal-prepost-summary"
            title={isAr ? "ملخص توازن القيد" : "Journal Balance Summary"}
            tone={
              summary.isBalanced
                ? "success"
                : hasAnyAmount && summary.differenceMinor !== 0n
                  ? "warning"
                  : "neutral"
            }
            items={[
              {
                label: isAr ? "إجمالي المدين" : "Total Debit",
                value: formattedDebit,
                ltr: true,
              },
              {
                label: isAr ? "إجمالي الدائن" : "Total Credit",
                value: formattedCredit,
                ltr: true,
              },
              {
                label: isAr ? "الفرق" : "Difference",
                value: formattedDiff,
                tone:
                  summary.differenceMinor === 0n && hasAnyAmount
                    ? "success"
                    : summary.differenceMinor !== 0n
                      ? "danger"
                      : "default",
                ltr: true,
              },
              {
                label: isAr ? "عدد السطور / العملة" : "Lines / Currency",
                value: `${lines.length} · ${tenantContext.currencyCode ?? (isAr ? "غير محددة" : "Not set")}`,
                tone: summary.isBalanced ? "success" : "default",
              },
            ]}
            note={
              summary.isBalanced
                ? isAr
                  ? `${dict.balancedLabel} — جاهز للترحيل المباشر إلى دفتر الأستاذ العام.`
                  : `${dict.balancedLabel} — Ready to post directly to the general ledger.`
                : isAr
                  ? `${dict.unbalancedLabel} — لا يمكن ترحيل القيد حتى يتساوى المدين والدائن بدقة.`
                  : `${dict.unbalancedLabel} — Posting requires exact debit and credit equality.`
            }
          />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <InlineImpactNote
              tone="warning"
              text={
                isAr
                  ? "ترحيل القيد يثبّته نهائياً في الأستاذ العام؛ أي تصحيح لاحق يتم بقيد عكسي مرتبط فقط."
                  : "Posting permanently commits this entry to the general ledger; later corrections require a linked reversal."
              }
            />
            <ActionHintButton
              type="submit"
              testId="journal-post-submit-btn"
              disabled={!isOnline || submitting}
              disabledReason={
                !isOnline ? dict.reasonOffline : submitting ? dict.reasonBusy : null
              }
              wrapperClassName="inline-flex flex-col items-stretch sm:items-end gap-0.5 w-full sm:w-auto"
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-md bg-[#155E59] hover:bg-[#0F4C48] disabled:opacity-40 text-white text-sm font-semibold whitespace-nowrap transition-colors"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              <span>{submitting ? (isAr ? "جارٍ الترحيل..." : "Posting...") : dict.postJournalBtn}</span>
            </ActionHintButton>
          </div>

          {submitMessage && (
            <div
              role={submitIsError ? "alert" : "status"}
              className={`p-3.5 rounded-md text-xs font-mono-tabular border ${
                submitIsError
                  ? "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200"
                  : "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200"
              }`}
            >
              {submitMessage}
            </div>
          )}
        </FormSectionCard>
      </form>

      {/* Posted Journal Register (Append-Only, Read-Only) */}
      <section
        data-testid="journal-register-section"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden"
      >
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {isAr ? "سجل القيود اليومية المرحّلة" : "Posted Journal Register"}
          </h2>
          <div className="no-print flex flex-wrap items-center gap-2.5 text-sm w-full sm:w-auto">
            <div className="relative flex-1 sm:flex-none min-w-0">
              <label htmlFor="journal-reg-search" className="sr-only">
                {isAr ? "بحث في سجل القيود" : "Search journal register"}
              </label>
              <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
              <input
                id="journal-reg-search"
                type="search"
                data-testid="journal-register-search"
                value={regSearch}
                onChange={(e) => {
                  setRegSearch(e.target.value);
                  setRegOffset(0);
                }}
                placeholder={isAr ? "رقم المستند أو البيان..." : "Doc # or description..."}
                className="w-full sm:w-56 min-h-[44px] lg:min-h-[38px] ps-9 pe-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <label htmlFor="journal-reg-status" className="sr-only">
              {isAr ? "تصفية حسب الحالة" : "Filter by status"}
            </label>
            <select
              id="journal-reg-status"
              value={regStatus}
              onChange={(e) => {
                setRegStatus(e.target.value as "" | "posted" | "reversal" | "reversed");
                setRegOffset(0);
              }}
              className="min-h-[44px] lg:min-h-[38px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">{isAr ? "كل الحالات" : "All Statuses"}</option>
              <option value="posted">{isAr ? "مرحّل" : "Posted"}</option>
              <option value="reversed">{isAr ? "معكوس" : "Reversed"}</option>
              <option value="reversal">{isAr ? "قيد عكسي" : "Reversal"}</option>
            </select>
            <div className="relative">
              <button
                type="button"
                data-testid="journal-columns-btn"
                aria-expanded={colsMenuOpen}
                onClick={() => setColsMenuOpen((prev) => !prev)}
                className="min-h-[44px] lg:min-h-[38px] inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                <Columns3 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{isAr ? "الأعمدة" : "Columns"}</span>
              </button>
              {colsMenuOpen && (
                <div className="absolute z-30 mt-1.5 end-0 min-w-[170px] rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-2 space-y-1 text-xs">
                  {[
                    { key: "date", label: isAr ? "التاريخ" : "Date" },
                    { key: "desc", label: isAr ? "البيان" : "Description" },
                    { key: "debit", label: isAr ? "مدين (أساس)" : "Debit (Base)" },
                    { key: "status", label: isAr ? "الحالة" : "Status" },
                  ].map((col) => (
                    <label key={col.key} className="flex items-center gap-2 px-2 py-1 rounded hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!hiddenRegCols.has(col.key)}
                        onChange={() => toggleRegCol(col.key)}
                        className="rounded border-slate-300 text-[#155E59]"
                      />
                      <span>{col.label}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => void loadRegister()}
              disabled={!isOnline || regLoading || !apiClient}
              className="min-h-[44px] min-w-[44px] lg:min-h-[38px] lg:min-w-[38px] inline-flex items-center justify-center p-2 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
              aria-label={isAr ? "تحديث سجل القيود" : "Refresh journal register"}
            >
              <RefreshCw className={`w-4 h-4 ${regLoading ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        {regItems.length > 0 && (
          <div className="px-4 pt-3">
            <TableSummaryBar
              locale={locale}
              loadedCount={regItems.length}
              filteredCount={regItems.length}
              pageStart={regOffset + 1}
              pageEnd={Math.min(regOffset + regItems.length, regTotal || regItems.length)}
              isPartialServerSet={regTotal > regItems.length}
              amountLabel={isAr ? "إجمالي المدين (أساس)" : "Total Debit (Base)"}
              currencyAmounts={
                tenantContext.currencyCode
                  ? regItems.map((je) => ({
                      currencyCode: tenantContext.currencyCode,
                      minor: je.total_debit_base_minor,
                      scale: tenantContext.currencyScale,
                    }))
                  : undefined
              }
            />
          </div>
        )}

        {regLoading ? (
          <div className="p-4">
            <EmptyOrErrorState state="loading" locale={locale} testId="journal-register-loading" />
          </div>
        ) : regError ? (
          <div className="p-4">
            <EmptyOrErrorState
              state="error"
              locale={locale}
              errorMessage={regError}
              onRetry={() => void loadRegister()}
              testId="journal-register-error"
            />
          </div>
        ) : !aeId ? (
          <div className="p-4">
            <EmptyOrErrorState state="no_context" locale={locale} testId="journal-register-no-context" />
          </div>
        ) : regItems.length === 0 ? (
          <div className="p-4">
            <EmptyOrErrorState
              state="empty"
              locale={locale}
              isFiltered={Boolean(regSearch.trim() || regStatus)}
              onClearFilters={() => {
                setRegSearch("");
                setRegStatus("");
                setRegOffset(0);
              }}
              title={
                regSearch.trim() || regStatus
                  ? dict.stateFilteredEmptyTitle
                  : isAr
                    ? "لا توجد قيود مرحّلة بعد"
                    : "No posted journal entries yet"
              }
              testId="journal-register-empty"
            />
          </div>
        ) : (
          <ResponsiveDataList
            locale={locale}
            items={regItems}
            getKey={(je) => je.id}
            mobileListTestId="mobile-journal-register-list"
            className="p-3 md:p-0"
            renderCard={(je) => (
              <MobileRecordCard
                testId={`mobile-card-je-${je.id}`}
                title={je.description}
                subtitle={je.document_number}
                subtitleLtr
                badge={<DocumentStatusBadge status={je.status} locale={locale} />}
                highlightLabel={isAr ? "مدين (أساس)" : "Debit (Base)"}
                highlightAmount={formatAmountSafe(
                  je.total_debit_base_minor,
                  tenantContext.currencyScale,
                  tenantContext.currencyCode
                )}
                footer={
                  <div className="space-y-2">
                    <button
                      type="button"
                      data-testid={`mobile-card-je-detail-${je.id}`}
                      onClick={() => void openDetail(je.id)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold"
                    >
                      <Eye className="w-4 h-4" aria-hidden="true" />
                      <span>{isAr ? "عرض تفاصيل القيد" : "View Entry Detail"}</span>
                    </button>
                    {je.status === "posted" && !je.reversal_of_id && !je.reversed_by_id && (
                      <button
                        type="button"
                        data-testid={`mobile-card-je-reverse-${je.id}`}
                        onClick={() => handleOpenReversal(je)}
                        className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-rose-200 dark:border-rose-900/60 bg-rose-50/50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-xs font-semibold"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{isAr ? "عكس هذا القيد" : "Reverse Entry"}</span>
                      </button>
                    )}
                  </div>
                }
              >
                <MobileRecordField label={isAr ? "التاريخ" : "Date"} value={je.entry_date} ltr />
                <MobileRecordField
                  label={isAr ? "الإجمالي (وحدة صغرى)" : "Total (Minor)"}
                  value={je.total_debit_base_minor}
                  ltr
                />
              </MobileRecordCard>
            )}
            renderTable={() => (
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 text-xs">
                    <th className="py-2.5 px-3 text-start">{isAr ? "رقم القيد" : "Document #"}</th>
                    {!hiddenRegCols.has("date") && <th className="py-2.5 px-3 text-start">{isAr ? "التاريخ" : "Date"}</th>}
                    {!hiddenRegCols.has("desc") && <th className="py-2.5 px-3 text-start">{isAr ? "البيان" : "Description"}</th>}
                    {!hiddenRegCols.has("debit") && <th className="py-2.5 px-3 text-end">{isAr ? "مدين (أساس)" : "Debit (Base)"}</th>}
                    {!hiddenRegCols.has("status") && <th className="py-2.5 px-3 text-start">{isAr ? "الحالة" : "Status"}</th>}
                    <th className="py-2.5 px-3 text-end">{isAr ? "إجراءات" : "Actions"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {regItems.map((je) => (
                    <tr key={je.id}>
                      <td dir="ltr" className="py-2.5 px-3 font-mono-tabular font-semibold text-start">{je.document_number}</td>
                      {!hiddenRegCols.has("date") && <td dir="ltr" className="py-2.5 px-3 font-mono-tabular text-start">{je.entry_date}</td>}
                      {!hiddenRegCols.has("desc") && <td className="py-2.5 px-3">{je.description}</td>}
                      {!hiddenRegCols.has("debit") && <td dir="ltr" className="py-2.5 px-3 text-end font-mono-tabular">{je.total_debit_base_minor}</td>}
                      {!hiddenRegCols.has("status") && (
                        <td className="py-2.5 px-3">
                          <DocumentStatusBadge status={je.status} locale={locale} />
                        </td>
                      )}
                      <td className="py-2.5 px-3 text-end">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => void openDetail(je.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium"
                          >
                            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{isAr ? "التفاصيل" : "Detail"}</span>
                          </button>
                          {je.status === "posted" && !je.reversal_of_id && !je.reversed_by_id && (
                            <button
                              type="button"
                              data-testid={`journal-reverse-btn-${je.id}`}
                              onClick={() => handleOpenReversal(je)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-rose-200 dark:border-rose-900/60 bg-rose-50/50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-xs font-medium"
                            >
                              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{isAr ? "عكس" : "Reverse"}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          />
        )}

        {regTotal > regLimit && (
          <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="tabular-nums">{`${regOffset + 1} - ${Math.min(regOffset + regLimit, regTotal)} / ${regTotal}`}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={regOffset === 0}
                onClick={() => setRegOffset(Math.max(0, regOffset - regLimit))}
                className="px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 disabled:opacity-40"
              >
                {isAr ? "السابق" : "Prev"}
              </button>
              <button
                type="button"
                disabled={regOffset + regLimit >= regTotal}
                onClick={() => setRegOffset(regOffset + regLimit)}
                className="px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 disabled:opacity-40"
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
          className="bg-white dark:bg-slate-900 border border-[#155E59]/40 rounded-lg p-5 space-y-4 text-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="font-bold text-base font-mono-tabular" dir="ltr">
                {detail.document_number} — {detail.entry_date}
              </h3>
              <DocumentStatusBadge status={detail.status} locale={locale} />
            </div>
            <div className="flex items-center gap-2">
              {detail.status === "posted" && !detail.reversal_of_id && !detail.reversed_by_id && (
                <button
                  type="button"
                  data-testid={`journal-detail-reverse-btn-${detail.id}`}
                  onClick={() => handleOpenReversal(detail)}
                  className="px-3 py-1.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{isAr ? "عكس هذا القيد" : "Reverse Entry"}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setDetail(null)}
                className="px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {isAr ? "إغلاق" : "Close"}
              </button>
            </div>
          </div>
          <p className="text-slate-600 dark:text-slate-300">{detail.description}</p>
          {(detail.reversal_of_id || detail.reversed_by_id) && (
            <div className="flex flex-wrap gap-3 text-xs">
              {detail.reversal_of_id && (
                <button
                  type="button"
                  onClick={() => void openDetail(detail.reversal_of_id!)}
                  className="text-[#155E59] dark:text-teal-400 font-semibold underline"
                >
                  {isAr ? "عرض القيد الأصلي المعكوس" : "View Original Reversed Entry"}
                </button>
              )}
              {detail.reversed_by_id && (
                <button
                  type="button"
                  onClick={() => void openDetail(detail.reversed_by_id!)}
                  className="text-amber-700 dark:text-amber-300 font-semibold underline"
                >
                  {isAr
                    ? `معكوس بواسطة: ${detail.reversed_by_document_number ?? detail.reversed_by_id}`
                    : `Reversed by: ${detail.reversed_by_document_number ?? detail.reversed_by_id}`}
                </button>
              )}
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-xs">
                  <th className="py-2 px-2 text-start">#</th>
                  <th className="py-2 px-2 text-start">{isAr ? "الحساب" : "Account"}</th>
                  <th className="py-2 px-2 text-start">{isAr ? "العملة" : "CCY"}</th>
                  <th className="py-2 px-2 text-end">{isAr ? "المبلغ" : "Amount"}</th>
                  <th className="py-2 px-2 text-end">{isAr ? "بالأساس" : "Base Amount"}</th>
                  <th className="py-2 px-2 text-start">{isAr ? "ملاحظة" : "Memo"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {detail.lines.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2 px-2 font-mono-tabular">{l.line_no}</td>
                    <td className="py-2 px-2">{l.account_code} - {l.account_name}</td>
                    <td className="py-2 px-2 font-mono-tabular">{l.currency_code}</td>
                    <td dir="ltr" className="py-2 px-2 text-end font-mono-tabular">{l.amount_minor}</td>
                    <td dir="ltr" className="py-2 px-2 text-end font-mono-tabular font-semibold">{l.base_amount_minor}</td>
                    <td className="py-2 px-2">{l.memo}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Journal Reversal Confirmation Modal */}
      {reversalTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="bg-white dark:bg-slate-900 rounded-lg max-w-md w-full p-5 space-y-4 border border-slate-200 dark:border-slate-800 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base text-slate-900 dark:text-white flex items-center gap-2">
                <RotateCcw className="w-4 h-4 text-rose-600" />
                <span>{isAr ? "عكس القيد المحاسبي" : "Reverse Journal Entry"}</span>
              </h3>
              <button
                type="button"
                onClick={() => setReversalTarget(null)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-xs font-semibold px-2 py-1"
              >
                ✕
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {isAr
                ? `سيتم إنشاء قيد عكسي مباشر ومطابق تماماً للقيد (${reversalTarget.document_number}) لعكس أثره المالي في الأستاذ العام.`
                : `This will create an exact mirror reversal entry for (${reversalTarget.document_number}) in the general ledger.`}
            </p>
            <form onSubmit={handleConfirmReversal} className="space-y-3">
              <div>
                <label htmlFor="reversal-date-input" className="block text-xs font-semibold mb-1">
                  {isAr ? "تاريخ القيد العكسي *" : "Reversal Date *"}
                </label>
                <input
                  id="reversal-date-input"
                  data-testid="reversal-date-input"
                  type="date"
                  required
                  value={reversalDate}
                  onChange={(e) => setReversalDate(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-tabular"
                />
              </div>
              <div>
                <label htmlFor="reversal-reason-input" className="block text-xs font-semibold mb-1">
                  {isAr ? "سبب العكس (البيان) *" : "Reason / Memo *"}
                </label>
                <input
                  id="reversal-reason-input"
                  data-testid="reversal-reason-input"
                  type="text"
                  required
                  minLength={3}
                  value={reversalReason}
                  onChange={(e) => setReversalReason(e.target.value)}
                  placeholder={isAr ? "سبب عكس القيد" : "Reason for reversing"}
                  className="w-full min-h-[44px] px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              {reversalMessage && (
                <div className="p-2.5 rounded text-xs bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-mono-tabular">
                  {reversalMessage}
                </div>
              )}
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={reversing}
                  onClick={() => setReversalTarget(null)}
                  className="min-h-[44px] px-4 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700"
                >
                  {isAr ? "إلغاء" : "Cancel"}
                </button>
                <button
                  type="submit"
                  data-testid="confirm-reversal-submit-btn"
                  disabled={reversing || !reversalReason.trim() || !reversalDate}
                  className="min-h-[44px] px-4 py-2 text-xs rounded-md bg-rose-600 hover:bg-rose-700 text-white font-semibold disabled:opacity-40"
                >
                  {reversing ? (isAr ? "جارٍ الترحيل..." : "Reversing...") : (isAr ? "تأكيد العكس" : "Confirm Reversal")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Live Trial Balance Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {dict.trialBalanceHeading}
          </h2>
          <div className="no-print flex items-start gap-2">
            <ActionHintButton
              type="button"
              testId="trial-balance-export-btn"
              onClick={handleExportTrialBalanceCsv}
              disabled={trialBalanceRows.length === 0}
              disabledReason={trialBalanceRows.length === 0 ? dict.reasonNoDataToExport : null}
              wrapperClassName="inline-flex flex-col items-end gap-0.5"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{dict.exportCsvBtn}</span>
            </ActionHintButton>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{dict.printBtn}</span>
            </button>
          </div>
        </div>

        {!aeId ? (
          <div className="p-4">
            <EmptyOrErrorState state="no_context" locale={locale} testId="trial-balance-no-context" />
          </div>
        ) : trialBalanceRows.length === 0 ? (
          <div className="p-4">
            <EmptyOrErrorState
              state="empty"
              locale={locale}
              title={dict.noDataEmptyTitle}
              description={dict.noDataEmptyBody}
              testId="trial-balance-empty"
            />
          </div>
        ) : (
          <ResponsiveDataList
            locale={locale}
            items={trialBalanceRows}
            getKey={(row) => row.account_id}
            mobileListTestId="mobile-trial-balance-list"
            className="p-3 md:p-0"
            renderCard={(row) => (
              <MobileRecordCard
                testId={`mobile-card-tb-${row.account_id}`}
                title={row.account_name}
                subtitle={row.account_code}
                subtitleLtr
                highlightLabel={isAr ? "الصافي" : "Net Balance"}
                highlightAmount={
                  tenantContext.currencyScale !== null && tenantContext.currencyCode
                    ? formatMinorBigInt(
                        row.net_minor,
                        tenantContext.currencyScale,
                        tenantContext.currencyCode
                      )
                    : row.net_minor
                }
              >
                <MobileRecordField
                  label={isAr ? "إجمالي مدين" : "Total Debit"}
                  value={
                    tenantContext.currencyScale !== null
                      ? formatMinorBigInt(row.total_debit_minor, tenantContext.currencyScale)
                      : row.total_debit_minor
                  }
                  ltr
                />
                <MobileRecordField
                  label={isAr ? "إجمالي دائن" : "Total Credit"}
                  value={
                    tenantContext.currencyScale !== null
                      ? formatMinorBigInt(row.total_credit_minor, tenantContext.currencyScale)
                      : row.total_credit_minor
                  }
                  ltr
                />
              </MobileRecordCard>
            )}
            renderTable={() => (
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 text-xs">
                    <th className="py-2.5 px-4 text-start">{isAr ? "الرمز" : "Code"}</th>
                    <th className="py-2.5 px-4 text-start">{isAr ? "الحساب" : "Account"}</th>
                    <th className="py-2.5 px-4 text-end">{isAr ? "إجمالي مدين" : "Total Debit"}</th>
                    <th className="py-2.5 px-4 text-end">{isAr ? "إجمالي دائن" : "Total Credit"}</th>
                    <th className="py-2.5 px-4 text-end">{isAr ? "الصافي" : "Net Balance"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {trialBalanceRows.map((row) => (
                    <tr key={row.account_id}>
                      <td dir="ltr" className="py-2.5 px-4 font-mono-tabular font-semibold text-start">
                        {row.account_code}
                      </td>
                      <td className="py-2.5 px-4">{row.account_name}</td>
                      <td dir="ltr" className="py-2.5 px-4 text-end font-mono-tabular">
                        {tenantContext.currencyScale !== null
                          ? formatMinorBigInt(row.total_debit_minor, tenantContext.currencyScale)
                          : row.total_debit_minor}
                      </td>
                      <td dir="ltr" className="py-2.5 px-4 text-end font-mono-tabular">
                        {tenantContext.currencyScale !== null
                          ? formatMinorBigInt(row.total_credit_minor, tenantContext.currencyScale)
                          : row.total_credit_minor}
                      </td>
                      <td dir="ltr" className="py-2.5 px-4 text-end font-mono-tabular font-semibold">
                        {tenantContext.currencyScale !== null && tenantContext.currencyCode
                          ? formatMinorBigInt(
                              row.net_minor,
                              tenantContext.currencyScale,
                              tenantContext.currencyCode
                            )
                          : row.net_minor}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          />
        )}
      </section>
    </div>
  );
};
