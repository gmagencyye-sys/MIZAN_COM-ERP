import React, { useMemo, useState } from "react";
import {
  ArrowLeftRight,
  Building2,
  CheckCircle2,
  FileSpreadsheet,
  Landmark,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import {
  formatDomainCodeLabel,
  getDictionary,
  type LocaleCode,
} from "../../domain/i18n";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import type {
  Batch3BankAccount,
  Batch3BankReconDetail,
  Batch3BankReconSession,
  Batch3BankStatementImport,
  Batch3CashAccount,
  Batch3TreasuryTransfer,
  EntityContextData,
  MizanWebApiClient,
} from "../../api/mizanApiClient";
import { DocumentStatusBadge } from "../ui/DocumentStatusBadge";
import { EmptyOrErrorState } from "../ui/EmptyOrErrorState";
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
  resolveCurrencyScale,
  resolveDefaultPeriodDate,
  useBusyAction,
  type Batch3Feedback,
} from "./Batch3Shared";

export interface TreasuryBundle {
  readonly cashAccounts: readonly Batch3CashAccount[];
  readonly bankAccounts: readonly Batch3BankAccount[];
  readonly transfers: readonly Batch3TreasuryTransfer[];
  readonly statementImports: readonly Batch3BankStatementImport[];
  readonly reconSessions: readonly Batch3BankReconSession[];
}

export const EMPTY_TREASURY_BUNDLE: TreasuryBundle = {
  cashAccounts: [],
  bankAccounts: [],
  transfers: [],
  statementImports: [],
  reconSessions: [],
};

interface TreasuryBankReconViewProps {
  readonly locale: LocaleCode;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly entityContext: EntityContextData | null;
  readonly apiClient: MizanWebApiClient;
  readonly data: TreasuryBundle;
  readonly isLoading?: boolean;
  readonly loadError?: string | null;
  readonly onRefreshAll: () => Promise<void>;
}

const PAGE_SIZE = 20;

export const TreasuryBankReconView: React.FC<TreasuryBankReconViewProps> = ({
  locale,
  isOnline,
  tenantContext,
  entityContext,
  apiClient,
  data,
  isLoading = false,
  loadError = null,
  onRefreshAll,
}) => {
  const dict = getDictionary(locale);
  const isAr = locale === "ar";
  const [subTab, setSubTab] = useState<"accounts" | "transfers" | "recon">("accounts");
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

  const currencies = entityContext?.currencies ?? [];
  const assetAccounts = useMemo(
    () => (entityContext?.ledger_accounts ?? []).filter((a) => a.is_postable && a.account_class === "asset"),
    [entityContext]
  );
  const offsetAccounts = useMemo(
    () =>
      (entityContext?.ledger_accounts ?? []).filter(
        (a) => a.is_postable && (a.account_class === "expense" || a.account_class === "revenue")
      ),
    [entityContext]
  );

  // Cash Account Form
  const [caCode, setCaCode] = useState("");
  const [caName, setCaName] = useState("");
  const [caLedgerId, setCaLedgerId] = useState("");
  const [caCurrency, setCaCurrency] = useState("");

  // Bank Account Form
  const [baCode, setBaCode] = useState("");
  const [baName, setBaName] = useState("");
  const [baBankName, setBaBankName] = useState("");
  const [baIban, setBaIban] = useState("");
  const [baLedgerId, setBaLedgerId] = useState("");
  const [baCurrency, setBaCurrency] = useState("");

  // Transfer Form
  const [trPeriodId, setTrPeriodId] = useState("");
  const [trDate, setTrDate] = useState("");
  const [trFromKey, setTrFromKey] = useState("");
  const [trToKey, setTrToKey] = useState("");
  const [trFromAmt, setTrFromAmt] = useState("");
  const [trFromRate, setTrFromRate] = useState("1.000000");
  const [trToAmt, setTrToAmt] = useState("");
  const [trToRate, setTrToRate] = useState("1.000000");
  const [trRef, setTrRef] = useState("");
  const [trPostNow, setTrPostNow] = useState(true);
  const [revReason, setRevReason] = useState("");

  // Bank Statement Import & Recon Session
  const [impBankId, setImpBankId] = useState("");
  const [impFileName, setImpFileName] = useState("statement.csv");
  const [impCsvText, setImpCsvText] = useState("txn_date,description,amount_minor,reference\n");
  const [sessBankId, setSessBankId] = useState("");
  const [sessPeriodId, setSessPeriodId] = useState("");
  const [sessStart, setSessStart] = useState("");
  const [sessEnd, setSessEnd] = useState("");
  const [sessOpenBal, setSessOpenBal] = useState("0");
  const [sessCloseBal, setSessCloseBal] = useState("0");

  // Active Recon Detail
  const [selectedReconId, setSelectedReconId] = useState("");
  const [reconDetail, setReconDetail] = useState<Batch3BankReconDetail | null>(null);
  const [selectedStmtLineId, setSelectedStmtLineId] = useState("");
  const [selectedPostingId, setSelectedPostingId] = useState("");
  const [matchAmtMinor, setMatchAmtMinor] = useState("");
  const [adjType, setAdjType] = useState<"bank_fee" | "interest_income" | "other_bank_charge">("bank_fee");
  const [adjAmtMinor, setAdjAmtMinor] = useState("");
  const [adjOffsetAcctId, setAdjOffsetAcctId] = useState("");
  const [adjDesc, setAdjDesc] = useState("");
  const [reopenReason, setReopenReason] = useState("");

  // Filters & Pagination
  const [cashSearch, setCashSearch] = useState("");
  const [bankSearch, setBankSearch] = useState("");
  const [trSearch, setTrSearch] = useState("");
  const [trStatus, setTrStatus] = useState("");
  const [trPage, setTrPage] = useState(1);
  const [reconSearch, setReconSearch] = useState("");
  const [reconStatus, setReconStatus] = useState("");
  const [reconPage, setReconPage] = useState(1);

  const allTreasurySources = useMemo(
    () => [
      ...data.cashAccounts.map((c) => ({
        key: `cash:${c.id}`,
        type: "cash" as const,
        id: c.id,
        label: `[${formatDomainCodeLabel("cash", locale)}] ${c.code} - ${c.name} (${c.currency_code})`,
        currency: c.currency_code,
      })),
      ...data.bankAccounts.map((b) => ({
        key: `bank:${b.id}`,
        type: "bank" as const,
        id: b.id,
        label: `[${formatDomainCodeLabel("bank", locale)}] ${b.code} - ${b.name} (${b.currency_code})`,
        currency: b.currency_code,
      })),
    ],
    [data.cashAccounts, data.bankAccounts, locale]
  );

  const filteredCash = useMemo(() => {
    const q = cashSearch.trim().toLowerCase();
    if (!q) return data.cashAccounts;
    return data.cashAccounts.filter(
      (c) =>
        c.code.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.currency_code.toLowerCase().includes(q)
    );
  }, [data.cashAccounts, cashSearch]);

  const filteredBanks = useMemo(() => {
    const q = bankSearch.trim().toLowerCase();
    if (!q) return data.bankAccounts;
    return data.bankAccounts.filter(
      (b) =>
        b.code.toLowerCase().includes(q) ||
        b.name.toLowerCase().includes(q) ||
        b.bank_name.toLowerCase().includes(q) ||
        b.currency_code.toLowerCase().includes(q)
    );
  }, [data.bankAccounts, bankSearch]);

  const trStatusOptions = useMemo(
    () => Array.from(new Set(data.transfers.map((t) => t.status).filter(Boolean))).sort(),
    [data.transfers]
  );
  const filteredTransfers = useMemo(() => {
    const q = trSearch.trim().toLowerCase();
    return data.transfers.filter((tr) => {
      if (trStatus && tr.status !== trStatus) return false;
      if (!q) return true;
      return (
        tr.document_number.toLowerCase().includes(q) ||
        tr.transfer_date.toLowerCase().includes(q) ||
        tr.from_currency_code.toLowerCase().includes(q) ||
        tr.to_currency_code.toLowerCase().includes(q)
      );
    });
  }, [data.transfers, trSearch, trStatus]);
  const pagedTransfers = useMemo(
    () => filteredTransfers.slice((trPage - 1) * PAGE_SIZE, trPage * PAGE_SIZE),
    [filteredTransfers, trPage]
  );

  const reconStatusOptions = useMemo(
    () => Array.from(new Set(data.reconSessions.map((s) => s.status).filter(Boolean))).sort(),
    [data.reconSessions]
  );
  const filteredRecon = useMemo(() => {
    const q = reconSearch.trim().toLowerCase();
    return data.reconSessions.filter((s) => {
      if (reconStatus && s.status !== reconStatus) return false;
      if (!q) return true;
      return s.document_number.toLowerCase().includes(q);
    });
  }, [data.reconSessions, reconSearch, reconStatus]);
  const pagedRecon = useMemo(
    () => filteredRecon.slice((reconPage - 1) * PAGE_SIZE, reconPage * PAGE_SIZE),
    [filteredRecon, reconPage]
  );

  const selectedFromSrc = allTreasurySources.find((s) => s.key === trFromKey);
  const selectedToSrc = allTreasurySources.find((s) => s.key === trToKey);
  const isCrossCurrencyTransfer = Boolean(
    selectedFromSrc && selectedToSrc && selectedFromSrc.currency !== selectedToSrc.currency
  );

  const disabledReasonCommon = !isOnline
    ? dict.reasonOffline
    : !hasContext
      ? dict.reasonNoEntity
      : busy
        ? dict.reasonBusy
        : null;

  const matchDisabledReason =
    disabledReasonCommon ??
    (!selectedStmtLineId || !selectedPostingId
      ? isAr
        ? "اختر سطراً من الكشف البنكي وقيداً مقابلاً من الأستاذ العام لتفعيل المطابقة."
        : "Select both a statement line and a ledger posting to enable matching."
      : null);

  const adjDisabledReason =
    disabledReasonCommon ??
    (!adjOffsetAcctId || !adjAmtMinor.trim()
      ? isAr
        ? "اختر الحساب المقابل وأدخل المبلغ بالوحدة الصغرى."
        : "Select an offset account and enter an amount in minor units."
      : null);

  const loadReconDetail = async (id: string) => {
    if (!aeId || !id) return;
    setSelectedReconId(id);
    const res = await apiClient.getBankReconciliationDetail(aeId, id);
    if (res.ok && res.data) {
      setReconDetail(res.data);
    } else {
      setFeedback({ kind: "error", text: formatApiError(res, locale) });
    }
  };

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
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <Landmark className="w-5 h-5 text-[#155E59]" />
            <span>
              {isAr
                ? "الخزينة والتحويلات والتسوية البنكية"
                : "Treasury, Transfers & Bank Reconciliation"}
            </span>
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            {isAr
              ? "حسابات الصندوق والبنك، التحويلات متعددة العملات، استيراد الكشوف البنكية، والمطابقة ثنائية الاعتماد."
              : "Cash & bank accounts, dual-leg & FX transfers, SHA-256 bank statement imports, and dual-approval reconciliation."}
          </p>
        </div>

        <div className="w-full max-w-full min-w-0 flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            data-testid="treasury-tab-accounts"
            onClick={() => setSubTab("accounts")}
            className={`min-h-[44px] lg:min-h-[36px] px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 ${
              subTab === "accounts"
                ? "bg-[#155E59] text-white"
                : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
            }`}
          >
            {isAr ? "الصناديق والبنوك" : "Cash & Bank Accounts"}
          </button>
          <button
            type="button"
            data-testid="treasury-tab-transfers"
            onClick={() => setSubTab("transfers")}
            className={`min-h-[44px] lg:min-h-[36px] px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 ${
              subTab === "transfers"
                ? "bg-[#155E59] text-white"
                : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
            }`}
          >
            {isAr ? "التحويلات المالية" : "Treasury Transfers"}
          </button>
          <button
            type="button"
            data-testid="treasury-tab-recon"
            onClick={() => setSubTab("recon")}
            className={`min-h-[44px] lg:min-h-[36px] px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 ${
              subTab === "recon"
                ? "bg-[#155E59] text-white"
                : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
            }`}
          >
            {dict.termBankRecon}
          </button>
        </div>
      </div>

      <Batch3FeedbackBanner feedback={feedback} />

      {subTab === "accounts" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Cash Accounts */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#155E59]" />
                <span>{isAr ? "حسابات الصندوق" : "Cash Accounts"}</span>
              </h2>
              <span dir="ltr" className="text-xs font-mono-tabular text-slate-500">
                {data.cashAccounts.length}
              </span>
            </div>

            {hasPerm(tenantContext, "cash_account.create") && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const curr = caCurrency || baseCurrency;
                  const ok = await runAction(
                    () =>
                      apiClient.createCashAccount(aeId, {
                        code: caCode.trim(),
                        name: caName.trim(),
                        ledger_account_id: caLedgerId,
                        currency_code: curr,
                        opening_balance_minor: "0",
                      }),
                    isAr ? "تم إنشاء حساب الصندوق بنجاح" : "Cash account created"
                  );
                  if (ok) {
                    setCaCode("");
                    setCaName("");
                  }
                }}
                className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-b border-slate-100 dark:border-slate-800 pb-4"
              >
                <div>
                  <label htmlFor="cash-code-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {isAr ? "رمز الصندوق" : "Cash Code"}
                  </label>
                  <input
                    id="cash-code-input"
                    data-testid="cash-code-input"
                    required
                    dir="ltr"
                    value={caCode}
                    onChange={(e) => setCaCode(e.target.value)}
                    placeholder={isAr ? "رمز الصندوق" : "Cash Code"}
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label htmlFor="cash-name-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {isAr ? "اسم الصندوق" : "Cash Name"}
                  </label>
                  <input
                    id="cash-name-input"
                    data-testid="cash-name-input"
                    required
                    value={caName}
                    onChange={(e) => setCaName(e.target.value)}
                    placeholder={isAr ? "اسم الصندوق" : "Cash Name"}
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label htmlFor="cash-ledger-select" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {isAr ? "حساب الأستاذ" : "GL Account"}
                  </label>
                  <select
                    id="cash-ledger-select"
                    data-testid="cash-ledger-select"
                    required
                    value={caLedgerId}
                    onChange={(e) => setCaLedgerId(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">{isAr ? "اختر حساب الأستاذ..." : "Select GL Account..."}</option>
                    {assetAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.code} - {a.name} ({a.currency_code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="cash-currency-select" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {isAr ? "العملة" : "Currency"}
                  </label>
                  <div className="flex gap-2">
                    <select
                      id="cash-currency-select"
                      data-testid="cash-currency-select"
                      value={caCurrency || baseCurrency}
                      onChange={(e) => setCaCurrency(e.target.value)}
                      className="flex-1 min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {currencies.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code}
                        </option>
                      ))}
                    </select>
                    <ActionHintButton
                      type="submit"
                      testId="create-cash-btn"
                      disabled={!isOnline || busy || !hasContext}
                      disabledReason={disabledReasonCommon}
                      wrapperClassName="inline-flex flex-col items-end gap-0.5"
                      className="min-h-[44px] px-4 py-2 rounded-md bg-[#155E59] hover:bg-[#0F4C48] disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap"
                    >
                      {isAr ? "إضافة" : "Create"}
                    </ActionHintButton>
                  </div>
                </div>
              </form>
            )}

            <DataTableToolbar
              testId="treasury-cash-toolbar"
              locale={locale}
              searchValue={cashSearch}
              onSearchChange={setCashSearch}
              hasActiveFilters={Boolean(cashSearch.trim())}
              onClearFilters={() => setCashSearch("")}
            />

            {data.cashAccounts.length > 0 && (
              <TableSummaryBar
                testId="treasury-cash-summary"
                locale={locale}
                loadedCount={data.cashAccounts.length}
                filteredCount={filteredCash.length}
                amountLabel={isAr ? "إجمالي الأرصدة" : "Total Balance"}
                currencyAmounts={filteredCash.map((ca) => ({
                  currencyCode: ca.currency_code,
                  minor: ca.current_balance_minor ?? ca.opening_balance_minor,
                  scale: resolveCurrencyScale(entityContext, tenantContext, ca.currency_code),
                }))}
              />
            )}

            {renderDataState(
              filteredCash.length,
              Boolean(cashSearch.trim()),
              () => setCashSearch(""),
              isAr ? "لا توجد حسابات صندوق بعد" : "No cash accounts yet",
              isAr
                ? "أضف أول صندوق نقدي واربطه بحساب أصول في دليل الحسابات."
                : "Add your first cash account linked to a postable asset account.",
              "treasury-cash"
            ) ?? (
              <ResponsiveDataList
                items={filteredCash}
                getKey={(ca) => ca.id}
                tableContent={
                  <table className="w-full text-xs border-collapse">
                    <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2 px-3 text-start">{dict.colCode}</th>
                        <th className="py-2 px-3 text-start">{dict.colName}</th>
                        <th className="py-2 px-3 text-start">{dict.colCurrency}</th>
                        <th className="py-2 px-3 text-end">{isAr ? "الرصيد" : "Balance"}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredCash.map((ca) => (
                        <tr key={ca.id}>
                          <td dir="ltr" className="py-2 px-3 font-mono-tabular font-semibold text-start">
                            {ca.code}
                          </td>
                          <td className="py-2 px-3">{ca.name}</td>
                          <td dir="ltr" className="py-2 px-3 font-mono-tabular text-start">
                            {ca.currency_code}
                          </td>
                          <td dir="ltr" className="py-2 px-3 text-end font-mono-tabular">
                            {formatMoneySafe(
                              ca.current_balance_minor ?? ca.opening_balance_minor,
                              resolveCurrencyScale(entityContext, tenantContext, ca.currency_code),
                              ca.currency_code
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                }
                renderMobileCard={(ca) => (
                  <MobileRecordCard
                    testId={`mobile-card-cash-${ca.code}`}
                    title={ca.name}
                    subtitle={
                      <span dir="ltr" className="font-mono-tabular inline-block">
                        {ca.code}
                      </span>
                    }
                  >
                    <MobileRecordField label={dict.colCurrency} value={ca.currency_code} ltr mono />
                    <MobileRecordField
                      label={isAr ? "الرصيد" : "Balance"}
                      ltr
                      mono
                      value={formatMoneySafe(
                        ca.current_balance_minor ?? ca.opening_balance_minor,
                        resolveCurrencyScale(entityContext, tenantContext, ca.currency_code),
                        ca.currency_code
                      )}
                    />
                  </MobileRecordCard>
                )}
              />
            )}
          </section>

          {/* Bank Accounts */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <Landmark className="w-4 h-4 text-[#155E59]" />
                <span>{isAr ? "الحسابات البنكية" : "Bank Accounts"}</span>
              </h2>
              <span dir="ltr" className="text-xs font-mono-tabular text-slate-500">
                {data.bankAccounts.length}
              </span>
            </div>

            {hasPerm(tenantContext, "bank_account.create") && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const curr = baCurrency || baseCurrency;
                  const ok = await runAction(
                    () =>
                      apiClient.createBankAccount(aeId, {
                        code: baCode.trim(),
                        name: baName.trim(),
                        bank_name: baBankName.trim(),
                        iban_masked: baIban.trim() || undefined,
                        ledger_account_id: baLedgerId,
                        currency_code: curr,
                        opening_balance_minor: "0",
                      }),
                    isAr ? "تم إنشاء الحساب البنكي بنجاح" : "Bank account created"
                  );
                  if (ok) {
                    setBaCode("");
                    setBaName("");
                    setBaBankName("");
                    setBaIban("");
                  }
                }}
                className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-b border-slate-100 dark:border-slate-800 pb-4"
              >
                <div>
                  <label htmlFor="bank-code-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {isAr ? "رمز الحساب" : "Bank Code"}
                  </label>
                  <input
                    id="bank-code-input"
                    data-testid="bank-code-input"
                    required
                    dir="ltr"
                    value={baCode}
                    onChange={(e) => setBaCode(e.target.value)}
                    placeholder={isAr ? "رمز الحساب" : "Bank Code"}
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label htmlFor="bank-name-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {isAr ? "اسم الحساب البنكي" : "Account Name"}
                  </label>
                  <input
                    id="bank-name-input"
                    data-testid="bank-name-input"
                    required
                    value={baName}
                    onChange={(e) => setBaName(e.target.value)}
                    placeholder={isAr ? "اسم الحساب البنكي" : "Account Name"}
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label htmlFor="bank-institution-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {isAr ? "اسم البنك" : "Bank Institution"}
                  </label>
                  <input
                    id="bank-institution-input"
                    data-testid="bank-institution-input"
                    required
                    value={baBankName}
                    onChange={(e) => setBaBankName(e.target.value)}
                    placeholder={isAr ? "اسم البنك" : "Bank Institution"}
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label htmlFor="bank-iban-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {isAr ? "رقم الآيبان المقنّع" : "Masked IBAN"}
                  </label>
                  <input
                    id="bank-iban-input"
                    data-testid="bank-iban-input"
                    dir="ltr"
                    value={baIban}
                    onChange={(e) => setBaIban(e.target.value)}
                    placeholder={isAr ? "رقم الآيبان المقنّع (****4401)" : "IBAN (****4401)"}
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label htmlFor="bank-ledger-select" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {isAr ? "حساب الأستاذ" : "GL Account"}
                  </label>
                  <select
                    id="bank-ledger-select"
                    data-testid="bank-ledger-select"
                    required
                    value={baLedgerId}
                    onChange={(e) => setBaLedgerId(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">{isAr ? "اختر حساب الأستاذ..." : "Select GL Account..."}</option>
                    {assetAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.code} - {a.name} ({a.currency_code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="bank-currency-select" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    {isAr ? "العملة" : "Currency"}
                  </label>
                  <div className="flex gap-2">
                    <select
                      id="bank-currency-select"
                      data-testid="bank-currency-select"
                      value={baCurrency || baseCurrency}
                      onChange={(e) => setBaCurrency(e.target.value)}
                      className="flex-1 min-h-[44px] px-3 py-2 text-base sm:text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {currencies.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code}
                        </option>
                      ))}
                    </select>
                    <ActionHintButton
                      type="submit"
                      testId="create-bank-btn"
                      disabled={!isOnline || busy || !hasContext}
                      disabledReason={disabledReasonCommon}
                      wrapperClassName="inline-flex flex-col items-end gap-0.5"
                      className="min-h-[44px] px-4 py-2 rounded-md bg-[#155E59] hover:bg-[#0F4C48] disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap"
                    >
                      {isAr ? "إضافة" : "Create"}
                    </ActionHintButton>
                  </div>
                </div>
              </form>
            )}

            <DataTableToolbar
              testId="treasury-bank-toolbar"
              locale={locale}
              searchValue={bankSearch}
              onSearchChange={setBankSearch}
              hasActiveFilters={Boolean(bankSearch.trim())}
              onClearFilters={() => setBankSearch("")}
            />

            {data.bankAccounts.length > 0 && (
              <TableSummaryBar
                testId="treasury-bank-summary"
                locale={locale}
                loadedCount={data.bankAccounts.length}
                filteredCount={filteredBanks.length}
                amountLabel={isAr ? "إجمالي الأرصدة" : "Total Balance"}
                currencyAmounts={filteredBanks.map((ba) => ({
                  currencyCode: ba.currency_code,
                  minor: ba.current_balance_minor ?? ba.opening_balance_minor,
                  scale: resolveCurrencyScale(entityContext, tenantContext, ba.currency_code),
                }))}
              />
            )}

            {renderDataState(
              filteredBanks.length,
              Boolean(bankSearch.trim()),
              () => setBankSearch(""),
              isAr ? "لا توجد حسابات بنكية بعد" : "No bank accounts yet",
              isAr
                ? "أضف أول حساب بنكي لتفعيل التحويلات والتسوية البنكية."
                : "Add your first bank account to enable transfers and reconciliation.",
              "treasury-banks"
            ) ?? (
              <ResponsiveDataList
                items={filteredBanks}
                getKey={(ba) => ba.id}
                tableContent={
                  <table className="w-full text-xs border-collapse">
                    <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="py-2 px-3 text-start">{dict.colCode}</th>
                        <th className="py-2 px-3 text-start">{dict.colAccount}</th>
                        <th className="py-2 px-3 text-start">{isAr ? "الآيبان" : "IBAN"}</th>
                        <th className="py-2 px-3 text-end">{isAr ? "الرصيد" : "Balance"}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredBanks.map((ba) => (
                        <tr key={ba.id}>
                          <td dir="ltr" className="py-2 px-3 font-mono-tabular font-semibold text-start">
                            {ba.code}
                          </td>
                          <td className="py-2 px-3">
                            {ba.name} <span className="text-slate-500">({ba.bank_name})</span>
                          </td>
                          <td dir="ltr" className="py-2 px-3 font-mono-tabular text-slate-500 text-start">
                            {ba.iban_masked ?? "—"}
                          </td>
                          <td dir="ltr" className="py-2 px-3 text-end font-mono-tabular">
                            {formatMoneySafe(
                              ba.current_balance_minor ?? ba.opening_balance_minor,
                              resolveCurrencyScale(entityContext, tenantContext, ba.currency_code),
                              ba.currency_code
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                }
                renderMobileCard={(ba) => (
                  <MobileRecordCard
                    testId={`mobile-card-bank-${ba.code}`}
                    title={ba.name}
                    subtitle={
                      <span>
                        <span dir="ltr" className="font-mono-tabular inline-block">
                          {ba.code}
                        </span>{" "}
                        · {ba.bank_name}
                      </span>
                    }
                  >
                    <MobileRecordField
                      label={isAr ? "الآيبان" : "IBAN"}
                      value={ba.iban_masked ?? "—"}
                      ltr
                      mono
                    />
                    <MobileRecordField
                      label={isAr ? "الرصيد" : "Balance"}
                      ltr
                      mono
                      value={formatMoneySafe(
                        ba.current_balance_minor ?? ba.opening_balance_minor,
                        resolveCurrencyScale(entityContext, tenantContext, ba.currency_code),
                        ba.currency_code
                      )}
                    />
                  </MobileRecordCard>
                )}
              />
            )}
          </section>
        </div>
      )}

      {subTab === "transfers" && (
        <div className="space-y-6">
          {hasPerm(tenantContext, "treasury_transfer.create") && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!selectedFromSrc || !selectedToSrc) return;
                const payload: Record<string, unknown> = {
                  fiscal_period_id: trPeriodId || defaultPeriodId,
                  transfer_date: trDate || defaultDate,
                  from_account_type: selectedFromSrc.type,
                  from_account_id: selectedFromSrc.id,
                  to_account_type: selectedToSrc.type,
                  to_account_id: selectedToSrc.id,
                  from_amount_minor: trFromAmt.trim(),
                  reference: trRef.trim() || undefined,
                  post_immediately: trPostNow,
                };
                if (isCrossCurrencyTransfer) {
                  payload.from_exchange_rate = trFromRate.trim();
                  payload.to_amount_minor = trToAmt.trim();
                  payload.to_exchange_rate = trToRate.trim();
                } else if (selectedFromSrc.currency !== baseCurrency) {
                  payload.from_exchange_rate = trFromRate.trim();
                }
                const ok = await runAction(
                  () => apiClient.createTreasuryTransfer(aeId, payload),
                  isAr ? "تم تسجيل التحويل المالي بنجاح" : "Treasury transfer recorded"
                );
                if (ok) {
                  setTrFromAmt("");
                  setTrToAmt("");
                  setTrRef("");
                }
              }}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
            >
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <ArrowLeftRight className="w-4 h-4 text-[#155E59]" />
                <span>
                  {isAr ? "تحويل خزينة ثنائي الطرف" : "Dual-Leg Treasury Transfer"}
                </span>
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <select
                  data-testid="transfer-period-select"
                  value={trPeriodId || defaultPeriodId}
                  onChange={(e) => setTrPeriodId(e.target.value)}
                  className="px-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {openPeriods.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.period_code} ({p.start_date}..{p.end_date})
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  dir="ltr"
                  data-testid="transfer-date-input"
                  value={trDate || defaultDate}
                  onChange={(e) => setTrDate(e.target.value)}
                  className="px-3 py-2 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <select
                  data-testid="transfer-from-select"
                  required
                  value={trFromKey}
                  onChange={(e) => setTrFromKey(e.target.value)}
                  className="px-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">{isAr ? "من حساب..." : "From Account..."}</option>
                  {allTreasurySources.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </select>
                <select
                  data-testid="transfer-to-select"
                  required
                  value={trToKey}
                  onChange={(e) => setTrToKey(e.target.value)}
                  className="px-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">{isAr ? "إلى حساب..." : "To Account..."}</option>
                  {allTreasurySources.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                </select>
                <input
                  data-testid="transfer-from-amount-input"
                  required
                  dir="ltr"
                  inputMode="numeric"
                  value={trFromAmt}
                  onChange={(e) => setTrFromAmt(e.target.value)}
                  placeholder={isAr ? "المبلغ الصادر (وحدة صغرى)" : "From Amount (minor units)"}
                  className="px-3 py-2 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  data-testid="transfer-from-rate-input"
                  dir="ltr"
                  value={trFromRate}
                  onChange={(e) => setTrFromRate(e.target.value)}
                  placeholder={isAr ? "سعر صرف الصادر (1.000000)" : "From FX Rate (1.000000)"}
                  className="px-3 py-2 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                {isCrossCurrencyTransfer && (
                  <>
                    <input
                      data-testid="transfer-to-amount-input"
                      required
                      dir="ltr"
                      inputMode="numeric"
                      value={trToAmt}
                      onChange={(e) => setTrToAmt(e.target.value)}
                      placeholder={isAr ? "المبلغ المستلم (وحدة صغرى)" : "To Amount (minor units)"}
                      className="px-3 py-2 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <input
                      data-testid="transfer-to-rate-input"
                      required
                      dir="ltr"
                      value={trToRate}
                      onChange={(e) => setTrToRate(e.target.value)}
                      placeholder={isAr ? "سعر صرف المستلم" : "To FX Rate"}
                      className="px-3 py-2 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </>
                )}
                <input
                  data-testid="transfer-ref-input"
                  dir="ltr"
                  value={trRef}
                  onChange={(e) => setTrRef(e.target.value)}
                  placeholder={isAr ? "المرجع البنكي" : "Transfer Reference"}
                  className="px-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    data-testid="transfer-post-immediately"
                    checked={trPostNow}
                    onChange={(e) => setTrPostNow(e.target.checked)}
                  />
                  <span>{isAr ? "ترحيل فوري للأستاذ العام" : "Post Immediately"}</span>
                </label>
                <ActionHintButton
                  type="submit"
                  testId="submit-transfer-btn"
                  disabled={!isOnline || busy || !hasContext}
                  disabledReason={disabledReasonCommon}
                  wrapperClassName="inline-flex flex-col items-start gap-0.5"
                  className="px-4 py-2 rounded bg-[#155E59] hover:bg-[#0F4C48] disabled:opacity-40 text-white text-xs font-semibold"
                >
                  {isAr ? "تنفيذ التحويل" : "Execute Transfer"}
                </ActionHintButton>
              </div>
            </form>
          )}

          {/* Transfers Table */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">
                {isAr ? "سجل التحويلات" : "Treasury Transfers Ledger"}
              </h3>
              <input
                value={revReason}
                onChange={(e) => setRevReason(e.target.value)}
                placeholder={isAr ? "سبب العكس عند الحاجة..." : "Reversal reason (min 3 chars)..."}
                className="px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 w-64"
              />
            </div>

            <DataTableToolbar
              testId="treasury-transfers-toolbar"
              locale={locale}
              searchValue={trSearch}
              onSearchChange={(val) => {
                setTrSearch(val);
                setTrPage(1);
              }}
              statusOptions={trStatusOptions}
              statusValue={trStatus}
              onStatusChange={(val) => {
                setTrStatus(val);
                setTrPage(1);
              }}
              hasActiveFilters={Boolean(trSearch.trim() || trStatus)}
              onClearFilters={() => {
                setTrSearch("");
                setTrStatus("");
                setTrPage(1);
              }}
            />

            {data.transfers.length > 0 && (
              <TableSummaryBar
                testId="treasury-transfers-summary"
                locale={locale}
                loadedCount={data.transfers.length}
                filteredCount={filteredTransfers.length}
                pageStart={(trPage - 1) * PAGE_SIZE + 1}
                pageEnd={Math.min(trPage * PAGE_SIZE, filteredTransfers.length)}
                amountLabel={isAr ? "إجمالي الصادر" : "Total Outgoing"}
                currencyAmounts={filteredTransfers.map((tr) => ({
                  currencyCode: tr.from_currency_code,
                  minor: tr.from_amount_minor,
                  scale: resolveCurrencyScale(entityContext, tenantContext, tr.from_currency_code),
                }))}
              />
            )}

            {renderDataState(
              filteredTransfers.length,
              Boolean(trSearch.trim() || trStatus),
              () => {
                setTrSearch("");
                setTrStatus("");
                setTrPage(1);
              },
              isAr ? "لا توجد تحويلات خزينة بعد" : "No treasury transfers yet",
              isAr
                ? "نفّذ أول تحويل بين الصناديق والبنوك ليظهر في هذا السجل."
                : "Execute your first transfer between cash and bank accounts to see it here.",
              "treasury-transfers"
            ) ?? (
              <div>
                <ResponsiveDataList
                  items={pagedTransfers}
                  getKey={(tr) => tr.id}
                  tableContent={
                    <table className="w-full text-xs border-collapse">
                      <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="py-2 px-3 text-start">{dict.colDocNumber}</th>
                          <th className="py-2 px-3 text-start">{dict.colDate}</th>
                          <th className="py-2 px-3 text-start">{dict.colStatus}</th>
                          <th className="py-2 px-3 text-end">{isAr ? "الصادر" : "From"}</th>
                          <th className="py-2 px-3 text-end">{isAr ? "الوارد" : "To"}</th>
                          <th className="py-2 px-3 text-end">{isAr ? "ربح/خسارة صرف" : "Realized FX"}</th>
                          <th className="py-2 px-3 text-end">{dict.colActions}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {pagedTransfers.map((tr) => (
                          <tr key={tr.id}>
                            <td dir="ltr" className="py-2 px-3 font-mono-tabular font-semibold text-start">
                              {tr.document_number}
                            </td>
                            <td dir="ltr" className="py-2 px-3 font-mono-tabular text-start">
                              {tr.transfer_date}
                            </td>
                            <td className="py-2 px-3">
                              <DocumentStatusBadge status={tr.status} locale={locale} />
                            </td>
                            <td dir="ltr" className="py-2 px-3 text-end font-mono-tabular">
                              {formatMoneySafe(
                                tr.from_amount_minor,
                                resolveCurrencyScale(entityContext, tenantContext, tr.from_currency_code),
                                tr.from_currency_code
                              )}
                            </td>
                            <td dir="ltr" className="py-2 px-3 text-end font-mono-tabular">
                              {formatMoneySafe(
                                tr.to_amount_minor,
                                resolveCurrencyScale(entityContext, tenantContext, tr.to_currency_code),
                                tr.to_currency_code
                              )}
                            </td>
                            <td dir="ltr" className="py-2 px-3 text-end font-mono-tabular">
                              {formatMoneySafe(tr.fx_gain_loss_base_minor, baseScale, baseCurrency)}
                            </td>
                            <td className="py-2 px-3 text-end">
                              <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                {tr.status === "draft" && hasPerm(tenantContext, "treasury_transfer.post") && (
                                  <ActionHintButton
                                    type="button"
                                    disabled={!isOnline || busy}
                                    disabledReason={disabledReasonCommon}
                                    wrapperClassName="inline-flex flex-col items-end gap-0.5"
                                    onClick={() =>
                                      void runAction(
                                        () => apiClient.postTreasuryTransfer(aeId, tr.id),
                                        isAr ? `تم ترحيل ${tr.document_number}` : `${tr.document_number} posted`
                                      )
                                    }
                                    className="px-2 py-1 rounded bg-[#155E59] text-white disabled:opacity-40 text-[11px] font-semibold"
                                  >
                                    {dict.actionPost}
                                  </ActionHintButton>
                                )}
                                {tr.status === "posted" &&
                                  !tr.reversal_of_id &&
                                  hasPerm(tenantContext, "treasury_transfer.reverse") && (
                                    <ActionHintButton
                                      type="button"
                                      testId={`reverse-transfer-${tr.document_number}`}
                                      disabled={!isOnline || busy}
                                      disabledReason={disabledReasonCommon}
                                      wrapperClassName="inline-flex flex-col items-end gap-0.5"
                                      onClick={() =>
                                        void runAction(
                                          () =>
                                            apiClient.reverseTreasuryTransfer(aeId, tr.id, {
                                              reversal_date: trDate || defaultDate,
                                              reason: revReason.trim() || "Reversal requested",
                                            }),
                                          isAr ? `تم عكس ${tr.document_number}` : `${tr.document_number} reversed`
                                        )
                                      }
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-rose-300 text-rose-700 dark:text-rose-300 disabled:opacity-40 text-[11px] font-semibold"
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
                  renderMobileCard={(tr) => (
                    <MobileRecordCard
                      testId={`mobile-card-transfer-${tr.document_number}`}
                      title={
                        <span dir="ltr" className="font-mono-tabular inline-block">
                          {tr.document_number}
                        </span>
                      }
                      badge={<DocumentStatusBadge status={tr.status} locale={locale} />}
                      footer={
                        tr.status === "draft" && hasPerm(tenantContext, "treasury_transfer.post") ? (
                          <button
                            type="button"
                            disabled={!isOnline || busy}
                            onClick={() =>
                              void runAction(
                                () => apiClient.postTreasuryTransfer(aeId, tr.id),
                                isAr ? `تم ترحيل ${tr.document_number}` : `${tr.document_number} posted`
                              )
                            }
                            className="min-h-[44px] px-3 rounded bg-[#155E59] text-white text-xs font-semibold disabled:opacity-40"
                          >
                            {dict.actionPost}
                          </button>
                        ) : undefined
                      }
                    >
                      <MobileRecordField label={dict.colDate} value={tr.transfer_date} ltr mono />
                      <MobileRecordField
                        label={isAr ? "ربح/خسارة صرف" : "Realized FX"}
                        ltr
                        mono
                        value={formatMoneySafe(tr.fx_gain_loss_base_minor, baseScale, baseCurrency)}
                      />
                      <MobileRecordField
                        label={isAr ? "الصادر" : "From"}
                        ltr
                        mono
                        value={formatMoneySafe(
                          tr.from_amount_minor,
                          resolveCurrencyScale(entityContext, tenantContext, tr.from_currency_code),
                          tr.from_currency_code
                        )}
                      />
                      <MobileRecordField
                        label={isAr ? "الوارد" : "To"}
                        ltr
                        mono
                        value={formatMoneySafe(
                          tr.to_amount_minor,
                          resolveCurrencyScale(entityContext, tenantContext, tr.to_currency_code),
                          tr.to_currency_code
                        )}
                      />
                    </MobileRecordCard>
                  )}
                />
                <LocalPaginationBar
                  locale={locale}
                  page={trPage}
                  pageSize={PAGE_SIZE}
                  totalItems={filteredTransfers.length}
                  onPageChange={setTrPage}
                />
              </div>
            )}
          </section>
        </div>
      )}

      {subTab === "recon" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Import Bank Statement */}
            {hasPerm(tenantContext, "bank_reconciliation.import") && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await runAction(
                    () =>
                      apiClient.importBankStatement(aeId, {
                        bank_account_id: impBankId || data.bankAccounts[0]?.id,
                        file_name: impFileName.trim(),
                        raw_csv_text: impCsvText,
                      }),
                    isAr ? "تم استيراد كشف البنك بنجاح" : "Bank statement imported"
                  );
                }}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
              >
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-[#155E59]" />
                  <span>
                    {isAr ? "استيراد كشف بنكي (CSV)" : "Import Bank Statement (CSV)"}
                  </span>
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <select
                    data-testid="import-bank-select"
                    value={impBankId || data.bankAccounts[0]?.id || ""}
                    onChange={(e) => setImpBankId(e.target.value)}
                    className="px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {data.bankAccounts.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.code} - {b.name} ({b.currency_code})
                      </option>
                    ))}
                  </select>
                  <input
                    data-testid="import-filename-input"
                    required
                    dir="ltr"
                    value={impFileName}
                    onChange={(e) => setImpFileName(e.target.value)}
                    className="px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <textarea
                  data-testid="import-csv-textarea"
                  rows={4}
                  dir="ltr"
                  value={impCsvText}
                  onChange={(e) => setImpCsvText(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <ActionHintButton
                  type="submit"
                  testId="import-statement-btn"
                  disabled={!isOnline || busy || !hasContext}
                  disabledReason={disabledReasonCommon}
                  className="px-4 py-2 rounded bg-[#155E59] hover:bg-[#0F4C48] disabled:opacity-40 text-white text-xs font-semibold"
                >
                  {isAr ? "استيراد الكشف" : "Import Statement"}
                </ActionHintButton>
              </form>
            )}

            {/* Open Bank Recon Session */}
            {hasPerm(tenantContext, "bank_reconciliation.match") && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const period =
                    entityContext?.fiscal_periods.find((p) => p.id === (sessPeriodId || defaultPeriodId)) ??
                    openPeriods[0];
                  await runAction(
                    () =>
                      apiClient.createBankReconciliation(aeId, {
                        bank_account_id: sessBankId || data.bankAccounts[0]?.id,
                        fiscal_period_id: sessPeriodId || defaultPeriodId,
                        statement_start_date: sessStart || period?.start_date || defaultDate,
                        statement_end_date: sessEnd || period?.end_date || defaultDate,
                        opening_statement_balance_minor: sessOpenBal.trim(),
                        closing_statement_balance_minor: sessCloseBal.trim(),
                      }),
                    isAr ? "تم فتح جلسة التسوية البنكية" : "Bank reconciliation session opened"
                  );
                }}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
              >
                <h2 className="text-sm font-semibold">
                  {isAr ? "فتح جلسة تسوية بنكية" : "Open Bank Reconciliation Session"}
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <select
                    data-testid="recon-bank-select"
                    value={sessBankId || data.bankAccounts[0]?.id || ""}
                    onChange={(e) => setSessBankId(e.target.value)}
                    className="px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {data.bankAccounts.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.code} - {b.name}
                      </option>
                    ))}
                  </select>
                  <select
                    data-testid="recon-period-select"
                    value={sessPeriodId || defaultPeriodId}
                    onChange={(e) => setSessPeriodId(e.target.value)}
                    className="px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {openPeriods.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.period_code}
                      </option>
                    ))}
                  </select>
                  <input
                    type="date"
                    dir="ltr"
                    data-testid="recon-start-input"
                    value={sessStart || openPeriods[0]?.start_date || defaultDate}
                    onChange={(e) => setSessStart(e.target.value)}
                    className="px-3 py-1.5 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <input
                    type="date"
                    dir="ltr"
                    data-testid="recon-end-input"
                    value={sessEnd || openPeriods[0]?.end_date || defaultDate}
                    onChange={(e) => setSessEnd(e.target.value)}
                    className="px-3 py-1.5 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <input
                    data-testid="recon-open-bal-input"
                    dir="ltr"
                    inputMode="numeric"
                    value={sessOpenBal}
                    onChange={(e) => setSessOpenBal(e.target.value)}
                    placeholder={isAr ? "رصيد افتتاح الكشف (وحدة صغرى)" : "Opening Statement Minor"}
                    className="px-3 py-1.5 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <input
                    data-testid="recon-close-bal-input"
                    dir="ltr"
                    inputMode="numeric"
                    value={sessCloseBal}
                    onChange={(e) => setSessCloseBal(e.target.value)}
                    placeholder={isAr ? "رصيد إغلاق الكشف (وحدة صغرى)" : "Closing Statement Minor"}
                    className="px-3 py-1.5 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <ActionHintButton
                  type="submit"
                  testId="create-recon-session-btn"
                  disabled={!isOnline || busy || !hasContext}
                  disabledReason={disabledReasonCommon}
                  className="px-4 py-2 rounded bg-[#155E59] hover:bg-[#0F4C48] disabled:opacity-40 text-white text-xs font-semibold"
                >
                  {isAr ? "فتح جلسة التسوية" : "Open Session"}
                </ActionHintButton>
              </form>
            )}
          </div>

          {/* Sessions List */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <h3 className="text-sm font-semibold">
              {isAr ? "جلسات التسوية البنكية" : "Bank Reconciliation Sessions"}
            </h3>

            <DataTableToolbar
              testId="treasury-recon-toolbar"
              locale={locale}
              searchValue={reconSearch}
              onSearchChange={(val) => {
                setReconSearch(val);
                setReconPage(1);
              }}
              statusOptions={reconStatusOptions}
              statusValue={reconStatus}
              onStatusChange={(val) => {
                setReconStatus(val);
                setReconPage(1);
              }}
              hasActiveFilters={Boolean(reconSearch.trim() || reconStatus)}
              onClearFilters={() => {
                setReconSearch("");
                setReconStatus("");
                setReconPage(1);
              }}
            />

            {data.reconSessions.length > 0 && (
              <TableSummaryBar
                testId="treasury-recon-summary"
                locale={locale}
                loadedCount={data.reconSessions.length}
                filteredCount={filteredRecon.length}
                pageStart={(reconPage - 1) * PAGE_SIZE + 1}
                pageEnd={Math.min(reconPage * PAGE_SIZE, filteredRecon.length)}
              />
            )}

            {renderDataState(
              filteredRecon.length,
              Boolean(reconSearch.trim() || reconStatus),
              () => {
                setReconSearch("");
                setReconStatus("");
                setReconPage(1);
              },
              isAr ? "لا توجد جلسات تسوية بنكية بعد" : "No bank reconciliation sessions yet",
              isAr
                ? "استورد كشفاً بنكياً وافتح جلسة تسوية جديدة لبدء المطابقة."
                : "Import a bank statement and open a session to begin matching.",
              "treasury-recon"
            ) ?? (
              <div>
                <ResponsiveDataList
                  items={pagedRecon}
                  getKey={(s) => s.id}
                  tableContent={
                    <table className="w-full text-xs border-collapse">
                      <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="py-2 px-3 text-start">{dict.colDocNumber}</th>
                          <th className="py-2 px-3 text-start">{dict.colStatus}</th>
                          <th className="py-2 px-3 text-end">{isAr ? "الكشف" : "Statement"}</th>
                          <th className="py-2 px-3 text-end">{isAr ? "الدفتر" : "Ledger"}</th>
                          <th className="py-2 px-3 text-end">{isAr ? "الفرق" : "Variance"}</th>
                          <th className="py-2 px-3 text-end">{dict.colActions}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {pagedRecon.map((s) => (
                          <tr key={s.id}>
                            <td dir="ltr" className="py-2 px-3 font-mono-tabular font-semibold text-start">
                              {s.document_number}
                            </td>
                            <td className="py-2 px-3">
                              <DocumentStatusBadge status={s.status} locale={locale} />
                            </td>
                            <td dir="ltr" className="py-2 px-3 text-end font-mono-tabular">
                              {s.closing_statement_balance_minor}
                            </td>
                            <td dir="ltr" className="py-2 px-3 text-end font-mono-tabular">
                              {s.ledger_balance_minor}
                            </td>
                            <td dir="ltr" className="py-2 px-3 text-end font-mono-tabular">
                              {s.variance_minor}
                            </td>
                            <td className="py-2 px-3 text-end">
                              <button
                                type="button"
                                data-testid={`open-recon-detail-${s.document_number}`}
                                onClick={() => void loadReconDetail(s.id)}
                                className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px] font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                {isAr ? "فتح المطابقة" : "Open Match Workbench"}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  }
                  renderMobileCard={(s) => (
                    <MobileRecordCard
                      testId={`mobile-card-recon-session-${s.document_number}`}
                      title={
                        <span dir="ltr" className="font-mono-tabular inline-block">
                          {s.document_number}
                        </span>
                      }
                      badge={<DocumentStatusBadge status={s.status} locale={locale} />}
                      footer={
                        <button
                          type="button"
                          onClick={() => void loadReconDetail(s.id)}
                          className="min-h-[44px] px-3 rounded border border-slate-300 dark:border-slate-700 text-xs font-medium"
                        >
                          {isAr ? "فتح المطابقة" : "Open Match Workbench"}
                        </button>
                      }
                    >
                      <MobileRecordField
                        label={isAr ? "الكشف" : "Statement"}
                        value={s.closing_statement_balance_minor}
                        ltr
                        mono
                      />
                      <MobileRecordField
                        label={isAr ? "الدفتر" : "Ledger"}
                        value={s.ledger_balance_minor}
                        ltr
                        mono
                      />
                      <MobileRecordField
                        label={isAr ? "الفرق" : "Variance"}
                        value={s.variance_minor}
                        ltr
                        mono
                      />
                    </MobileRecordCard>
                  )}
                />
                <LocalPaginationBar
                  locale={locale}
                  page={reconPage}
                  pageSize={PAGE_SIZE}
                  totalItems={filteredRecon.length}
                  onPageChange={setReconPage}
                />
              </div>
            )}
          </section>

          {/* Recon Detail Workbench */}
          {reconDetail && (
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm font-bold flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#155E59]" />
                    <span dir="ltr" className="font-mono-tabular">
                      {reconDetail.session.document_number}
                    </span>
                    <DocumentStatusBadge status={reconDetail.session.status} locale={locale} />
                    <span
                      dir="ltr"
                      data-testid="recon-detail-status"
                      className="inline-flex items-center px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-mono-tabular font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300"
                    >
                      {reconDetail.session.status}
                    </span>
                  </h3>
                  <p dir="ltr" className="text-xs font-mono-tabular text-slate-500 mt-1 text-start">
                    {isAr ? "الفرق:" : "Variance:"} {reconDetail.session.variance_minor} |{" "}
                    {isAr ? "غير مطابق بالكشف:" : "Unmatched Stmt:"}{" "}
                    {reconDetail.session.unmatched_statement_minor} |{" "}
                    {isAr ? "غير مطابق بالدفتر:" : "Unmatched GL:"}{" "}
                    {reconDetail.session.unmatched_ledger_minor}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void loadReconDetail(selectedReconId)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 text-xs"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{dict.actionRefresh}</span>
                  </button>
                  {hasPerm(tenantContext, "bank_reconciliation.finalize") && (
                    <>
                      <ActionHintButton
                        type="button"
                        testId="recon-review-btn"
                        disabled={!isOnline || busy}
                        disabledReason={disabledReasonCommon}
                        wrapperClassName="inline-flex flex-col items-end gap-0.5"
                        onClick={async () => {
                          await runAction(
                            () =>
                              apiClient.transitionBankReconciliation(
                                aeId,
                                reconDetail.session.id,
                                { action: "review" }
                              ),
                            isAr ? "تمت مراجعة الجلسة" : "Session reviewed"
                          );
                          await loadReconDetail(reconDetail.session.id);
                        }}
                        className="px-3 py-1.5 rounded bg-slate-700 text-white disabled:opacity-40 text-xs font-medium"
                      >
                        {dict.actionReview}
                      </ActionHintButton>
                      <ActionHintButton
                        type="button"
                        testId="recon-close-btn"
                        disabled={!isOnline || busy}
                        disabledReason={disabledReasonCommon}
                        wrapperClassName="inline-flex flex-col items-end gap-0.5"
                        onClick={async () => {
                          await runAction(
                            () =>
                              apiClient.transitionBankReconciliation(
                                aeId,
                                reconDetail.session.id,
                                { action: "close" }
                              ),
                            isAr ? "تم إغلاق جلسة التسوية" : "Session closed"
                          );
                          await loadReconDetail(reconDetail.session.id);
                        }}
                        className="px-3 py-1.5 rounded bg-[#155E59] text-white disabled:opacity-40 text-xs font-medium"
                      >
                        {isAr ? "إغلاق الجلسة" : "Close Session"}
                      </ActionHintButton>
                      <input
                        data-testid="recon-reopen-reason-input"
                        value={reopenReason}
                        onChange={(e) => setReopenReason(e.target.value)}
                        placeholder={isAr ? "سبب إعادة الفتح..." : "Reopen reason..."}
                        className="px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <ActionHintButton
                        type="button"
                        testId="recon-reopen-btn"
                        disabled={!isOnline || busy}
                        disabledReason={disabledReasonCommon}
                        wrapperClassName="inline-flex flex-col items-end gap-0.5"
                        onClick={async () => {
                          await runAction(
                            () =>
                              apiClient.transitionBankReconciliation(
                                aeId,
                                reconDetail.session.id,
                                {
                                  action: "reopen",
                                  reason: reopenReason.trim() || "Audit adjustment required",
                                }
                              ),
                            isAr ? "تمت إعادة فتح الجلسة" : "Session reopened"
                          );
                          await loadReconDetail(reconDetail.session.id);
                        }}
                        className="px-3 py-1.5 rounded border border-amber-400 text-amber-800 dark:text-amber-300 disabled:opacity-40 text-xs font-medium"
                      >
                        {dict.actionReopen}
                      </ActionHintButton>
                    </>
                  )}
                </div>
              </div>

              <InlineImpactNote
                tone="info"
                text={
                  isAr
                    ? "إغلاق جلسة التسوية يثبّت مطابقة الكشف مع دفتر الأستاذ. لإعادة المطابقة يلزم سبب تدقيق موثّق."
                    : "Closing a session locks statement-to-GL matches; reopening requires a documented audit reason."
                }
              />

              {/* Match Workbench */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div>
                  <h4 className="text-xs font-semibold mb-2">
                    {isAr ? "بنود الكشف البنكي" : "Statement Lines"}
                  </h4>
                  <div className="max-h-56 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded">
                    <table className="w-full text-xs">
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {reconDetail.statement_lines.map((l) => (
                          <tr
                            key={l.id}
                            onClick={() => setSelectedStmtLineId(l.id)}
                            className={`cursor-pointer ${
                              selectedStmtLineId === l.id
                                ? "bg-teal-50 dark:bg-teal-950/50"
                                : ""
                            }`}
                          >
                            <td dir="ltr" className="p-2 font-mono-tabular text-start">
                              {l.txn_date}
                            </td>
                            <td className="p-2">{l.description}</td>
                            <td dir="ltr" className="p-2 text-end font-mono-tabular">
                              {l.amount_minor}
                            </td>
                            <td dir="ltr" className="p-2 text-end font-mono-tabular text-slate-500">
                              {isAr ? "مطابق:" : "M:"}
                              {l.matched_minor}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div>
                  <h4 className="text-xs font-semibold mb-2">
                    {isAr ? "قيود الأستاذ العام للبنك" : "Ledger Bank Postings"}
                  </h4>
                  <div className="max-h-56 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded">
                    <table className="w-full text-xs">
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {reconDetail.ledger_postings.map((p) => (
                          <tr
                            key={p.posting_id}
                            onClick={() => setSelectedPostingId(p.posting_id)}
                            className={`cursor-pointer ${
                              selectedPostingId === p.posting_id
                                ? "bg-teal-50 dark:bg-teal-950/50"
                                : ""
                            }`}
                          >
                            <td dir="ltr" className="p-2 font-mono-tabular text-start">
                              {p.entry_date}
                            </td>
                            <td className="p-2">
                              <span dir="ltr" className="font-mono-tabular">
                                {p.je_document_number}
                              </span>{" "}
                              · {p.memo}
                            </td>
                            <td dir="ltr" className="p-2 text-end font-mono-tabular">
                              {p.amount_minor}
                            </td>
                            <td dir="ltr" className="p-2 text-end font-mono-tabular text-slate-500">
                              {isAr ? "مطابق:" : "M:"}
                              {p.matched_minor}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {hasPerm(tenantContext, "bank_reconciliation.match") && (
                <div className="flex flex-wrap items-start gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <input
                    data-testid="recon-match-amount-input"
                    dir="ltr"
                    inputMode="numeric"
                    value={matchAmtMinor}
                    onChange={(e) => setMatchAmtMinor(e.target.value)}
                    placeholder={isAr ? "مبلغ المطابقة (وحدة صغرى)" : "Matched Amount Minor"}
                    className="px-3 py-1.5 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 w-48"
                  />
                  <ActionHintButton
                    type="button"
                    testId="recon-match-btn"
                    disabled={!isOnline || busy || !selectedStmtLineId || !selectedPostingId}
                    disabledReason={matchDisabledReason}
                    onClick={async () => {
                      const post = reconDetail.ledger_postings.find(
                        (p) => p.posting_id === selectedPostingId
                      );
                      if (!post) return;
                      await runAction(
                        () =>
                          apiClient.matchBankStatementLine(aeId, reconDetail.session.id, {
                            statement_line_id: selectedStmtLineId,
                            allocations: [
                              {
                                journal_entry_id: post.journal_entry_id,
                                posting_id: post.posting_id,
                                matched_amount_minor: matchAmtMinor.trim(),
                              },
                            ],
                          }),
                        isAr ? "تمت مطابقة البند بنجاح" : "Statement line matched"
                      );
                      await loadReconDetail(reconDetail.session.id);
                    }}
                    className="px-3 py-1.5 rounded bg-[#155E59] text-white text-xs font-medium disabled:opacity-40"
                  >
                    {isAr ? "مطابقة السطر المحدد" : "Match Selected"}
                  </ActionHintButton>

                  {reconDetail.matches
                    .filter((m) => m.is_active)
                    .map((m) => (
                      <ActionHintButton
                        key={m.id}
                        type="button"
                        testId={`recon-unmatch-${m.id}`}
                        disabled={!isOnline || busy}
                        disabledReason={disabledReasonCommon}
                        onClick={async () => {
                          await runAction(
                            () =>
                              apiClient.unmatchBankStatementLine(aeId, reconDetail.session.id, {
                                match_id: m.id,
                                reason: "Manual unmatch in workbench",
                              }),
                            isAr ? "تم إلغاء المطابقة" : "Match removed"
                          );
                          await loadReconDetail(reconDetail.session.id);
                        }}
                        className="px-2.5 py-1 rounded border border-rose-300 text-rose-700 dark:text-rose-300 disabled:opacity-40 text-[11px]"
                      >
                        {isAr ? "إلغاء مطابقة" : "Unmatch"}{" "}
                        <span dir="ltr" className="font-mono-tabular">
                          {m.matched_amount_minor}
                        </span>
                      </ActionHintButton>
                    ))}
                </div>
              )}

              {/* Bank Fee / Interest Adjustment */}
              {hasPerm(tenantContext, "bank_reconciliation.match") && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <h4 className="text-xs font-semibold">
                    {isAr
                      ? "تسجيل رسوم بنكية أو فوائد دائنة"
                      : "Bank Fee / Interest Adjustment"}
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 items-start">
                    <select
                      data-testid="recon-adj-type-select"
                      value={adjType}
                      onChange={(e) => setAdjType(e.target.value as typeof adjType)}
                      className="px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="bank_fee">{formatDomainCodeLabel("bank_fee", locale)}</option>
                      <option value="interest_income">
                        {formatDomainCodeLabel("interest_income", locale)}
                      </option>
                      <option value="other_bank_charge">
                        {formatDomainCodeLabel("other_bank_charge", locale)}
                      </option>
                    </select>
                    <input
                      data-testid="recon-adj-amount-input"
                      dir="ltr"
                      inputMode="numeric"
                      value={adjAmtMinor}
                      onChange={(e) => setAdjAmtMinor(e.target.value)}
                      placeholder={isAr ? "المبلغ (وحدة صغرى)" : "Amount Minor"}
                      className="px-3 py-1.5 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <select
                      data-testid="recon-adj-offset-select"
                      value={adjOffsetAcctId}
                      onChange={(e) => setAdjOffsetAcctId(e.target.value)}
                      className="px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="">{isAr ? "الحساب المقابل..." : "Offset Account..."}</option>
                      {offsetAccounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.code} - {a.name}
                        </option>
                      ))}
                    </select>
                    <input
                      data-testid="recon-adj-desc-input"
                      value={adjDesc}
                      onChange={(e) => setAdjDesc(e.target.value)}
                      placeholder={isAr ? "وصف التسوية" : "Description"}
                      className="px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <ActionHintButton
                      type="button"
                      testId="recon-adj-submit-btn"
                      disabled={!isOnline || busy || !adjOffsetAcctId || !adjAmtMinor.trim()}
                      disabledReason={adjDisabledReason}
                      wrapperClassName="flex flex-col gap-0.5"
                      onClick={async () => {
                        await runAction(
                          () =>
                            apiClient.createBankReconAdjustment(aeId, reconDetail.session.id, {
                              fiscal_period_id: reconDetail.session.fiscal_period_id,
                              adjustment_date: reconDetail.session.statement_end_date,
                              adjustment_type: adjType,
                              amount_minor: adjAmtMinor.trim(),
                              offset_account_id: adjOffsetAcctId,
                              description: adjDesc.trim() || adjType,
                            }),
                          isAr ? "تم ترحيل التسوية البنكية" : "Bank adjustment posted"
                        );
                        setAdjAmtMinor("");
                        setAdjDesc("");
                        await loadReconDetail(reconDetail.session.id);
                      }}
                      className="px-3 py-1.5 rounded bg-slate-800 text-white text-xs font-medium disabled:opacity-40"
                    >
                      {isAr ? "ترحيل التسوية" : "Post Adjustment"}
                    </ActionHintButton>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
};
