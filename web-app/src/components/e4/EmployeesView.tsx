import React, { useCallback, useEffect, useMemo, useState } from "react";
import { UserRound, RefreshCw, CheckCircle2, XCircle, Pencil, Save } from "lucide-react";
import type { Dictionary, LocaleCode } from "../../domain/i18n";
import { formatDomainCodeLabel } from "../../domain/i18n";
import { formatMinorBigInt } from "../../domain/monetary";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import type {
  ChangeEmployeeStatusPayload,
  CostCenterItem,
  CreateEmployeePayload,
  EmployeeItem,
  EmployeeStatus,
  EntityContextData,
  MizanWebApiClient,
  UpdateEmployeePayload,
} from "../../api/mizanApiClient";
import { EmptyOrErrorState } from "../ui/EmptyOrErrorState";

interface EmployeesViewProps {
  readonly locale: LocaleCode;
  readonly dict: Dictionary;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly entityContext?: EntityContextData | null;
  readonly apiClient: MizanWebApiClient;
}

const EMPLOYEE_STATUSES: readonly EmployeeStatus[] = ["active", "on_leave", "suspended", "terminated"];

function moneyLabel(value: string | undefined, scale: number | null, currency: string | null): string {
  if (value === undefined) return "—";
  try {
    return currency && scale !== null ? formatMinorBigInt(BigInt(value), scale, currency) : value;
  } catch {
    return "—";
  }
}

export const EmployeesView: React.FC<EmployeesViewProps> = ({
  locale, dict, isOnline, tenantContext, entityContext, apiClient,
}) => {
  const aeId = tenantContext.accountingEntityId.trim();
  const permissions = useMemo(() => new Set(entityContext?.actor.permissions ?? []), [entityContext?.actor.permissions]);
  const hasPerm = useCallback((key: string) => (entityContext ? permissions.has(key) : false), [entityContext, permissions]);
  const canRead = hasPerm("entity.members.read");
  const canManage = hasPerm("entity.members.manage");
  const canReadCompensation =
    hasPerm("sales_invoice.margin.read") && hasPerm("item.cost.read") && hasPerm("report.cost_margin.read");
  const currencies = entityContext?.currencies ?? [];
  const [employees, setEmployees] = useState<readonly EmployeeItem[]>([]);
  const [costCenters, setCostCenters] = useState<readonly CostCenterItem[]>([]);
  const [query, setQuery] = useState("");
  const [includeInactive, setIncludeInactive] = useState(true);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [employeeCode, setEmployeeCode] = useState("");
  const [fullName, setFullName] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [department, setDepartment] = useState("");
  const [currencyCode, setCurrencyCode] = useState("");
  const [baseSalary, setBaseSalary] = useState("");
  const [allowances, setAllowances] = useState("0");
  const [deductions, setDeductions] = useState("0");
  const [hireDate, setHireDate] = useState(new Date().toISOString().slice(0, 10));
  const [costCenterId, setCostCenterId] = useState("");

  const resetForm = useCallback(() => {
    setEditingId("");
    setEmployeeCode("");
    setFullName("");
    setJobTitle("");
    setDepartment("");
    setCurrencyCode(currencies.find((c) => c.is_base)?.code ?? currencies[0]?.code ?? "");
    setBaseSalary("");
    setAllowances("0");
    setDeductions("0");
    setHireDate(new Date().toISOString().slice(0, 10));
    setCostCenterId("");
  }, [currencies]);

  const loadData = useCallback(async () => {
    if (!aeId || !isOnline || !canRead) return;
    setLoading(true);
    setError(null);
    try {
      const list = await apiClient.listEmployees(aeId, includeInactive);
      if (!list.ok) {
        setError("HTTP " + list.status + (list.conflictReason ? " (" + list.conflictReason + ")" : "") + ": " + (list.errorMessage ?? list.errorCode ?? dict.m37EmployeesLoadFailed));
        return;
      }
      setEmployees(list.data?.items ?? []);
      if (hasPerm("account.read")) {
        const centers = await apiClient.listCostCenters(aeId, false);
        if (centers.ok && centers.data) setCostCenters(centers.data.items);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "EMPLOYEES_LOAD_FAILED");
    } finally {
      setLoading(false);
    }
  }, [aeId, isOnline, canRead, includeInactive, apiClient, hasPerm]);

  useEffect(() => { void loadData(); }, [loadData]);
  useEffect(() => { resetForm(); }, [resetForm]);

  const visibleEmployees = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    if (!q) return employees;
    return employees.filter((item) =>
      [item.employee_code, item.full_name, item.job_title ?? "", item.department ?? ""]
        .some((value) => value.toLocaleLowerCase().includes(q))
    );
  }, [employees, query]);

  const beginEdit = (item: EmployeeItem) => {
    setEditingId(item.id);
    setEmployeeCode(item.employee_code);
    setFullName(item.full_name);
    setJobTitle(item.job_title ?? "");
    setDepartment(item.department ?? "");
    setCurrencyCode(item.currency_code);
    setBaseSalary(item.base_salary_minor ?? "");
    setAllowances(item.allowances_minor ?? "");
    setDeductions(item.deductions_minor ?? "");
    setHireDate(item.hire_date);
    setCostCenterId(item.cost_center_id ?? "");
    setError(null);
    setNotice(null);
  };

  const submitEmployee = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!aeId || !isOnline || !canManage || !fullName.trim() || !currencyCode || !hireDate) return;
    if (!editingId && (!employeeCode.trim() || !/^\d+$/.test(baseSalary.trim()))) {
      setError(dict.m37BaseSalaryRequired);
      return;
    }
    if (canReadCompensation && (!/^\d+$/.test(baseSalary.trim()) || !/^\d+$/.test(allowances.trim()) || !/^\d+$/.test(deductions.trim()))) {
      setError(dict.m37CompensationInvalid);
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      if (editingId) {
        const payload: UpdateEmployeePayload = {
          full_name: fullName.trim(),
          job_title: jobTitle.trim() || null,
          department: department.trim() || null,
          cost_center_id: costCenterId || null,
          ...(canReadCompensation ? {
            currency_code: currencyCode,
            base_salary_minor: baseSalary.trim(),
            allowances_minor: allowances.trim(),
            deductions_minor: deductions.trim(),
          } : {}),
          hire_date: hireDate,
        };
        const result = await apiClient.updateEmployee(aeId, editingId, payload);
        if (!result.ok) {
          setError("HTTP " + result.status + (result.conflictReason ? " (" + result.conflictReason + ")" : "") + ": " + (result.errorMessage ?? result.errorCode ?? dict.m37EmployeeUpdateFailed));
          return;
        }
      } else {
        if (!canReadCompensation) {
          setError(dict.m37CompensationPermission);
          return;
        }
        const payload: CreateEmployeePayload = {
          employee_code: employeeCode.trim().toUpperCase(),
          full_name: fullName.trim(),
          job_title: jobTitle.trim() || null,
          department: department.trim() || null,
          cost_center_id: costCenterId || null,
          currency_code: currencyCode,
          base_salary_minor: baseSalary.trim(),
          allowances_minor: allowances.trim(),
          deductions_minor: deductions.trim(),
          hire_date: hireDate,
          status: "active",
        };
        const result = await apiClient.createEmployee(aeId, payload);
        if (!result.ok) {
          setError("HTTP " + result.status + (result.conflictReason ? " (" + result.conflictReason + ")" : "") + ": " + (result.errorMessage ?? result.errorCode ?? dict.m37EmployeeCreateFailed));
          return;
        }
      }
      resetForm();
      setNotice(dict.m37Saved);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "EMPLOYEE_SAVE_FAILED");
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (item: EmployeeItem, nextStatus: EmployeeStatus) => {
    if (!aeId || !isOnline || !canManage || item.status === nextStatus) return;
    setError(null);
    setNotice(null);
    try {
      const payload: ChangeEmployeeStatusPayload = { status: nextStatus };
      const result = await apiClient.changeEmployeeStatus(aeId, item.id, payload);
      if (!result.ok) {
        setError("HTTP " + result.status + (result.conflictReason ? " (" + result.conflictReason + ")" : "") + ": " + (result.errorMessage ?? result.errorCode ?? dict.m37StatusChangeFailed));
        return;
      }
      setNotice(dict.m37StatusUpdated);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "EMPLOYEE_STATUS_FAILED");
    }
  };

  if (!aeId) return <EmptyOrErrorState state="no_context" locale={locale} title={dict.stateNoContextTitle} description={dict.stateNoContextBody} />;
  if (!canRead) return <EmptyOrErrorState state="error" locale={locale} title={dict.stateErrorTitle} description="entity.members.read" />;

  return (
    <div data-testid="employees-view" className="space-y-5">
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2"><UserRound className="h-5 w-5 text-[#881C2D]" />{dict.m37Title}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">{dict.m37Subtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input data-testid="employee-search-input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={dict.m37Search} className="rounded-md border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-sm" />
            <label className="inline-flex items-center gap-2 text-xs"><input type="checkbox" checked={includeInactive} onChange={(e) => setIncludeInactive(e.target.checked)} />{dict.m37IncludeInactive}</label>
            <button type="button" data-testid="employee-refresh" onClick={() => void loadData()} disabled={!isOnline || loading} className="min-h-[38px] rounded-md border px-3 text-xs inline-flex items-center gap-2"><RefreshCw className="h-4 w-4" />{dict.actionRefresh}</button>
          </div>
        </div>
        {error && <div role="alert" data-testid="employee-error" className="rounded-md border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950/30 dark:text-rose-200"><XCircle className="inline h-4 w-4 mr-2" />{error}</div>}
        {notice && <div role="status" className="rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200"><CheckCircle2 className="inline h-4 w-4 mr-2" />{notice}</div>}
      </section>

      {canManage && canReadCompensation && (
        <form data-testid="employee-form" onSubmit={(e) => void submitEmployee(e)} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <h3 className="font-bold text-sm">{editingId ? dict.m37Edit : dict.m37Create}</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="space-y-1 text-xs">{dict.m37Code}<input data-testid="employee-code-input" value={employeeCode} disabled={Boolean(editingId)} onChange={(e) => setEmployeeCode(e.target.value)} required={!editingId} className="w-full rounded-md border p-2 bg-transparent" /></label>
            <label className="space-y-1 text-xs">{dict.m37Name}<input data-testid="employee-name-input" value={fullName} onChange={(e) => setFullName(e.target.value)} required className="w-full rounded-md border p-2 bg-transparent" /></label>
            <label className="space-y-1 text-xs">{dict.m37JobTitle}<input data-testid="employee-job-title-input" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} className="w-full rounded-md border p-2 bg-transparent" /></label>
            <label className="space-y-1 text-xs">{dict.m37Department}<input data-testid="employee-department-input" value={department} onChange={(e) => setDepartment(e.target.value)} className="w-full rounded-md border p-2 bg-transparent" /></label>
            <label className="space-y-1 text-xs">{dict.colCurrency}<select data-testid="employee-currency-select" value={currencyCode} onChange={(e) => setCurrencyCode(e.target.value)} required className="w-full rounded-md border p-2 bg-transparent">{currencies.map((currency) => <option key={currency.code} value={currency.code}>{currency.code} — {currency.name}</option>)}</select></label>
            <label className="space-y-1 text-xs">{dict.m37CostCenter}<select data-testid="employee-cost-center-select" value={costCenterId} onChange={(e) => setCostCenterId(e.target.value)} className="w-full rounded-md border p-2 bg-transparent"><option value="">{dict.m37NoCostCenter}</option>{costCenters.map((center) => <option key={center.id} value={center.id}>{center.code} — {center.name}</option>)}</select></label>
            <label className="space-y-1 text-xs">{dict.m37BaseSalary}<input data-testid="employee-base-salary-input" inputMode="numeric" pattern="[0-9]+" value={baseSalary} onChange={(e) => setBaseSalary(e.target.value)} required className="w-full rounded-md border p-2 bg-transparent" /></label>
            <label className="space-y-1 text-xs">{dict.m37Allowances}<input data-testid="employee-allowances-input" inputMode="numeric" pattern="[0-9]+" value={allowances} onChange={(e) => setAllowances(e.target.value)} required className="w-full rounded-md border p-2 bg-transparent" /></label>
            <label className="space-y-1 text-xs">{dict.m37Deductions}<input data-testid="employee-deductions-input" inputMode="numeric" pattern="[0-9]+" value={deductions} onChange={(e) => setDeductions(e.target.value)} required className="w-full rounded-md border p-2 bg-transparent" /></label>
            <label className="space-y-1 text-xs">{dict.m37HireDate}<input data-testid="employee-hire-date-input" type="date" value={hireDate} onChange={(e) => setHireDate(e.target.value)} required className="w-full rounded-md border p-2 bg-transparent" /></label>
          </div>
          <div className="flex flex-wrap gap-2">
            <button data-testid="employee-create-submit" type="submit" disabled={!isOnline || saving || !currencies.length || !baseSalary.trim()} className="min-h-[40px] rounded-md bg-[#881C2D] px-4 text-sm font-semibold text-white inline-flex items-center gap-2"><Save className="h-4 w-4" />{editingId ? dict.actionSave : dict.m37Create}</button>
            {editingId && <button type="button" onClick={resetForm} className="min-h-[40px] rounded-md border px-4 text-sm">{dict.actionCancel}</button>}
          </div>
        </form>
      )}

      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        {loading ? <p className="text-sm text-slate-500">{dict.stateLoadingTitle}</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b text-left text-xs text-slate-500"><th className="p-2">{dict.m37Code}</th><th className="p-2">{dict.m37Name}</th><th className="p-2">{dict.m37Department}</th><th className="p-2">{dict.colCurrency}</th>{canReadCompensation && <th className="p-2">{dict.m37BaseSalary}</th>}<th className="p-2">{dict.colStatus}</th><th className="p-2">{dict.colActions}</th></tr></thead>
              <tbody>
                {visibleEmployees.map((item) => (
                  <tr key={item.id} data-testid={"employee-row-" + item.employee_code} className="border-b border-slate-100 dark:border-slate-800">
                    <td className="p-2 font-mono">{item.employee_code}</td><td className="p-2">{item.full_name}</td><td className="p-2">{item.department ?? "—"}</td><td className="p-2">{item.currency_code}</td>
                    {canReadCompensation && <td className="p-2 tabular-nums">{moneyLabel(item.base_salary_minor, entityContext?.currencies.find((c) => c.code === item.currency_code)?.minor_unit_scale ?? null, item.currency_code)}</td>}
                    <td className="p-2">{formatDomainCodeLabel(item.status, locale)}</td>
                    <td className="p-2"><div className="flex flex-wrap gap-2">{canManage && <button type="button" data-testid={"employee-edit-" + item.id} onClick={() => beginEdit(item)} className="rounded border px-2 py-1 text-xs"><Pencil className="inline h-3 w-3 mr-1" />{dict.actionEdit}</button>}{canManage && <select aria-label={dict.m37Status} data-testid={"employee-status-" + item.id} value={item.status} onChange={(e) => void changeStatus(item, e.target.value as EmployeeStatus)} className="rounded border bg-transparent p-1 text-xs">{EMPLOYEE_STATUSES.map((value) => <option key={value} value={value}>{formatDomainCodeLabel(value, locale)}</option>)}</select>}</div></td>
                  </tr>
                ))}
                {!visibleEmployees.length && <tr><td colSpan={canReadCompensation ? 7 : 6} className="p-5 text-center text-slate-500">{dict.noDataEmptyTitle}</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
