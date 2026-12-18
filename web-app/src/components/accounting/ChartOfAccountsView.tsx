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

  // Edit state
  const [editing, setEditing] = useState<Wave3LedgerAccount | null>(null);
  const [editName, setEditName] = useState("");
  const [editParentId, setEditParentId] = useState("");
  const [editPostable, setEditPostable] = useState(true);

  // Posting map edits
  const [draftMapAccount, setDraftMapAccount] = useState<Record<string, string>>({});

  const effCurrency = currencyCode || baseCurrency;
  const availableCurrencies = entityContext?.currencies ?? (baseCurrency ? [{ code: baseCurrency, name: baseCurrency, minor_unit_scale: 2, is_base: true }] : []);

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
    if (!aeId || !isOnline || !effCurrency) {
      setFeedback({
        kind: "error",
        text: isAr ? "يجب مزامنة عملة المنشأة الأساسية قبل إنشاء حساب." : "Sync entity base currency before creating an account.",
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
        setFeedback({ kind: "success", text: isAr ? `تم إنشاء الحساب ${code.trim()}` : `Account ${code.trim()} created.` });
        setCode("");
        setName("");
        setParentId("");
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
        setFeedback({ kind: "success", text: isAr ? "تم تحديث الحساب." : "Account updated." });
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
        setFeedback({ kind: "success", text: isAr ? `تم تعطيل الحساب ${acc.code}` : `Account ${acc.code} deactivated.` });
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
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <FolderTree className="w-5 h-5 text-[#155E59]" />
            <span>{isAr ? "دليل الحسابات وخرائط الترحيل (M02)" : "Chart of Accounts & Posting Maps (M02)"}</span>
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            {isAr
              ? "هيكل حسابات هرمي، منع الحلقات الدائرية، حماية الحسابات المستخدمة، وربط الـ 30 مفتاح ترحيل معتمد."
              : "Hierarchical accounts, cycle prevention, in-use deactivation protection, and all 30 canonical posting map keys."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="coa-tab-accounts"
            onClick={() => setTab("accounts")}
            className={`px-3 py-1.5 rounded text-xs font-semibold ${
              tab === "accounts"
                ? "bg-[#155E59] text-white"
                : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
            }`}
          >
            {isAr ? "دليل الحسابات" : "Accounts"}
          </button>
          <button
            type="button"
            data-testid="coa-tab-posting-maps"
            onClick={() => setTab("posting_maps")}
            className={`px-3 py-1.5 rounded text-xs font-semibold inline-flex items-center gap-1 ${
              tab === "posting_maps"
                ? "bg-[#155E59] text-white"
                : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>{isAr ? "خرائط الترحيل (30)" : "Posting Maps (30)"}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={!isOnline || loading}
            className="p-1.5 rounded border border-slate-300 dark:border-slate-700"
            aria-label="Refresh"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      <Batch3FeedbackBanner feedback={feedback} />

      {tab === "accounts" && (
        <div className="space-y-4">
          {hasPerm(tenantContext, "account.create") && (
            <form
              onSubmit={handleCreateAccount}
              data-testid="coa-create-form"
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs"
            >
              <input
                data-testid="coa-code-input"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder={isAr ? "رمز الحساب (مثال 1110)" : "Account Code (e.g. 1110)"}
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-tabular"
              />
              <input
                data-testid="coa-name-input"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={isAr ? "اسم الحساب" : "Account Name"}
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <select
                data-testid="coa-class-select"
                value={accountClass}
                onChange={(e) => setAccountClass(e.target.value as Wave3LedgerAccount["account_class"])}
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {ACCOUNT_CLASSES.map((cls) => (
                  <option key={cls} value={cls}>{cls}</option>
                ))}
              </select>
              <select
                data-testid="coa-normal-side-select"
                value={normalSide}
                onChange={(e) => setNormalSide(e.target.value as Wave3LedgerAccount["normal_side"])}
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="debit">debit</option>
                <option value="credit">credit</option>
              </select>
              <select
                data-testid="coa-currency-select"
                value={effCurrency}
                onChange={(e) => setCurrencyCode(e.target.value)}
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-tabular"
              >
                {availableCurrencies.length === 0 && (
                  <option value="">{isAr ? "— اختر العملة —" : "— Select Currency —"}</option>
                )}
                {availableCurrencies.map((c) => (
                  <option key={c.code} value={c.code}>{c.code}</option>
                ))}
              </select>
              <select
                data-testid="coa-parent-select"
                value={parentId}
                onChange={(e) => setParentId(e.target.value)}
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">{isAr ? "بدون حساب أب (رئيسي)" : "No parent (root)"}</option>
                {parentCandidateAccounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.code} - {a.name}</option>
                ))}
              </select>
              <label className="inline-flex items-center gap-2 px-2">
                <input
                  type="checkbox"
                  checked={isPostable}
                  onChange={(e) => setIsPostable(e.target.checked)}
                />
                <span>{isAr ? "قابل للترحيل" : "Postable"}</span>
              </label>
              <button
                type="submit"
                data-testid="coa-create-btn"
                disabled={!isOnline || busy || !effCurrency}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded bg-[#155E59] text-white font-semibold disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isAr ? "إنشاء حساب" : "Create Account"}</span>
              </button>
            </form>
          )}

          {/* Filters */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute top-2 start-2.5 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setOffset(0);
                }}
                placeholder={isAr ? "بحث بالرمز أو الاسم..." : "Search code or name..."}
                className="ps-8 pe-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 w-56"
              />
            </div>
            <select
              value={classFilter}
              onChange={(e) => {
                setClassFilter(e.target.value);
                setOffset(0);
              }}
              className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">{isAr ? "كل التصنيفات" : "All Classes"}</option>
              {ACCOUNT_CLASSES.map((cls) => (
                <option key={cls} value={cls}>{cls}</option>
              ))}
            </select>
            <select
              data-testid="coa-postable-filter"
              value={postableFilter}
              onChange={(e) => {
                setPostableFilter(e.target.value as "" | "true" | "false");
                setOffset(0);
              }}
              className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">{isAr ? "الكل (رئيسي + مرحّل)" : "All (Group + Postable)"}</option>
              <option value="true">{isAr ? "قابلة للترحيل فقط" : "Postable Only"}</option>
              <option value="false">{isAr ? "حسابات رئيسية فقط" : "Header / Group Only"}</option>
            </select>
            <label className="inline-flex items-center gap-1.5 px-2">
              <input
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
            <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 rounded-lg p-4 flex flex-wrap items-center gap-3 text-xs">
              <span className="font-mono-tabular font-semibold">{editing.code}</span>
              <input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <select
                value={editParentId}
                onChange={(e) => setEditParentId(e.target.value)}
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">{isAr ? "بدون حساب أب" : "No parent"}</option>
                {parentCandidateAccounts.filter((a) => a.id !== editing.id).map((a) => (
                  <option key={a.id} value={a.id}>{a.code} - {a.name}</option>
                ))}
              </select>
              <label className="inline-flex items-center gap-1.5">
                <input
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
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-[#155E59] text-white font-semibold"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isAr ? "حفظ" : "Save"}</span>
              </button>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700"
              >
                {isAr ? "إلغاء" : "Cancel"}
              </button>
            </div>
          )}

          {/* Table */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
            {accounts.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                {isAr ? "لا توجد حسابات مطابقة." : "No matching ledger accounts."}
              </div>
            ) : (
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                    <th className="py-2 px-3 text-start">{isAr ? "الرمز" : "Code"}</th>
                    <th className="py-2 px-3 text-start">{isAr ? "اسم الحساب" : "Name"}</th>
                    <th className="py-2 px-3 text-start">{isAr ? "التصنيف" : "Class"}</th>
                    <th className="py-2 px-3 text-start">{isAr ? "الطبيعة" : "Side"}</th>
                    <th className="py-2 px-3 text-start">{isAr ? "العملة" : "Currency"}</th>
                    <th className="py-2 px-3 text-start">{isAr ? "الحالة" : "Status"}</th>
                    <th className="py-2 px-3 text-end">{isAr ? "إجراءات" : "Actions"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {accounts.map((acc) => {
                    const depth = getDepth(acc);
                    return (
                      <tr key={acc.id} className={!acc.is_active ? "opacity-55" : ""}>
                        <td className="py-2 px-3 font-mono-tabular font-semibold">{acc.code}</td>
                        <td className="py-2 px-3">
                          <span style={{ paddingInlineStart: `${depth * 14}px` }}>
                            {depth > 0 ? "↳ " : ""}
                            {acc.name}
                          </span>
                        </td>
                        <td className="py-2 px-3 font-mono-tabular">{acc.account_class}</td>
                        <td className="py-2 px-3 font-mono-tabular">{acc.normal_side}</td>
                        <td className="py-2 px-3 font-mono-tabular">{acc.currency_code}</td>
                        <td className="py-2 px-3">
                          {acc.is_active
                            ? acc.is_postable
                              ? isAr ? "نشط / مرحّل" : "Active / Postable"
                              : isAr ? "نشط / رئيسي" : "Active / Group"
                            : isAr ? "معطّل" : "Inactive"}
                        </td>
                        <td className="py-2 px-3 text-end space-x-1.5">
                          {hasPerm(tenantContext, "account.update") && acc.is_active && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditing(acc);
                                setEditName(acc.name);
                                setEditParentId(acc.parent_id ?? "");
                                setEditPostable(acc.is_postable);
                              }}
                              className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px]"
                            >
                              {isAr ? "تعديل" : "Edit"}
                            </button>
                          )}
                          {hasPerm(tenantContext, "account.deactivate") && acc.is_active && (
                            <button
                              type="button"
                              disabled={busy || acc.has_postings}
                              title={acc.has_postings ? (isAr ? "الحساب مستخدم في قيود تاريخية" : "Account has historical postings") : undefined}
                              onClick={() => void handleDeactivate(acc)}
                              className="inline-flex items-center gap-0.5 px-2 py-1 rounded border border-rose-300 text-rose-700 dark:text-rose-300 text-[11px] disabled:opacity-40"
                            >
                              <Ban className="w-3 h-3" />
                              <span>{isAr ? "تعطيل" : "Deactivate"}</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {totalCount > 0 && (
            <div className="flex items-center justify-between text-xs" data-testid="coa-pagination">
              <span className="font-mono-tabular text-slate-600 dark:text-slate-400">
                {`${offset + 1} - ${Math.min(offset + accounts.length, totalCount)} / ${totalCount}`}
              </span>
              {totalCount > limit && (
                <div className="space-x-2">
                  <button
                    type="button"
                    disabled={offset === 0 || loading}
                    onClick={() => setOffset(Math.max(0, offset - limit))}
                    className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
                  >
                    {isAr ? "السابق" : "Prev"}
                  </button>
                  <button
                    type="button"
                    disabled={offset + limit >= totalCount || loading}
                    onClick={() => setOffset(offset + limit)}
                    className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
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
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                <th className="py-2 px-3 text-start">{isAr ? "مفتاح الترحيل" : "Mapping Key"}</th>
                <th className="py-2 px-3 text-start">{isAr ? "الحساب المربوط حالياً" : "Current Account"}</th>
                <th className="py-2 px-3 text-start">{isAr ? "تعيين / تحديث الحساب" : "Assign Account"}</th>
                <th className="py-2 px-3 text-end">{isAr ? "حفظ" : "Save"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {CANONICAL_POSTING_MAP_KEYS_30.map((key) => {
                const current = postingMapByKey.get(key);
                return (
                  <tr key={key}>
                    <td dir="ltr" className="py-2 px-3 font-mono-tabular font-semibold">{key}</td>
                    <td className="py-2 px-3">
                      {current ? `${current.account_code} - ${current.account_name}` : (isAr ? "غير مربوط" : "Unmapped")}
                    </td>
                    <td className="py-2 px-3">
                      <select
                        data-testid={`posting-map-select-${key}`}
                        value={draftMapAccount[key] ?? ""}
                        onChange={(e) => setDraftMapAccount((prev) => ({ ...prev, [key]: e.target.value }))}
                        className="w-full max-w-xs px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="">{isAr ? "— اختر حساباً قابلاً للترحيل —" : "— Select postable account —"}</option>
                        {postableActiveAccounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.code} - {a.name} ({a.account_class}/{a.normal_side})
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 px-3 text-end">
                      {hasPerm(tenantContext, "account.posting_map.manage") && (
                        <button
                          type="button"
                          data-testid={`posting-map-save-${key}`}
                          disabled={!isOnline || busy || !draftMapAccount[key]}
                          onClick={() => void handleSavePostingMap(key)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#155E59] text-white text-[11px] font-semibold disabled:opacity-40"
                        >
                          <Save className="w-3 h-3" />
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
