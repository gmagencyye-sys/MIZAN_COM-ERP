import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Briefcase,
  CheckCircle2,
  Clock,
  Play,
  Plus,
  RefreshCw,
  Send,
  XCircle,
} from "lucide-react";
import type {
  CostCenterItem,
  EntityContextData,
  MizanWebApiClient,
  O2cCustomer,
  ProjectAssignableEmployeeItem,
  ProjectBillingType,
  ProjectDetailResponse,
  ProjectItem,
  ProjectStatus,
  TimeEntryItem,
  TimeEntryStatus,
} from "../../api/mizanApiClient";
import { formatDomainCodeLabel, type Dictionary, type LocaleCode } from "../../domain/i18n";
import { formatMinorBigInt } from "../../domain/monetary";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import { EmptyOrErrorState } from "../ui/EmptyOrErrorState";

interface ProjectsTimeViewProps {
  readonly locale: LocaleCode;
  readonly dict: Dictionary;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly entityContext?: EntityContextData | null;
  readonly apiClient: MizanWebApiClient;
}

function formatMoney(value: string | null | undefined, scale: number | null, currency: string | null): string {
  if (value === null || value === undefined) return "—";
  try {
    const amount = BigInt(value);
    return currency && scale !== null ? formatMinorBigInt(amount, scale, currency) : amount.toString();
  } catch {
    return "—";
  }
}

function formatBpsPercent(bpsStr: string | null | undefined): string {
  if (bpsStr === null || bpsStr === undefined) return "—";
  try {
    const bps = BigInt(bpsStr);
    const whole = bps / 100n;
    const frac = (bps < 0n ? -bps : bps) % 100n;
    return `${whole.toString()}.${frac.toString().padStart(2, "0")}%`;
  } catch {
    return "—";
  }
}

function formatMinutesLabel(minutes: number, locale: LocaleCode): string {
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return locale === "ar" ? `${hrs} س ${mins} د (${minutes} د)` : `${hrs}h ${mins}m (${minutes}m)`;
}

function isNonNegativeMinor(value: string): boolean {
  return /^(0|[1-9]\d*)$/.test(value.trim());
}

export const ProjectsTimeView: React.FC<ProjectsTimeViewProps> = ({
  locale,
  dict: _dict,
  isOnline,
  tenantContext,
  entityContext,
  apiClient,
}) => {
  const aeId = tenantContext.accountingEntityId.trim();
  const isAr = locale === "ar";
  const permissions = useMemo(
    () => new Set(entityContext?.actor.permissions ?? []),
    [entityContext?.actor.permissions]
  );
  const hasPerm = useCallback(
    (key: string) => (entityContext ? permissions.has(key) : false),
    [entityContext, permissions]
  );

  const canReadProjects = hasPerm("project.read");
  const canCreateProject = hasPerm("project.create");
  const canUpdateProject = hasPerm("project.update");
  const canCompleteProject = hasPerm("project.complete");
  const canCancelProject = hasPerm("project.cancel");
  const canReadTimeEntries = hasPerm("time_entry.read");
  const canCreateTimeEntry = hasPerm("time_entry.create");
  const canUpdateTimeEntry = hasPerm("time_entry.update");
  const canSubmitTimeEntry = hasPerm("time_entry.submit");
  const canApproveTimeEntry = hasPerm("time_entry.approve");
  const canRejectTimeEntry = hasPerm("time_entry.reject");
  const canReadCostMargin = hasPerm("report.cost_margin.read");
  const canListAssignableEmployees =
    canCreateProject || canUpdateProject || canCreateTimeEntry || canUpdateTimeEntry;
  const canReadCostCenters = hasPerm("account.read");
  const canReadCustomers = hasPerm("party_link.read");

  const currencies = entityContext?.currencies ?? [];
  const defaultCurrency = currencies.find((c) => c.is_base)?.code ?? currencies[0]?.code ?? "";

  const [projects, setProjects] = useState<readonly ProjectItem[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>("");
  const [projectDetail, setProjectDetail] = useState<ProjectDetailResponse | null>(null);
  const [timeEntries, setTimeEntries] = useState<readonly TimeEntryItem[]>([]);
  const [employees, setEmployees] = useState<readonly ProjectAssignableEmployeeItem[]>([]);
  const [costCenters, setCostCenters] = useState<readonly CostCenterItem[]>([]);
  const [customers, setCustomers] = useState<readonly O2cCustomer[]>([]);

  const [statusFilter, setStatusFilter] = useState<"" | ProjectStatus>("");
  const [timeStatusFilter, setTimeStatusFilter] = useState<"" | TimeEntryStatus>("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create / Edit Project form
  const [projectCode, setProjectCode] = useState("");
  const [projectName, setProjectName] = useState("");
  const [projectCurrency, setProjectCurrency] = useState(defaultCurrency);
  const [budgetMinor, setBudgetMinor] = useState("0");
  const [billingType, setBillingType] = useState<ProjectBillingType>("time_and_materials");
  const [costCenterId, setCostCenterId] = useState("");
  const [partyLinkId, setPartyLinkId] = useState("");
  const [managerEmployeeId, setManagerEmployeeId] = useState("");
  const [startDate, setStartDate] = useState("");
  const [targetEndDate, setTargetEndDate] = useState("");
  const [projectDesc, setProjectDesc] = useState("");
  const [cancellationReason, setCancellationReason] = useState("");

  // Create / Edit Time Entry form
  const [editingEntryId, setEditingEntryId] = useState("");
  const [entryEmployeeId, setEntryEmployeeId] = useState("");
  const [entryWorkDate, setEntryWorkDate] = useState(new Date().toISOString().slice(0, 10));
  const [entryDurationMinutes, setEntryDurationMinutes] = useState("60");
  const [entryHourlyRateMinor, setEntryHourlyRateMinor] = useState("0");
  const [entryBillable, setEntryBillable] = useState(true);
  const [entryTaskName, setEntryTaskName] = useState("");
  const [entryDescription, setEntryDescription] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");

  useEffect(() => {
    if (!projectCurrency && defaultCurrency) {
      setProjectCurrency(defaultCurrency);
    }
  }, [defaultCurrency, projectCurrency]);

  const currencyScale = useCallback(
    (code: string): number | null => {
      const hit = currencies.find((c) => c.code === code);
      return hit ? hit.minor_unit_scale : null;
    },
    [currencies]
  );

  const loadReferenceData = useCallback(async () => {
    if (!aeId || !isOnline) return;
    if (canListAssignableEmployees) {
      const empRes = await apiClient.listProjectAssignableEmployees(aeId);
      if (empRes.ok && empRes.data) {
        setEmployees(empRes.data.items);
        if (!entryEmployeeId && empRes.data.items[0]) {
          setEntryEmployeeId(empRes.data.items[0].id);
        }
      }
    }
    if (canReadCostCenters) {
      const ccRes = await apiClient.listCostCenters(aeId);
      if (ccRes.ok && ccRes.data) {
        setCostCenters(ccRes.data.items);
      }
    }
    if (canReadCustomers) {
      const custRes = await apiClient.listCustomers(aeId);
      if (custRes.ok && custRes.data) {
        setCustomers(custRes.data.items);
      }
    }
  }, [
    aeId,
    apiClient,
    canListAssignableEmployees,
    canReadCostCenters,
    canReadCustomers,
    entryEmployeeId,
    isOnline,
  ]);

  const loadProjects = useCallback(async () => {
    if (!aeId || !isOnline || !canReadProjects) return;
    setLoading(true);
    setError(null);
    const res = await apiClient.listProjects(aeId, statusFilter ? { status: statusFilter } : undefined);
    setLoading(false);
    if (!res.ok || !res.data) {
      setError(res.errorMessage ?? (isAr ? "تعذر تحميل المشاريع" : "Failed to load projects"));
      return;
    }
    setProjects(res.data.items);
    if (selectedProjectId && !res.data.items.some((p) => p.id === selectedProjectId)) {
      setSelectedProjectId(res.data.items[0]?.id ?? "");
    } else if (!selectedProjectId && res.data.items[0]) {
      setSelectedProjectId(res.data.items[0].id);
    }
  }, [aeId, apiClient, canReadProjects, isAr, isOnline, selectedProjectId, statusFilter]);

  const loadSelectedProject = useCallback(async () => {
    if (!aeId || !isOnline || !selectedProjectId || !canReadProjects) {
      setProjectDetail(null);
      setTimeEntries([]);
      return;
    }
    const detailRes = await apiClient.getProjectDetail(aeId, selectedProjectId);
    if (detailRes.ok && detailRes.data) {
      setProjectDetail(detailRes.data);
    }
    if (canReadTimeEntries) {
      const teRes = await apiClient.listProjectTimeEntries(
        aeId,
        selectedProjectId,
        timeStatusFilter ? { status: timeStatusFilter } : undefined
      );
      if (teRes.ok && teRes.data) {
        setTimeEntries(teRes.data.items);
      }
    }
  }, [aeId, apiClient, canReadProjects, canReadTimeEntries, isOnline, selectedProjectId, timeStatusFilter]);

  useEffect(() => {
    void loadReferenceData();
  }, [loadReferenceData]);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects]);

  useEffect(() => {
    void loadSelectedProject();
  }, [loadSelectedProject]);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) {
      setError(isAr ? "هذه الوحدة تعمل بالاتصال المباشر فقط." : "This module is online-only.");
      return;
    }
    if (!projectCode.trim() || !projectName.trim() || !projectCurrency.trim()) {
      setError(isAr ? "رمز المشروع والاسم والعملة حقول إلزامية." : "Project code, name, and currency are required.");
      return;
    }
    if (!isNonNegativeMinor(budgetMinor)) {
      setError(isAr ? "الميزانية يجب أن تكون عدداً صحيحاً غير سالب." : "Budget must be a non-negative integer minor string.");
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    const res = await apiClient.createProject(aeId, {
      project_code: projectCode.trim(),
      name: projectName.trim(),
      currency_code: projectCurrency.trim(),
      budget_minor: budgetMinor.trim(),
      billing_type: billingType,
      ...(costCenterId ? { cost_center_id: costCenterId } : {}),
      ...(partyLinkId ? { party_link_id: partyLinkId } : {}),
      ...(managerEmployeeId ? { manager_employee_id: managerEmployeeId } : {}),
      ...(startDate ? { start_date: startDate } : {}),
      ...(targetEndDate ? { target_end_date: targetEndDate } : {}),
      ...(projectDesc.trim() ? { description: projectDesc.trim() } : {}),
    });
    setSaving(false);
    if (!res.ok || !res.data) {
      setError(res.errorMessage ?? (isAr ? "تعذر إنشاء المشروع" : "Failed to create project"));
      return;
    }
    setProjectCode("");
    setProjectName("");
    setBudgetMinor("0");
    setProjectDesc("");
    setSelectedProjectId(res.data.project.id);
    setNotice(isAr ? "تم إنشاء المشروع بنجاح." : "Project created.");
    await loadProjects();
    await loadSelectedProject();
  };

  const handleProjectStatus = async (targetStatus: "active" | "on_hold" | "completed" | "cancelled") => {
    if (!selectedProjectId || !isOnline) return;
    if (targetStatus === "cancelled" && !cancellationReason.trim()) {
      setError(isAr ? "يرجى إدخال سبب الإلغاء." : "Cancellation reason is required.");
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    const res = await apiClient.changeProjectStatus(aeId, selectedProjectId, {
      target_status: targetStatus,
      ...(targetStatus === "cancelled" ? { cancellation_reason: cancellationReason.trim() } : {}),
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.errorMessage ?? (isAr ? "تعذر تغيير حالة المشروع" : "Failed to update project status"));
      return;
    }
    setCancellationReason("");
    setNotice(isAr ? "تم تحديث حالة المشروع." : "Project status updated.");
    await loadProjects();
    await loadSelectedProject();
  };

  const handleSaveTimeEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProjectId || !isOnline) return;
    const mins = Number.parseInt(entryDurationMinutes, 10);
    if (!Number.isInteger(mins) || mins <= 0) {
      setError(isAr ? "المدة بالدقائق يجب أن تكون أكبر من صفر." : "Duration minutes must be > 0.");
      return;
    }
    if (!isNonNegativeMinor(entryHourlyRateMinor)) {
      setError(isAr ? "السعر الساعي يجب أن يكون عدداً صحيحاً غير سالب." : "Hourly rate must be a non-negative integer minor string.");
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    const res = editingEntryId
      ? await apiClient.updateTimeEntry(aeId, selectedProjectId, editingEntryId, {
          employee_id: entryEmployeeId,
          work_date: entryWorkDate,
          duration_minutes: mins,
          billable: entryBillable,
          hourly_rate_minor: entryHourlyRateMinor.trim(),
          task_name: entryTaskName.trim() || null,
          description: entryDescription.trim() || null,
        })
      : await apiClient.createTimeEntry(aeId, selectedProjectId, {
          employee_id: entryEmployeeId,
          work_date: entryWorkDate,
          duration_minutes: mins,
          billable: entryBillable,
          hourly_rate_minor: entryHourlyRateMinor.trim(),
          task_name: entryTaskName.trim() || null,
          description: entryDescription.trim() || null,
        });
    setSaving(false);
    if (!res.ok) {
      setError(res.errorMessage ?? (isAr ? "تعذر حفظ سجل الساعات" : "Failed to save time entry"));
      return;
    }
    setEditingEntryId("");
    setEntryTaskName("");
    setEntryDescription("");
    setNotice(isAr ? "تم حفظ سجل ساعات العمل." : "Time entry saved.");
    await loadSelectedProject();
  };

  const handleTimeEntryAction = async (entryId: string, action: "submit" | "approve" | "reject") => {
    if (!selectedProjectId || !isOnline) return;
    if (action === "reject" && !rejectionReason.trim()) {
      setError(isAr ? "سبب الرفض إلزامي." : "Rejection reason is required.");
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    const res =
      action === "submit"
        ? await apiClient.submitTimeEntry(aeId, selectedProjectId, entryId)
        : action === "approve"
          ? await apiClient.approveTimeEntry(aeId, selectedProjectId, entryId)
          : await apiClient.rejectTimeEntry(aeId, selectedProjectId, entryId, {
              rejection_reason: rejectionReason.trim(),
            });
    setSaving(false);
    if (!res.ok) {
      setError(res.errorMessage ?? (isAr ? "تعذر تنفيذ الإجراء" : "Action failed"));
      return;
    }
    if (action === "reject") setRejectionReason("");
    setNotice(isAr ? "تم تنفيذ الإجراء بنجاح." : "Action completed.");
    await loadSelectedProject();
  };

  if (!canReadProjects) {
    return (
      <EmptyOrErrorState
        state="error"
        locale={locale}
        title={isAr ? "صلاحية عرض المشاريع غير متوفرة" : "Project Read Permission Required"}
        description={
          isAr
            ? "يلزم توفر صلاحية project.read لعرض وحدة المشاريع وسجل ساعات العمل."
            : "The project.read permission is required to access Projects & Time Tracking."
        }
      />
    );
  }

  const activeProject = projectDetail?.project ?? projects.find((p) => p.id === selectedProjectId) ?? null;
  const summary = projectDetail?.summary ?? null;
  const activeScale = activeProject ? currencyScale(activeProject.currency_code) : null;

  return (
    <div className="space-y-6" data-testid="m40-projects-time-view" dir={isAr ? "rtl" : "ltr"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Briefcase className="h-6 w-6 text-[#881C2D]" />
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              {isAr ? "المشاريع وسجل ساعات العمل (M40)" : "Projects & Time Tracking (M40)"}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isAr
                ? "إدارة المشاريع، الميزانيات، وساعات العمل بدورة اعتماد Maker/Checker (متصل بالخادم 100%)."
                : "Online-only project management, BigInt budget analytics, and Maker/Checker time tracking."}
            </p>
          </div>
        </div>
        <button
          type="button"
          data-testid="m40-refresh-btn"
          onClick={() => {
            void loadProjects();
            void loadSelectedProject();
          }}
          disabled={!isOnline || loading}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          {isAr ? "تحديث" : "Refresh"}
        </button>
      </div>

      {!isOnline && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {isAr
            ? "وحدة المشاريع وساعات العمل تتطلب اتصالاً مباشراً بالخادم (Online-Only)."
            : "Projects & Time Tracking is strictly online-only."}
        </div>
      )}

      {error && (
        <div
          data-testid="m40-error-banner"
          className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          data-testid="m40-notice-banner"
          className="rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          {notice}
        </div>
      )}

      {canCreateProject && (
        <form
          onSubmit={(e) => void handleCreateProject(e)}
          data-testid="m40-create-project-form"
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
        >
          <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
            <Plus className="h-4 w-4 text-[#881C2D]" />
            {isAr ? "إنشاء مشروع جديد" : "Create New Project"}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <input
              type="text"
              data-testid="m40-project-code-input"
              value={projectCode}
              onChange={(e) => setProjectCode(e.target.value)}
              placeholder={isAr ? "رمز المشروع (إلزامي)" : "Project Code (required)"}
              required
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
            />
            <input
              type="text"
              data-testid="m40-project-name-input"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              placeholder={isAr ? "اسم المشروع (إلزامي)" : "Project Name (required)"}
              required
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
            />
            <select
              data-testid="m40-project-currency-select"
              value={projectCurrency}
              onChange={(e) => setProjectCurrency(e.target.value)}
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
            >
              {currencies.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} — {c.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              data-testid="m40-project-budget-input"
              value={budgetMinor}
              onChange={(e) => setBudgetMinor(e.target.value)}
              placeholder={isAr ? "الميزانية بالوحدات الصغرى (BigInt)" : "Budget (minor integer)"}
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
            />
            <select
              data-testid="m40-project-billing-type-select"
              value={billingType}
              onChange={(e) => setBillingType(e.target.value as ProjectBillingType)}
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
            >
              <option value="time_and_materials">{formatDomainCodeLabel("time_and_materials", locale)}</option>
              <option value="fixed_fee">{formatDomainCodeLabel("fixed_fee", locale)}</option>
              <option value="internal">{formatDomainCodeLabel("internal", locale)}</option>
            </select>
            {canReadCostCenters && (
              <select
                data-testid="m40-project-cost-center-select"
                value={costCenterId}
                onChange={(e) => setCostCenterId(e.target.value)}
                className="rounded-md border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
              >
                <option value="">{isAr ? "مركز التكلفة (اختياري)" : "Cost Center (optional)"}</option>
                {costCenters.map((cc) => (
                  <option key={cc.id} value={cc.id}>
                    {cc.code} — {cc.name}
                  </option>
                ))}
              </select>
            )}
            {canReadCustomers && (
              <select
                data-testid="m40-project-customer-select"
                value={partyLinkId}
                onChange={(e) => setPartyLinkId(e.target.value)}
                className="rounded-md border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
              >
                <option value="">{isAr ? "العميل (اختياري)" : "Customer (optional)"}</option>
                {customers.map((cu) => (
                  <option key={cu.id} value={cu.id}>
                    {cu.code} — {cu.display_name}
                  </option>
                ))}
              </select>
            )}
            {canListAssignableEmployees && (
              <select
                data-testid="m40-project-manager-select"
                value={managerEmployeeId}
                onChange={(e) => setManagerEmployeeId(e.target.value)}
                className="rounded-md border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
              >
                <option value="">{isAr ? "مدير المشروع (اختياري)" : "Project Manager (optional)"}</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.employee_code} — {emp.full_name}
                  </option>
                ))}
              </select>
            )}
            <input
              type="date"
              data-testid="m40-project-start-date-input"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
            />
            <input
              type="date"
              data-testid="m40-project-target-end-date-input"
              value={targetEndDate}
              onChange={(e) => setTargetEndDate(e.target.value)}
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
            />
            <input
              type="text"
              data-testid="m40-project-description-input"
              value={projectDesc}
              onChange={(e) => setProjectDesc(e.target.value)}
              placeholder={isAr ? "الوصف" : "Description"}
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm md:col-span-2"
            />
          </div>
          <button
            type="submit"
            data-testid="m40-create-project-submit"
            disabled={saving || !isOnline}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#881C2D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#701624] disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            {isAr ? "حفظ المشروع" : "Save Project"}
          </button>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
              {isAr ? "قائمة المشاريع" : "Projects"} ({projects.length})
            </h3>
            <select
              data-testid="m40-project-status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as "" | ProjectStatus)}
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-xs"
            >
              <option value="">{isAr ? "كل الحالات" : "All Statuses"}</option>
              <option value="planned">{formatDomainCodeLabel("planned", locale)}</option>
              <option value="active">{formatDomainCodeLabel("active", locale)}</option>
              <option value="on_hold">{formatDomainCodeLabel("on_hold", locale)}</option>
              <option value="completed">{formatDomainCodeLabel("completed", locale)}</option>
              <option value="cancelled">{formatDomainCodeLabel("cancelled", locale)}</option>
            </select>
          </div>
          <div className="space-y-2 max-h-96 overflow-y-auto">
            {projects.map((p) => (
              <button
                key={p.id}
                type="button"
                data-testid={`m40-project-row-${p.project_code}`}
                onClick={() => setSelectedProjectId(p.id)}
                className={`w-full text-start rounded-lg border p-3 transition-colors ${
                  selectedProjectId === p.id
                    ? "border-[#881C2D] bg-[#881C2D]/5"
                    : "border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-[#881C2D]">{p.project_code}</span>
                  <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-semibold">
                    {formatDomainCodeLabel(p.status, locale)}
                  </span>
                </div>
                <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">{p.name}</div>
                <div className="mt-0.5 text-xs text-slate-500">
                  {formatMoney(p.budget_minor, currencyScale(p.currency_code), p.currency_code)}
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="lg:col-span-2 space-y-4">
          {activeProject && (
            <div
              data-testid="m40-project-detail-card"
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-[#881C2D]" data-testid="m40-detail-code">
                      {activeProject.project_code}
                    </span>
                    <span
                      data-testid="m40-detail-status"
                      className="rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 text-xs font-semibold"
                    >
                      {formatDomainCodeLabel(activeProject.status, locale)}
                    </span>
                  </div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 mt-1">
                    {activeProject.name}
                  </h3>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {canUpdateProject && (activeProject.status === "planned" || activeProject.status === "on_hold") && (
                    <button
                      type="button"
                      data-testid="m40-project-activate-btn"
                      onClick={() => void handleProjectStatus("active")}
                      disabled={saving}
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <Play className="h-3.5 w-3.5" />
                      {isAr ? "تفعيل" : "Activate"}
                    </button>
                  )}
                  {canUpdateProject && activeProject.status === "active" && (
                    <button
                      type="button"
                      data-testid="m40-project-hold-btn"
                      onClick={() => void handleProjectStatus("on_hold")}
                      disabled={saving}
                      className="rounded-md border border-amber-400 px-3 py-1.5 text-xs font-semibold text-amber-700"
                    >
                      {isAr ? "إيقاف مؤقت" : "Put On Hold"}
                    </button>
                  )}
                  {canCompleteProject && activeProject.status === "active" && (
                    <button
                      type="button"
                      data-testid="m40-project-complete-btn"
                      onClick={() => void handleProjectStatus("completed")}
                      disabled={saving}
                      className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {isAr ? "إكمال" : "Complete"}
                    </button>
                  )}
                  {canCancelProject &&
                    (activeProject.status === "planned" ||
                      activeProject.status === "active" ||
                      activeProject.status === "on_hold") && (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          data-testid="m40-project-cancel-reason-input"
                          value={cancellationReason}
                          onChange={(e) => setCancellationReason(e.target.value)}
                          placeholder={isAr ? "سبب الإلغاء" : "Cancel reason"}
                          className="rounded-md border border-slate-300 px-2 py-1 text-xs"
                        />
                        <button
                          type="button"
                          data-testid="m40-project-cancel-btn"
                          onClick={() => void handleProjectStatus("cancelled")}
                          disabled={saving}
                          className="rounded-md bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                        >
                          {isAr ? "إلغاء" : "Cancel"}
                        </button>
                      </div>
                    )}
                </div>
              </div>

              {summary && (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3" data-testid="m40-project-summary-grid">
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-3">
                    <div className="text-[11px] text-slate-500">{isAr ? "إجمالي الساعات" : "Total Hours"}</div>
                    <div className="text-sm font-bold mt-0.5" data-testid="m40-summary-total-minutes">
                      {formatMinutesLabel(summary.total_minutes, locale)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-3">
                    <div className="text-[11px] text-slate-500">{isAr ? "الدقائق المعتمدة" : "Approved Time"}</div>
                    <div className="text-sm font-bold mt-0.5" data-testid="m40-summary-approved-minutes">
                      {formatMinutesLabel(summary.approved_minutes, locale)}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-3">
                    <div className="text-[11px] text-slate-500">{isAr ? "التكلفة المعتمدة" : "Approved Cost"}</div>
                    <div className="text-sm font-bold mt-0.5" data-testid="m40-summary-approved-cost">
                      {canReadCostMargin
                        ? formatMoney(summary.approved_cost_minor, activeScale, activeProject.currency_code)
                        : isAr
                          ? "محجوب (report.cost_margin.read)"
                          : "Restricted"}
                    </div>
                  </div>
                  <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 p-3">
                    <div className="text-[11px] text-slate-500">{isAr ? "نسبة استهلاك الميزانية" : "Budget Utilization"}</div>
                    <div className="text-sm font-bold mt-0.5" data-testid="m40-summary-utilization">
                      {canReadCostMargin ? formatBpsPercent(summary.utilization_bps) : "—"}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeProject && canCreateTimeEntry && activeProject.status === "active" && (
            <form
              onSubmit={(e) => void handleSaveTimeEntry(e)}
              data-testid="m40-time-entry-form"
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
            >
              <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <Clock className="h-4 w-4 text-[#881C2D]" />
                {editingEntryId
                  ? isAr
                    ? "تعديل سجل ساعات العمل"
                    : "Edit Time Entry"
                  : isAr
                    ? "تسجيل ساعات عمل"
                    : "Log Time Entry"}
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <select
                  data-testid="m40-time-employee-select"
                  value={entryEmployeeId}
                  onChange={(e) => setEntryEmployeeId(e.target.value)}
                  required
                  className="rounded-md border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
                >
                  <option value="">{isAr ? "اختر الموظف" : "Select Employee"}</option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.employee_code} — {emp.full_name}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  data-testid="m40-time-work-date-input"
                  value={entryWorkDate}
                  onChange={(e) => setEntryWorkDate(e.target.value)}
                  required
                  className="rounded-md border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
                />
                <input
                  type="number"
                  min={1}
                  data-testid="m40-time-duration-input"
                  value={entryDurationMinutes}
                  onChange={(e) => setEntryDurationMinutes(e.target.value)}
                  placeholder={isAr ? "المدة بالدقائق" : "Duration (minutes)"}
                  required
                  className="rounded-md border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  data-testid="m40-time-rate-input"
                  value={entryHourlyRateMinor}
                  onChange={(e) => setEntryHourlyRateMinor(e.target.value)}
                  placeholder={isAr ? "السعر الساعي (وحدة صغرى)" : "Hourly rate (minor)"}
                  className="rounded-md border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
                />
                <input
                  type="text"
                  data-testid="m40-time-task-input"
                  value={entryTaskName}
                  onChange={(e) => setEntryTaskName(e.target.value)}
                  placeholder={isAr ? "المهمة" : "Task name"}
                  className="rounded-md border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
                />
                <label className="inline-flex items-center gap-2 text-sm px-2">
                  <input
                    type="checkbox"
                    data-testid="m40-time-billable-checkbox"
                    checked={entryBillable}
                    onChange={(e) => setEntryBillable(e.target.checked)}
                  />
                  {isAr ? "قابل للفوترة" : "Billable"}
                </label>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  data-testid="m40-time-entry-submit-btn"
                  disabled={saving || !isOnline}
                  className="rounded-md bg-[#881C2D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#701624] disabled:opacity-50"
                >
                  {editingEntryId ? (isAr ? "تحديث السجل" : "Update Entry") : isAr ? "إضافة كمسودة" : "Add Draft Entry"}
                </button>
                {editingEntryId && (
                  <button
                    type="button"
                    onClick={() => setEditingEntryId("")}
                    className="rounded-md border border-slate-300 px-3 py-2 text-xs font-semibold"
                  >
                    {isAr ? "إلغاء التعديل" : "Cancel Edit"}
                  </button>
                )}
              </div>
            </form>
          )}

          {activeProject && canReadTimeEntries && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">
                  {isAr ? "سجلات ساعات العمل" : "Time Entries"} ({timeEntries.length})
                </h3>
                <div className="flex items-center gap-2">
                  {(canRejectTimeEntry) && (
                    <input
                      type="text"
                      data-testid="m40-time-rejection-reason-input"
                      value={rejectionReason}
                      onChange={(e) => setRejectionReason(e.target.value)}
                      placeholder={isAr ? "سبب الرفض (عند الرفض)" : "Rejection reason (if rejecting)"}
                      className="rounded-md border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-xs"
                    />
                  )}
                  <select
                    data-testid="m40-time-status-filter"
                    value={timeStatusFilter}
                    onChange={(e) => setTimeStatusFilter(e.target.value as "" | TimeEntryStatus)}
                    className="rounded-md border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1 text-xs"
                  >
                    <option value="">{isAr ? "كل الحالات" : "All"}</option>
                    <option value="draft">{formatDomainCodeLabel("draft", locale)}</option>
                    <option value="submitted">{formatDomainCodeLabel("submitted", locale)}</option>
                    <option value="approved">{formatDomainCodeLabel("approved", locale)}</option>
                    <option value="rejected">{formatDomainCodeLabel("rejected", locale)}</option>
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="py-2 px-2 text-start">{isAr ? "التاريخ" : "Date"}</th>
                      <th className="py-2 px-2 text-start">{isAr ? "المهمة" : "Task"}</th>
                      <th className="py-2 px-2 text-start">{isAr ? "المدة" : "Duration"}</th>
                      <th className="py-2 px-2 text-start">{isAr ? "القيمة" : "Amount"}</th>
                      <th className="py-2 px-2 text-start">{isAr ? "الحالة" : "Status"}</th>
                      <th className="py-2 px-2 text-end">{isAr ? "الإجراءات" : "Actions"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {timeEntries.map((te) => (
                      <tr
                        key={te.id}
                        data-testid={`m40-time-entry-row-${te.id}`}
                        className="border-b border-slate-100 dark:border-slate-800/60"
                      >
                        <td className="py-2 px-2 font-mono">{te.work_date}</td>
                        <td className="py-2 px-2">{te.task_name ?? "—"}</td>
                        <td className="py-2 px-2">{formatMinutesLabel(te.duration_minutes, locale)}</td>
                        <td className="py-2 px-2" data-testid={`m40-time-entry-amount-${te.id}`}>
                          {canReadCostMargin
                            ? formatMoney(te.computed_amount_minor, activeScale, te.currency_code)
                            : "—"}
                        </td>
                        <td className="py-2 px-2">
                          <span
                            data-testid={`m40-time-entry-status-${te.id}`}
                            className="rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 font-semibold"
                          >
                            {formatDomainCodeLabel(te.status, locale)}
                          </span>
                        </td>
                        <td className="py-2 px-2 text-end">
                          <div className="inline-flex items-center gap-1.5">
                            {canUpdateTimeEntry && (te.status === "draft" || te.status === "rejected") && (
                              <button
                                type="button"
                                data-testid={`m40-time-edit-btn-${te.id}`}
                                onClick={() => {
                                  setEditingEntryId(te.id);
                                  setEntryEmployeeId(te.employee_id);
                                  setEntryWorkDate(te.work_date);
                                  setEntryDurationMinutes(String(te.duration_minutes));
                                  setEntryBillable(te.billable);
                                  setEntryHourlyRateMinor(te.hourly_rate_minor ?? "0");
                                  setEntryTaskName(te.task_name ?? "");
                                  setEntryDescription(te.description ?? "");
                                }}
                                className="rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold"
                              >
                                {isAr ? "تعديل" : "Edit"}
                              </button>
                            )}
                            {canSubmitTimeEntry && (te.status === "draft" || te.status === "rejected") && (
                              <button
                                type="button"
                                data-testid={`m40-time-submit-btn-${te.id}`}
                                onClick={() => void handleTimeEntryAction(te.id, "submit")}
                                disabled={saving}
                                className="inline-flex items-center gap-1 rounded bg-indigo-600 px-2 py-1 text-[11px] font-semibold text-white"
                              >
                                <Send className="h-3 w-3" />
                                {isAr ? "تقديم" : "Submit"}
                              </button>
                            )}
                            {canApproveTimeEntry && te.status === "submitted" && (
                              <button
                                type="button"
                                data-testid={`m40-time-approve-btn-${te.id}`}
                                onClick={() => void handleTimeEntryAction(te.id, "approve")}
                                disabled={saving}
                                className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                {isAr ? "اعتماد" : "Approve"}
                              </button>
                            )}
                            {canRejectTimeEntry && te.status === "submitted" && (
                              <button
                                type="button"
                                data-testid={`m40-time-reject-btn-${te.id}`}
                                onClick={() => void handleTimeEntryAction(te.id, "reject")}
                                disabled={saving}
                                className="inline-flex items-center gap-1 rounded bg-red-600 px-2 py-1 text-[11px] font-semibold text-white"
                              >
                                <XCircle className="h-3 w-3" />
                                {isAr ? "رفض" : "Reject"}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
