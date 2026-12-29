import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ClipboardList, Play, Plus, RefreshCw, Wrench } from "lucide-react";
import type {
  CreateWorkOrderPayload,
  EntityContextData,
  MizanWebApiClient,
  ProjectItem,
  WorkOrderItem,
  WorkOrderPriority,
  WorkOrderStatus,
  WorkOrderSummary,
  WorkOrderType,
} from "../../api/mizanApiClient";
import { formatMinorBigInt } from "../../domain/monetary";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import type { Dictionary, LocaleCode } from "../../domain/i18n";
import { EmptyOrErrorState } from "../ui/EmptyOrErrorState";

interface WorkOrdersViewProps {
  readonly locale: LocaleCode;
  readonly dict: Dictionary;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly entityContext?: EntityContextData | null;
  readonly apiClient: MizanWebApiClient;
}

const TYPES: readonly WorkOrderType[] = ["preventive", "corrective", "inspection", "calibration", "general"];
const PRIORITIES: readonly WorkOrderPriority[] = ["low", "medium", "high", "critical"];
const STATUSES: readonly WorkOrderStatus[] = ["open", "in_progress", "completed", "cancelled"];

function validMinor(value: string): boolean {
  const normalized = value.trim();
  if (!/^(0|[1-9]\d*)$/.test(normalized)) return false;
  try {
    return BigInt(normalized) <= 9223372036854775807n;
  } catch {
    return false;
  }
}

function statusLabel(status: WorkOrderStatus, isAr: boolean): string {
  const labels: Record<WorkOrderStatus, readonly [string, string]> = {
    open: ["مفتوح", "Open"],
    in_progress: ["قيد التنفيذ", "In Progress"],
    completed: ["مكتمل", "Completed"],
    cancelled: ["ملغى", "Cancelled"],
  };
  return labels[status][isAr ? 0 : 1];
}

function codeLabel(value: string, isAr: boolean): string {
  const labels: Record<string, readonly [string, string]> = {
    preventive: ["وقائي", "Preventive"],
    corrective: ["تصحيحي", "Corrective"],
    inspection: ["فحص", "Inspection"],
    calibration: ["معايرة", "Calibration"],
    general: ["عام", "General"],
    low: ["منخفضة", "Low"],
    medium: ["متوسطة", "Medium"],
    high: ["عالية", "High"],
    critical: ["حرجة", "Critical"],
  };
  return labels[value]?.[isAr ? 0 : 1] ?? value;
}

function money(value: string | null, currency: string, scale: number | null): string {
  if (value === null) return "—";
  try {
    return scale === null ? BigInt(value).toString() : formatMinorBigInt(BigInt(value), scale, currency);
  } catch {
    return "—";
  }
}

const COST_CARDS = [
  ["total_estimated_cost_minor", "m41-cost-estimated-total", "التكلفة التقديرية", "Estimated cost"],
  ["total_actual_cost_minor", "m41-cost-actual-total", "التكلفة الفعلية", "Actual cost"],
  ["total_cost_variance_minor", "m41-cost-variance-total", "انحراف التكلفة", "Cost variance"],
] as const;

export const WorkOrderCostSummaryCards: React.FC<{
  summary: WorkOrderSummary | null;
  canReadCosts: boolean;
  isAr: boolean;
  currencyScale: (code: string) => number | null;
}> = ({ summary, canReadCosts, isAr, currencyScale }) => {
  const totals = summary?.totals_by_currency ?? [];
  const ongoing = summary?.ongoing_totals_by_currency ?? [];
  const cancelled = (summary?.cancelled_actuals_by_currency ?? []).filter(
    (entry) => entry.actual_spent_minor === null || entry.actual_spent_minor !== "0"
  );
  const singleCode = summary?.cost_currency_code ?? "";
  const restricted = isAr ? "محجوب" : "Restricted";
  const amount = (value: string | null, currency: string) =>
    canReadCosts ? money(value, currency, currencyScale(currency)) : restricted;

  return (
    <>
      <section className="space-y-2" data-testid="m41-cost-summary">
        <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
          {isAr ? "إجمالي الانحراف الرسمي — أوامر العمل المكتملة/المغلقة فقط" : "Official cost variance — completed/closed work orders only"}
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {COST_CARDS.map(([key, testId, ar, en]) => (
            <div key={key} data-testid={testId} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
              <div className="text-xs text-slate-500">{isAr ? ar : en}</div>
              <div className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {!canReadCosts ? restricted : totals.length > 1 ? (
                  totals.map((entry) => {
                    const scale = currencyScale(entry.currency_code);
                    return (
                      <div key={entry.currency_code} data-testid={`${testId}-${entry.currency_code}`}>
                        {scale === null ? `${entry.currency_code} ` : ""}{money(entry[key], entry.currency_code, scale)}
                      </div>
                    );
                  })
                ) : money(summary?.[key] ?? null, singleCode, currencyScale(singleCode))}
              </div>
            </div>
          ))}
        </div>
      </section>

      {ongoing.length > 0 && (
        <section className="space-y-2" data-testid="m41-ongoing-cost-summary">
          <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
            {isAr ? "تكاليف جارية استرشادية — خارج إجمالي الانحراف الرسمي" : "Ongoing indicative costs — excluded from official variance"}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {ongoing.map((entry) => (
              <article key={entry.currency_code} data-testid={`m41-ongoing-${entry.currency_code}`} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-1">
                <h4 className="text-sm font-semibold">{entry.currency_code}</h4>
                <p className="text-xs text-slate-500">{isAr ? "مفتوحة" : "Open"}: {entry.open_count} · {isAr ? "قيد التنفيذ" : "In progress"}: {entry.in_progress_count}</p>
                <p className="text-xs">{isAr ? "تقديري" : "Estimated"}: {amount(entry.total_estimated_cost_minor, entry.currency_code)}</p>
                <p className="text-xs">{isAr ? "فعلي" : "Actual"}: {amount(entry.total_actual_cost_minor, entry.currency_code)}</p>
                <p className="text-xs font-semibold" data-testid={`m41-ongoing-variance-${entry.currency_code}`}>{isAr ? "انحراف استرشادي" : "Indicative variance"}: {amount(entry.indicative_cost_variance_minor, entry.currency_code)}</p>
              </article>
            ))}
          </div>
        </section>
      )}

      {cancelled.length > 0 && (
        <section className="space-y-2" data-testid="m41-cancelled-actuals-summary">
          <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
            {isAr ? "مصروف فعلي لأوامر ملغاة — مستبعد من الانحراف الرسمي" : "Actual spend on cancelled work orders — excluded from official variance"}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {cancelled.map((entry) => (
              <article key={entry.currency_code} data-testid={`m41-cancelled-${entry.currency_code}`} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
                <h4 className="text-sm font-semibold">{entry.currency_code}</h4>
                <p className="text-xs text-slate-500">{isAr ? "عدد الأوامر الملغاة" : "Cancelled work orders"}: {entry.cancelled_count}</p>
                <p className="text-xs font-semibold" data-testid={`m41-cancelled-actual-${entry.currency_code}`}>{isAr ? "المصروف الفعلي" : "Actual spend"}: {amount(entry.actual_spent_minor, entry.currency_code)}</p>
              </article>
            ))}
          </div>
        </section>
      )}
    </>
  );
};

export const WorkOrdersView: React.FC<WorkOrdersViewProps> = ({
  locale,
  dict: _dict,
  isOnline,
  tenantContext,
  entityContext,
  apiClient,
}) => {
  const isAr = locale === "ar";
  const aeId = tenantContext.accountingEntityId.trim();
  const permissions = useMemo(() => new Set(entityContext?.actor.permissions ?? []), [entityContext?.actor.permissions]);
  const hasPerm = useCallback((key: string) => permissions.has(key), [permissions]);
  const canRead = hasPerm("work_order.read");
  const canCreate = hasPerm("work_order.create");
  const canUpdate = hasPerm("work_order.update");
  const canAssign = hasPerm("work_order.assign");
  const canComplete = hasPerm("work_order.complete");
  const canCancel = hasPerm("work_order.cancel");
  const canReadCosts = hasPerm("report.cost_margin.read");
  const canReadProjects = hasPerm("project.read");
  const currencies = entityContext?.currencies ?? [];
  const defaultCurrency = entityContext?.base_currency?.code ?? currencies.find((item) => item.is_base)?.code ?? currencies[0]?.code ?? "";

  const [items, setItems] = useState<readonly WorkOrderItem[]>([]);
  const [summary, setSummary] = useState<WorkOrderSummary | null>(null);
  const [lookup, setLookup] = useState<{ employees: readonly { id: string; employee_code: string; full_name: string; status: string }[]; fixed_assets: readonly { id: string; asset_code: string; name: string; status: string }[]; cost_centers: readonly { id: string; code: string; name: string; is_active: boolean }[] }>({ employees: [], fixed_assets: [], cost_centers: [] });
  const [projects, setProjects] = useState<readonly ProjectItem[]>([]);
  const [filterStatus, setFilterStatus] = useState<"" | WorkOrderStatus>("");
  const [filterType, setFilterType] = useState<"" | WorkOrderType>("");
  const [filterPriority, setFilterPriority] = useState<"" | WorkOrderPriority>("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [number, setNumber] = useState("");
  const [title, setTitle] = useState("");
  const [workType, setWorkType] = useState<WorkOrderType>("corrective");
  const [priority, setPriority] = useState<WorkOrderPriority>("medium");
  const [scheduledDate, setScheduledDate] = useState(new Date().toISOString().slice(0, 10));
  const [currency, setCurrency] = useState(defaultCurrency);
  const [estimatedMinor, setEstimatedMinor] = useState("0");
  const [description, setDescription] = useState("");
  const [projectId, setProjectId] = useState("");
  const [assetId, setAssetId] = useState("");
  const [employeeId, setEmployeeId] = useState("");
  const [costCenterId, setCostCenterId] = useState("");
  const [siteId, setSiteId] = useState("");

  const [editingId, setEditingId] = useState("");
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editPriority, setEditPriority] = useState<WorkOrderPriority>("medium");
  const [assignEmployees, setAssignEmployees] = useState<Record<string, string>>({});
  const [pricingInputs, setPricingInputs] = useState<Record<string, string>>({});
  const [completionInputs, setCompletionInputs] = useState<Record<string, { actualCostMinor: string; notes: string }>>({});
  const [cancellationInputs, setCancellationInputs] = useState<Record<string, { reason: string; actualCostMinor: string }>>({});

  const currencyScale = useCallback((code: string): number | null => {
    const found = currencies.find((item) => item.code === code);
    return found ? found.minor_unit_scale : null;
  }, [currencies]);

  const loadWorkOrders = useCallback(async () => {
    if (!aeId || !isOnline || !canRead) return;
    setLoading(true);
    setError(null);
    const filters = {
      ...(filterStatus ? { status: filterStatus } : {}),
      ...(filterType ? { work_order_type: filterType } : {}),
      ...(filterPriority ? { priority: filterPriority } : {}),
    };
    const result = await apiClient.listWorkOrders(aeId, Object.keys(filters).length > 0 ? filters : undefined);
    setLoading(false);
    if (!result.ok || !result.data) {
      setError(result.errorMessage ?? (isAr ? "تعذر تحميل أوامر العمل." : "Unable to load work orders."));
      return;
    }
    setItems(result.data.items);
    setSummary(result.data.summary);
  }, [aeId, apiClient, canRead, filterPriority, filterStatus, filterType, isAr, isOnline]);

  const loadReferences = useCallback(async () => {
    if (!aeId || !isOnline) return;
    if (canCreate || canUpdate || canAssign) {
      const result = await apiClient.getWorkOrderLookupOptions(aeId);
      if (result.ok && result.data) {
        setLookup(result.data);
        if (!employeeId && result.data.employees[0]) setEmployeeId(result.data.employees[0].id);
        if (!assetId && result.data.fixed_assets[0]) setAssetId(result.data.fixed_assets[0].id);
        if (!costCenterId && result.data.cost_centers[0]) setCostCenterId(result.data.cost_centers[0].id);
      }
    }
    if (canReadProjects) {
      const result = await apiClient.listProjects(aeId, { status: "active" });
      if (result.ok && result.data) setProjects(result.data.items);
    }
  }, [aeId, apiClient, assetId, canAssign, canCreate, canReadProjects, canUpdate, costCenterId, employeeId, isOnline]);

  useEffect(() => {
    if (!currency && defaultCurrency) setCurrency(defaultCurrency);
  }, [currency, defaultCurrency]);

  useEffect(() => { void loadReferences(); }, [loadReferences]);
  useEffect(() => { void loadWorkOrders(); }, [loadWorkOrders]);

  const mutation = async (run: () => Promise<{ ok: boolean; errorMessage?: string | null }>, success: string) => {
    setSaving(true);
    setError(null);
    setNotice(null);
    const result = await run();
    setSaving(false);
    if (!result.ok) {
      setError(result.errorMessage ?? (isAr ? "تعذر تنفيذ العملية." : "The operation failed."));
      return false;
    }
    setNotice(success);
    await loadWorkOrders();
    return true;
  };

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isOnline) { setError(isAr ? "هذه الوحدة تتطلب اتصالاً مباشراً." : "This module is online-only."); return; }
    if (!number.trim() || !title.trim() || !scheduledDate || !currency) {
      setError(isAr ? "رقم الأمر والعنوان والتاريخ والعملة حقول إلزامية." : "Number, title, date, and currency are required.");
      return;
    }
    if (!validMinor(estimatedMinor)) {
      setError(isAr ? "التكلفة التقديرية يجب أن تكون وحدات صغرى صحيحة غير سالبة." : "Estimated cost must be a non-negative integer minor-unit string.");
      return;
    }
    const payload: CreateWorkOrderPayload = {
      work_order_number: number.trim(),
      title: title.trim(),
      work_order_type: workType,
      priority,
      scheduled_date: scheduledDate,
      currency_code: currency,
      estimated_cost_minor: canReadCosts ? estimatedMinor.trim() : "0",
      ...(description.trim() ? { description: description.trim() } : {}),
      ...(projectId ? { project_id: projectId } : {}),
      ...(assetId ? { fixed_asset_id: assetId } : {}),
      ...(employeeId ? { assigned_employee_id: employeeId } : {}),
      ...(costCenterId ? { cost_center_id: costCenterId } : {}),
      ...(siteId ? { site_id: siteId } : {}),
    };
    const ok = await mutation(() => apiClient.createWorkOrder(aeId, payload), isAr ? "تم إنشاء أمر العمل." : "Work order created.");
    if (ok) {
      setNumber(""); setTitle(""); setDescription(""); setEstimatedMinor("0");
      setProjectId(""); setAssetId(""); setCostCenterId(""); setSiteId("");
    }
  };

  const handleEdit = async (item: WorkOrderItem) => {
    if (!editTitle.trim() || !editDate) { setError(isAr ? "العنوان والتاريخ مطلوبان." : "Title and date are required."); return; }
    const ok = await mutation(
      () => apiClient.updateWorkOrder(aeId, item.id, { title: editTitle.trim(), description: editDescription.trim() || null, scheduled_date: editDate, priority: editPriority }),
      isAr ? "تم تحديث أمر العمل." : "Work order updated."
    );
    if (ok) setEditingId("");
  };

  const handleAction = async (item: WorkOrderItem, action: "assign" | "start" | "complete" | "cancel" | "price", actualCostOverride?: string) => {
    const completionInput = completionInputs[item.id] ?? { actualCostMinor: "", notes: "" };
    const cancellationInput = cancellationInputs[item.id] ?? { reason: "", actualCostMinor: "" };
    const completionCostMinor = actualCostOverride ?? completionInput.actualCostMinor;
    const pricingCostMinor = pricingInputs[item.id] ?? "";
    if (action === "complete" && canReadCosts && completionCostMinor.trim() && !validMinor(completionCostMinor)) {
      setError(isAr ? "التكلفة الفعلية يجب أن تكون عدداً صحيحاً غير سالب." : "Actual cost must be a non-negative integer minor-unit string.");
      return;
    }
    if (action === "price" && !validMinor(pricingCostMinor)) {
      setError(isAr ? "التكلفة الفعلية يجب أن تكون وحدات صغرى صحيحة غير سالبة." : "Actual cost must be a non-negative integer minor-unit string.");
      return;
    }
    if (action === "cancel" && !cancellationInput.reason.trim()) {
      setError(isAr ? "سبب الإلغاء إلزامي." : "Cancellation reason is required.");
      return;
    }
    if (action === "cancel" && cancellationInput.actualCostMinor.trim() && !validMinor(cancellationInput.actualCostMinor)) {
      setError(isAr ? "المصروف الفعلي يجب أن يكون عدداً صحيحاً غير سالب ضمن حدود 64 بت." : "Actual spend must be a non-negative signed-64-bit minor-unit string.");
      return;
    }
    const ok = await mutation(async () => {
      if (action === "assign") return apiClient.assignWorkOrder(aeId, item.id, { employee_id: assignEmployees[item.id] ?? item.assigned_employee_id ?? lookup.employees[0]?.id ?? "" });
      if (action === "start") return apiClient.startWorkOrder(aeId, item.id);
      if (action === "complete") return apiClient.completeWorkOrder(aeId, item.id, { ...(canReadCosts && completionCostMinor.trim() ? { actual_cost_minor: completionCostMinor.trim() } : {}), completion_notes: completionInput.notes.trim() || null });
      if (action === "price") return apiClient.recordWorkOrderActualCost(aeId, item.id, { actual_cost_minor: pricingCostMinor.trim() });
      return apiClient.cancelWorkOrder(aeId, item.id, {
        cancellation_reason: cancellationInput.reason.trim(),
        ...(cancellationInput.actualCostMinor.trim() ? { actual_cost_minor: cancellationInput.actualCostMinor.trim() } : {}),
      });
    }, action === "complete" ? (isAr ? "تم إكمال أمر العمل." : "Work order completed.") : action === "price" ? (isAr ? "تم تسجيل التكلفة الفعلية مرة واحدة." : "Actual cost recorded once.") : action === "cancel" ? (isAr ? "تم إلغاء أمر العمل." : "Work order cancelled.") : action === "start" ? (isAr ? "بدأ تنفيذ أمر العمل." : "Work order started.") : (isAr ? "تم إسناد أمر العمل." : "Work order assigned."));
    if (ok && action === "complete") {
      setCompletionInputs((current) => {
        const next = { ...current };
        delete next[item.id];
        return next;
      });
    }
    if (ok && action === "price") {
      setPricingInputs((current) => { const next = { ...current }; delete next[item.id]; return next; });
    }
    if (ok && action === "cancel") {
      setCancellationInputs((current) => {
        const next = { ...current };
        delete next[item.id];
        return next;
      });
    }
  };

  if (!canRead) {
    return <EmptyOrErrorState state="error" locale={locale} title={isAr ? "صلاحية عرض أوامر العمل غير متوفرة" : "Work Order Read Permission Required"} description={isAr ? "يلزم توفر work_order.read للوصول إلى وحدة أوامر العمل والصيانة." : "The work_order.read permission is required to access Work Orders & Maintenance."} />;
  }

  return (
    <div className="space-y-6" data-testid="m41-work-orders-view" dir={isAr ? "rtl" : "ltr"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Wrench className="h-6 w-6 text-[#881C2D]" />
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">{isAr ? "أوامر العمل والصيانة (M41)" : "Work Orders & Maintenance (M41)"}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">{isAr ? "إدارة الصيانة الوقائية والتصحيحية وربط الأصول والموظفين ومراكز التكلفة والمشاريع." : "Online-only preventive and corrective maintenance linked to fixed assets, employees, cost centers, and projects."}</p>
          </div>
        </div>
        <button type="button" data-testid="m41-refresh-btn" onClick={() => { void loadReferences(); void loadWorkOrders(); }} disabled={!isOnline || loading} className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />{isAr ? "تحديث" : "Refresh"}
        </button>
      </div>

      {!isOnline && <div data-testid="m41-offline-banner" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">{isAr ? "وحدة أوامر العمل تعمل بالاتصال المباشر فقط؛ لا يتم حفظ أي سجل مالي محلياً." : "Work Orders is strictly online-only; no local financial records are stored."}</div>}
      {error && <div data-testid="m41-error-banner" role="alert" className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900">{error}</div>}
      {notice && <div data-testid="m41-notice-banner" role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{notice}</div>}

      <WorkOrderCostSummaryCards summary={summary} canReadCosts={canReadCosts} isAr={isAr} currencyScale={currencyScale} />

      {summary && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3" data-testid="m41-summary">
          {([["open_count", "مفتوحة", "Open"], ["in_progress_count", "قيد التنفيذ", "In Progress"], ["completed_count", "مكتملة", "Completed"], ["cancelled_count", "ملغاة", "Cancelled"]] as const).map(([key, ar, en]) => (
            <div key={key} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
              <div className="text-xs text-slate-500">{isAr ? ar : en}</div>
              <div className="text-xl font-bold text-slate-900 dark:text-slate-100">{summary[key]}</div>
            </div>
          ))}
          <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-white dark:bg-slate-900 p-3" data-testid="m41-completed-pending-pricing-count">
            <div className="text-xs text-slate-500">{isAr ? "مكتملة بانتظار التسعير" : "Completed pending pricing"}</div>
            <div className="text-xl font-bold text-slate-900 dark:text-slate-100">{summary.completed_pending_pricing_count}</div>
          </div>
        </div>
      )}

      {canCreate && (
        <form onSubmit={(event) => void handleCreate(event)} data-testid="m41-create-work-order-form" className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-800 dark:text-slate-200"><Plus className="h-4 w-4 text-[#881C2D]" />{isAr ? "إنشاء أمر عمل" : "Create Work Order"}</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="text-xs space-y-1"><span>{isAr ? "رقم أمر العمل" : "Work order number"}</span><input required maxLength={64} data-testid="m41-number-input" value={number} onChange={(e) => setNumber(e.target.value)} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-transparent p-2 text-sm" /></label>
            <label className="text-xs space-y-1"><span>{isAr ? "العنوان" : "Title"}</span><input required maxLength={200} data-testid="m41-title-input" value={title} onChange={(e) => setTitle(e.target.value)} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-transparent p-2 text-sm" /></label>
            <label className="text-xs space-y-1"><span>{isAr ? "تاريخ الجدولة" : "Scheduled date"}</span><input required type="date" data-testid="m41-date-input" value={scheduledDate} onChange={(e) => setScheduledDate(e.target.value)} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-transparent p-2 text-sm" /></label>
            <label className="text-xs space-y-1"><span>{isAr ? "نوع العمل" : "Work type"}</span><select data-testid="m41-type-select" value={workType} onChange={(e) => setWorkType(e.target.value as WorkOrderType)} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-transparent p-2 text-sm">{TYPES.map((value) => <option key={value} value={value}>{codeLabel(value, isAr)}</option>)}</select></label>
            <label className="text-xs space-y-1"><span>{isAr ? "الأولوية" : "Priority"}</span><select data-testid="m41-priority-select" value={priority} onChange={(e) => setPriority(e.target.value as WorkOrderPriority)} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-transparent p-2 text-sm">{PRIORITIES.map((value) => <option key={value} value={value}>{codeLabel(value, isAr)}</option>)}</select></label>
            <label className="text-xs space-y-1"><span>{isAr ? "العملة" : "Currency"}</span><select required data-testid="m41-currency-select" value={currency} onChange={(e) => setCurrency(e.target.value)} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-transparent p-2 text-sm"><option value="">{isAr ? "اختر العملة" : "Select currency"}</option>{currencies.map((item) => <option key={item.code} value={item.code}>{item.code} — {item.name}</option>)}</select></label>
            {canReadCosts && <label className="text-xs space-y-1"><span>{isAr ? "التكلفة التقديرية (وحدات صغرى)" : "Estimated cost (minor units)"}</span><input inputMode="numeric" data-testid="m41-estimated-cost-input" value={estimatedMinor} onChange={(e) => setEstimatedMinor(e.target.value)} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-transparent p-2 text-sm" /></label>}
            <label className="text-xs space-y-1"><span>{isAr ? "الأصل الثابت (M32)" : "Fixed asset (M32)"}</span><select data-testid="m41-asset-select" value={assetId} onChange={(e) => setAssetId(e.target.value)} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-transparent p-2 text-sm"><option value="">{isAr ? "بدون ربط" : "No link"}</option>{lookup.fixed_assets.map((item) => <option key={item.id} value={item.id}>{item.asset_code} — {item.name}</option>)}</select></label>
            <label className="text-xs space-y-1"><span>{isAr ? "الموظف المسؤول (M37)" : "Assigned employee (M37)"}</span><select data-testid="m41-employee-select" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-transparent p-2 text-sm"><option value="">{isAr ? "بدون إسناد" : "Unassigned"}</option>{lookup.employees.map((item) => <option key={item.id} value={item.id}>{item.employee_code} — {item.full_name}</option>)}</select></label>
            <label className="text-xs space-y-1"><span>{isAr ? "مركز التكلفة (M35)" : "Cost center (M35)"}</span><select data-testid="m41-cost-center-select" value={costCenterId} onChange={(e) => setCostCenterId(e.target.value)} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-transparent p-2 text-sm"><option value="">{isAr ? "بدون ربط" : "No link"}</option>{lookup.cost_centers.map((item) => <option key={item.id} value={item.id}>{item.code} — {item.name}</option>)}</select></label>
            <label className="text-xs space-y-1"><span>{isAr ? "المشروع (M40)" : "Project (M40)"}</span><select data-testid="m41-project-select" value={projectId} onChange={(e) => setProjectId(e.target.value)} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-transparent p-2 text-sm"><option value="">{isAr ? "بدون ربط" : "No link"}</option>{projects.map((item) => <option key={item.id} value={item.id}>{item.project_code} — {item.name}</option>)}</select></label>
            <label className="text-xs space-y-1"><span>{isAr ? "الموقع" : "Site"}</span><select data-testid="m41-site-select" value={siteId} onChange={(e) => setSiteId(e.target.value)} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-transparent p-2 text-sm"><option value="">{isAr ? "بدون تحديد" : "No site"}</option>{(entityContext?.sites ?? []).filter((item) => item.is_active).map((item) => <option key={item.id} value={item.id}>{item.code} — {item.name}</option>)}</select></label>
            <label className="text-xs space-y-1 md:col-span-3"><span>{isAr ? "الوصف" : "Description"}</span><textarea data-testid="m41-description-input" maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-transparent p-2 text-sm" /></label>
          </div>
          <button type="submit" data-testid="m41-create-submit" disabled={saving || !isOnline} className="rounded-md bg-[#881C2D] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? (isAr ? "جارٍ الحفظ…" : "Saving…") : (isAr ? "إنشاء أمر العمل" : "Create work order")}</button>
        </form>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <label className="text-xs flex items-center gap-2"><span>{isAr ? "تصفية الحالة" : "Status filter"}</span><select data-testid="m41-status-filter" value={filterStatus} onChange={(e) => setFilterStatus(e.target.value as "" | WorkOrderStatus)} className="rounded-md border border-slate-300 dark:border-slate-700 bg-transparent p-2 text-sm"><option value="">{isAr ? "الكل" : "All"}</option>{STATUSES.map((value) => <option key={value} value={value}>{statusLabel(value, isAr)}</option>)}</select></label>
        <label className="text-xs flex items-center gap-2"><span>{isAr ? "تصفية النوع" : "Type filter"}</span><select data-testid="m41-type-filter" value={filterType} onChange={(e) => setFilterType(e.target.value as "" | WorkOrderType)} className="rounded-md border border-slate-300 dark:border-slate-700 bg-transparent p-2 text-sm"><option value="">{isAr ? "كل الأنواع" : "All types"}</option>{TYPES.map((value) => <option key={value} value={value}>{codeLabel(value, isAr)}</option>)}</select></label>
        <label className="text-xs flex items-center gap-2"><span>{isAr ? "تصفية الأولوية" : "Priority filter"}</span><select data-testid="m41-priority-filter" value={filterPriority} onChange={(e) => setFilterPriority(e.target.value as "" | WorkOrderPriority)} className="rounded-md border border-slate-300 dark:border-slate-700 bg-transparent p-2 text-sm"><option value="">{isAr ? "كل الأولويات" : "All priorities"}</option>{PRIORITIES.map((value) => <option key={value} value={value}>{codeLabel(value, isAr)}</option>)}</select></label>
        <span className="text-xs text-slate-500">{loading ? (isAr ? "جارٍ التحميل…" : "Loading…") : (isAr ? `عدد الأوامر: ${items.length}` : `Work orders: ${items.length}`)}</span>
      </div>

      <div className="space-y-3" data-testid="m41-work-orders-list">
        {items.length === 0 && <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-sm text-slate-500"><ClipboardList className="mx-auto mb-2 h-6 w-6" />{isAr ? "لا توجد أوامر عمل." : "No work orders found."}</div>}
        {items.map((item) => {
          const asset = lookup.fixed_assets.find((value) => value.id === item.fixed_asset_id);
          const employee = lookup.employees.find((value) => value.id === item.assigned_employee_id);
          const center = lookup.cost_centers.find((value) => value.id === item.cost_center_id);
          const project = projects.find((value) => value.id === item.project_id);
          const final = item.status === "completed" || item.status === "cancelled";
          const completionInput = completionInputs[item.id] ?? { actualCostMinor: "", notes: "" };
          const cancellationInput = cancellationInputs[item.id] ?? { reason: "", actualCostMinor: "" };
           const assignEmployee = assignEmployees[item.id] ?? item.assigned_employee_id ?? lookup.employees[0]?.id ?? "";
           return (
            <article key={item.id} data-testid={`m41-work-order-${item.work_order_number}`} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><div className="text-xs font-semibold text-[#881C2D]">{item.work_order_number}</div><h3 className="font-bold text-slate-900 dark:text-slate-100">{item.title}</h3><p className="text-xs text-slate-500">{item.scheduled_date} · {codeLabel(item.work_order_type, isAr)} · {codeLabel(item.priority, isAr)}</p></div>
                <div className="flex flex-wrap items-center gap-2"><span data-testid={`m41-status-${item.id}`} data-status={item.status} className="rounded-full bg-slate-100 dark:bg-slate-800 px-3 py-1 text-xs font-semibold">{statusLabel(item.status, isAr)}</span>{(item.status === "completed" || item.status === "cancelled") && !item.actual_cost_recorded && <span data-testid={`m41-pending-pricing-${item.id}`} className="rounded-full bg-amber-100 dark:bg-amber-950 px-3 py-1 text-xs font-semibold text-amber-900 dark:text-amber-100">{isAr ? "مغلق — بانتظار التسعير" : "Finalized — pending pricing"}</span>}</div>
              </div>
              {item.description && <p className="text-sm text-slate-600 dark:text-slate-300">{item.description}</p>}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs text-slate-600 dark:text-slate-300">
                <div>{isAr ? "الأصل" : "Asset"}: {asset ? `${asset.asset_code} — ${asset.name}` : (item.fixed_asset_id ?? "—")}</div>
                <div>{isAr ? "الموظف" : "Employee"}: {employee ? `${employee.employee_code} — ${employee.full_name}` : "—"}</div>
                <div>{isAr ? "مركز التكلفة" : "Cost center"}: {center ? `${center.code} — ${center.name}` : "—"}</div>
                <div>{isAr ? "المشروع" : "Project"}: {project ? `${project.project_code} — ${project.name}` : (item.project_id ?? "—")}</div>
              </div>
              {canReadCosts && <div className="flex flex-wrap gap-4 border-t border-slate-100 dark:border-slate-800 pt-2 text-xs"><span data-testid={`m41-estimated-cost-${item.id}`}>{isAr ? "تقديري" : "Estimated"}: {money(item.estimated_cost_minor, item.currency_code, currencyScale(item.currency_code))}</span><span data-testid={`m41-actual-cost-${item.id}`}>{isAr ? "فعلي" : "Actual"}: {money(item.actual_cost_minor, item.currency_code, currencyScale(item.currency_code))}</span><span data-testid={`m41-cost-variance-${item.id}`}>{isAr ? "الانحراف" : "Variance"}: {money(item.cost_variance_minor, item.currency_code, currencyScale(item.currency_code))}</span></div>}
              {editingId === item.id && (
                <div className="grid grid-cols-1 md:grid-cols-4 gap-2 rounded-lg bg-slate-50 dark:bg-slate-950 p-3">
                  <input data-testid={`m41-edit-title-${item.id}`} aria-label={isAr ? "العنوان" : "Title"} value={editTitle} onChange={(e) => setEditTitle(e.target.value)} className="rounded border bg-transparent p-2 text-sm" />
                  <input data-testid={`m41-edit-date-${item.id}`} aria-label={isAr ? "التاريخ" : "Date"} type="date" value={editDate} onChange={(e) => setEditDate(e.target.value)} className="rounded border bg-transparent p-2 text-sm" />
                  <select data-testid={`m41-edit-priority-${item.id}`} aria-label={isAr ? "الأولوية" : "Priority"} value={editPriority} onChange={(e) => setEditPriority(e.target.value as WorkOrderPriority)} className="rounded border bg-transparent p-2 text-sm">{PRIORITIES.map((value) => <option key={value} value={value}>{codeLabel(value, isAr)}</option>)}</select>
                  <input data-testid={`m41-edit-description-${item.id}`} aria-label={isAr ? "الوصف" : "Description"} value={editDescription} onChange={(e) => setEditDescription(e.target.value)} className="rounded border bg-transparent p-2 text-sm" />
                  <button type="button" disabled={saving} onClick={() => void handleEdit(item)} className="rounded bg-[#881C2D] px-3 py-2 text-xs font-semibold text-white">{isAr ? "حفظ التعديل" : "Save changes"}</button>
                  <button type="button" onClick={() => setEditingId("")} className="rounded border px-3 py-2 text-xs">{isAr ? "إلغاء" : "Close"}</button>
                </div>
              )}
              {!final && (
                <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 dark:border-slate-800 pt-3">
                  {canUpdate && <button type="button" onClick={() => { setEditingId(item.id); setEditTitle(item.title); setEditDescription(item.description ?? ""); setEditDate(item.scheduled_date); setEditPriority(item.priority); }} data-testid={`m41-edit-btn-${item.id}`} className="rounded border px-3 py-2 text-xs">{isAr ? "تعديل" : "Edit"}</button>}
                  {canAssign && lookup.employees.length > 0 && <><select aria-label={isAr ? "الموظف للإسناد" : "Employee to assign"} data-testid={`m41-assign-employee-${item.id}`} value={assignEmployee} onChange={(e) => setAssignEmployees((current) => ({ ...current, [item.id]: e.target.value }))} className="rounded border bg-transparent p-2 text-xs">{lookup.employees.map((value) => <option key={value.id} value={value.id}>{value.employee_code} — {value.full_name}</option>)}</select><button type="button" disabled={saving || !assignEmployee} onClick={() => void handleAction(item, "assign")} data-testid={`m41-assign-btn-${item.id}`} className="rounded border px-3 py-2 text-xs">{isAr ? "إسناد" : "Assign"}</button></>}
                  {canUpdate && item.status === "open" && <button type="button" disabled={saving} onClick={() => void handleAction(item, "start")} data-testid={`m41-start-btn-${item.id}`} className="inline-flex items-center gap-1 rounded border px-3 py-2 text-xs"><Play className="h-3 w-3" />{isAr ? "بدء التنفيذ" : "Start"}</button>}
                  {canComplete && <>{canReadCosts && <input aria-label={isAr ? "التكلفة الفعلية بالوحدات الصغرى" : "Actual cost in minor units"} data-testid={`m41-actual-cost-input-${item.id}`} name="actual_cost_minor" inputMode="numeric" value={completionInput.actualCostMinor} onChange={(e) => setCompletionInputs((current) => ({ ...current, [item.id]: { ...(current[item.id] ?? { actualCostMinor: "", notes: "" }), actualCostMinor: e.target.value } }))} className="w-36 rounded border bg-transparent p-2 text-xs" />}<input aria-label={isAr ? "ملاحظات الإكمال" : "Completion notes"} data-testid={`m41-completion-notes-input-${item.id}`} value={completionInput.notes} onChange={(e) => setCompletionInputs((current) => ({ ...current, [item.id]: { ...(current[item.id] ?? { actualCostMinor: "", notes: "" }), notes: e.target.value } }))} placeholder={isAr ? "ملاحظات الإكمال" : "Completion notes"} className="min-w-36 rounded border bg-transparent p-2 text-xs" /><button type="button" disabled={saving} onClick={() => void handleAction(item, "complete")} data-testid={`m41-complete-btn-${item.id}`} className="rounded border px-3 py-2 text-xs">{isAr ? "إكمال ميداني" : "Complete in field"}</button></>}
                  {canCancel && <><input data-testid={`m41-cancel-reason-${item.id}`} aria-label={isAr ? "سبب الإلغاء" : "Cancellation reason"} value={cancellationInput.reason} onChange={(e) => setCancellationInputs((current) => ({ ...current, [item.id]: { ...(current[item.id] ?? { reason: "", actualCostMinor: "" }), reason: e.target.value } }))} placeholder={isAr ? "سبب الإلغاء" : "Cancellation reason"} className="min-w-36 rounded border bg-transparent p-2 text-xs" />{canReadCosts && <input data-testid={`m41-cancel-actual-cost-input-${item.id}`} name="actual_cost_minor" inputMode="numeric" aria-label={isAr ? "المصروف الفعلي الاختياري بالوحدات الصغرى" : "Optional actual spend in minor units"} value={cancellationInput.actualCostMinor} onChange={(e) => setCancellationInputs((current) => ({ ...current, [item.id]: { ...(current[item.id] ?? { reason: "", actualCostMinor: "" }), actualCostMinor: e.target.value } }))} placeholder={isAr ? "المصروف الفعلي (اختياري)" : "Actual spend (optional)"} className="w-40 rounded border bg-transparent p-2 text-xs" />}<button type="button" disabled={saving} onClick={() => void handleAction(item, "cancel")} data-testid={`m41-cancel-btn-${item.id}`} className="rounded border border-red-300 px-3 py-2 text-xs text-red-700">{isAr ? "إلغاء الأمر" : "Cancel"}</button></>}
                </div>
              )}
              {(item.status === "completed" || item.status === "cancelled") && !item.actual_cost_recorded && canComplete && canReadCosts && <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 dark:border-slate-800 pt-3" data-testid={`m41-price-after-completion-${item.id}`}><input aria-label={isAr ? "التكلفة الفعلية النهائية" : "Final actual cost"} data-testid={`m41-price-actual-cost-input-${item.id}`} inputMode="numeric" value={pricingInputs[item.id] ?? ""} onChange={(e) => setPricingInputs((current) => ({ ...current, [item.id]: e.target.value }))} placeholder={isAr ? "التكلفة الفعلية" : "Actual cost"} className="w-40 rounded border bg-transparent p-2 text-xs" /><button type="button" disabled={saving || !validMinor(pricingInputs[item.id] ?? "")} onClick={() => void handleAction(item, "price")} data-testid={`m41-price-actual-cost-btn-${item.id}`} className="rounded bg-[#881C2D] px-3 py-2 text-xs font-semibold text-white">{isAr ? "تسجيل التكلفة مرة واحدة" : "Record actual cost once"}</button></div>}
              {item.completion_notes && <p className="text-xs text-slate-500">{isAr ? "ملاحظات الإكمال:" : "Completion:"} {item.completion_notes}</p>}
              {item.cancellation_reason && <p className="text-xs text-slate-500">{isAr ? "سبب الإلغاء:" : "Cancellation:"} {item.cancellation_reason}</p>}
            </article>
          );
        })}
      </div>
    </div>
  );
};
