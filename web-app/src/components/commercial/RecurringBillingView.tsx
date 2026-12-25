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
  const canRead = tenantContext.actorPermissions.includes("sales_invoice.read")
    && tenantContext.actorPermissions.includes("supplier_invoice.read");
  const canCreateSales = tenantContext.actorPermissions.includes("sales_invoice.create");
  const canCreateSupplier = tenantContext.actorPermissions.includes("supplier_invoice.create");
  const canCreate = canCreateSales || canCreateSupplier;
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
  const [documentPayloadJson, setDocumentPayloadJson] = useState("");
  const [runDueBusy, setRunDueBusy] = useState(false);
  const [runDueLimit, setRunDueLimit] = useState("20");
  const [runDueDate, setRunDueDate] = useState(today());
  const [sourceTable, setSourceTable] = useState<E3InstallmentSchedule["source_table"]>("sales_invoices");
  const [settlementAccountType, setSettlementAccountType] = useState<"cash" | "bank">("cash");
  const [settlementAccountType, setSettlementAccountType] = useState<"cash" | "bank">("cash");
  const canCreateTemplate = kind === "supplier_invoice" ? canCreateSupplier : canCreateSales;
  const canCreateSchedule = sourceTable === "supplier_invoices" ? canCreateSupplier : canCreateSales;
  const canCreateCashReceipt = tenantContext.actorPermissions.includes("cash_receipt.create");
  const canCreatePayment = tenantContext.actorPermissions.includes("payment.create");
  const activeCashAccounts = (entityContext?.cash_accounts ?? []).filter((item) => item.is_active);
  const activeBankAccounts = (entityContext?.bank_accounts ?? []).filter((item) => item.is_active);
  const settlementAccounts = settlementAccountType === "cash" ? activeCashAccounts : activeBankAccounts;
  const [sourceId, setSourceId] = useState("");
  const [installmentNo, setInstallmentNo] = useState("1");
  const [dueDate, setDueDate] = useState(today);
  const [installmentAmount, setInstallmentAmount] = useState("");
  const openPeriods = (entityContext?.fiscal_periods ?? []).filter((period) => period.status === "open");
  const [settlementPeriodId, setSettlementPeriodId] = useState(tenantContext.fiscalPeriodId);
  const [settlementDate, setSettlementDate] = useState(today());
  const [settlementAmount, setSettlementAmount] = useState("");
  const [settlementAccountId, setSettlementAccountId] = useState("");
  const [settlementMethod, setSettlementMethod] = useState<"cash" | "bank_transfer" | "cheque" | "card" | "other">("cash");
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
    setTemplates([]); setSchedules([]); setEntityForData(requestedAe);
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
  useEffect(() => {
    setCode(""); setSourceId(""); setTemplateAmount(""); setInstallmentAmount("");
    setDocumentPayloadJson(""); setSettlementAmount(""); setSettlementAccountId("");
    setRunDueDate(today()); setSettlementPeriodId(tenantContext.fiscalPeriodId);
    setError(null); setNotice(null);
  }, [aeId, tenantContext.fiscalPeriodId]);

  const createTemplate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canCreateTemplate || !isOnline || !aeId) return;
    if (!/^[0-9]+$/.test(templateAmount) || BigInt(templateAmount) <= 0n) {
      setError(ar ? "أدخل مبلغاً موجباً بوحدة العملة الصغرى." : "Enter a positive amount in currency minor units."); return;
    }
    let documentPayload: Record<string, unknown>;
    try {
      const parsed = JSON.parse(documentPayloadJson) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("document_payload must be a JSON object.");
      documentPayload = parsed as Record<string, unknown>;
      if (typeof documentPayload.currency_code !== "string" || documentPayload.currency_code !== currency) {
        throw new Error("document_payload.currency_code must match the template currency.");
      }
      if (kind === "sales_invoice" && !("party_id" in documentPayload)) {
        throw new Error("Sales invoice payload must include party_id and canonical sales invoice fields.");
      }
      if (kind === "supplier_invoice" && !("party_link_id" in documentPayload)) {
        throw new Error("Supplier invoice payload must include party_link_id and canonical supplier invoice fields.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : (ar ? "حمولة المستند غير صالحة." : "Invalid document payload."));
      return;
    }
    setBusy(true); setError(null); setNotice(null);
    try {
      const result = await apiClient.createRecurringTemplate(aeId, {
        template_code: code.trim(), document_kind: kind, cadence, next_run_date: nextRun,
        currency_code: currency, amount_minor: templateAmount, document_payload: documentPayload,
      });
      if (!result.ok) throw new Error(result.errorMessage ?? (ar ? "تعذر إنشاء القالب." : "Could not create template."));
      setNotice(ar ? "تم إنشاء قالب الفوترة المتكررة." : "Recurring template created.");
      setCode(""); setTemplateAmount(""); setDocumentPayloadJson(""); await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : (ar ? "تعذر إنشاء القالب." : "Could not create template.")); }
    finally { setBusy(false); }
  };

  const runDueTemplates = async () => {
    if (!isOnline || !aeId || !canCreate) return;
    const limit = Number(runDueLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      setError(ar ? "حد التشغيل يجب أن يكون بين 1 و50." : "Run limit must be between 1 and 50.");
      return;
    }
    setRunDueBusy(true); setError(null); setNotice(null);
    try {
      const result = await apiClient.runDueRecurringTemplates(aeId, { as_of_date: runDueDate, limit });
      if (!result.ok || !result.data) throw new Error(result.errorMessage ?? (ar ? "تعذر تشغيل القوالب المستحقة." : "Could not run due templates."));
      const created = result.data.results.filter((item) => item["status"] === "created").length;
      const failed = result.data.results.filter((item) => item["status"] === "failed").length;
      setNotice(ar
        ? `تم فحص ${result.data.claimed} قالباً: ${created} مستندات منشأة، ${failed} إخفاقات موثقة.`
        : `Processed ${result.data.claimed} templates: ${created} documents created, ${failed} failures recorded.`);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : (ar ? "تعذر تشغيل القوالب المستحقة." : "Could not run due templates."));
    } finally { setRunDueBusy(false); }
  };

  const settleInstallment = async (schedule: E3InstallmentSchedule) => {
    const allowed = schedule.source_table === "sales_invoices" ? canCreateCashReceipt : canCreatePayment;
    if (!allowed || !isOnline || !aeId) return;
    if (!settlementPeriodId || !openPeriods.some((p) => p.id === settlementPeriodId)) {
      setError(ar ? "اختر فترة مالية مفتوحة." : "Select an open fiscal period.");
      return;
    }
    if (!settlementAccountId || !settlementAccounts.some((account) => account.id === settlementAccountId)) {
      setError(ar ? "اختر حساب قبض/دفع نشطاً." : "Select an active cash or bank account.");
      return;
    }
    if (!/^\\d+$/.test(settlementAmount) || BigInt(settlementAmount) <= 0n) {
      setError(ar ? "أدخل مبلغ تسوية موجباً بوحدة العملة الصغرى." : "Enter a positive settlement amount in minor units.");
      return;
    }
    setBusy(true); setError(null); setNotice(null);
    try {
      const result = await apiClient.recordInstallmentPayment(aeId, schedule.id, {
        amount_paid_minor: settlementAmount,
        fiscal_period_id: settlementPeriodId,
        payment_date: settlementDate,
        exchange_rate: "1.000000",
        ...(settlementAccountType === "cash" ? { cash_account_id: settlementAccountId } : { bank_account_id: settlementAccountId }),
        payment_method: settlementMethod,
        provider_confirmation_status: "not_applicable",
      });
      if (!result.ok) throw new Error(result.errorMessage ?? (ar ? "تعذر تسجيل سند M28." : "Could not create M28 settlement."));
      setNotice(ar ? "تم إنشاء سند M28 وربط القسط به؛ أُعيد تحميل الحالة من الخادم." : "M28 receipt/payment created and linked to this installment; state reloaded from the server.");
      setSettlementAmount(""); await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : (ar ? "تعذر تسجيل سند M28." : "Could not create M28 settlement."));
    } finally { setBusy(false); }
  };

  const createSchedule = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canCreateSchedule || !isOnline || !aeId) return;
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
      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{ar ? "إدارة قوالب الفوترة وجداول الاستحقاق. لا يُسجّل السداد إلا من خلال مستندات M28 وتخصيصاتها." : "Manage recurring templates and installment schedules. Settlements must be posted through M28 receipt/payment documents and allocations."}</p>
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{ar ? "كل قالب يحمل حمولة فاتورة معيارية غير قابلة للتغيير؛ زر التشغيل يصدر مستندات الاستحقاق على الخادم. تسوية الأقساط تتم بسندات M28 فعلية." : "Each template stores a canonical immutable invoice payload; run-due issues eligible documents server-side. Installments settle through real M28 receipts/payments."}</p>
    </header>
    {error && <div role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950/30 dark:text-rose-200">{error}</div>}
    {notice && <div role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200">{notice}</div>}
    {!isOnline && <p className="text-sm text-amber-700 dark:text-amber-300">{ar ? "يلزم الاتصال المباشر بالخادم؛ لا توجد طوابير مالية محلية." : "Live server connectivity is required; no local financial queue is used."}</p>}
    {!canCreate && canRead && <p className="text-sm text-slate-500">{ar ? "لديك صلاحية العرض فقط." : "Read-only access: create and payment actions are unavailable."}</p>}

    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
      <form data-testid="m13-template-form" onSubmit={createTemplate} className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
        <h3 className="font-bold">{ar ? "قالب فوترة متكررة جديد" : "New recurring template"}</h3>
        <label className={label}>{ar ? "رمز القالب" : "Template code"}<input className={input} required minLength={2} maxLength={48} value={code} onChange={(e) => setCode(e.target.value)} disabled={!canCreateTemplate || busy} data-testid="m13-template-code"/></label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className={label}>{ar ? "نوع المستند" : "Document kind"}<select className={input} value={kind} onChange={(e) => setKind(e.target.value as E3RecurringTemplate["document_kind"])} disabled={!canCreateTemplate || busy}><option value="sales_invoice">{ar ? "فاتورة مبيعات" : "Sales invoice"}</option><option value="supplier_invoice">{ar ? "فاتورة مورد" : "Supplier invoice"}</option></select></label>
          <label className={label}>{ar ? "الدورية" : "Cadence"}<select className={input} value={cadence} onChange={(e) => setCadence(e.target.value as E3RecurringTemplate["cadence"])} disabled={!canCreateTemplate || busy}><option value="weekly">{ar ? "أسبوعي" : "Weekly"}</option><option value="monthly">{ar ? "شهري" : "Monthly"}</option><option value="quarterly">{ar ? "ربع سنوي" : "Quarterly"}</option><option value="annual">{ar ? "سنوي" : "Annual"}</option></select></label>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className={label}>{ar ? "تاريخ التشغيل التالي" : "Next run date"}<input className={input} type="date" required value={nextRun} onChange={(e) => setNextRun(e.target.value)} disabled={!canCreateTemplate || busy} data-testid="m13-next-run-date"/></label>
          <label className={label}>{ar ? "العملة" : "Currency"}<select className={input} required value={currency} onChange={(e) => setCurrency(e.target.value)} disabled={!canCreateTemplate || busy || currencies.length === 0}>{currencies.map((c) => <option key={c.code} value={c.code}>{c.code} — {c.name}</option>)}</select></label>
        </div>
        <label className={label}>{ar ? "المبلغ بوحدة العملة الصغرى (عدد صحيح)" : "Amount in currency minor units (integer)"}<input className={input} inputMode="numeric" pattern="[0-9]+" required value={templateAmount} onChange={(e) => setTemplateAmount(e.target.value)} disabled={!canCreateTemplate || busy} data-testid="m13-template-amount"/></label>
        <label className={label}>{ar ? "حمولة الفاتورة المعيارية (JSON)" : "Canonical invoice document_payload (JSON)"}
          <textarea className={input + " min-h-[148px] font-mono text-xs"} required value={documentPayloadJson} onChange={(e) => setDocumentPayloadJson(e.target.value)} disabled={!canCreateTemplate || busy} placeholder={kind === "sales_invoice" ? '{"party_id":"...","fiscal_period_id":"...","issue_date":"YYYY-MM-DD","due_date":"YYYY-MM-DD","currency_code":"SAR","exchange_rate":"1.000000","lines":[{"description":"...","quantity_scaled":"100","unit_scale":2,"unit_price_minor":"1000","tax_rate_id":"..."}]}' : '{"party_link_id":"...","fiscal_period_id":"...","supplier_reference":"...","supplier_invoice_date":"YYYY-MM-DD","issue_date":"YYYY-MM-DD","due_date":"YYYY-MM-DD","currency_code":"SAR","lines":[{"description":"...","quantity_scaled":"100","unit_scale":2,"unit_cost_minor":"1000","tax_category":"exempt"}]}'} data-testid="m13-document-payload"/>
        </label>
        <button data-testid="m13-template-submit" className={button} type="submit" disabled={!canCreateTemplate || busy || !isOnline || !aeId || !currency}>{ar ? "إنشاء القالب" : "Create template"}</button>
        <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2">
          <label className={label}>{ar ? "تاريخ الاستحقاق حتى" : "Run due through"}<input className={input} type="date" value={runDueDate} onChange={(e) => setRunDueDate(e.target.value)} data-testid="m13-run-due-date" /></label>
          <label className={label}>{ar ? "عدد القوالب في كل دفعة" : "Templates per run"}<input className={input} type="number" min={1} max={50} step={1} value={runDueLimit} onChange={(e) => setRunDueLimit(e.target.value)} /></label>
          <button type="button" data-testid="m13-run-due" className={button} onClick={() => void runDueTemplates()} disabled={!canCreate || runDueBusy || busy || !isOnline || !aeId}>{runDueBusy ? (ar ? "جارٍ التشغيل..." : "Running...") : (ar ? "تشغيل القوالب المستحقة" : "Run due templates")}</button>
        </div>
      </form>

      <form data-testid="m13-installment-form" onSubmit={createSchedule} className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
        <h3 className="font-bold">{ar ? "إضافة قسط إلى مستند" : "Add installment to source document"}</h3>
        <label className={label}>{ar ? "نوع المستند المصدر" : "Source document type"}<select className={input} value={sourceTable} onChange={(e) => setSourceTable(e.target.value as E3InstallmentSchedule["source_table"])} disabled={!canCreateSchedule || busy}><option value="sales_invoices">{ar ? "فاتورة مبيعات" : "Sales invoice"}</option><option value="supplier_invoices">{ar ? "فاتورة مورد" : "Supplier invoice"}</option></select></label>
        <label className={label}>{ar ? "معرّف المستند المصدر (UUID)" : "Source document ID (UUID)"}<input className={input} required value={sourceId} onChange={(e) => setSourceId(e.target.value)} disabled={!canCreateSchedule || busy} data-testid="m13-source-id"/></label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className={label}>{ar ? "رقم القسط" : "Installment number"}<input className={input} type="number" min={1} max={360} step={1} required value={installmentNo} onChange={(e) => setInstallmentNo(e.target.value)} disabled={!canCreateSchedule || busy} data-testid="m13-installment-no"/></label>
          <label className={label}>{ar ? "تاريخ الاستحقاق" : "Due date"}<input className={input} type="date" required value={dueDate} onChange={(e) => setDueDate(e.target.value)} disabled={!canCreateSchedule || busy} data-testid="m13-due-date"/></label>
        </div>
        <label className={label}>{ar ? "مبلغ القسط بوحدة العملة الصغرى" : "Installment amount in minor units"}<input className={input} inputMode="numeric" pattern="[0-9]+" required value={installmentAmount} onChange={(e) => setInstallmentAmount(e.target.value)} disabled={!canCreateSchedule || busy} data-testid="m13-installment-amount"/></label>
        <button data-testid="m13-installment-submit" className={button} type="submit" disabled={!canCreateSchedule || busy || !isOnline || !aeId || !currency}>{ar ? "إنشاء جدول القسط" : "Create installment"}</button>
      </form>
    </div>

    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">{ar ? "قوالب الفوترة المتكررة" : "Recurring templates"}</h3><button type="button" className="min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 px-3 text-sm" onClick={() => void refresh()} disabled={loading || busy || !isOnline}>{ar ? "تحديث" : "Refresh"}</button></div>
      {loading ? <p className="text-sm text-slate-500">{ar ? "جارٍ التحميل..." : "Loading..."}</p> : visibleTemplates.length === 0 ? <p className="rounded-lg bg-slate-50 dark:bg-slate-900 p-4 text-sm text-slate-500">{ar ? "لا توجد قوالب فوترة متكررة." : "No recurring templates found."}</p> :
        <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800"><table className="w-full min-w-[680px] text-sm"><thead className="bg-slate-50 dark:bg-slate-900"><tr><th className="p-3 text-start">{ar ? "الرمز" : "Code"}</th><th className="p-3 text-start">{ar ? "المستند" : "Document"}</th><th className="p-3 text-start">{ar ? "الدورية" : "Cadence"}</th><th className="p-3 text-start">{ar ? "التشغيل التالي" : "Next run"}</th><th className="p-3 text-end">{ar ? "المبلغ" : "Amount"}</th><th className="p-3 text-start">{ar ? "الحالة" : "Status"}</th></tr></thead><tbody>{visibleTemplates.map((item) => <tr key={item.id} data-testid="m13-template-row" className="border-t border-slate-100 dark:border-slate-800"><td className="p-3 font-semibold">{item.template_code}</td><td className="p-3">{item.document_kind}</td><td className="p-3">{item.cadence}</td><td className="p-3">{item.next_run_date}</td><td className="p-3 text-end tabular-nums">{amount(item.amount_minor, item.currency_code)}</td><td className="p-3">{item.is_active ? (ar ? "نشط" : "Active") : (ar ? "متوقف" : "Inactive")}</td></tr>)}</tbody></table></div>}
    </section>

    <section className="space-y-3">
      <h3 className="font-bold">{ar ? "إعداد سند التسوية عبر M28" : "M28 settlement details"}</h3>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
        <label className={label}>{ar ? "الفترة المفتوحة" : "Open fiscal period"}
          <select className={input} value={settlementPeriodId} onChange={(e) => setSettlementPeriodId(e.target.value)} disabled={busy} data-testid="m13-settlement-period">
            <option value="">{ar ? "اختر فترة" : "Select period"}</option>
            {openPeriods.map((period) => <option key={period.id} value={period.id}>{period.period_code}</option>)}
          </select>
        </label>
        <label className={label}>{ar ? "تاريخ الدفع" : "Payment date"}<input className={input} type="date" value={settlementDate} onChange={(e) => setSettlementDate(e.target.value)} disabled={busy} data-testid="m13-settlement-date"/></label>
        <label className={label}>{ar ? "وسيلة الحساب" : "Account type"}
          <select className={input} value={settlementAccountType} onChange={(e) => { setSettlementAccountType(e.target.value as "cash" | "bank"); setSettlementAccountId(""); }} data-testid="m13-settlement-account-type">
            <option value="cash">{ar ? "نقدي" : "Cash"}</option><option value="bank">{ar ? "بنكي" : "Bank"}</option>
          </select>
        </label>
        <label className={label}>{ar ? "الحساب النشط" : "Active account"}
          <select className={input} value={settlementAccountId} onChange={(e) => setSettlementAccountId(e.target.value)} disabled={busy} data-testid="m13-settlement-account">
            <option value="">{ar ? "اختر حساباً" : "Select account"}</option>
            {settlementAccounts.map((account) => <option key={account.id} value={account.id}>{account.code} — {account.name}</option>)}
          </select>
        </label>
        <label className={label}>{ar ? "مبلغ التسوية (صغرى)" : "Settlement amount (minor)"}<input className={input} inputMode="numeric" pattern="[0-9]+" value={settlementAmount} onChange={(e) => setSettlementAmount(e.target.value)} disabled={busy} data-testid="m13-settlement-amount"/></label>
        <label className={label}>{ar ? "وسيلة الدفع" : "Payment method"}
          <select className={input} value={settlementMethod} onChange={(e) => setSettlementMethod(e.target.value as typeof settlementMethod)} data-testid="m13-payment-method">
            <option value="cash">cash</option><option value="bank_transfer">bank_transfer</option><option value="cheque">cheque</option><option value="card">card</option><option value="other">other</option>
          </select>
        </label>
      </div>
      <h3 className="font-bold">{ar ? "جدول الأقساط والتحصيل" : "Installment schedules & collections"}</h3>
      {loading ? <p className="text-sm text-slate-500">{ar ? "جارٍ التحميل..." : "Loading..."}</p> : visibleSchedules.length === 0 ? <p className="rounded-lg bg-slate-50 dark:bg-slate-900 p-4 text-sm text-slate-500">{ar ? "لا توجد أقساط مسجلة." : "No installment schedules found."}</p> :
        <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800"><table className="w-full min-w-[900px] text-sm"><thead className="bg-slate-50 dark:bg-slate-900"><tr><th className="p-3 text-start">{ar ? "المصدر" : "Source"}</th><th className="p-3 text-start">{ar ? "رقم القسط" : "No."}</th><th className="p-3 text-start">{ar ? "الاستحقاق" : "Due date"}</th><th className="p-3 text-end">{ar ? "المستحق" : "Due"}</th><th className="p-3 text-end">{ar ? "المسدد" : "Paid"}</th><th className="p-3 text-start">{ar ? "الحالة" : "Status"}</th><th className="p-3 text-start">{ar ? "التسوية عبر M28" : "Settlement via M28"}</th></tr></thead><tbody>{visibleSchedules.map((item) => <tr key={item.id} data-testid="m13-installment-row" data-schedule-id={item.id} data-amount-paid-minor={item.amount_paid_minor} data-status={item.status} className="border-t border-slate-100 dark:border-slate-800"><td className="p-3"><span className="font-semibold">{item.source_table}</span><br/><span className="text-xs text-slate-500">{item.source_id}</span></td><td className="p-3">{item.installment_no}</td><td className="p-3">{item.due_date}</td><td className="p-3 text-end tabular-nums">{amount(item.amount_due_minor, item.currency_code)}</td><td className="p-3 text-end tabular-nums">{amount(item.amount_paid_minor, item.currency_code)}</td><td className="p-3">{item.status === "paid" ? (ar ? "مسدد" : "Paid") : item.status === "partial" ? (ar ? "جزئي" : "Partial") : (ar ? "معلق" : "Pending")}</td><td className="p-3">
          {item.status !== "paid" && (item.source_table === "sales_invoices" ? canCreateCashReceipt : canCreatePayment) ? (
            <button type="button" data-testid={"m13-settle-" + item.id} className={button} onClick={() => void settleInstallment(item)} disabled={busy || !isOnline || !settlementPeriodId || !settlementAccountId || !settlementAmount}>
              {ar ? "سداد عبر M28" : "Settle via M28"}
            </button>
          ) : <span className="text-xs text-slate-500" data-testid={"m13-payment-m28-status-" + item.id}>{item.status === "paid" ? (ar ? "مكتمل" : "Settled") : (ar ? "لا توجد صلاحية سداد" : "No settlement permission")}</span>}
        </td></tr>)}</tbody></table></div>}
    </section>
  </section>;
};
