import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Boxes, CheckCircle2, FolderTree, Layers, RefreshCw, XCircle } from "lucide-react";
import type { LocaleCode } from "../../domain/i18n";
import { formatMinorBigInt } from "../../domain/monetary";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import type {
  AnalyticalDimensionItem,
  CostCenterItem,
  CostCenterSummaryResponse,
  EntityContextData,
  MizanWebApiClient,
} from "../../api/mizanApiClient";
import { EmptyOrErrorState } from "../ui/EmptyOrErrorState";

interface CostCentersViewProps {
  readonly locale: LocaleCode;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly entityContext?: EntityContextData | null;
  readonly apiClient: MizanWebApiClient;
}

function formatMoneySafe(
  minorStr: string,
  scale: number | null,
  currencyCode: string | null
): string {
  try {
    const val = BigInt(minorStr);
    if (scale !== null && currencyCode) {
      return formatMinorBigInt(val, scale, currencyCode);
    }
    return currencyCode ? `${val.toString()} ${currencyCode}` : val.toString();
  } catch {
    return minorStr;
  }
}

interface TreeCostCenterNode {
  readonly item: CostCenterItem;
  readonly depth: number;
}

function buildHierarchyRows(items: readonly CostCenterItem[]): TreeCostCenterNode[] {
  const byParent = new Map<string | null, CostCenterItem[]>();
  const idSet = new Set(items.map((i) => i.id));
  for (const item of items) {
    const key = item.parent_id && idSet.has(item.parent_id) ? item.parent_id : null;
    const list = byParent.get(key) ?? [];
    list.push(item);
    byParent.set(key, list);
  }
  const result: TreeCostCenterNode[] = [];
  const visited = new Set<string>();
  const visit = (parentId: string | null, depth: number) => {
    const children = (byParent.get(parentId) ?? []).slice().sort((a, b) => a.code.localeCompare(b.code));
    for (const child of children) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      result.push({ item: child, depth });
      visit(child.id, depth + 1);
    }
  };
  visit(null, 0);
  for (const item of items) {
    if (!visited.has(item.id)) {
      result.push({ item, depth: 0 });
    }
  }
  return result;
}

export const CostCentersView: React.FC<CostCentersViewProps> = ({
  locale,
  isOnline,
  tenantContext,
  entityContext,
  apiClient,
}) => {
  const isAr = locale === "ar";
  const aeId = tenantContext.accountingEntityId.trim();
  const perms = useMemo(
    () => new Set(entityContext?.actor.permissions ?? []),
    [entityContext?.actor.permissions]
  );
  const hasPerm = useCallback(
    (perm: string) => (entityContext ? perms.has(perm) : true),
    [entityContext, perms]
  );
  const canRead = hasPerm("account.read");
  const canReadSummary = hasPerm("report.financial.read");
  const canCreate = hasPerm("account.create");
  const canUpdate = hasPerm("account.update");
  const canDeactivate = hasPerm("account.deactivate");

  const [dimensions, setDimensions] = useState<readonly AnalyticalDimensionItem[]>([]);
  const [costCenters, setCostCenters] = useState<readonly CostCenterItem[]>([]);
  const [summary, setSummary] = useState<CostCenterSummaryResponse | null>(null);
  const [summaryPeriodId, setSummaryPeriodId] = useState("");
  const [includeInactive, setIncludeInactive] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Dimension form
  const [dimCode, setDimCode] = useState("");
  const [dimName, setDimName] = useState("");
  const [dimDescription, setDimDescription] = useState("");
  const [dimSubmitting, setDimSubmitting] = useState(false);

  // Cost Center create form
  const [ccCode, setCcCode] = useState("");
  const [ccName, setCcName] = useState("");
  const [ccParentId, setCcParentId] = useState("");
  const [ccDimensionId, setCcDimensionId] = useState("");
  const [ccDescription, setCcDescription] = useState("");
  const [ccSubmitting, setCcSubmitting] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!aeId || !isOnline || !canRead) return;
    setLoading(true);
    setError(null);
    try {
      const [dimsRes, ccRes, sumRes] = await Promise.all([
        apiClient.listAnalyticalDimensions(aeId, includeInactive),
        apiClient.listCostCenters(aeId, includeInactive),
        canReadSummary
          ? apiClient.getCostCenterSummary(aeId, summaryPeriodId.trim() || undefined)
          : Promise.resolve(null),
      ]);
      if (!dimsRes.ok) {
        setError(`HTTP ${dimsRes.status}: ${dimsRes.errorMessage ?? dimsRes.errorCode ?? "Error"}`);
        return;
      }
      if (!ccRes.ok) {
        setError(`HTTP ${ccRes.status}: ${ccRes.errorMessage ?? ccRes.errorCode ?? "Error"}`);
        return;
      }
      setDimensions(dimsRes.data?.items ?? []);
      setCostCenters(ccRes.data?.items ?? []);
      if (sumRes) {
        if (sumRes.ok && sumRes.data) {
          setSummary(sumRes.data);
        } else {
          setSummary(null);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load M35 data");
    } finally {
      setLoading(false);
    }
  }, [aeId, isOnline, canRead, canReadSummary, apiClient, includeInactive, summaryPeriodId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const treeRows = useMemo(() => buildHierarchyRows(costCenters), [costCenters]);
  const summaryMap = useMemo(() => {
    const map = new Map<string, CostCenterSummaryResponse["items"][number]>();
    for (const row of summary?.items ?? []) {
      map.set(row.cost_center_id, row);
    }
    return map;
  }, [summary]);

  const scale = entityContext?.base_currency?.minor_unit_scale ?? tenantContext.currencyScale;
  const currencyCode = summary?.currency_code ?? entityContext?.base_currency?.code ?? tenantContext.currencyCode;

  const handleCreateDimension = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aeId || !isOnline || !canCreate || !dimCode.trim() || !dimName.trim()) return;
    setDimSubmitting(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await apiClient.createAnalyticalDimension(aeId, {
        code: dimCode.trim().toUpperCase(),
        name: dimName.trim(),
        ...(dimDescription.trim() ? { description: dimDescription.trim() } : {}),
      });
      if (!res.ok) {
        setError(
          `HTTP ${res.status}${res.conflictReason ? ` (${res.conflictReason})` : ""}: ${
            res.errorMessage ?? res.errorCode ?? "Failed to create dimension"
          }`
        );
        return;
      }
      setDimCode("");
      setDimName("");
      setDimDescription("");
      setStatusMsg(isAr ? "تم إنشاء البُعد التحليلي بنجاح." : "Analytical dimension created.");
      await loadData();
    } finally {
      setDimSubmitting(false);
    }
  };

  const handleCreateCostCenter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aeId || !isOnline || !canCreate || !ccCode.trim() || !ccName.trim()) return;
    setCcSubmitting(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await apiClient.createCostCenter(aeId, {
        code: ccCode.trim().toUpperCase(),
        name: ccName.trim(),
        parent_id: ccParentId.trim() ? ccParentId.trim() : null,
        dimension_id: ccDimensionId.trim() ? ccDimensionId.trim() : null,
        ...(ccDescription.trim() ? { description: ccDescription.trim() } : {}),
      });
      if (!res.ok) {
        setError(
          `HTTP ${res.status}${res.conflictReason ? ` (${res.conflictReason})` : ""}: ${
            res.errorMessage ?? res.errorCode ?? "Failed to create cost center"
          }`
        );
        return;
      }
      setCcCode("");
      setCcName("");
      setCcParentId("");
      setCcDimensionId("");
      setCcDescription("");
      setStatusMsg(isAr ? "تم إنشاء مركز التكلفة بنجاح." : "Cost center created successfully.");
      await loadData();
    } finally {
      setCcSubmitting(false);
    }
  };

  const handleToggleCostCenter = async (cc: CostCenterItem) => {
    if (!aeId || !isOnline) return;
    if (cc.is_active && !canDeactivate) return;
    if (!cc.is_active && !canUpdate) return;
    setTogglingId(cc.id);
    setError(null);
    setStatusMsg(null);
    try {
      const res = cc.is_active
        ? await apiClient.deactivateCostCenter(aeId, cc.id)
        : await apiClient.activateCostCenter(aeId, cc.id);
      if (!res.ok) {
        setError(
          `HTTP ${res.status}${res.conflictReason ? ` (${res.conflictReason})` : ""}: ${
            res.errorMessage ?? res.errorCode ?? "Action failed"
          }`
        );
        return;
      }
      setStatusMsg(
        cc.is_active
          ? isAr
            ? `تم تعطيل مركز التكلفة ${cc.code}.`
            : `Cost center ${cc.code} deactivated.`
          : isAr
            ? `تم تفعيل مركز التكلفة ${cc.code}.`
            : `Cost center ${cc.code} activated.`
      );
      await loadData();
    } finally {
      setTogglingId(null);
    }
  };

  if (!aeId) {
    return (
      <EmptyOrErrorState
        state="no_context"
        locale={locale}
        title={isAr ? "لم يتم اختيار منشأة محاسبية" : "No accounting entity selected"}
        description={
          isAr
            ? "حدّد المنشأة النشطة أولاً لإدارة مراكز التكلفة والأبعاد."
            : "Select an active accounting entity to manage cost centers & dimensions."
        }
      />
    );
  }

  if (!canRead) {
    return (
      <EmptyOrErrorState
        state="error"
        locale={locale}
        title={isAr ? "صلاحية غير متوفرة" : "Permission required"}
        description={
          isAr
            ? "يتطلب عرض مراكز التكلفة صلاحية القراءة (account.read)."
            : "Viewing cost centers requires the 'account.read' permission."
        }
      />
    );
  }

  return (
    <div data-testid="cost-centers-view" className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Boxes className="w-5 h-5 text-[#881C2D]" />
              {isAr
                ? "مراكز التكلفة والأبعاد التحليلية (M35)"
                : "Cost Centers & Analytical Dimensions (M35)"}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {isAr
                ? "إدارة الهيكل الشجري لمراكز التكلفة والأبعاد التحليلية مع الملخص المالي الفعلي بالعملة الأساسية."
                : "Manage hierarchical cost centers and analytical dimensions with live base-currency financial summaries."}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={includeInactive}
                onChange={(e) => setIncludeInactive(e.target.checked)}
              />
              {isAr ? "عرض المعطلة" : "Show inactive"}
            </label>
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={!isOnline || loading}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              {isAr ? "تحديث" : "Refresh"}
            </button>
          </div>
        </div>

        {error && (
          <div
            data-testid="cc-error-banner"
            className="mt-4 p-3 rounded-md bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2"
          >
            <XCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {statusMsg && (
          <div
            data-testid="cc-status-banner"
            className="mt-4 p-3 rounded-md bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}
      </div>

      {/* Create Dimension + Create Cost Center Grid */}
      {canCreate && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            data-testid="dim-create-form"
            onSubmit={(e) => void handleCreateDimension(e)}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
          >
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#155E59]" />
              {isAr ? "إضافة بُعد تحليلي جديد" : "New Analytical Dimension"}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? "الرمز" : "Code"}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  data-testid="dim-code-input"
                  value={dimCode}
                  onChange={(e) => setDimCode(e.target.value)}
                  placeholder="DEPT"
                  required
                  className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? "الاسم" : "Name"}
                </label>
                <input
                  type="text"
                  data-testid="dim-name-input"
                  value={dimName}
                  onChange={(e) => setDimName(e.target.value)}
                  placeholder={isAr ? "الأقسام التشغيلية" : "Department"}
                  required
                  className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isAr ? "الوصف (اختياري)" : "Description (optional)"}
              </label>
              <input
                type="text"
                data-testid="dim-description-input"
                value={dimDescription}
                onChange={(e) => setDimDescription(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <button
              type="submit"
              data-testid="dim-create-submit"
              disabled={!isOnline || dimSubmitting}
              className="min-h-[40px] px-4 py-2 rounded-md bg-[#155E59] text-white text-xs font-semibold hover:bg-[#114945] disabled:opacity-50"
            >
              {dimSubmitting
                ? isAr
                  ? "جارٍ الحفظ..."
                  : "Saving..."
                : isAr
                  ? "إنشاء البُعد"
                  : "Create Dimension"}
            </button>
          </form>

          <form
            data-testid="cc-create-form"
            onSubmit={(e) => void handleCreateCostCenter(e)}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
          >
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <FolderTree className="w-4 h-4 text-[#881C2D]" />
              {isAr ? "إضافة مركز تكلفة جديد" : "New Cost Center"}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? "الرمز" : "Code"}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  data-testid="cc-code-input"
                  value={ccCode}
                  onChange={(e) => setCcCode(e.target.value)}
                  placeholder="CC-OPS"
                  required
                  className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? "الاسم" : "Name"}
                </label>
                <input
                  type="text"
                  data-testid="cc-name-input"
                  value={ccName}
                  onChange={(e) => setCcName(e.target.value)}
                  placeholder={isAr ? "مركز العمليات" : "Operations Center"}
                  required
                  className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? "المركز الأب (اختياري)" : "Parent Cost Center (optional)"}
                </label>
                <select
                  data-testid="cc-parent-select"
                  value={ccParentId}
                  onChange={(e) => setCcParentId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="">{isAr ? "— رئيسي (بدون أب) —" : "— Root (no parent) —"}</option>
                  {costCenters.map((cc) => (
                    <option key={cc.id} value={cc.id}>
                      {cc.code} - {cc.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? "البُعد التحليلي (اختياري)" : "Dimension (optional)"}
                </label>
                <select
                  data-testid="cc-dimension-select"
                  value={ccDimensionId}
                  onChange={(e) => setCcDimensionId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="">{isAr ? "— بدون بُعد —" : "— Unassigned —"}</option>
                  {dimensions
                    .filter((d) => d.is_active)
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.code} - {d.name}
                      </option>
                    ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                {isAr ? "الوصف" : "Description"}
              </label>
              <input
                type="text"
                data-testid="cc-description-input"
                value={ccDescription}
                onChange={(e) => setCcDescription(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <button
              type="submit"
              data-testid="cc-create-submit"
              disabled={!isOnline || ccSubmitting}
              className="min-h-[40px] px-4 py-2 rounded-md bg-[#881C2D] text-white text-xs font-semibold hover:bg-[#6E1624] disabled:opacity-50"
            >
              {ccSubmitting
                ? isAr
                  ? "جارٍ الحفظ..."
                  : "Saving..."
                : isAr
                  ? "إنشاء مركز التكلفة"
                  : "Create Cost Center"}
            </button>
          </form>
        </div>
      )}

      {/* Cost Centers Tree & Summary Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {isAr
              ? "شجرة مراكز التكلفة والملخص المالي الفعلي"
              : "Cost Centers Tree & Financial Summary"}
          </h3>
          {canReadSummary && (
            <div className="flex items-center gap-2">
              <label className="text-xs text-slate-500 dark:text-slate-400">
                {isAr ? "الفترة المالية:" : "Fiscal Period:"}
              </label>
              <select
                data-testid="cc-summary-period-select"
                value={summaryPeriodId}
                onChange={(e) => setSummaryPeriodId(e.target.value)}
                className="px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="">{isAr ? "كل الفترات" : "All Periods"}</option>
                {(entityContext?.fiscal_periods ?? []).map((fp) => (
                  <option key={fp.id} value={fp.id}>
                    {fp.period_code} ({fp.start_date} .. {fp.end_date})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {treeRows.length === 0 ? (
          <EmptyOrErrorState
            state="empty"
            locale={locale}
            title={isAr ? "لا توجد مراكز تكلفة بعد" : "No cost centers yet"}
            description={
              isAr
                ? "أنشئ أول مركز تكلفة لربطه بالقيود اليومية والموازنات."
                : "Create a cost center to attribute journal postings and budgets."
            }
          />
        ) : (
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-md">
            <table data-testid="cc-summary-table" className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                  <th className="py-2.5 px-3 text-start">{isAr ? "الرمز والهيكل" : "Code & Hierarchy"}</th>
                  <th className="py-2.5 px-3 text-start">{isAr ? "الاسم" : "Name"}</th>
                  <th className="py-2.5 px-3 text-start">{isAr ? "البُعد" : "Dimension"}</th>
                  <th className="py-2.5 px-3 text-start">{isAr ? "الحالة" : "Status"}</th>
                  {canReadSummary && (
                    <>
                      <th className="py-2.5 px-3 text-end">{isAr ? "إجمالي المدين" : "Debit"}</th>
                      <th className="py-2.5 px-3 text-end">{isAr ? "إجمالي الدائن" : "Credit"}</th>
                      <th className="py-2.5 px-3 text-end">{isAr ? "الصافي" : "Net"}</th>
                      <th className="py-2.5 px-3 text-end">{isAr ? "السطور" : "Lines"}</th>
                    </>
                  )}
                  {(canUpdate || canDeactivate) && (
                    <th className="py-2.5 px-3 text-end">{isAr ? "الإجراءات" : "Actions"}</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {treeRows.map(({ item, depth }) => {
                  const rowSummary = summaryMap.get(item.id);
                  return (
                    <tr key={item.id} data-testid={`cc-row-${item.code}`}>
                      <td className="py-2.5 px-3 font-mono-tabular font-semibold text-slate-900 dark:text-slate-100">
                        <span style={{ paddingInlineStart: `${depth * 16}px` }}>
                          {depth > 0 ? "↳ " : ""}
                          {item.code}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-800 dark:text-slate-200">{item.name}</td>
                      <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400">
                        {item.dimension_code ? `${item.dimension_code} — ${item.dimension_name ?? ""}` : "—"}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            item.is_active
                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                              : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-400"
                          }`}
                        >
                          {item.is_active ? (isAr ? "نشط" : "Active") : isAr ? "معطّل" : "Inactive"}
                        </span>
                      </td>
                      {canReadSummary && (
                        <>
                          <td className="py-2.5 px-3 text-end font-mono-tabular" dir="ltr">
                            {formatMoneySafe(rowSummary?.debit_base_minor ?? "0", scale, currencyCode)}
                          </td>
                          <td className="py-2.5 px-3 text-end font-mono-tabular" dir="ltr">
                            {formatMoneySafe(rowSummary?.credit_base_minor ?? "0", scale, currencyCode)}
                          </td>
                          <td className="py-2.5 px-3 text-end font-mono-tabular font-semibold" dir="ltr">
                            {formatMoneySafe(rowSummary?.net_base_minor ?? "0", scale, currencyCode)}
                          </td>
                          <td className="py-2.5 px-3 text-end font-mono-tabular" dir="ltr">
                            {rowSummary?.posting_count ?? 0}
                          </td>
                        </>
                      )}
                      {(canUpdate || canDeactivate) && (
                        <td className="py-2.5 px-3 text-end">
                          {item.is_active ? (
                            canDeactivate && (
                              <button
                                type="button"
                                data-testid={`cc-deactivate-${item.code}`}
                                disabled={!isOnline || togglingId === item.id}
                                onClick={() => void handleToggleCostCenter(item)}
                                className="px-2.5 py-1 rounded border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 hover:bg-amber-50 text-[11px] font-semibold disabled:opacity-50"
                              >
                                {isAr ? "تعطيل" : "Deactivate"}
                              </button>
                            )
                          ) : (
                            canUpdate && (
                              <button
                                type="button"
                                data-testid={`cc-activate-${item.code}`}
                                disabled={!isOnline || togglingId === item.id}
                                onClick={() => void handleToggleCostCenter(item)}
                                className="px-2.5 py-1 rounded border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-50 text-[11px] font-semibold disabled:opacity-50"
                              >
                                {isAr ? "تفعيل" : "Activate"}
                              </button>
                            )
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
