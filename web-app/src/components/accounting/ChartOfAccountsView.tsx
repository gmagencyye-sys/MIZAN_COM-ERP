import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Ban, FolderTree, Link2, Plus, RefreshCw, Save, Search } from "lucide-react";
import type { LocaleCode } from "../../domain/i18n";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import {
  CANONICAL_POSTING_MAP_KEYS_30,
  type EntityContextData,
  type MizanWebApiClient,
  type Wave3LedgerAccount,
  type Wave3PostingMap,
} from "../../api/mizanApiClient";
import { Batch3FeedbackBanner, formatApiError, hasPerm, type Batch3Feedback } from "../batch3/Batch3Shared";
import { DocumentStatusBadge } from "../ui/DocumentStatusBadge";
import { FormSectionCard, InlineFieldError } from "../ui/FormSectionCard";
import {
  MobileRecordCard,
  MobileRecordField,
  ResponsiveDataList,
} from "../ui/ResponsiveDataList";

interface ChartOfAccountsViewProps {
  readonly locale: LocaleCode;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly entityContext: EntityContextData | null;
  readonly apiClient: MizanWebApiClient;
  readonly onRefreshEntityContext?: () => Promise<void>;
}

const ACCOUNT_CLASSES: readonly Wave3LedgerAccount["account_class"][] = [
  "asset",
  "liability",
  "equity",
  "revenue",
  "expense",
  "fx_position",
];

function getAccountClassLabel(cls: Wave3LedgerAccount["account_class"], isAr: boolean): string {
  switch (cls) {
    case "asset":
      return isAr ? "أصول" : "Asset";
    case "liability":
      return isAr ? "التزامات" : "Liability";
    case "equity":
      return isAr ? "حقوق ملكية" : "Equity";
    case "revenue":
      return isAr ? "إيرادات" : "Revenue";
    case "expense":
      return isAr ? "مصروفات" : "Expense";
    case "fx_position":
      return isAr ? "مركز عملات أجنبية" : "FX Position";
  }
}

function getNormalSideLabel(side: Wave3LedgerAccount["normal_side"], isAr: boolean): string {
  return side === "debit" ? (isAr ? "مدين" : "Debit") : (isAr ? "دائن" : "Credit");
}

export const ChartOfAccountsView: React.FC<ChartOfAccountsViewProps> = ({
  locale,
  isOnline,
  tenantContext,
  entityContext,
  apiClient,
  onRefreshEntityContext,
}) => {
  const isAr = locale === "ar";
  const aeId = tenantContext.accountingEntityId.trim();
  const baseCurrency = entityContext?.base_currency?.code ?? tenantContext.currencyCode ?? "";

  const [tab, setTab] = useState<"accounts" | "posting_maps">("accounts");
  const [accounts, setAccounts] = useState<Wave3LedgerAccount[]>([]);
  const [selectorAccounts, setSelectorAccounts] = useState<Wave3LedgerAccount[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [offset, setOffset] = useState(0);
  const limit = 50;
  const [postingMaps, setPostingMaps] = useState<Wave3PostingMap[]>([]);
  const [includeInactive, setIncludeInactive] = useState(false);
  const [postableFilter, setPostableFilter] = useState<"" | "true" | "false">("");
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Batch3Feedback | null>(null);

  // Create account form
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [accountClass, setAccountClass] = useState<Wave3LedgerAccount["account_class"]>("asset");
  const [normalSide, setNormalSide] = useState<Wave3LedgerAccount["normal_side"]>("debit");
  const [currencyCode, setCurrencyCode] = useState("");
  const [parentId, setParentId] = useState("");
  const [isPostable, setIsPostable] = useState(true);
  const [attemptedCreate, setAttemptedCreate] = useState(false);

  // Edit state
  const [editing, setEditing] = useState<Wave3LedgerAccount | null>(null);
  const [editName, setEditName] = useState("");
  const [editParentId, setEditParentId] = useState("");
  const [editPostable, setEditPostable] = useState(true);

  // Posting map edits
  const [draftMapAccount, setDraftMapAccount] = useState<Record<string, string>>({});

  const effCurrency = currencyCode || baseCurrency;
  const availableCurrencies =
    entityContext?.currencies ??
    (baseCurrency && tenantContext.currencyScale !== null
      ? [{ code: baseCurrency, name: baseCurrency, minor_unit_scale: tenantContext.currencyScale, is_base: true }]
      : []);

  const createErrors = useMemo(() => {
    const errs: { code?: string; name?: string; currency?: string } = {};
    if (attemptedCreate && !code.trim()) {
      errs.code = isAr ? "أدخل رمز الحساب." : "Enter an account code.";
    }
    if (attemptedCreate && !name.trim()) {
      errs.name = isAr ? "أدخل اسم الحساب." : "Enter an account name.";
    }
    if (attemptedCreate && !effCurrency) {
      errs.currency = isAr
        ? "يجب مزامنة عملة المنشأة أولاً."
        : "Sync entity base currency first.";
    }
    return errs;
  }, [attemptedCreate, code, effCurrency, isAr, name]);

  const loadAll = useCallback(async () => {
    if (!aeId || !isOnline) return;
    setLoading(true);
    try {
      const [accRes, selRes, pmRes] = await Promise.all([
        apiClient.listAccounts(aeId, {
          includeInactive,
          ...(postableFilter !== "" ? { isPostable: postableFilter === "true" } : {}),
          ...(classFilter ? { accountClass: classFilter } : {}),
          ...(search.trim() ? { search: search.trim() } : {}),
          limit,
          offset,
        }),
        apiClient.listAccounts(aeId, {
          isActive: true,
          limit: 200,
          offset: 0,
        }),
        apiClient.listPostingMaps(aeId),
      ]);
      if (accRes.ok && accRes.data) {
        setAccounts(accRes.data.items);
        setTotalCount(accRes.data.total_count ?? accRes.data.items.length);
      } else {
        setFeedback({ kind: "error", text: formatApiError(accRes, locale) });
      }
      if (selRes.ok && selRes.data) {
        setSelectorAccounts(selRes.data.items);
      }
      if (pmRes.ok && pmRes.data) {
        setPostingMaps(pmRes.data.items);
        const nextDraft: Record<string, string> = {};
        for (const pm of pmRes.data.items) nextDraft[pm.mapping_key] = pm.account_id;
        setDraftMapAccount(nextDraft);
      }
    } finally {
      setLoading(false);
    }
  }, [aeId, isOnline, includeInactive, postableFilter, classFilter, search, offset, apiClient, locale]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const accountsById = useMemo(() => {
    const map = new Map<string, Wave3LedgerAccount>();
    for (const a of selectorAccounts) map.set(a.id, a);
    for (const a of accounts) map.set(a.id, a);
    return map;
  }, [accounts, selectorAccounts]);

  const parentCandidateAccounts = useMemo(
    () => selectorAccounts.filter((a) => a.is_active && !a.is_postable),
    [selectorAccounts]
  );

  const postableActiveAccounts = useMemo(
    () => selectorAccounts.filter((a) => a.is_active && a.is_postable),
    [selectorAccounts]
  );

  const postingMapByKey = useMemo(() => {
    const map = new Map<string, Wave3PostingMap>();
    for (const pm of postingMaps) map.set(pm.mapping_key, pm);
    return map;
  }, [postingMaps]);

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttemptedCreate(true);
    if (!aeId || !isOnline || !code.trim() || !name.trim()) return;
    if (!effCurrency) {
      setFeedback({
        kind: "error",
        text: isAr
          ? "يجب مزامنة عملة المنشأة الأساسية قبل إنشاء حساب."
          : "Sync entity base currency before creating an account.",
      });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiClient.createAccount(aeId, {
        code: code.trim(),
        name: name.trim(),
        account_class: accountClass,
        normal_side: normalSide,
        currency_code: effCurrency.toUpperCase(),
        parent_id: parentId || null,
        is_postable: isPostable,
      });
      if (res.ok) {
        setFeedback({
          kind: "success",
          text: isAr ? `تم إنشاء الحساب ${code.trim()} بنجاح.` : `Account ${code.trim()} created.`,
        });
        setCode("");
        setName("");
        setParentId("");
        setAttemptedCreate(false);
        await loadAll();
        await onRefreshEntityContext?.();
      } else {
        setFeedback({ kind: "error", text: formatApiError(res, locale) });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editing || !aeId || !isOnline) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiClient.updateAccount(aeId, editing.id, {
        expected_version: editing.version,
        name: editName.trim(),
        parent_id: editParentId || null,
        is_postable: editPostable,
      });
      if (res.ok) {
        setFeedback({ kind: "success", text: isAr ? "تم تحديث الحساب بنجاح." : "Account updated." });
        setEditing(null);
        await loadAll();
        await onRefreshEntityContext?.();
      } else {
        setFeedback({ kind: "error", text: formatApiError(res, locale) });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDeactivate = async (acc: Wave3LedgerAccount) => {
    if (!aeId || !isOnline) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiClient.deactivateAccount(aeId, acc.id, {
        expected_version: acc.version,
        reason: isAr ? "تعطيل من إدارة دليل الحسابات" : "Deactivated from Chart of Accounts management",
      });
      if (res.ok) {
        setFeedback({
          kind: "success",
          text: isAr ? `تم تعطيل الحساب ${acc.code}` : `Account ${acc.code} deactivated.`,
        });
        await loadAll();
        await onRefreshEntityContext?.();
      } else {
        setFeedback({ kind: "error", text: formatApiError(res, locale) });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSavePostingMap = async (mappingKey: string) => {
    const accountId = draftMapAccount[mappingKey];
    if (!aeId || !isOnline || !accountId) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiClient.upsertPostingMap(aeId, mappingKey, {
        account_id: accountId,
        is_active: true,
      });
      if (res.ok) {
        setFeedback({
          kind: "success",
          text: isAr ? `تم حفظ ربط ${mappingKey}` : `Posting map '${mappingKey}' saved.`,
        });
        await loadAll();
        await onRefreshEntityContext?.();
      } else {
        setFeedback({ kind: "error", text: formatApiError(res, locale) });
      }
    } finally {
      setBusy(false);
    }
  };

  const getDepth = (acc: Wave3LedgerAccount): number => {
    let depth = 0;
    let cur = acc.parent_id;
    const seen = new Set<string>([acc.id]);
    while (cur && depth < 6 && !seen.has(cur)) {
      seen.add(cur);
      depth++;
      cur = accountsById.get(cur)?.parent_id ?? null;
    }
    return depth;
  };

  return (
    <div className="space-y-5" data-testid="coa-view">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <FolderTree className="w-5 h-5 text-[#155E59]" aria-hidden="true" />
            <span>{isAr ? "دليل الحسابات وخرائط الترحيل" : "Chart of Accounts & Posting Maps"}</span>
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {isAr
              ? "هيكل حسابات هرمي واضح مع حماية الحسابات المستخدمة في القيود وربط مفاتيح الترحيل الآلي."
              : "Hierarchical account structure with historical posting protection and automatic posting maps."}
          </p>
        </div>
        <div className="w-full max-w-full min-w-0 flex items-center gap-2 overflow-x-auto pb-1">
          <button
            type="button"
            data-testid="coa-tab-accounts"
            onClick={() => setTab("accounts")}
            className={`min-h-[44px] lg:min-h-[38px] px-4 py-2 rounded-md text-sm font-semibold whitespace-nowrap shrink-0 transition-colors ${
              tab === "accounts"
                ? "bg-[#155E59] text-white"
                : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            }`}
          >
            {isAr ? "دليل الحسابات" : "Accounts"}
          </button>
          <button
            type="button"
            data-testid="coa-tab-posting-maps"
            onClick={() => setTab("posting_maps")}
            className={`min-h-[44px] lg:min-h-[38px] px-4 py-2 rounded-md text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
              tab === "posting_maps"
                ? "bg-[#155E59] text-white"
                : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            }`}
          >
            <Link2 className="w-4 h-4" aria-hidden="true" />
            <span>{isAr ? "خرائط الترحيل (30)" : "Posting Maps (30)"}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={!isOnline || loading}
            className="min-h-[44px] min-w-[44px] lg:min-h-[38px] lg:min-w-[38px] inline-flex items-center justify-center p-2 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
            aria-label={isAr ? "تحديث" : "Refresh"}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      <Batch3FeedbackBanner feedback={feedback} />

      {tab === "accounts" && (
        <div className="space-y-5">
          {hasPerm(tenantContext, "account.create") && (
            <FormSectionCard
              title={isAr ? "إضافة حساب جديد" : "Add New Ledger Account"}
              subtitle={
                isAr
                  ? "الحساب الرئيسي يجمع الحسابات الفرعية، بينما الحساب القابل للترحيل تُسجَّل عليه القيود اليومية مباشرة."
                  : "Header accounts group sub-accounts, while postable accounts receive journal postings directly."
              }
            >
              <form
                onSubmit={handleCreateAccount}
                noValidate
                data-testid="coa-create-form"
                className="space-y-4"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label
                      htmlFor="coa-code-field"
                      className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5"
                    >
                      {isAr ? "رمز الحساب" : "Account Code"}{" "}
                      <span className="text-rose-600" aria-hidden="true">*</span>
                    </label>
                    <input
                      id="coa-code-field"
                      data-testid="coa-code-input"
                      dir="ltr"
                      required
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      aria-invalid={Boolean(createErrors.code)}
                      placeholder={isAr ? "مثال: 1110" : "e.g. 1110"}
                      className="w-full px-3.5 py-2.5 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-tabular focus:outline-none focus:ring-2 focus:ring-[#155E59]"
                    />
                    <InlineFieldError message={createErrors.code} />
                  </div>

                  <div>
                    <label
                      htmlFor="coa-name-field"
                      className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5"
                    >
                      {isAr ? "اسم الحساب" : "Account Name"}{" "}
                      <span className="text-rose-600" aria-hidden="true">*</span>
                    </label>
                    <input
                      id="coa-name-field"
                      data-testid="coa-name-input"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      aria-invalid={Boolean(createErrors.name)}
                      placeholder={isAr ? "مثال: الصندوق الرئيسي" : "e.g. Main Cash Box"}
                      className="w-full px-3.5 py-2.5 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-[#155E59]"
                    />
                    <InlineFieldError message={createErrors.name} />
                  </div>

                  <div>
                    <label
                      htmlFor="coa-class-field"
                      className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5"
                    >
                      {isAr ? "تصنيف الحساب" : "Account Class"}{" "}
                      <span className="text-rose-600" aria-hidden="true">*</span>
                    </label>
                    <select
                      id="coa-class-field"
                      data-testid="coa-class-select"
                      value={accountClass}
                      onChange={(e) => setAccountClass(e.target.value as Wave3LedgerAccount["account_class"])}
                      className="w-full px-3.5 py-2.5 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-[#155E59]"
                    >
                      {ACCOUNT_CLASSES.map((cls) => (
                        <option key={cls} value={cls}>
                          {getAccountClassLabel(cls, isAr)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="coa-normal-side-field"
                      className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5"
                    >
                      {isAr ? "الطبيعة المحاسبية" : "Normal Side"}{" "}
                      <span className="text-rose-600" aria-hidden="true">*</span>
                    </label>
                    <select
                      id="coa-normal-side-field"
                      data-testid="coa-normal-side-select"
                      value={normalSide}
                      onChange={(e) => setNormalSide(e.target.value as Wave3LedgerAccount["normal_side"])}
                      className="w-full px-3.5 py-2.5 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-[#155E59]"
                    >
                      <option value="debit">{getNormalSideLabel("debit", isAr)}</option>
                      <option value="credit">{getNormalSideLabel("credit", isAr)}</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="coa-currency-field"
                      className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5"
                    >
                      {isAr ? "العملة" : "Currency"}{" "}
                      <span className="text-rose-600" aria-hidden="true">*</span>
                    </label>
                    <select
                      id="coa-currency-field"
                      data-testid="coa-currency-select"
                      value={effCurrency}
                      onChange={(e) => setCurrencyCode(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-tabular focus:outline-none focus:ring-2 focus:ring-[#155E59]"
                    >
                      {availableCurrencies.length === 0 && (
                        <option value="">{isAr ? "— اختر العملة —" : "— Select Currency —"}</option>
                      )}
                      {availableCurrencies.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code}
                        </option>
                      ))}
                    </select>
                    <InlineFieldError message={createErrors.currency} />
                  </div>

                  <div>
                    <label
                      htmlFor="coa-parent-field"
                      className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5"
                    >
                      {isAr ? "الحساب الأب" : "Parent Account"}{" "}
                      <span className="text-xs font-normal text-slate-500">
                        ({isAr ? "اختياري" : "Optional"})
                      </span>
                    </label>
                    <select
                      id="coa-parent-field"
                      data-testid="coa-parent-select"
                      value={parentId}
                      onChange={(e) => setParentId(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-[#155E59]"
                    >
                      <option value="">{isAr ? "بدون حساب أب (رئيسي)" : "No parent (root)"}</option>
                      {parentCandidateAccounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.code} - {a.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <label
                    htmlFor="coa-postable-checkbox"
                    className="inline-flex items-center gap-2 text-sm font-medium text-slate-800 dark:text-slate-200 cursor-pointer"
                  >
                    <input
                      id="coa-postable-checkbox"
                      type="checkbox"
                      checked={isPostable}
                      onChange={(e) => setIsPostable(e.target.checked)}
                      className="rounded border-slate-300 text-[#155E59] focus:ring-[#155E59]"
                    />
                    <span>
                      {isAr
                        ? "حساب قابل للترحيل المباشر (تُسجَّل عليه القيود)"
                        : "Postable account (accepts direct journal postings)"}
                    </span>
                  </label>

                  <button
                    type="submit"
                    data-testid="coa-create-btn"
                    disabled={!isOnline || busy}
                    className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-md bg-[#155E59] hover:bg-[#0F4C48] text-white text-sm font-semibold disabled:opacity-40 whitespace-nowrap transition-colors"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    <span>{busy ? (isAr ? "جارٍ الحفظ..." : "Saving...") : isAr ? "إنشاء الحساب" : "Create Account"}</span>
                  </button>
                </div>
              </form>
            </FormSectionCard>
          )}

          {/* Filters */}
          <div className="flex flex-wrap items-center gap-2.5 text-sm">
            <div className="relative">
              <label htmlFor="coa-search-input" className="sr-only">
                {isAr ? "بحث بالرمز أو الاسم" : "Search code or name"}
              </label>
              <Search className="w-4 h-4 text-slate-400 absolute top-2.5 start-3 pointer-events-none" />
              <input
                id="coa-search-input"
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setOffset(0);
                }}
                placeholder={isAr ? "بحث بالرمز أو الاسم..." : "Search code or name..."}
                className="ps-9 pe-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 w-60"
              />
            </div>
            <label htmlFor="coa-class-filter" className="sr-only">
              {isAr ? "تصفية حسب التصنيف" : "Filter by account class"}
            </label>
            <select
              id="coa-class-filter"
              value={classFilter}
              onChange={(e) => {
                setClassFilter(e.target.value);
                setOffset(0);
              }}
              className="px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">{isAr ? "كل التصنيفات" : "All Classes"}</option>
              {ACCOUNT_CLASSES.map((cls) => (
                <option key={cls} value={cls}>
                  {getAccountClassLabel(cls, isAr)}
                </option>
              ))}
            </select>
            <label htmlFor="coa-postable-filter-select" className="sr-only">
              {isAr ? "تصفية حسب نوع الحساب" : "Filter by account type"}
            </label>
            <select
              id="coa-postable-filter-select"
              data-testid="coa-postable-filter"
              value={postableFilter}
              onChange={(e) => {
                setPostableFilter(e.target.value as "" | "true" | "false");
                setOffset(0);
              }}
              className="px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">{isAr ? "الكل (رئيسي + مرحّل)" : "All (Group + Postable)"}</option>
              <option value="true">{isAr ? "قابلة للترحيل فقط" : "Postable Only"}</option>
              <option value="false">{isAr ? "حسابات رئيسية فقط" : "Header / Group Only"}</option>
            </select>
            <label
              htmlFor="coa-show-inactive"
              className="inline-flex items-center gap-2 px-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer"
            >
              <input
                id="coa-show-inactive"
                type="checkbox"
                checked={includeInactive}
                onChange={(e) => {
                  setIncludeInactive(e.target.checked);
                  setOffset(0);
                }}
              />
              <span>{isAr ? "إظهار المعطّلة" : "Show Inactive"}</span>
            </label>
          </div>

          {editing && (
            <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 rounded-lg p-4 flex flex-wrap items-end gap-3 text-sm">
              <div className="space-y-1">
                <span className="text-xs font-semibold text-amber-900 dark:text-amber-300">
                  {isAr ? "تعديل الحساب" : "Editing"}
                </span>
                <div className="font-mono-tabular font-bold text-slate-900 dark:text-white" dir="ltr">
                  {editing.code}
                </div>
              </div>
              <div className="min-w-[200px]">
                <label htmlFor="coa-edit-name" className="block text-xs font-semibold mb-1">
                  {isAr ? "الاسم الجديد" : "New Name"}
                </label>
                <input
                  id="coa-edit-name"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="min-w-[200px]">
                <label htmlFor="coa-edit-parent" className="block text-xs font-semibold mb-1">
                  {isAr ? "الحساب الأب" : "Parent"}
                </label>
                <select
                  id="coa-edit-parent"
                  value={editParentId}
                  onChange={(e) => setEditParentId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">{isAr ? "بدون حساب أب" : "No parent"}</option>
                  {parentCandidateAccounts
                    .filter((a) => a.id !== editing.id)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.code} - {a.name}
                      </option>
                    ))}
                </select>
              </div>
              <label htmlFor="coa-edit-postable" className="inline-flex items-center gap-1.5 py-2 cursor-pointer">
                <input
                  id="coa-edit-postable"
                  type="checkbox"
                  checked={editPostable}
                  onChange={(e) => setEditPostable(e.target.checked)}
                />
                <span>{isAr ? "قابل للترحيل" : "Postable"}</span>
              </label>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveEdit()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#155E59] text-white text-sm font-semibold"
              >
                <Save className="w-4 h-4" aria-hidden="true" />
                <span>{isAr ? "حفظ" : "Save"}</span>
              </button>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium"
              >
                {isAr ? "إلغاء" : "Cancel"}
              </button>
            </div>
          )}

          {/* Accounts Responsive List */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden p-3 md:p-0">
            <ResponsiveDataList
              locale={locale}
              items={accounts}
              getKey={(acc) => acc.id}
              mobileListTestId="mobile-coa-list"
              emptyState={
                <div className="p-8 text-center text-sm text-slate-500">
                  {isAr ? "لا توجد حسابات مطابقة." : "No matching ledger accounts."}
                </div>
              }
              renderCard={(acc) => (
                <MobileRecordCard
                  testId={`mobile-card-coa-${acc.id}`}
                  title={acc.name}
                  subtitle={acc.code}
                  subtitleLtr
                  badge={
                    <DocumentStatusBadge
                      status={acc.is_active ? "active" : "inactive"}
                      locale={locale}
                    />
                  }
                  footer={
                    (hasPerm(tenantContext, "account.update") ||
                      hasPerm(tenantContext, "account.deactivate")) &&
                    acc.is_active ? (
                      <>
                        {hasPerm(tenantContext, "account.update") && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditing(acc);
                              setEditName(acc.name);
                              setEditParentId(acc.parent_id ?? "");
                              setEditPostable(acc.is_postable);
                            }}
                            className="flex-1 inline-flex items-center justify-center px-3 py-2 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                          >
                            {isAr ? "تعديل" : "Edit"}
                          </button>
                        )}
                        {hasPerm(tenantContext, "account.deactivate") && (
                          <button
                            type="button"
                            disabled={busy || acc.has_postings}
                            onClick={() => void handleDeactivate(acc)}
                            className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-md border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold disabled:opacity-40"
                          >
                            <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{isAr ? "تعطيل" : "Deactivate"}</span>
                          </button>
                        )}
                      </>
                    ) : undefined
                  }
                >
                  <MobileRecordField
                    label={isAr ? "التصنيف" : "Class"}
                    value={getAccountClassLabel(acc.account_class, isAr)}
                  />
                  <MobileRecordField
                    label={isAr ? "الطبيعة" : "Side"}
                    value={getNormalSideLabel(acc.normal_side, isAr)}
                  />
                  <MobileRecordField
                    label={isAr ? "العملة" : "Currency"}
                    value={acc.currency_code}
                    ltr
                  />
                  <MobileRecordField
                    label={isAr ? "النوع" : "Type"}
                    value={
                      acc.is_postable
                        ? isAr ? "قابل للترحيل" : "Postable"
                        : isAr ? "رئيسي" : "Header"
                    }
                  />
                </MobileRecordCard>
              )}
              renderTable={() => (
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 text-xs">
                      <th className="py-2.5 px-3 text-start">{isAr ? "الرمز" : "Code"}</th>
                      <th className="py-2.5 px-3 text-start">{isAr ? "اسم الحساب" : "Name"}</th>
                      <th className="py-2.5 px-3 text-start">{isAr ? "التصنيف" : "Class"}</th>
                      <th className="py-2.5 px-3 text-start">{isAr ? "الطبيعة" : "Side"}</th>
                      <th className="py-2.5 px-3 text-start">{isAr ? "العملة" : "Currency"}</th>
                      <th className="py-2.5 px-3 text-start">{isAr ? "الحالة" : "Status"}</th>
                      <th className="py-2.5 px-3 text-end">{isAr ? "إجراءات" : "Actions"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {accounts.map((acc) => {
                      const depth = getDepth(acc);
                      return (
                        <tr key={acc.id} className={!acc.is_active ? "opacity-60" : ""}>
                          <td dir="ltr" className="py-2.5 px-3 font-mono-tabular font-semibold text-start">
                            {acc.code}
                          </td>
                          <td className="py-2.5 px-3">
                            <span style={{ paddingInlineStart: `${depth * 14}px` }}>
                              {depth > 0 ? "↳ " : ""}
                              {acc.name}
                            </span>
                            <span className="block text-xs text-slate-500 dark:text-slate-400" style={{ paddingInlineStart: `${depth * 14}px` }}>
                              {acc.is_postable
                                ? isAr ? "قابل للترحيل" : "Postable"
                                : isAr ? "حساب رئيسي (تجميعي)" : "Header / Group"}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">{getAccountClassLabel(acc.account_class, isAr)}</td>
                          <td className="py-2.5 px-3">{getNormalSideLabel(acc.normal_side, isAr)}</td>
                          <td dir="ltr" className="py-2.5 px-3 font-mono-tabular text-start">{acc.currency_code}</td>
                          <td className="py-2.5 px-3">
                            <DocumentStatusBadge
                              status={acc.is_active ? "active" : "inactive"}
                              locale={locale}
                            />
                          </td>
                          <td className="py-2.5 px-3 text-end">
                            <div className="inline-flex items-center gap-2">
                              {hasPerm(tenantContext, "account.update") && acc.is_active && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditing(acc);
                                    setEditName(acc.name);
                                    setEditParentId(acc.parent_id ?? "");
                                    setEditPostable(acc.is_postable);
                                  }}
                                  className="px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium"
                                >
                                  {isAr ? "تعديل" : "Edit"}
                                </button>
                              )}
                              {hasPerm(tenantContext, "account.deactivate") && acc.is_active && (
                                <button
                                  type="button"
                                  disabled={busy || acc.has_postings}
                                  title={
                                    acc.has_postings
                                      ? isAr
                                        ? "الحساب مستخدم في قيود تاريخية"
                                        : "Account has historical postings"
                                      : undefined
                                  }
                                  onClick={() => void handleDeactivate(acc)}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-medium disabled:opacity-40"
                                >
                                  <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>{isAr ? "تعطيل" : "Deactivate"}</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            />
          </div>

          {totalCount > 0 && (
            <div className="flex items-center justify-between text-xs" data-testid="coa-pagination">
              <span className="font-mono-tabular text-slate-600 dark:text-slate-400">
                {`${offset + 1} - ${Math.min(offset + accounts.length, totalCount)} / ${totalCount}`}
              </span>
              {totalCount > limit && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={offset === 0 || loading}
                    onClick={() => setOffset(Math.max(0, offset - limit))}
                    className="px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                  >
                    {isAr ? "السابق" : "Prev"}
                  </button>
                  <button
                    type="button"
                    disabled={offset + limit >= totalCount || loading}
                    onClick={() => setOffset(offset + limit)}
                    className="px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                  >
                    {isAr ? "التالي" : "Next"}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {tab === "posting_maps" && (
        <div
          data-testid="posting-maps-panel"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto"
        >
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 text-xs">
                <th className="py-2.5 px-3 text-start">{isAr ? "مفتاح الترحيل" : "Mapping Key"}</th>
                <th className="py-2.5 px-3 text-start">{isAr ? "الحساب المربوط حالياً" : "Current Account"}</th>
                <th className="py-2.5 px-3 text-start">{isAr ? "تعيين / تحديث الحساب" : "Assign Account"}</th>
                <th className="py-2.5 px-3 text-end">{isAr ? "حفظ" : "Save"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {CANONICAL_POSTING_MAP_KEYS_30.map((key) => {
                const current = postingMapByKey.get(key);
                return (
                  <tr key={key}>
                    <td dir="ltr" className="py-2.5 px-3 font-mono-tabular font-semibold text-start text-xs">
                      {key}
                    </td>
                    <td className="py-2.5 px-3">
                      {current
                        ? `${current.account_code} - ${current.account_name}`
                        : isAr
                          ? "غير مربوط"
                          : "Unmapped"}
                    </td>
                    <td className="py-2.5 px-3">
                      <label htmlFor={`posting-map-field-${key}`} className="sr-only">
                        {isAr ? `حساب مفتاح الترحيل ${key}` : `Account for ${key}`}
                      </label>
                      <select
                        id={`posting-map-field-${key}`}
                        data-testid={`posting-map-select-${key}`}
                        value={draftMapAccount[key] ?? ""}
                        onChange={(e) =>
                          setDraftMapAccount((prev) => ({ ...prev, [key]: e.target.value }))
                        }
                        className="w-full max-w-xs px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="">
                          {isAr ? "— اختر حساباً قابلاً للترحيل —" : "— Select postable account —"}
                        </option>
                        {postableActiveAccounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.code} - {a.name} ({getAccountClassLabel(a.account_class, isAr)}/{getNormalSideLabel(a.normal_side, isAr)})
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2.5 px-3 text-end">
                      {hasPerm(tenantContext, "account.posting_map.manage") && (
                        <button
                          type="button"
                          data-testid={`posting-map-save-${key}`}
                          disabled={!isOnline || busy || !draftMapAccount[key]}
                          onClick={() => void handleSavePostingMap(key)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#155E59] hover:bg-[#0F4C48] text-white text-xs font-semibold disabled:opacity-40 whitespace-nowrap"
                        >
                          <Save className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{isAr ? "حفظ" : "Save"}</span>
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
