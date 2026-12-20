import React, { useMemo, useState } from "react";
import { AlertTriangle, Plus, Receipt, RotateCcw, Trash2 } from "lucide-react";
import {
  formatDomainCodeLabel,
  getDictionary,
  type LocaleCode,
} from "../../domain/i18n";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import type {
  Batch3BankAccount,
  Batch3CashAccount,
  Batch3ExpenseClaim,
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
  resolveCurrencyScale,
  resolveDefaultPeriodDate,
  useBusyAction,
  type Batch3Feedback,
} from "./Batch3Shared";

interface ExpenseClaimsViewProps {
  readonly locale: LocaleCode;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly entityContext: EntityContextData | null;
  readonly apiClient: MizanWebApiClient;
  readonly expenses: readonly Batch3ExpenseClaim[];
  readonly cashAccounts: readonly Batch3CashAccount[];
  readonly bankAccounts: readonly Batch3BankAccount[];
  readonly isLoading?: boolean;
  readonly loadError?: string | null;
  readonly onRefreshAll: () => Promise<void>;
}

interface DraftExpenseLine {
  expense_account_id: string;
  description: string;
  receipt_reference: string;
  amount_minor: string;
  tax_rate_id: string;
  tax_minor: string;
}

const PAGE_SIZE = 20;

export const ExpenseClaimsView: React.FC<ExpenseClaimsViewProps> = ({
  locale,
  isOnline,
  tenantContext,
  entityContext,
  apiClient,
  expenses,
  cashAccounts,
  bankAccounts,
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
  const openPeriods = useMemo(
    () => (entityContext?.fiscal_periods ?? []).filter((p) => p.status === "open"),
    [entityContext]
  );
  const defaultPeriodId = tenantContext.fiscalPeriodId || openPeriods[0]?.id || "";
  const defaultDate = resolveDefaultPeriodDate(entityContext, defaultPeriodId);

  const expenseAccounts = useMemo(
    () => (entityContext?.ledger_accounts ?? []).filter((a) => a.is_postable && a.account_class === "expense"),
    [entityContext]
  );
  const taxRates = entityContext?.tax_rates ?? [];
  const currencies = entityContext?.currencies ?? [];

  const [periodId, setPeriodId] = useState("");
  const [expenseDate, setExpenseDate] = useState("");
  const [payeeName, setPayeeName] = useState("");
  const [paySource, setPaySource] = useState<"cash" | "bank" | "payable">("payable");
  const [cashAccId, setCashAccId] = useState("");
  const [bankAccId, setBankAccId] = useState("");
  const [currencyCode, setCurrencyCode] = useState("");
  const [exchangeRate, setExchangeRate] = useState("1.000000");
  const [description, setDescription] = useState("");
  const [submitNow, setSubmitNow] = useState(true);
  const [lines, setLines] = useState<DraftExpenseLine[]>([
    {
      expense_account_id: "",
      description: "",
      receipt_reference: "",
      amount_minor: "",
      tax_rate_id: "",
      tax_minor: "0",
    },
  ]);

  const [reimburseBankId, setReimburseBankId] = useState("");
  const [actionReason, setActionReason] = useState("");

  // Filters & pagination
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [sortOrder, setSortOrder] = useState("date_desc");
  const [page, setPage] = useState(1);

  const statusOptions = useMemo(
    () => Array.from(new Set(expenses.map((ex) => ex.status).filter(Boolean))).sort(),
    [expenses]
  );

  const filteredExpenses = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = expenses.filter((ex) => {
      if (statusFilter && ex.status !== statusFilter) return false;
      if (!q) return true;
      return (
        ex.document_number.toLowerCase().includes(q) ||
        ex.payee_name.toLowerCase().includes(q) ||
        ex.expense_date.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) =>
      sortOrder === "date_asc"
        ? a.expense_date.localeCompare(b.expense_date)
        : b.expense_date.localeCompare(a.expense_date)
    );
  }, [expenses, search, statusFilter, sortOrder]);

  const pagedExpenses = useMemo(
    () => filteredExpenses.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filteredExpenses, page]
  );

  const disabledReasonCommon = !isOnline
    ? dict.reasonOffline
    : !hasContext
      ? dict.reasonNoEntity
      : busy
        ? dict.reasonBusy
        : null;

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-slate-200 dark:border-slate-800">
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
          <Receipt className="w-5 h-5 text-[#155E59]" />
          <span>
            {isAr
              ? "المصروفات التشغيلية والمطالبات"
              : "Operating Expenses & Reimbursements"}
          </span>
        </h1>
        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
          {isAr
            ? "دورة الاعتماد الثنائية، الضريبة المستردة وغير المستردة، كشف التكرار، السداد والاسترداد أو العكس المستقل."
            : "Multi-line claims, dual approval, recoverable vs non-recoverable tax, duplicate warnings, reimbursement & reversal."}
        </p>
      </div>

      <Batch3FeedbackBanner feedback={feedback} />

      {hasPerm(tenantContext, "expense_claim.submit") && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const payload: Record<string, unknown> = {
              fiscal_period_id: periodId || defaultPeriodId,
              expense_date: expenseDate || defaultDate,
              payee_name: payeeName.trim(),
              payment_source_type: paySource,
              currency_code: currencyCode || baseCurrency,
              exchange_rate: exchangeRate.trim(),
              description: description.trim(),
              submit_immediately: submitNow,
              lines: lines.map((l) => ({
                expense_account_id: l.expense_account_id,
                description: l.description.trim(),
                receipt_reference: l.receipt_reference.trim() || undefined,
                amount_minor: l.amount_minor.trim(),
                tax_rate_id: l.tax_rate_id || undefined,
                tax_minor: l.tax_minor.trim() || "0",
              })),
            };
            if (paySource === "cash") payload.cash_account_id = cashAccId || cashAccounts[0]?.id;
            if (paySource === "bank") payload.bank_account_id = bankAccId || bankAccounts[0]?.id;

            const ok = await runAction(
              () => apiClient.createExpense(aeId, payload),
              isAr ? "تم حفظ مطالبة المصروف بنجاح" : "Expense claim created"
            );
            if (ok) {
              setPayeeName("");
              setDescription("");
              setLines([
                {
                  expense_account_id: expenseAccounts[0]?.id ?? "",
                  description: "",
                  receipt_reference: "",
                  amount_minor: "",
                  tax_rate_id: "",
                  tax_minor: "0",
                },
              ]);
            }
          }}
          className="space-y-4"
        >
          <FormSectionCard
            title={isAr ? "إنشاء مطالبة مصروف جديدة" : "New Expense Claim"}
            subtitle={
              isAr
                ? "أدخل المستفيد ومصدر السداد وبنود المصروف مع الضريبة."
                : "Specify payee, payment source, and tax-aware expense lines."
            }
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label htmlFor="expense-period-select" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? "الفترة المالية" : "Fiscal Period"}
                </label>
                <select
                  id="expense-period-select"
                  data-testid="expense-period-select"
                  value={periodId || defaultPeriodId}
                  onChange={(e) => setPeriodId(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {openPeriods.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.period_code}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="expense-date-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? "تاريخ المصروف" : "Expense Date"}
                </label>
                <input
                  id="expense-date-input"
                  type="date"
                  dir="ltr"
                  data-testid="expense-date-input"
                  value={expenseDate || defaultDate}
                  onChange={(e) => setExpenseDate(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label htmlFor="expense-payee-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? "اسم المستفيد" : "Payee Name"}
                </label>
                <input
                  id="expense-payee-input"
                  data-testid="expense-payee-input"
                  required
                  value={payeeName}
                  onChange={(e) => setPayeeName(e.target.value)}
                  placeholder={isAr ? "اسم المستفيد" : "Payee Name"}
                  className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label htmlFor="expense-source-select" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? "مصدر السداد" : "Payment Source"}
                </label>
                <select
                  id="expense-source-select"
                  data-testid="expense-source-select"
                  value={paySource}
                  onChange={(e) => setPaySource(e.target.value as typeof paySource)}
                  className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="payable">{formatDomainCodeLabel("payable", locale)}</option>
                  <option value="cash">{formatDomainCodeLabel("cash", locale)}</option>
                  <option value="bank">{formatDomainCodeLabel("bank", locale)}</option>
                </select>
              </div>

              {paySource === "cash" && (
                <div>
                  <label htmlFor="expense-cash-account" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {isAr ? "حساب الصندوق" : "Cash Account"}
                  </label>
                  <select
                    id="expense-cash-account"
                    value={cashAccId || cashAccounts[0]?.id || ""}
                    onChange={(e) => setCashAccId(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {cashAccounts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} - {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {paySource === "bank" && (
                <div>
                  <label htmlFor="expense-bank-account" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {isAr ? "الحساب البنكي" : "Bank Account"}
                  </label>
                  <select
                    id="expense-bank-account"
                    value={bankAccId || bankAccounts[0]?.id || ""}
                    onChange={(e) => setBankAccId(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {bankAccounts.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.code} - {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label htmlFor="expense-currency-select" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? "العملة" : "Currency"}
                </label>
                <select
                  id="expense-currency-select"
                  data-testid="expense-currency-select"
                  value={currencyCode || baseCurrency}
                  onChange={(e) => setCurrencyCode(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {currencies.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="expense-rate-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? "سعر الصرف" : "Exchange Rate"}
                </label>
                <input
                  id="expense-rate-input"
                  data-testid="expense-rate-input"
                  dir="ltr"
                  value={exchangeRate}
                  onChange={(e) => setExchangeRate(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="expense-desc-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? "البيان العام للمصروف" : "Claim Description"}
                </label>
                <input
                  id="expense-desc-input"
                  data-testid="expense-desc-input"
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={isAr ? "البيان العام للمصروف" : "Claim Description"}
                  className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
          </FormSectionCard>

          {/* Lines */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">
                {isAr ? "بنود المصروف" : "Expense Lines"}
              </span>
              <button
                type="button"
                data-testid="expense-add-line-btn"
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    {
                      expense_account_id: expenseAccounts[0]?.id ?? "",
                      description: "",
                      receipt_reference: "",
                      amount_minor: "",
                      tax_rate_id: "",
                      tax_minor: "0",
                    },
                  ])
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isAr ? "إضافة بند" : "Add Line"}</span>
              </button>
            </div>

            {lines.map((line, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-6 gap-2 items-center">
                <select
                  required
                  data-testid={`expense-line-account-${idx}`}
                  value={line.expense_account_id}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, expense_account_id: e.target.value } : item
                      )
                    )
                  }
                  className="px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">{isAr ? "حساب المصروف..." : "Expense Account..."}</option>
                  {expenseAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} - {a.name}
                    </option>
                  ))}
                </select>
                <input
                  required
                  data-testid={`expense-line-desc-${idx}`}
                  value={line.description}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, description: e.target.value } : item
                      )
                    )
                  }
                  placeholder={isAr ? "وصف البند" : "Line description"}
                  className="px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  data-testid={`expense-line-ref-${idx}`}
                  dir="ltr"
                  value={line.receipt_reference}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, receipt_reference: e.target.value } : item
                      )
                    )
                  }
                  placeholder={isAr ? "مرجع الإيصال" : "Receipt Ref"}
                  className="px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  required
                  dir="ltr"
                  inputMode="numeric"
                  data-testid={`expense-line-amount-${idx}`}
                  value={line.amount_minor}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, amount_minor: e.target.value } : item
                      )
                    )
                  }
                  placeholder={isAr ? "المبلغ (وحدة صغرى)" : "Amount minor"}
                  className="px-2.5 py-1.5 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <select
                  data-testid={`expense-line-taxrate-${idx}`}
                  value={line.tax_rate_id}
                  onChange={(e) =>
                    setLines((prev) =>
                      prev.map((item, i) =>
                        i === idx ? { ...item, tax_rate_id: e.target.value } : item
                      )
                    )
                  }
                  className="px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">{isAr ? "بدون ضريبة" : "No Tax Rate"}</option>
                  {taxRates.map((tr) => (
                    <option key={tr.id} value={tr.id}>
                      {tr.code} (
                      {tr.is_input_recoverable
                        ? isAr
                          ? "مستردة"
                          : "Recoverable"
                        : isAr
                          ? "غير مستردة"
                          : "Non-Recoverable"}
                      )
                    </option>
                  ))}
                </select>
                <div className="flex gap-1.5">
                  <input
                    dir="ltr"
                    inputMode="numeric"
                    data-testid={`expense-line-tax-${idx}`}
                    value={line.tax_minor}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, tax_minor: e.target.value } : item
                        )
                      )
                    }
                    placeholder={isAr ? "الضريبة (وحدة صغرى)" : "Tax minor"}
                    className="flex-1 px-2.5 py-1.5 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  {lines.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label={isAr ? "حذف البند" : "Remove line"}
                      className="p-1.5 rounded text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                data-testid="expense-submit-now"
                checked={submitNow}
                onChange={(e) => setSubmitNow(e.target.checked)}
              />
              <span>{isAr ? "إرسال للاعتماد مباشرة" : "Submit Immediately"}</span>
            </label>
            <ActionHintButton
              type="submit"
              testId="create-expense-btn"
              disabled={!isOnline || busy || !hasContext}
              disabledReason={disabledReasonCommon}
              wrapperClassName="inline-flex flex-col items-stretch sm:items-end gap-0.5 w-full sm:w-auto"
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[36px] px-4 py-2 rounded bg-[#155E59] hover:bg-[#0F4C48] disabled:opacity-40 text-white text-xs font-semibold"
            >
              {isAr ? "حفظ المطالبة" : "Save Expense Claim"}
            </ActionHintButton>
          </div>
        </form>
      )}

      {/* Claims Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">
            {isAr ? "قائمة مطالبات المصروفات" : "Expense Claims Register"}
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <select
              data-testid="reimburse-bank-select"
              value={reimburseBankId || bankAccounts[0]?.id || ""}
              onChange={(e) => setReimburseBankId(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {bankAccounts.map((b) => (
                <option key={b.id} value={b.id}>
                  {isAr ? `بنك التعويض: ${b.code}` : `Reimburse Bank: ${b.code}`}
                </option>
              ))}
            </select>
            <input
              value={actionReason}
              onChange={(e) => setActionReason(e.target.value)}
              placeholder={isAr ? "سبب الرفض أو العكس..." : "Reject / Reversal reason..."}
              className="px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
        </div>

        <InlineImpactNote
          tone="info"
          text={
            isAr
              ? "الترحيل والتعويض يثبّتان المصروف في الأستاذ العام؛ يُرجى مراجعة حساب البنك والضريبة المستردة قبل التنفيذ."
              : "Posting and reimbursement record permanent ledger entries; verify bank account and recoverable tax first."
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
            { value: "date_desc", label: isAr ? "الأحدث أولاً" : "Newest first" },
            { value: "date_asc", label: isAr ? "الأقدم أولاً" : "Oldest first" },
          ]}
          sortValue={sortOrder}
          onSortChange={setSortOrder}
          hasActiveFilters={Boolean(search.trim() || statusFilter)}
          onClearFilters={() => {
            setSearch("");
            setStatusFilter("");
            setPage(1);
          }}
        />

        {expenses.length > 0 && (
          <TableSummaryBar
            locale={locale}
            loadedCount={expenses.length}
            filteredCount={filteredExpenses.length}
            pageStart={(page - 1) * PAGE_SIZE + 1}
            pageEnd={Math.min(page * PAGE_SIZE, filteredExpenses.length)}
            amountLabel={isAr ? "إجمالي المطالبات" : "Claims Total"}
            currencyAmounts={filteredExpenses.map((ex) => ({
              currencyCode: ex.currency_code,
              minor: ex.total_minor,
              scale: resolveCurrencyScale(entityContext, tenantContext, ex.currency_code),
            }))}
          />
        )}

        {isLoading ? (
          <EmptyOrErrorState state="loading" locale={locale} testId="expenses-loading" />
        ) : loadError ? (
          <EmptyOrErrorState
            state="error"
            locale={locale}
            errorMessage={loadError}
            onRetry={() => void onRefreshAll()}
            testId="expenses-error"
          />
        ) : !hasContext ? (
          <EmptyOrErrorState state="no_context" locale={locale} testId="expenses-no-context" />
        ) : filteredExpenses.length === 0 ? (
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
                  ? "لا توجد مطالبات مصروفات بعد"
                  : "No expense claims yet"
            }
            description={
              search.trim() || statusFilter
                ? dict.stateFilteredEmptyBody
                : isAr
                  ? "أضف أول مطالبة مصروف أعلاه لتظهر في السجل ودورة الاعتماد."
                  : "Submit your first expense claim above to start the approval workflow."
            }
            testId="expenses-empty"
          />
        ) : (
          <div>
            <ResponsiveDataList
              items={pagedExpenses}
              getKey={(ex) => ex.id}
              tableContent={
                <table className="w-full text-xs border-collapse">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="py-2 px-3 text-start">{dict.colDocNumber}</th>
                      <th className="py-2 px-3 text-start">{dict.colDate}</th>
                      <th className="py-2 px-3 text-start">{isAr ? "المستفيد" : "Payee"}</th>
                      <th className="py-2 px-3 text-start">{dict.colStatus}</th>
                      <th className="py-2 px-3 text-end">{dict.colTotal}</th>
                      <th className="py-2 px-3 text-end">{isAr ? "ضريبة مستردة" : "Rec. Tax"}</th>
                      <th className="py-2 px-3 text-end">{dict.colActions}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {pagedExpenses.map((ex) => (
                      <tr key={ex.id}>
                        <td className="py-2 px-3 font-mono-tabular font-semibold">
                          <span dir="ltr">{ex.document_number}</span>
                          {ex.duplicate_warning && (
                            <span
                              className="ms-1.5 inline-flex items-center gap-0.5 text-amber-600"
                              title={isAr ? "تحذير: احتمال تكرار مطالبة" : "Potential Duplicate"}
                            >
                              <AlertTriangle className="w-3.5 h-3.5" />
                            </span>
                          )}
                        </td>
                        <td dir="ltr" className="py-2 px-3 font-mono-tabular text-start">
                          {ex.expense_date}
                        </td>
                        <td className="py-2 px-3">{ex.payee_name}</td>
                        <td className="py-2 px-3">
                          <DocumentStatusBadge status={ex.status} locale={locale} />
                        </td>
                        <td dir="ltr" className="py-2 px-3 text-end font-mono-tabular">
                          {formatMoneySafe(
                            ex.total_minor,
                            resolveCurrencyScale(entityContext, tenantContext, ex.currency_code),
                            ex.currency_code
                          )}
                        </td>
                        <td dir="ltr" className="py-2 px-3 text-end font-mono-tabular">
                          {formatMoneySafe(
                            ex.recoverable_tax_minor,
                            resolveCurrencyScale(entityContext, tenantContext, ex.currency_code),
                            ex.currency_code
                          )}
                        </td>
                        <td className="py-2 px-3 text-end">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {ex.status === "draft" && hasPerm(tenantContext, "expense_claim.submit") && (
                              <ActionHintButton
                                type="button"
                                disabled={!isOnline || busy}
                                disabledReason={disabledReasonCommon}
                                wrapperClassName="inline-flex flex-col items-end gap-0.5"
                                onClick={() =>
                                  void runAction(
                                    () => apiClient.transitionExpense(aeId, ex.id, { action: "submit" }),
                                    isAr ? `تم إرسال ${ex.document_number}` : `${ex.document_number} submitted`
                                  )
                                }
                                className="px-2 py-1 rounded bg-slate-700 text-white disabled:opacity-40 text-[11px] font-semibold"
                              >
                                {dict.actionSubmit}
                              </ActionHintButton>
                            )}
                            {ex.status === "submitted" &&
                              hasPerm(tenantContext, "expense_claim.approve") && (
                                <>
                                  <ActionHintButton
                                    type="button"
                                    testId={`approve-expense-${ex.document_number}`}
                                    disabled={!isOnline || busy}
                                    disabledReason={disabledReasonCommon}
                                    wrapperClassName="inline-flex flex-col items-end gap-0.5"
                                    onClick={() =>
                                      void runAction(
                                        () =>
                                          apiClient.transitionExpense(aeId, ex.id, {
                                            action: "approve",
                                          }),
                                        isAr ? `تم اعتماد ${ex.document_number}` : `${ex.document_number} approved`
                                      )
                                    }
                                    className="px-2 py-1 rounded bg-[#155E59] text-white disabled:opacity-40 text-[11px] font-semibold"
                                  >
                                    {dict.actionApprove}
                                  </ActionHintButton>
                                  <ActionHintButton
                                    type="button"
                                    testId={`reject-expense-${ex.document_number}`}
                                    disabled={!isOnline || busy}
                                    disabledReason={disabledReasonCommon}
                                    wrapperClassName="inline-flex flex-col items-end gap-0.5"
                                    onClick={() =>
                                      void runAction(
                                        () =>
                                          apiClient.transitionExpense(aeId, ex.id, {
                                            action: "reject",
                                            reason: actionReason.trim() || "Rejected",
                                          }),
                                        isAr ? `تم رفض ${ex.document_number}` : `${ex.document_number} rejected`
                                      )
                                    }
                                    className="px-2 py-1 rounded border border-rose-300 text-rose-700 dark:text-rose-300 disabled:opacity-40 text-[11px] font-semibold"
                                  >
                                    {dict.actionReject}
                                  </ActionHintButton>
                                </>
                              )}
                            {ex.status === "approved" && hasPerm(tenantContext, "journal_entry.post") && (
                              <ActionHintButton
                                type="button"
                                testId={`post-expense-${ex.document_number}`}
                                disabled={!isOnline || busy}
                                disabledReason={disabledReasonCommon}
                                wrapperClassName="inline-flex flex-col items-end gap-0.5"
                                onClick={() =>
                                  void runAction(
                                    () =>
                                      apiClient.transitionExpense(aeId, ex.id, {
                                        action: "post",
                                        confirm_post: true,
                                      }),
                                    isAr ? `تم ترحيل ${ex.document_number}` : `${ex.document_number} posted`
                                  )
                                }
                                className="px-2 py-1 rounded bg-indigo-700 text-white disabled:opacity-40 text-[11px] font-semibold"
                              >
                                {dict.actionPost}
                              </ActionHintButton>
                            )}
                            {ex.status === "posted" &&
                              ex.payment_source_type === "payable" &&
                              hasPerm(tenantContext, "expense_claim.reimburse") && (
                                <ActionHintButton
                                  type="button"
                                  testId={`reimburse-expense-${ex.document_number}`}
                                  disabled={!isOnline || busy}
                                  disabledReason={disabledReasonCommon}
                                  wrapperClassName="inline-flex flex-col items-end gap-0.5"
                                  onClick={() =>
                                    void runAction(
                                      () =>
                                        apiClient.reimburseExpense(aeId, ex.id, {
                                          fiscal_period_id: ex.fiscal_period_id,
                                          reimbursement_date: defaultDate,
                                          payment_source_type: "bank",
                                          bank_account_id: reimburseBankId || bankAccounts[0]?.id,
                                          exchange_rate: ex.exchange_rate,
                                        }),
                                      isAr
                                        ? `تم تعويض وسداد ${ex.document_number}`
                                        : `${ex.document_number} reimbursed`
                                    )
                                  }
                                  className="px-2 py-1 rounded bg-emerald-700 text-white disabled:opacity-40 text-[11px] font-semibold"
                                >
                                  {dict.actionReimburse}
                                </ActionHintButton>
                              )}
                            {(ex.status === "posted" || ex.status === "reimbursed") &&
                              !ex.reversal_of_id &&
                              hasPerm(tenantContext, "journal_entry.reverse") && (
                                <ActionHintButton
                                  type="button"
                                  testId={`reverse-expense-${ex.document_number}`}
                                  disabled={!isOnline || busy}
                                  disabledReason={disabledReasonCommon}
                                  wrapperClassName="inline-flex flex-col items-end gap-0.5"
                                  onClick={() =>
                                    void runAction(
                                      () =>
                                        apiClient.reverseExpense(aeId, ex.id, {
                                          reversal_date: defaultDate,
                                          reason: actionReason.trim() || "Expense reversal",
                                        }),
                                      isAr ? `تم عكس ${ex.document_number}` : `${ex.document_number} reversed`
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
              renderMobileCard={(ex) => (
                <MobileRecordCard
                  testId={`mobile-card-expense-${ex.document_number}`}
                  title={
                    <span className="inline-flex items-center gap-1.5">
                      <span dir="ltr" className="font-mono-tabular">
                        {ex.document_number}
                      </span>
                      {ex.duplicate_warning && (
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                      )}
                    </span>
                  }
                  subtitle={ex.payee_name}
                  badge={<DocumentStatusBadge status={ex.status} locale={locale} />}
                  footer={
                    <>
                      {ex.status === "draft" && hasPerm(tenantContext, "expense_claim.submit") && (
                        <button
                          type="button"
                          disabled={!isOnline || busy}
                          onClick={() =>
                            void runAction(
                              () => apiClient.transitionExpense(aeId, ex.id, { action: "submit" }),
                              isAr ? `تم إرسال ${ex.document_number}` : `${ex.document_number} submitted`
                            )
                          }
                          className="min-h-[44px] px-3 rounded bg-slate-700 text-white text-xs font-semibold disabled:opacity-40"
                        >
                          {dict.actionSubmit}
                        </button>
                      )}
                      {ex.status === "submitted" && hasPerm(tenantContext, "expense_claim.approve") && (
                        <>
                          <button
                            type="button"
                            disabled={!isOnline || busy}
                            onClick={() =>
                              void runAction(
                                () => apiClient.transitionExpense(aeId, ex.id, { action: "approve" }),
                                isAr ? `تم اعتماد ${ex.document_number}` : `${ex.document_number} approved`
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
                                  apiClient.transitionExpense(aeId, ex.id, {
                                    action: "reject",
                                    reason: actionReason.trim() || "Rejected",
                                  }),
                                isAr ? `تم رفض ${ex.document_number}` : `${ex.document_number} rejected`
                              )
                            }
                            className="min-h-[44px] px-3 rounded border border-rose-300 text-rose-700 dark:text-rose-300 text-xs font-semibold disabled:opacity-40"
                          >
                            {dict.actionReject}
                          </button>
                        </>
                      )}
                      {ex.status === "approved" && hasPerm(tenantContext, "journal_entry.post") && (
                        <button
                          type="button"
                          disabled={!isOnline || busy}
                          onClick={() =>
                            void runAction(
                              () =>
                                apiClient.transitionExpense(aeId, ex.id, {
                                  action: "post",
                                  confirm_post: true,
                                }),
                              isAr ? `تم ترحيل ${ex.document_number}` : `${ex.document_number} posted`
                            )
                          }
                          className="min-h-[44px] px-3 rounded bg-indigo-700 text-white text-xs font-semibold disabled:opacity-40"
                        >
                          {dict.actionPost}
                        </button>
                      )}
                      {ex.status === "posted" &&
                        ex.payment_source_type === "payable" &&
                        hasPerm(tenantContext, "expense_claim.reimburse") && (
                          <button
                            type="button"
                            disabled={!isOnline || busy}
                            onClick={() =>
                              void runAction(
                                () =>
                                  apiClient.reimburseExpense(aeId, ex.id, {
                                    fiscal_period_id: ex.fiscal_period_id,
                                    reimbursement_date: defaultDate,
                                    payment_source_type: "bank",
                                    bank_account_id: reimburseBankId || bankAccounts[0]?.id,
                                    exchange_rate: ex.exchange_rate,
                                  }),
                                isAr
                                  ? `تم تعويض وسداد ${ex.document_number}`
                                  : `${ex.document_number} reimbursed`
                              )
                            }
                            className="min-h-[44px] px-3 rounded bg-emerald-700 text-white text-xs font-semibold disabled:opacity-40"
                          >
                            {dict.actionReimburse}
                          </button>
                        )}
                    </>
                  }
                >
                  <MobileRecordField label={dict.colDate} value={ex.expense_date} ltr mono />
                  <MobileRecordField
                    label={dict.colTotal}
                    ltr
                    mono
                    value={formatMoneySafe(
                      ex.total_minor,
                      resolveCurrencyScale(entityContext, tenantContext, ex.currency_code),
                      ex.currency_code
                    )}
                  />
                  <MobileRecordField
                    label={isAr ? "ضريبة مستردة" : "Rec. Tax"}
                    ltr
                    mono
                    value={formatMoneySafe(
                      ex.recoverable_tax_minor,
                      resolveCurrencyScale(entityContext, tenantContext, ex.currency_code),
                      ex.currency_code
                    )}
                  />
                </MobileRecordCard>
              )}
            />
            <LocalPaginationBar
              locale={locale}
              page={page}
              pageSize={PAGE_SIZE}
              totalItems={filteredExpenses.length}
              onPageChange={setPage}
            />
          </div>
        )}
      </section>
    </div>
  );
};
