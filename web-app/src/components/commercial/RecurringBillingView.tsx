import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { E3InstallmentSchedule, E3RecurringTemplate, EntityContextData, MizanWebApiClient } from "../../api/mizanApiClient";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import type { LocaleCode } from "../../domain/i18n";

interface Props {
  readonly locale: LocaleCode;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly entityContext: EntityContextData | null;
  readonly apiClient: MizanWebApiClient;
}

function formatMinor(raw: string, scale: number | null, currency: string): string {
  try {
    const value = BigInt(raw);
    if (scale === null || !Number.isInteger(scale) || scale < 0) return raw + " " + currency + " (minor)";
    const factor = 10n ** BigInt(scale);
    const whole = value / factor;
    const fraction = value % factor;
    return whole.toLocaleString("en-US") + (scale ? "." + fraction.toString().padStart(scale, "0") : "") + " " + currency;
  } catch { return raw + " " + currency; }
}

const today = () => new Date().toISOString().slice(0, 10);

export const RecurringBillingView: React.FC<Props> = ({ locale, isOnline, tenantContext, entityContext, apiClient }) => {
  const ar = locale === "ar";
  const aeId = tenantContext.accountingEntityId.trim();
  const canRead = tenantContext.actorPermissions.includes("sales_invoice.read");
  const canCreate = tenantContext.actorPermissions.includes("sales_invoice.create");
  const baseCurrency = entityContext?.base_currency?.code ?? tenantContext.currencyCode ?? "";
  const currencies = useMemo(() => {
    if (entityContext?.currencies?.length) return entityContext.currencies;
    const scale = entityContext?.base_currency?.minor_unit_scale ?? tenantContext.currencyScale;
    return baseCurrency ? [{ code: baseCurrency, name: baseCurrency, minor_unit_scale: scale }] : [];
  }, [entityContext?.currencies, entityContext?.base_currency?.minor_unit_scale, tenantContext.currencyScale, baseCurrency]);
  const [currency, setCurrency] = useState(baseCurrency);
  const [templates, setTemplates] = useState<readonly E3RecurringTemplate[]>([]);
  const [schedules, setSchedules] = useState<readonly E3InstallmentSchedule[]>([]);
  const [entityForData, setEntityForData] = useState(aeId);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [kind, setKind] = useState<E3RecurringTemplate["document_kind"]>("sales_invoice");
  const [cadence, setCadence] = useState<E3RecurringTemplate["cadence"]>("monthly");
  const [nextRun, setNextRun] = useState(today);
  const [templateAmount, setTemplateAmount] = useState("");
  const [sourceTable, setSourceTable] = useState<E3InstallmentSchedule["source_table"]>("sales_invoices");
  const [sourceId, setSourceId] = useState("");
  const [installmentNo, setInstallmentNo] = useState("1");
  const [dueDate, setDueDate] = useState(today);
  const [installmentAmount, setInstallmentAmount] = useState("");
  const [payments, setPayments] = useState<Record<string, string>>({});
  const generation = useRef(0);
  const activeAe = useRef(aeId);
  activeAe.current = aeId;
  const visibleTemplates = entityForData === aeId ? templates : [];
  const visibleSchedules = entityForData === aeId ? schedules : [];

  useEffect(() => {
    const codes = currencies.map((item) => item.code);
    if (!codes.includes(currency)) setCurrency(codes.includes(baseCurrency) ? baseCurrency : (codes[0] ?? ""));
  }, [currencies, baseCurrency, currency]);

  const refresh = useCallback(async () => {
    const requestedAe = aeId;
    const requestGeneration = ++generation.current;
    const current = () => generation.current === requestGeneration && activeAe.current === requestedAe;
    setTemplates([]); setSchedules([]); setPayments({}); setEntityForData(requestedAe);
    if (!requestedAe || !isOnline || !canRead) {
      setLoading(false);
      setError(!isOnline
        ? (ar ? "يلزم الاتصال بالإنترنت لعرض بيانات M13." : "An online connection is required to view M13.")
        : !canRead ? (ar ? "لا تملك صلاحية قراءة بيانات M13." : "You do not have permission to read M13.") : null);
      return;
    }
    setLoading(true); setError(null);
    try {
      const results = await Promise.all([apiClient.listRecurringTemplates(requestedAe), apiClient.listInstallmentSchedules(requestedAe)]);
      if (!current()) return;
      if (!results[0].ok || !results[0].data) throw new Error(results[0].errorMessage ?? (ar ? "تعذر تحميل القوالب." : "Could not load templates."));
      if (!results[1].ok || !results[1].data) throw new Error(results[1].errorMessage ?? (ar ? "تعذر تحميل الأقساط." : "Could not load installments."));
      setTemplates(Array.isArray(results[0].data.items) ? results[0].data.items : []);
      setSchedules(Array.isArray(results[1].data.items) ? results[1].data.items : []);
      setEntityForData(requestedAe);
    } catch (err) {
      if (current()) setError(err instanceof Error ? err.message : (ar ? "تعذر تحميل بيانات M13." : "Could not load M13 data."));
    } finally { if (current()) setLoading(false); }
  }, [aeId, apiClient, isOnline, canRead, ar]);

  useEffect(() => { void refresh(); return () => { generation.current += 1; }; }, [refresh]);
  useEffect(() => { setCode(""); setSourceId(""); setTemplateAmount(""); setInstallmentAmount(""); setError(null); setNotice(null); }, [aeId]);

  const createTemplate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canCreate || !isOnline || !aeId) return;
    if (!/^[0-9]+$/.test(templateAmount) || BigInt(templateAmount) <= 0n) {
      setError(ar ? "أدخل مبلغاً موجباً بوحدة العملة الصغرى." : "Enter a positive amount in currency minor units."); return;
    }
    setBusy(true); setError(null); setNotice(null);
    try {
      const result = await apiClient.createRecurringTemplate(aeId, {
        template_code: code.trim(), document_kind: kind, cadence, next_run_date: nextRun,
        currency_code: currency, amount_minor: templateAmount,
      });
      if (!result.ok) throw new Error(result.errorMessage ?? (ar ? "تعذر إنشاء القالب." : "Could not create template."));
      setNotice(ar ? "تم إنشاء قالب الفوترة المتكررة." : "Recurring template created.");
      setCode(""); setTemplateAmount(""); await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : (ar ? "تعذر إنشاء القالب." : "Could not create template.")); }
    finally { setBusy(false); }
  };

  const createSchedule = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canCreate || !isOnline || !aeId) return;
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuid.test(sourceId.trim())) { setError(ar ? "أدخل UUID صحيحاً للمستند المصدر." : "Enter a valid source document UUID."); return; }
    if (!/^[0-9]+$/.test(installmentAmount) || BigInt(installmentAmount) <= 0n) { setError(ar ? "أدخل مبلغ قسط موجباً." : "Enter a positive installment amount."); return; }
    const number = Number(installmentNo);
    if (!Number.isInteger(number) || number < 1 || number > 360) { setError(ar ? "رقم القسط يجب أن يكون بين 1 و360." : "Installment number must be between 1 and 360."); return; }
    setBusy(true); setError(null); setNotice(null);
    try {
      const result = await apiClient.createInstallmentSchedule(aeId, {
        source_table: sourceTable, source_id: sourceId.trim(), installment_no: number,
        due_date: dueDate, currency_code: currency, amount_due_minor: installmentAmount,
      });
      if (!result.ok) throw new Error(result.errorMessage ?? (ar ? "تعذر إنشاء القسط." : "Could not create installment."));
      setNotice(ar ? "تم إنشاء جدول القسط." : "Installment schedule created.");
      setSourceId(""); setInstallmentAmount(""); await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : (ar ? "تعذر إنشاء القسط." : "Could not create installment.")); }
    finally { setBusy(false); }
  };

  const pay = async (item: E3InstallmentSchedule) => {
    const amount = payments[item.id] ?? "";
    if (!/^[0-9]+$/.test(amount) || BigInt(amount) <= 0n) { setError(ar ? "أدخل مبلغ سداد موجباً." : "Enter a positive payment amount."); return; }
    setBusy(true); setError(null); setNotice(null);
    try {
      const result = await apiClient.recordInstallmentPayment(aeId, item.id, { amount_paid_minor: amount });
      if (!result.ok) throw new Error(result.errorMessage ?? (ar ? "تعذر تسجيل السداد." : "Could not record payment."));
      setNotice(ar ? "تم تسجيل السداد وتحديث حالة القسط." : "Payment recorded and installment status updated.");
      setPayments((prev) => ({ ...prev, [item.id]: "" })); await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : (ar ? "تعذر تسجيل السداد." : "Could not record payment.")); }
    finally { setBusy(false); }
  };

  const input = "w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm";
  const button = "min-h-[44px] rounded-lg bg-[#881C2D] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
  const label = "mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300";
  const amount = (value: string, codeValue: string) => {
    const currencyScale = currencies.find((item) => item.code === codeValue)?.minor_unit_scale ??
      (codeValue === baseCurrency ? entityContext?.base_currency?.minor_unit_scale ?? tenantContext.currencyScale : null);
    return formatMinor(value, currencyScale ?? null, codeValue);
  };

  return <section className="space-y-5" data-testid="m13-recurring-workspace">
    <header className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-[#881C2D]">M13 · RECURRING BILLING &amp; INSTALLMENTS</p>
      <h2 className="mt-1 text-xl font-bold text-slate-900 dark:text-white">{ar ? "الفوترة المتكررة والأقساط" : "Recurring Billing & Installments"}</h2>
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{ar ? "إدارة قوالب الفوترة وجداول الاستحقاق وتسجيل مبالغ السداد عبر واجهات REST الحالية." : "Manage recurring templates, installment schedules and recorded payment amounts through the current REST API."}</p>
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{ar ? "حدود الوظائف الحالية: إنشاء القوالب لا يشغّل إصدار الفواتير دورياً تلقائياً، وتسجيل مبلغ القسط يحدّث سجل القسط والتدقيق فقط ولا ينشئ سند قبض أو قيداً محاسبياً." : "Current API boundary: creating a template does not automatically issue recurring invoices; recording an installment payment updates the schedule and audit trail only, and does not create a cash receipt or journal entry."}</p>
    </header>
    {error && <div role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950/30 dark:text-rose-200">{error}</div>}
    {notice && <div role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200">{notice}</div>}
    {!isOnline && <p className="text-sm text-amber-700 dark:text-amber-300">{ar ? "يلزم الاتصال المباشر بالخادم؛ لا توجد طوابير مالية محلية." : "Live server connectivity is required; no local financial queue is used."}</p>}
    {!canCreate && canRead && <p className="text-sm text-slate-500">{ar ? "لديك صلاحية العرض فقط." : "Read-only access: create and payment actions are unavailable."}</p>}

    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
      <form data-testid="m13-template-form" onSubmit={createTemplate} className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
        <h3 className="font-bold">{ar ? "قالب فوترة متكررة جديد" : "New recurring template"}</h3>
        <label className={label}>{ar ? "رمز القالب" : "Template code"}<input className={input} required minLength={2} maxLength={48} value={code} onChange={(e) => setCode(e.target.value)} disabled={!canCreate || busy} data-testid="m13-template-code"/></label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className={label}>{ar ? "نوع المستند" : "Document kind"}<select className={input} value={kind} onChange={(e) => setKind(e.target.value as E3RecurringTemplate["document_kind"])} disabled={!canCreate || busy}><option value="sales_invoice">{ar ? "فاتورة مبيعات" : "Sales invoice"}</option><option value="supplier_invoice">{ar ? "فاتورة مورد" : "Supplier invoice"}</option><option value="journal_entry">{ar ? "قيد يومية" : "Journal entry"}</option></select></label>
          <label className={label}>{ar ? "الدورية" : "Cadence"}<select className={input} value={cadence} onChange={(e) => setCadence(e.target.value as E3RecurringTemplate["cadence"])} disabled={!canCreate || busy}><option value="weekly">{ar ? "أسبوعي" : "Weekly"}</option><option value="monthly">{ar ? "شهري" : "Monthly"}</option><option value="quarterly">{ar ? "ربع سنوي" : "Quarterly"}</option><option value="annual">{ar ? "سنوي" : "Annual"}</option></select></label>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className={label}>{ar ? "تاريخ التشغيل التالي" : "Next run date"}<input className={input} type="date" required value={nextRun} onChange={(e) => setNextRun(e.target.value)} disabled={!canCreate || busy} data-testid="m13-next-run-date"/></label>
          <label className={label}>{ar ? "العملة" : "Currency"}<select className={input} required value={currency} onChange={(e) => setCurrency(e.target.value)} disabled={!canCreate || busy || currencies.length === 0}>{currencies.map((c) => <option key={c.code} value={c.code}>{c.code} — {c.name}</option>)}</select></label>
        </div>
        <label className={label}>{ar ? "المبلغ بوحدة العملة الصغرى (عدد صحيح)" : "Amount in currency minor units (integer)"}<input className={input} inputMode="numeric" pattern="[0-9]+" required value={templateAmount} onChange={(e) => setTemplateAmount(e.target.value)} disabled={!canCreate || busy} data-testid="m13-template-amount"/></label>
        <button data-testid="m13-template-submit" className={button} type="submit" disabled={!canCreate || busy || !isOnline || !aeId || !currency}>{ar ? "إنشاء القالب" : "Create template"}</button>
      </form>

      <form data-testid="m13-installment-form" onSubmit={createSchedule} className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
        <h3 className="font-bold">{ar ? "إضافة قسط إلى مستند" : "Add installment to source document"}</h3>
        <label className={label}>{ar ? "نوع المستند المصدر" : "Source document type"}<select className={input} value={sourceTable} onChange={(e) => setSourceTable(e.target.value as E3InstallmentSchedule["source_table"])} disabled={!canCreate || busy}><option value="sales_invoices">{ar ? "فاتورة مبيعات" : "Sales invoice"}</option><option value="supplier_invoices">{ar ? "فاتورة مورد" : "Supplier invoice"}</option><option value="sales_orders">{ar ? "أمر بيع" : "Sales order"}</option></select></label>
        <label className={label}>{ar ? "معرّف المستند المصدر (UUID)" : "Source document ID (UUID)"}<input className={input} required value={sourceId} onChange={(e) => setSourceId(e.target.value)} disabled={!canCreate || busy} data-testid="m13-source-id"/></label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className={label}>{ar ? "رقم القسط" : "Installment number"}<input className={input} type="number" min={1} max={360} step={1} required value={installmentNo} onChange={(e) => setInstallmentNo(e.target.value)} disabled={!canCreate || busy} data-testid="m13-installment-no"/></label>
          <label className={label}>{ar ? "تاريخ الاستحقاق" : "Due date"}<input className={input} type="date" required value={dueDate} onChange={(e) => setDueDate(e.target.value)} disabled={!canCreate || busy} data-testid="m13-due-date"/></label>
        </div>
        <label className={label}>{ar ? "مبلغ القسط بوحدة العملة الصغرى" : "Installment amount in minor units"}<input className={input} inputMode="numeric" pattern="[0-9]+" required value={installmentAmount} onChange={(e) => setInstallmentAmount(e.target.value)} disabled={!canCreate || busy} data-testid="m13-installment-amount"/></label>
        <button data-testid="m13-installment-submit" className={button} type="submit" disabled={!canCreate || busy || !isOnline || !aeId || !currency}>{ar ? "إنشاء جدول القسط" : "Create installment"}</button>
      </form>
    </div>

    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">{ar ? "قوالب الفوترة المتكررة" : "Recurring templates"}</h3><button type="button" className="min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 px-3 text-sm" onClick={() => void refresh()} disabled={loading || busy || !isOnline}>{ar ? "تحديث" : "Refresh"}</button></div>
      {loading ? <p className="text-sm text-slate-500">{ar ? "جارٍ التحميل..." : "Loading..."}</p> : visibleTemplates.length === 0 ? <p className="rounded-lg bg-slate-50 dark:bg-slate-900 p-4 text-sm text-slate-500">{ar ? "لا توجد قوالب فوترة متكررة." : "No recurring templates found."}</p> :
        <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800"><table className="w-full min-w-[680px] text-sm"><thead className="bg-slate-50 dark:bg-slate-900"><tr><th className="p-3 text-start">{ar ? "الرمز" : "Code"}</th><th className="p-3 text-start">{ar ? "المستند" : "Document"}</th><th className="p-3 text-start">{ar ? "الدورية" : "Cadence"}</th><th className="p-3 text-start">{ar ? "التشغيل التالي" : "Next run"}</th><th className="p-3 text-end">{ar ? "المبلغ" : "Amount"}</th><th className="p-3 text-start">{ar ? "الحالة" : "Status"}</th></tr></thead><tbody>{visibleTemplates.map((item) => <tr key={item.id} data-testid="m13-template-row" className="border-t border-slate-100 dark:border-slate-800"><td className="p-3 font-semibold">{item.template_code}</td><td className="p-3">{item.document_kind}</td><td className="p-3">{item.cadence}</td><td className="p-3">{item.next_run_date}</td><td className="p-3 text-end tabular-nums">{amount(item.amount_minor, item.currency_code)}</td><td className="p-3">{item.is_active ? (ar ? "نشط" : "Active") : (ar ? "متوقف" : "Inactive")}</td></tr>)}</tbody></table></div>}
    </section>

    <section className="space-y-3">
      <h3 className="font-bold">{ar ? "جدول الأقساط والتحصيل" : "Installment schedules & collections"}</h3>
      {loading ? <p className="text-sm text-slate-500">{ar ? "جارٍ التحميل..." : "Loading..."}</p> : visibleSchedules.length === 0 ? <p className="rounded-lg bg-slate-50 dark:bg-slate-900 p-4 text-sm text-slate-500">{ar ? "لا توجد أقساط مسجلة." : "No installment schedules found."}</p> :
        <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800"><table className="w-full min-w-[900px] text-sm"><thead className="bg-slate-50 dark:bg-slate-900"><tr><th className="p-3 text-start">{ar ? "المصدر" : "Source"}</th><th className="p-3 text-start">{ar ? "رقم القسط" : "No."}</th><th className="p-3 text-start">{ar ? "الاستحقاق" : "Due date"}</th><th className="p-3 text-end">{ar ? "المستحق" : "Due"}</th><th className="p-3 text-end">{ar ? "المسدد" : "Paid"}</th><th className="p-3 text-start">{ar ? "الحالة" : "Status"}</th><th className="p-3 text-start">{ar ? "تسجيل سداد (minor)" : "Record payment (minor)"}</th></tr></thead><tbody>{visibleSchedules.map((item) => <tr key={item.id} data-testid="m13-installment-row" data-schedule-id={item.id} data-amount-paid-minor={item.amount_paid_minor} data-status={item.status} className="border-t border-slate-100 dark:border-slate-800"><td className="p-3"><span className="font-semibold">{item.source_table}</span><br/><span className="text-xs text-slate-500">{item.source_id}</span></td><td className="p-3">{item.installment_no}</td><td className="p-3">{item.due_date}</td><td className="p-3 text-end tabular-nums">{amount(item.amount_due_minor, item.currency_code)}</td><td className="p-3 text-end tabular-nums">{amount(item.amount_paid_minor, item.currency_code)}</td><td className="p-3">{item.status === "paid" ? (ar ? "مسدد" : "Paid") : item.status === "partial" ? (ar ? "جزئي" : "Partial") : (ar ? "معلق" : "Pending")}</td><td className="p-3"><div className="flex min-w-[220px] gap-2"><input aria-label={ar ? "مبلغ السداد بوحدة العملة الصغرى" : "Payment amount in minor units"} className="min-h-[44px] w-32 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2" inputMode="numeric" pattern="[0-9]+" value={payments[item.id] ?? ""} data-testid={"m13-payment-input-" + item.id} onChange={(e) => setPayments((prev) => ({ ...prev, [item.id]: e.target.value }))} disabled={!canCreate || busy || !isOnline || item.status === "paid"}/><button type="button" data-testid={"m13-payment-submit-" + item.id} className={button} onClick={() => void pay(item)} disabled={!canCreate || busy || !isOnline || item.status === "paid"}>{ar ? "سداد" : "Pay"}</button></div></td></tr>)}</tbody></table></div>}
    </section>
  </section>;
};
