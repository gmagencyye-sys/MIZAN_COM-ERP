import React, { useCallback, useEffect, useMemo, useState } from "react";
import { BadgeCheck, Banknote, RefreshCw, XCircle, CheckCircle2, FilePlus2, Pencil } from "lucide-react";
import type { Dictionary, LocaleCode } from "../../domain/i18n";
import { formatDomainCodeLabel } from "../../domain/i18n";
import { formatMinorBigInt } from "../../domain/monetary";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import type {
  CreatePayrollRunPayload,
  DisbursePayrollPayload,
  EmployeeItem,
  EntityContextData,
  MizanWebApiClient,
  PayrollLineItem,
  PayrollRunDetail,
  PayrollRunItem,
  UpdateDraftPayrollRunPayload,
} from "../../api/mizanApiClient";
import { EmptyOrErrorState } from "../ui/EmptyOrErrorState";

interface PayrollRunsViewProps {
  readonly locale: LocaleCode;
  readonly dict: Dictionary;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly entityContext?: EntityContextData | null;
  readonly apiClient: MizanWebApiClient;
}

function remainingMinor(line: PayrollLineItem): bigint {
  const remaining = BigInt(line.net_minor) - BigInt(line.paid_minor);
  return remaining > 0n ? remaining : 0n;
}

function formatMoney(value: string | bigint, scale: number | null, currency: string | null): string {
  try {
    const amount = typeof value === "bigint" ? value : BigInt(value);
    return currency && scale !== null ? formatMinorBigInt(amount, scale, currency) : amount.toString();
  } catch {
    return "—";
  }
}

const PAYMENT_METHODS = ["cash", "bank_transfer", "cheque", "card", "other"] as const;

function isPositiveRate(value: string): boolean {
  const clean = value.trim();
  if (!/^\d+(?:\.\d+)?$/.test(clean)) return false;
  return BigInt(clean.replace(".", "")) > 0n;
}

export const PayrollRunsView: React.FC<PayrollRunsViewProps> = ({
  locale, dict, isOnline, tenantContext, entityContext, apiClient,
}) => {
  const aeId = tenantContext.accountingEntityId.trim();
  const permissions = useMemo(() => new Set(entityContext?.actor.permissions ?? []), [entityContext?.actor.permissions]);
  const hasPerm = useCallback((key: string) => (entityContext ? permissions.has(key) : false), [entityContext, permissions]);
  const canRead = hasPerm("journal_entry.read") && hasPerm("report.cost_margin.read");
  const canReadCompensation =
    hasPerm("sales_invoice.margin.read") && hasPerm("item.cost.read") && hasPerm("report.cost_margin.read");
  const canCreate = hasPerm("journal_draft.create");
  const canUpdate = hasPerm("journal_draft.update");
  const canApprove = hasPerm("approval.approve");
  const canCancelDraft = hasPerm("journal_draft.delete");
  const canRejectApproved = hasPerm("approval.reject");
  const canPost = hasPerm("journal_entry.post");
  const canDisburse = hasPerm("payment.post");
  const currencies = entityContext?.currencies ?? [];
  const periods = (entityContext?.fiscal_periods ?? []).filter((p) => p.status === "open");
  const accounts = (entityContext?.ledger_accounts ?? []).filter((a) => a.is_postable);

  const [runs, setRuns] = useState<readonly PayrollRunItem[]>([]);
  const [employees, setEmployees] = useState<readonly EmployeeItem[]>([]);
  const [selectedRunId, setSelectedRunId] = useState("");
  const [selectedRun, setSelectedRun] = useState<PayrollRunDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [transitioning, setTransitioning] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [runCode, setRunCode] = useState("");
  const [periodId, setPeriodId] = useState(tenantContext.fiscalPeriodId || periods[0]?.id || "");
  const [currencyCode, setCurrencyCode] = useState(currencies.find((c) => c.is_base)?.code ?? currencies[0]?.code ?? "");
  useEffect(() => {
    const initialCurrency = currencies.find((currency) => currency.is_base) ?? currencies[0];
    if (!currencyCode && initialCurrency) setCurrencyCode(initialCurrency.code);
  }, [currencyCode, currencies]);
  useEffect(() => {
    const initialPeriod = periods.find((period) => period.status === "open") ?? periods[0];
    if (!periodId && initialPeriod) setPeriodId(initialPeriod.id);
  }, [periodId, periods]);
  const [exchangeRate, setExchangeRate] = useState("1.000000");
  const [salaryAccountId, setSalaryAccountId] = useState("");
  const [payableAccountId, setPayableAccountId] = useState("");
  const [deductionsAccountId, setDeductionsAccountId] = useState("");
  const [employeeIds, setEmployeeIds] = useState<readonly string[]>([]);
  const [editingDraft, setEditingDraft] = useState(false);
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [paymentRate, setPaymentRate] = useState("1.000000");
  const [paymentSource, setPaymentSource] = useState<"cash" | "bank">("cash");
  const [cashAccountId, setCashAccountId] = useState("");
  const [bankAccountId, setBankAccountId] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<DisbursePayrollPayload["payment_method"]>("cash");
  const [externalReference, setExternalReference] = useState("");
  const [allocations, setAllocations] = useState<Record<string, string>>({});

  const matchingCash = (entityContext?.cash_accounts ?? []).filter((a) => a.is_active && a.currency_code === selectedRun?.currency_code);
  const matchingBanks = (entityContext?.bank_accounts ?? []).filter((a) => a.is_active && a.currency_code === selectedRun?.currency_code);
  const scaleFor = (code: string) => currencies.find((c) => c.code === code)?.minor_unit_scale ?? null;
  const showMoney = (value: string | bigint, code: string) => formatMoney(value, scaleFor(code), code);

  const loadData = useCallback(async (preferredId?: string) => {
    if (!aeId || !isOnline || !canRead) return;
    setLoading(true);
    setError(null);
    try {
      const [runResult, employeeResult] = await Promise.all([
        apiClient.listPayrollRuns(aeId),
        apiClient.listEmployees(aeId, false),
      ]);
      if (!runResult.ok) {
        setError("HTTP " + runResult.status + ": " + (runResult.errorMessage ?? runResult.errorCode ?? dict.m38RunListLoadFailed));
        return;
      }
      if (!employeeResult.ok) {
        setError("HTTP " + employeeResult.status + ": " + (employeeResult.errorMessage ?? employeeResult.errorCode ?? dict.m38EmployeeListLoadFailed));
        return;
      }
      const list = runResult.data?.items ?? [];
      setRuns(list);
      setEmployees((employeeResult.data?.items ?? []).filter((employee) => employee.status === "active"));
      const target = preferredId ?? (selectedRunId && list.some((x) => x.id === selectedRunId) ? selectedRunId : list[0]?.id ?? "");
      if (target) {
        const detail = await apiClient.getPayrollRun(aeId, target);
        if (detail.ok && detail.data) {
          setSelectedRun(detail.data);
          setSelectedRunId(target);
        } else {
          setSelectedRun(null);
          setError("HTTP " + detail.status + ": " + (detail.errorMessage ?? detail.errorCode ?? dict.m38RunDetailLoadFailed));
        }
      } else {
        setSelectedRun(null);
        setSelectedRunId("");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "PAYROLL_LOAD_FAILED");
    } finally {
      setLoading(false);
    }
  }, [aeId, isOnline, canRead, apiClient, selectedRunId]);

  useEffect(() => { void loadData(); }, [loadData]);

  const refreshAfterMutation = async (runId?: string) => {
    await loadData(runId);
  };

  const selectRun = async (runId: string) => {
    setSelectedRunId(runId);
    setError(null);
    try {
      const result = await apiClient.getPayrollRun(aeId, runId);
      if (!result.ok || !result.data) {
        setError("HTTP " + result.status + ": " + (result.errorMessage ?? result.errorCode ?? dict.m38RunDetailLoadFailed));
        return;
      }
      setSelectedRun(result.data);
      setEmployeeIds(result.data.lines.filter((line) => line.is_active).map((line) => line.employee_id));
      setPeriodId(result.data.fiscal_period_id);
      setCurrencyCode(result.data.currency_code);
      setExchangeRate(result.data.exchange_rate);
    } catch (err) {
      setError(err instanceof Error ? err.message : "PAYROLL_DETAIL_FAILED");
    }
  };

  const toggleEmployee = (id: string, checked: boolean) => {
    setEmployeeIds((prev) => checked ? [...prev, id] : prev.filter((value) => value !== id));
  };

  const createOrUpdateDraft = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!aeId || !isOnline || !currencyCode || !periodId || !isPositiveRate(exchangeRate)) return;
    if (!salaryAccountId || !payableAccountId || !deductionsAccountId || !employeeIds.length) {
      setError(dict.reasonMissingSelection);
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      if (editingDraft && selectedRun) {
        const payload: UpdateDraftPayrollRunPayload = {
          currency_code: currencyCode,
          exchange_rate: exchangeRate.trim(),
          salary_expense_account_id: salaryAccountId,
          payroll_payable_account_id: payableAccountId,
          deductions_payable_account_id: deductionsAccountId,
          employee_ids: employeeIds,
        };
        const result = await apiClient.updateDraftPayrollRun(aeId, selectedRun.id, payload);
        if (!result.ok) {
          setError("HTTP " + result.status + (result.conflictReason ? " (" + result.conflictReason + ")" : "") + ": " + (result.errorMessage ?? result.errorCode ?? dict.m38DraftUpdateFailed));
          return;
        }
        setNotice(dict.m38Saved);
        setEditingDraft(false);
        await refreshAfterMutation(selectedRun.id);
      } else {
        const payload: CreatePayrollRunPayload = {
          run_code: runCode.trim().toUpperCase(),
          fiscal_period_id: periodId,
          currency_code: currencyCode,
          exchange_rate: exchangeRate.trim(),
          salary_expense_account_id: salaryAccountId,
          payroll_payable_account_id: payableAccountId,
          deductions_payable_account_id: deductionsAccountId,
          employee_ids: employeeIds,
        };
        const result = await apiClient.createPayrollRun(aeId, payload);
        if (!result.ok || !result.data) {
          setError("HTTP " + result.status + (result.conflictReason ? " (" + result.conflictReason + ")" : "") + ": " + (result.errorMessage ?? result.errorCode ?? dict.m38RunCreateFailed));
          return;
        }
        setRunCode("");
        setNotice(dict.m38Created);
        await refreshAfterMutation(result.data.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "PAYROLL_SAVE_FAILED");
    } finally {
      setSaving(false);
    }
  };

  const transition = async (run: PayrollRunItem, action: "approve" | "cancel" | "post") => {
    if (!aeId || !isOnline) return;
    setTransitioning(run.id);
    setError(null);
    setNotice(null);
    try {
      const result = action === "approve"
        ? await apiClient.approvePayrollRun(aeId, run.id)
        : action === "cancel"
          ? await apiClient.cancelPayrollRun(aeId, run.id)
          : await apiClient.postPayrollRun(aeId, run.id);
      if (!result.ok) {
        setError("HTTP " + result.status + (result.conflictReason ? " (" + result.conflictReason + ")" : "") + ": " + (result.errorMessage ?? result.errorCode ?? dict.m38TransitionFailed));
        return;
      }
      setNotice(dict.m38ActionSuccess);
      await refreshAfterMutation(run.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "PAYROLL_TRANSITION_FAILED");
    } finally {
      setTransitioning("");
    }
  };

  const submitDisbursement = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedRun || !aeId || !isOnline || !paymentDate || !isPositiveRate(paymentRate)) return;
    const lineAllocations = selectedRun.lines.map((line) => ({
      payroll_line_id: line.id,
      amount_minor: (allocations[line.id] ?? "").trim(),
    })).filter((line) => /^\d+$/.test(line.amount_minor) && BigInt(line.amount_minor) > 0n);
    if (!lineAllocations.length) {
      setError(dict.m38AllocationRequired);
      return;
    }
    const payload: DisbursePayrollPayload = {
      payment_date: paymentDate,
      exchange_rate: paymentRate.trim(),
      payment_source_type: paymentSource,
      ...(paymentSource === "cash" ? { cash_account_id: cashAccountId } : { bank_account_id: bankAccountId }),
      payment_method: paymentMethod,
      ...(externalReference.trim() ? { external_reference: externalReference.trim() } : {}),
      allocations: lineAllocations,
    };
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const result = await apiClient.disbursePayrollRun(aeId, selectedRun.id, payload);
      if (!result.ok) {
        setError("HTTP " + result.status + (result.conflictReason ? " (" + result.conflictReason + ")" : "") + ": " + (result.errorMessage ?? result.errorCode ?? dict.m38DisburseFailed));
        return;
      }
      setNotice(dict.m38Disbursed);
      setAllocations({});
      await refreshAfterMutation(selectedRun.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "PAYROLL_DISBURSE_FAILED");
    } finally {
      setSaving(false);
    }
  };

  if (!aeId) return <EmptyOrErrorState state="no_context" locale={locale} title={dict.stateNoContextTitle} description={dict.stateNoContextBody} />;
  if (!canRead) return <EmptyOrErrorState state="error" locale={locale} title={dict.stateErrorTitle} description={dict.m38ReadPermissionRequired} />;

  return (
    <div data-testid="payroll-runs-view" className="space-y-5">
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="text-lg font-bold flex items-center gap-2"><Banknote className="h-5 w-5 text-[#881C2D]" />{dict.m38Title}</h2><p className="text-xs text-slate-500">{dict.m38Subtitle}</p></div>
          <button type="button" data-testid="payroll-refresh" onClick={() => void loadData(selectedRunId)} disabled={!isOnline || loading} className="min-h-[38px] rounded-md border px-3 text-xs inline-flex items-center gap-2"><RefreshCw className="h-4 w-4" />{dict.actionRefresh}</button>
        </div>
        {error && <div role="alert" data-testid="payroll-error" className="rounded-md border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950/30 dark:text-rose-200"><XCircle className="inline h-4 w-4 mr-2" />{error}</div>}
        {notice && <div role="status" className="rounded-md border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200"><CheckCircle2 className="inline h-4 w-4 mr-2" />{notice}</div>}
      </section>

      {(canCreate || (canUpdate && selectedRun?.status === "draft" && editingDraft)) && (
        <form data-testid="payroll-create-form" onSubmit={(e) => void createOrUpdateDraft(e)} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <h3 className="font-bold text-sm">{editingDraft ? dict.m38Edit : dict.m38Create}</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {!editingDraft && <label className="space-y-1 text-xs">{dict.m38RunCode}<input data-testid="payroll-run-code-input" value={runCode} onChange={(e) => setRunCode(e.target.value)} required className="w-full rounded-md border p-2 bg-transparent" /></label>}
            <label className="space-y-1 text-xs">{dict.m38Period}<select data-testid="payroll-period-select" value={periodId} onChange={(e) => setPeriodId(e.target.value)} disabled={editingDraft} required className="w-full rounded-md border p-2 bg-transparent"><option value="">{dict.m38ChoosePeriod}</option>{periods.map((p) => <option key={p.id} value={p.id}>{p.period_code}</option>)}</select></label>
            <label className="space-y-1 text-xs">{dict.colCurrency}<select data-testid="payroll-currency-select" value={currencyCode} onChange={(e) => setCurrencyCode(e.target.value)} required className="w-full rounded-md border p-2 bg-transparent"><option value="">{dict.m38ChooseCurrency}</option>{currencies.map((c) => <option key={c.code} value={c.code}>{c.code} — {c.name}</option>)}</select></label>
            <label className="space-y-1 text-xs">{dict.colRate}<input data-testid="payroll-exchange-rate-input" value={exchangeRate} onChange={(e) => setExchangeRate(e.target.value)} inputMode="decimal" pattern="[0-9]+(\.[0-9]+)?" required className="w-full rounded-md border p-2 bg-transparent" /></label>
            <label className="space-y-1 text-xs">{dict.m38SalaryAccount}<select data-testid="payroll-salary-account-select" value={salaryAccountId} onChange={(e) => setSalaryAccountId(e.target.value)} required className="w-full rounded-md border p-2 bg-transparent"><option value="">{dict.m38ChooseAccount}</option>{accounts.filter((a) => a.account_class === "expense" && a.currency_code === entityContext?.base_currency?.code).map((a) => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}</select></label>
            <label className="space-y-1 text-xs">{dict.m38PayableAccount}<select data-testid="payroll-payable-account-select" value={payableAccountId} onChange={(e) => setPayableAccountId(e.target.value)} required className="w-full rounded-md border p-2 bg-transparent"><option value="">{dict.m38ChooseAccount}</option>{accounts.filter((a) => a.account_class === "liability" && a.currency_code === entityContext?.base_currency?.code).map((a) => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}</select></label>
            <label className="space-y-1 text-xs">{dict.m38DeductionsAccount}<select data-testid="payroll-deductions-account-select" value={deductionsAccountId} onChange={(e) => setDeductionsAccountId(e.target.value)} required className="w-full rounded-md border p-2 bg-transparent"><option value="">{dict.m38ChooseAccount}</option>{accounts.filter((a) => a.account_class === "liability" && a.currency_code === entityContext?.base_currency?.code).map((a) => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}</select></label>
          </div>
          <div className="rounded-md border p-3 space-y-2"><p className="text-xs font-semibold">{dict.m38Employees}</p>{employees.filter((e) => e.currency_code === currencyCode).map((employee) => <label key={employee.id} className="flex items-center gap-2 text-sm"><input type="checkbox" data-testid={"payroll-employee-" + employee.id} checked={employeeIds.includes(employee.id)} onChange={(e) => toggleEmployee(employee.id, e.target.checked)} />{employee.employee_code} — {employee.full_name}</label>)}{!employees.some((e) => e.currency_code === currencyCode) && <p className="text-xs text-slate-500">{dict.m38NoEmployees}</p>}</div>
          <div className="flex flex-wrap gap-2"><button data-testid="payroll-create-submit" type="submit" disabled={!isOnline || saving || !periodId || !currencyCode || !isPositiveRate(exchangeRate) || !employeeIds.length || !salaryAccountId || !payableAccountId || !deductionsAccountId} className="min-h-[40px] rounded-md bg-[#881C2D] px-4 text-sm font-semibold text-white inline-flex items-center gap-2"><FilePlus2 className="h-4 w-4" />{editingDraft ? dict.actionSave : dict.m38Create}</button><button type="button" onClick={() => setEditingDraft(false)} className="min-h-[40px] rounded-md border px-4 text-sm">{dict.actionCancel}</button></div>
        </form>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(260px,0.8fr)_minmax(0,1.8fr)] gap-5">
        <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
          <h3 className="font-bold text-sm">{dict.m38Runs}</h3>
          {loading ? <p className="text-xs text-slate-500">{dict.stateLoadingTitle}</p> : runs.map((run) => <button type="button" key={run.id} data-testid={"payroll-run-" + run.id} onClick={() => void selectRun(run.id)} className={"w-full rounded-md border p-3 text-left text-sm " + (selectedRunId === run.id ? "border-[#881C2D] bg-rose-50/50 dark:bg-rose-950/20" : "border-slate-200 dark:border-slate-800")}><div className="flex justify-between gap-2"><span className="font-semibold">{run.run_code}</span><span className="text-xs">{formatDomainCodeLabel(run.status, locale)}</span></div><p className="text-xs text-slate-500 mt-1">{(canReadCompensation ? showMoney(run.net_total_minor, run.currency_code) : "—")} · {formatDomainCodeLabel(run.disbursement_status, locale)}</p></button>)}
          {!runs.length && !loading && <p className="text-xs text-slate-500">{dict.noDataEmptyTitle}</p>}
        </section>

        <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          {!selectedRun ? <p className="text-sm text-slate-500">{dict.m38SelectRun}</p> : <>
            <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-bold">{selectedRun.run_code}</h3><p className="text-xs text-slate-500" data-testid="payroll-disbursement-status" data-run-status={selectedRun.status} data-status={selectedRun.disbursement_status}>{formatDomainCodeLabel(selectedRun.status, locale)} · {formatDomainCodeLabel(selectedRun.disbursement_status, locale)}</p></div><div className="flex flex-wrap gap-2">{selectedRun.status === "draft" && canUpdate && <button data-testid={"payroll-edit-" + selectedRun.id} type="button" onClick={() => { setEmployeeIds(selectedRun.lines.filter((l) => l.is_active).map((l) => l.employee_id)); setEditingDraft(true); setSalaryAccountId(""); setPayableAccountId(""); setDeductionsAccountId(""); }} className="rounded border px-3 py-2 text-xs"><Pencil className="inline h-3 w-3 mr-1" />{dict.actionEdit}</button>}{selectedRun.status === "draft" && canApprove && <button data-testid={"payroll-approve-" + selectedRun.id} type="button" disabled={Boolean(transitioning)} onClick={() => void transition(selectedRun, "approve")} className="rounded border px-3 py-2 text-xs">{dict.actionApprove}</button>}{(selectedRun.status === "draft" && canCancelDraft || selectedRun.status === "approved" && canRejectApproved) && <button data-testid={"payroll-cancel-" + selectedRun.id} type="button" disabled={Boolean(transitioning)} onClick={() => void transition(selectedRun, "cancel")} className="rounded border px-3 py-2 text-xs">{dict.actionCancel}</button>}{selectedRun.status === "approved" && canPost && <button data-testid={"payroll-post-" + selectedRun.id} type="button" disabled={Boolean(transitioning)} onClick={() => void transition(selectedRun, "post")} className="rounded bg-[#881C2D] px-3 py-2 text-xs text-white">{dict.actionPost}</button>}</div></div>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs"><div className="rounded border p-3"><p className="text-slate-500">{dict.m38Gross}</p><p className="font-semibold tabular-nums">{canReadCompensation ? showMoney(selectedRun.gross_total_minor, selectedRun.currency_code) : "—"}</p></div><div className="rounded border p-3"><p className="text-slate-500">{dict.m38Deductions}</p><p className="font-semibold tabular-nums">{canReadCompensation ? showMoney(selectedRun.deductions_total_minor, selectedRun.currency_code) : "—"}</p></div><div className="rounded border p-3"><p className="text-slate-500">{dict.m38Net}</p><p className="font-semibold tabular-nums">{canReadCompensation ? showMoney(selectedRun.net_total_minor, selectedRun.currency_code) : "—"}</p></div><div className="rounded border p-3"><p className="text-slate-500">{dict.m38Paid}</p><p className="font-semibold tabular-nums">{canReadCompensation ? showMoney(selectedRun.paid_total_minor, selectedRun.currency_code) : "—"}</p></div><div className="rounded border p-3"><p className="text-slate-500">{dict.m38Remaining}</p><p className="font-semibold tabular-nums">{canReadCompensation ? showMoney(selectedRun.lines.reduce((sum, line) => sum + remainingMinor(line), 0n), selectedRun.currency_code) : "—"}</p></div></div>
            <div className="overflow-x-auto"><table className="w-full text-xs"><thead><tr className="border-b text-left"><th className="p-2">{dict.m37Code}</th><th className="p-2">{dict.m37Name}</th><th className="p-2">{dict.m38Gross}</th><th className="p-2">{dict.m38Deductions}</th><th className="p-2">{dict.m38Net}</th><th className="p-2">{dict.m38Paid}</th><th className="p-2">{dict.m38Remaining}</th></tr></thead><tbody>{selectedRun.lines.map((line) => <tr key={line.id} data-testid={"payroll-line-" + line.id} data-disbursement-status={line.disbursement_status} className="border-b border-slate-100 dark:border-slate-800"><td className="p-2">{line.employee_code}</td><td className="p-2">{line.employee_name}</td><td className="p-2">{canReadCompensation ? showMoney(line.gross_minor, selectedRun.currency_code) : "—"}</td><td className="p-2">{canReadCompensation ? showMoney(line.deductions_minor, selectedRun.currency_code) : "—"}</td><td className="p-2">{canReadCompensation ? showMoney(line.net_minor, selectedRun.currency_code) : "—"}</td><td className="p-2">{canReadCompensation ? showMoney(line.paid_minor, selectedRun.currency_code) : "—"}</td><td className="p-2">{canReadCompensation ? showMoney(remainingMinor(line), selectedRun.currency_code) : "—"}</td></tr>)}</tbody></table></div>

            {selectedRun.status === "posted" && selectedRun.disbursement_status !== "paid" && canDisburse && (
              <form data-testid="payroll-disburse-form" onSubmit={(e) => void submitDisbursement(e)} className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <h4 className="font-bold text-sm flex items-center gap-2"><BadgeCheck className="h-4 w-4" />{dict.m38Disburse}</h4>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <label className="space-y-1 text-xs">{dict.colDate}<input data-testid="payroll-payment-date" type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} required className="w-full rounded border p-2 bg-transparent" /></label>
                  <label className="space-y-1 text-xs">{dict.colRate}<input data-testid="payroll-payment-rate" value={paymentRate} onChange={(e) => setPaymentRate(e.target.value)} pattern="[0-9]+(\.[0-9]+)?" required className="w-full rounded border p-2 bg-transparent" /></label>
                  <label className="space-y-1 text-xs">{dict.m38Source}<select data-testid="payroll-payment-source-type" value={paymentSource} onChange={(e) => setPaymentSource(e.target.value as "cash" | "bank")} className="w-full rounded border p-2 bg-transparent"><option value="cash">{dict.cash}</option><option value="bank">{dict.bank}</option></select></label>
                  {paymentSource === "cash" ? <label className="space-y-1 text-xs">{dict.m38CashAccount}<select data-testid="payroll-cash-account" value={cashAccountId} onChange={(e) => setCashAccountId(e.target.value)} required className="w-full rounded border p-2 bg-transparent"><option value="">{dict.m38ChooseAccount}</option>{matchingCash.map((a) => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}</select></label> : <label className="space-y-1 text-xs">{dict.m38BankAccount}<select data-testid="payroll-bank-account" value={bankAccountId} onChange={(e) => setBankAccountId(e.target.value)} required className="w-full rounded border p-2 bg-transparent"><option value="">{dict.m38ChooseAccount}</option>{matchingBanks.map((a) => <option key={a.id} value={a.id}>{a.code} — {a.name}</option>)}</select></label>}
                  <label className="space-y-1 text-xs">{dict.m38PaymentMethod}<select data-testid="payroll-payment-method" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as DisbursePayrollPayload["payment_method"])} className="w-full rounded border p-2 bg-transparent">{PAYMENT_METHODS.map((method) => <option key={method} value={method}>{formatDomainCodeLabel(method, locale)}</option>)}</select></label>
                  <label className="space-y-1 text-xs">{dict.m38ExternalReference}<input data-testid="payroll-external-reference" value={externalReference} onChange={(e) => setExternalReference(e.target.value)} className="w-full rounded border p-2 bg-transparent" /></label>
                </div>
                <div className="space-y-2"><p className="text-xs font-semibold">{dict.m38Allocations}</p>{selectedRun.lines.map((line) => <label key={line.id} className="grid grid-cols-1 md:grid-cols-[1fr_180px] items-center gap-2 text-xs"><span>{line.employee_code} — {line.employee_name} · {dict.m38Remaining}: {showMoney(remainingMinor(line), selectedRun.currency_code)}</span><input data-testid={"payroll-allocation-" + line.id} inputMode="numeric" pattern="[0-9]*" value={allocations[line.id] ?? ""} onChange={(e) => setAllocations((prev) => ({ ...prev, [line.id]: e.target.value }))} placeholder="0" className="rounded border p-2 bg-transparent" /></label>)}</div>
                <button data-testid="payroll-disburse-submit" type="submit" disabled={!isOnline || saving || !isPositiveRate(paymentRate) || (paymentSource === "cash" ? !cashAccountId : !bankAccountId)} className="min-h-[40px] rounded bg-[#881C2D] px-4 text-sm font-semibold text-white">{dict.m38Disburse}</button>
              </form>
            )}
          </>}
        </section>
      </div>
    </div>
  );
};
