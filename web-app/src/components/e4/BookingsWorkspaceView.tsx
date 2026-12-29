import React, { useCallback, useEffect, useMemo, useState } from "react";
import type { MizanWebApiClient, M44Booking, M44BookingResource, EntityContextData, O2cCustomer } from "../../api/mizanApiClient";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import type { LocaleCode } from "../../domain/i18n";

interface BookingsWorkspaceViewProps {
  readonly locale: LocaleCode;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly entityContext: EntityContextData | null;
  readonly apiClient: MizanWebApiClient;
  readonly customers: readonly O2cCustomer[];
}

const utcInput = (value: string) => new Date(value).toISOString().slice(0, 16);
const fromUtcInput = (value: string) => new Date(value + ":00Z").toISOString().slice(0, 16) + "Z";
const defaultDueDate = () => new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

/** Renders booking edit/confirm controls only for actors holding booking.update (the server still enforces it). */
export const BookingUpdateGate: React.FC<{ readonly allowed: boolean; readonly children?: React.ReactNode }> = ({ allowed, children }) =>
  allowed ? <>{children}</> : null;

export const BookingsWorkspaceView: React.FC<BookingsWorkspaceViewProps> = ({
  locale, isOnline, tenantContext, entityContext, apiClient, customers,
}) => {
  const isAr = locale === "ar";
  const aeId = tenantContext.accountingEntityId.trim();
  const baseCurrency = entityContext?.base_currency?.code ?? tenantContext.currencyCode ?? "";
  const canManageResources = tenantContext.actorPermissions.includes("booking_resource.create")
    && tenantContext.actorPermissions.includes("booking_resource.update");
  const canCreateBooking = tenantContext.actorPermissions.includes("booking.create");
  const canUpdateBooking = tenantContext.actorPermissions.includes("booking.update");
  const canCancelBooking = tenantContext.actorPermissions.includes("booking.cancel");
  const [resources, setResources] = useState<readonly M44BookingResource[]>([]);
  const [bookings, setBookings] = useState<readonly M44Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resourceCode, setResourceCode] = useState("");
  const [resourceName, setResourceName] = useState("");
  const [resourceCurrency, setResourceCurrency] = useState(baseCurrency);
  const [resourceRate, setResourceRate] = useState("0");
  const [slotMinutes, setSlotMinutes] = useState("60");
  const [taxRateId, setTaxRateId] = useState("");
  const [taxCategory, setTaxCategory] = useState<"exempt" | "zero_rated" | "out_of_scope">("exempt");
  const [bookingResourceId, setBookingResourceId] = useState("");
  const [partyLinkId, setPartyLinkId] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [dueDates, setDueDates] = useState<Record<string, string>>({});
  const [editStarts, setEditStarts] = useState<Record<string, string>>({});
  const [editEnds, setEditEnds] = useState<Record<string, string>>({});
  const [editResources, setEditResources] = useState<Record<string, string>>({});
  const [resourceEdits, setResourceEdits] = useState<Record<string, { name: string; slot_rate_minor: string; slot_minutes: string }>>({});

  const activeResources = useMemo(() => resources.filter((r) => r.is_active), [resources]);
  const customerById = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);

  const refresh = useCallback(async () => {
    if (!aeId || !isOnline) { setResources([]); setBookings([]); setLoading(false); return; }
    setLoading(true); setError(null);
    try {
      const [r, b] = await Promise.all([
        apiClient.listBookingResources(aeId, canManageResources),
        apiClient.listBookings(aeId),
      ]);
      if (!r.ok || !r.data || !b.ok || !b.data) {
        setError(!r.ok ? `HTTP ${r.status} ${r.errorCode}: ${r.errorMessage}` : !b.ok ? `HTTP ${b.status} ${b.errorCode}: ${b.errorMessage}` : "Unable to load bookings.");
        return;
      }
      setResources(r.data.items); setBookings(b.data.items);
      if (!bookingResourceId && r.data.items[0]) setBookingResourceId(r.data.items.find((x) => x.is_active)?.id ?? "");
      setEditStarts(Object.fromEntries(b.data.items.map((x) => [x.id, utcInput(x.starts_at_utc)])));
      setEditEnds(Object.fromEntries(b.data.items.map((x) => [x.id, utcInput(x.ends_at_utc)])));
      setEditResources(Object.fromEntries(b.data.items.map((x) => [x.id, x.booking_resource_id])));
      setResourceEdits(Object.fromEntries(r.data.items.map((x) => [x.id, { name: x.name, slot_rate_minor: x.slot_rate_minor, slot_minutes: String(x.slot_minutes) }])));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load bookings.");
    } finally { setLoading(false); }
  }, [aeId, isOnline, apiClient, canManageResources, bookingResourceId]);

  useEffect(() => { void refresh(); }, [refresh]);

  const mutate = async (id: string, action: () => Promise<{ ok: boolean; status: number; errorCode?: string; errorMessage?: string }>) => {
    if (!isOnline || !aeId) return;
    setBusyId(id); setError(null); setNotice(null);
    try {
      const result = await action();
      if (!result.ok) { setError(`HTTP ${result.status} ${result.errorCode ?? "ERROR"}: ${result.errorMessage ?? ""}`); return; }
      setNotice(isAr ? "تم حفظ التغيير." : "Change saved.");
      await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : "Operation failed."); }
    finally { setBusyId(null); }
  };

  const createResource = async (event: React.FormEvent) => {
    event.preventDefault();
    await mutate("resource-create", () => apiClient.createBookingResource(aeId, {
      resource_code: resourceCode.trim(), name: resourceName.trim(), currency_code: resourceCurrency,
      slot_rate_minor: resourceRate, slot_minutes: Number(slotMinutes),
      ...(taxRateId.trim() ? { tax_rate_id: taxRateId.trim() } : { tax_category: taxCategory }),
    }));
    setResourceCode(""); setResourceName("");
  };

  const createBooking = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!startsAt || !endsAt) return;
    await mutate("booking-create", () => apiClient.createBooking(aeId, {
      booking_resource_id: bookingResourceId,
      ...(partyLinkId ? { party_link_id: partyLinkId } : {}),
      starts_at_utc: fromUtcInput(startsAt), ends_at_utc: fromUtcInput(endsAt), status: "confirmed",
    }));
    setStartsAt(""); setEndsAt(""); setPartyLinkId("");
  };

  const label = (status: M44Booking["status"]) => ({
    tentative: isAr ? "مبدئي" : "Tentative",
    confirmed: isAr ? "مؤكد" : "Confirmed",
    checked_in: isAr ? "تم تسجيل الدخول" : "Checked in",
    completed: isAr ? "مكتمل" : "Completed",
    cancelled: isAr ? "ملغي" : "Cancelled",
  })[status];

  const money = (value: string | null, currency: string | null) => {
    if (value === null) return "—";
    const scale = currency ? entityContext?.currencies?.find((x) => x.code === currency)?.minor_unit_scale ?? (currency === baseCurrency ? entityContext?.base_currency?.minor_unit_scale ?? null : null) : null;
    if (scale === null || !Number.isInteger(scale) || scale < 0) return `${value} ${currency ?? ""} (minor)`;
    try { const factor = 10n ** BigInt(scale); const n = BigInt(value); return `${(n / factor).toString()}${scale ? `.${(n % factor).toString().padStart(scale, "0")}` : ""} ${currency ?? ""}`; }
    catch { return `${value} ${currency ?? ""}`; }
  };

  return (
    <section className="space-y-5" data-testid="m44-bookings-workspace">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">{isAr ? "حجوزات الموارد (M44)" : "Resource Bookings (M44)"}</h1>
          <p className="text-sm text-slate-500">{isAr ? "الحجوزات والموارد تعمل عبر الخادم فقط؛ لا تُنشئ قيوداً محاسبية." : "Server-backed bookings and resources; booking operations do not post GL entries."}</p>
        </div>
        <button type="button" onClick={() => void refresh()} disabled={!isOnline || loading} className="min-h-[40px] rounded-md border px-3 text-sm disabled:opacity-50">{isAr ? "تحديث" : "Refresh"}</button>
      </header>
      {!isOnline && <p data-testid="m44-online-only" className="rounded-lg border border-amber-300 p-3 text-sm">{isAr ? "يلزم الاتصال بالخادم لإدارة الحجوزات." : "Connect to the server to manage bookings."}</p>}
      {error && <p role="alert" className="rounded-lg border border-red-300 p-3 text-sm text-red-700 dark:text-red-300">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-emerald-300 p-3 p-3 text-sm">{notice}</p>}

      {canManageResources && (
        <form onSubmit={(e) => void createResource(e)} className="grid gap-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800" data-testid="m44-create-resource-form">
          <h2 className="font-semibold">{isAr ? "إدارة الموارد" : "Manage Resources"}</h2>
          <div className="grid gap-3 md:grid-cols-3">
            <label className="grid gap-1 text-sm"><span>{isAr ? "رمز المورد" : "Resource Code"}</span><input data-testid="m44-resource-code" required minLength={2} maxLength={40} value={resourceCode} onChange={(e) => setResourceCode(e.target.value)} className="min-h-[40px] rounded border bg-transparent px-2" /></label>
            <label className="grid gap-1 text-sm"><span>{isAr ? "اسم المورد" : "Resource Name"}</span><input data-testid="m44-resource-name" required minLength={2} value={resourceName} onChange={(e) => setResourceName(e.target.value)} className="min-h-[40px] rounded border bg-transparent px-2" /></label>
            <label className="grid gap-1 text-sm"><span>{isAr ? "العملة" : "Currency"}</span><input data-testid="m44-resource-currency" required value={resourceCurrency} onChange={(e) => setResourceCurrency(e.target.value.toUpperCase())} className="min-h-[40px] rounded border bg-transparent px-2" /></label>
            <label className="grid gap-1 text-sm"><span>{isAr ? "السعر لكل فترة (وحدات صغرى)" : "Rate per slot (minor units)"}</span><input data-testid="m44-resource-rate" required inputMode="numeric" pattern="(0|[1-9][0-9]*)" value={resourceRate} onChange={(e) => setResourceRate(e.target.value)} className="min-h-[40px] rounded border bg-transparent px-2" /></label>
            <label className="grid gap-1 text-sm"><span>{isAr ? "الدقائق لكل فترة" : "Minutes per slot"}</span><input data-testid="m44-resource-slot-minutes" required type="number" min="1" max="1440" value={slotMinutes} onChange={(e) => setSlotMinutes(e.target.value)} className="min-h-[40px] rounded border bg-transparent px-2" /></label>
            <label className="grid gap-1 text-sm"><span>{isAr ? "معرّف معدل الضريبة (اختياري)" : "Tax Rate ID (optional)"}</span><input value={taxRateId} onChange={(e) => setTaxRateId(e.target.value)} placeholder="UUID" className="min-h-[40px] rounded border bg-transparent px-2" /></label>
            {!taxRateId.trim() && <label className="grid gap-1 text-sm"><span>{isAr ? "فئة الضريبة" : "Tax Category"}</span><select value={taxCategory} onChange={(e) => setTaxCategory(e.target.value as typeof taxCategory)} className="min-h-[40px] rounded border bg-transparent px-2"><option value="exempt">exempt</option><option value="zero_rated">zero_rated</option><option value="out_of_scope">out_of_scope</option></select></label>}
          </div>
          <button type="submit" disabled={!isOnline || busyId !== null || !resourceCurrency} className="min-h-[42px] rounded-md bg-[#881C2D] px-4 text-sm font-semibold text-white disabled:opacity-50">{isAr ? "إضافة المورد" : "Add Resource"}</button>
          <div className="grid gap-2 sm:grid-cols-2">
            {resources.map((r) => <div key={r.id} className="flex items-center justify-between gap-2 rounded border p-2 text-sm">
              <div className="grid flex-1 gap-2 sm:grid-cols-3">
                <input aria-label="Resource name" value={(resourceEdits[r.id]??{name:r.name,slot_rate_minor:r.slot_rate_minor,slot_minutes:String(r.slot_minutes)}).name} onChange={(e)=>setResourceEdits((old)=>({...old,[r.id]:{...(old[r.id]??{name:r.name,slot_rate_minor:r.slot_rate_minor,slot_minutes:String(r.slot_minutes)}),name:e.target.value}}))} className="min-h-[34px] rounded border bg-transparent px-2" />
                <input aria-label="Resource slot rate minor" inputMode="numeric" pattern="(0|[1-9][0-9]*)" value={(resourceEdits[r.id]??{name:r.name,slot_rate_minor:r.slot_rate_minor,slot_minutes:String(r.slot_minutes)}).slot_rate_minor} onChange={(e)=>setResourceEdits((old)=>({...old,[r.id]:{...(old[r.id]??{name:r.name,slot_rate_minor:r.slot_rate_minor,slot_minutes:String(r.slot_minutes)}),slot_rate_minor:e.target.value}}))} className="min-h-[34px] rounded border bg-transparent px-2" />
                <input aria-label="Resource slot minutes" type="number" min="1" max="1440" value={(resourceEdits[r.id]??{name:r.name,slot_rate_minor:r.slot_rate_minor,slot_minutes:String(r.slot_minutes)}).slot_minutes} onChange={(e)=>setResourceEdits((old)=>({...old,[r.id]:{...(old[r.id]??{name:r.name,slot_rate_minor:r.slot_rate_minor,slot_minutes:String(r.slot_minutes)}),slot_minutes:e.target.value}}))} className="min-h-[34px] rounded border bg-transparent px-2" />
              </div>
              {r.is_active && <div className="flex gap-2">
                <button type="button" disabled={busyId!==null || !isOnline} onClick={() => { const edit=resourceEdits[r.id]??{name:r.name,slot_rate_minor:r.slot_rate_minor,slot_minutes:String(r.slot_minutes)}; void mutate(r.id,()=>apiClient.updateBookingResource(aeId,r.id,{name:edit.name.trim(),slot_rate_minor:edit.slot_rate_minor,slot_minutes:Number(edit.slot_minutes)},r.version)); }} className="underline">{isAr ? "حفظ" : "Save"}</button>
                <button type="button" disabled={busyId!==null || !isOnline} onClick={() => void mutate(r.id, () => apiClient.deactivateBookingResource(aeId,r.id,r.version))} className="text-red-700 underline">{isAr ? "تعطيل" : "Deactivate"}</button>
              </div>}
            </div>)}
          </div>
        </form>
      )}

      {canCreateBooking && <form onSubmit={(e) => void createBooking(e)} className="grid gap-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800" data-testid="m44-create-booking-form">
        <h2 className="font-semibold">{isAr ? "إنشاء حجز" : "Create Booking"}</h2>
        <div className="grid gap-3 md:grid-cols-2">
          <label className="grid gap-1 text-sm"><span>{isAr ? "المورد" : "Resource"}</span><select data-testid="m44-booking-resource" required value={bookingResourceId} onChange={(e) => setBookingResourceId(e.target.value)} className="min-h-[40px] rounded border bg-transparent px-2"><option value="">{isAr ? "اختر مورداً" : "Select resource"}</option>{activeResources.map((r) => <option key={r.id} value={r.id}>{r.resource_code} — {r.name}</option>)}</select></label>
          <label className="grid gap-1 text-sm"><span>{isAr ? "العميل (اختياري)" : "Customer (optional)"}</span><select data-testid="m44-booking-customer" value={partyLinkId} onChange={(e) => setPartyLinkId(e.target.value)} className="min-h-[40px] rounded border bg-transparent px-2"><option value="">{isAr ? "بدون عميل" : "No customer"}</option>{customers.filter((x) => x.is_active).map((x) => <option key={x.id} value={x.id}>{x.code ?? x.id.slice(0,8)} — {x.display_name}</option>)}</select></label>
          <label className="grid gap-1 text-sm"><span>{isAr ? "البداية (UTC)" : "Start (UTC)"}</span><input data-testid="m44-booking-start" type="datetime-local" required value={startsAt} onChange={(e) => setStartsAt(e.target.value)} className="min-h-[40px] rounded border bg-transparent px-2" /></label>
          <label className="grid gap-1 text-sm"><span>{isAr ? "النهاية (UTC)" : "End (UTC)"}</span><input data-testid="m44-booking-end" type="datetime-local" required value={endsAt} onChange={(e) => setEndsAt(e.target.value)} className="min-h-[40px] rounded border bg-transparent px-2" /></label>
        </div>
        <button type="submit" disabled={!isOnline || busyId!==null || !bookingResourceId || !startsAt || !endsAt} className="min-h-[42px] rounded-md bg-[#881C2D] px-4 text-sm font-semibold text-white disabled:opacity-50">{isAr ? "حفظ الحجز" : "Save Booking"}</button>
      </form>}

      <section className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between border-b p-3 dark:border-slate-800"><h2 className="font-semibold">{isAr ? "الحجوزات" : "Bookings"}</h2><span className="text-xs text-slate-500">{bookings.length}</span></div>
        {loading ? <p className="p-4 text-sm text-slate-500">{isAr ? "جارٍ التحميل..." : "Loading..."}</p> : bookings.length===0 ? <p className="p-4 text-sm text-slate-500">{isAr ? "لا توجد حجوزات." : "No bookings yet."}</p> : (
          <table className="w-full min-w-[1050px] text-sm">
            <thead className="bg-slate-50 text-start dark:bg-slate-900"><tr>
              <th className="p-2 text-start">{isAr ? "المورد" : "Resource"}</th><th className="p-2 text-start">{isAr ? "الفترة (UTC)" : "Period (UTC)"}</th><th className="p-2 text-start">{isAr ? "العميل" : "Customer"}</th><th className="p-2 text-start">{isAr ? "الحالة" : "Status"}</th><th className="p-2 text-end">{isAr ? "السعر والضريبة" : "Price & Tax"}</th><th className="p-2 text-end">{isAr ? "الإجمالي" : "Total"}</th><th className="p-2 text-start">{isAr ? "حالة الفاتورة" : "Invoice Status"}</th><th className="p-2 text-start">{isAr ? "الإجراءات" : "Actions"}</th>
            </tr></thead>
            <tbody className="divide-y dark:divide-slate-800">{bookings.map((b) => {
              const resource=resources.find((x)=>x.id===b.booking_resource_id);
              const customer=b.party_link_id?customerById.get(b.party_link_id):undefined;
              return <tr key={b.id} data-testid="m44-booking-row">
                <td className="p-2">{resource?.name ?? b.booking_resource_id.slice(0,8)}</td>
                <td className="p-2"><div className="grid gap-1">
                  <input aria-label="Booking start UTC" type="datetime-local" value={editStarts[b.id]??utcInput(b.starts_at_utc)} onChange={(e)=>setEditStarts((old)=>({...old,[b.id]:e.target.value}))} disabled={!canUpdateBooking || ["completed","cancelled"].includes(b.status)} className="min-h-[30px] rounded border bg-transparent px-1 text-xs" />
                  <input aria-label="Booking end UTC" type="datetime-local" value={editEnds[b.id]??utcInput(b.ends_at_utc)} onChange={(e)=>setEditEnds((old)=>({...old,[b.id]:e.target.value}))} disabled={!canUpdateBooking || ["completed","cancelled"].includes(b.status)} className="min-h-[30px] rounded border bg-transparent px-1 text-xs" />
                  <BookingUpdateGate allowed={canUpdateBooking}>{!["completed","cancelled"].includes(b.status) && <div className="flex gap-2">
                    <select aria-label="Booking resource" value={editResources[b.id]??b.booking_resource_id} onChange={(e)=>setEditResources((old)=>({...old,[b.id]:e.target.value}))} className="min-h-[30px] rounded border bg-transparent px-1 text-xs">{activeResources.map((r)=><option key={r.id} value={r.id}>{r.name}</option>)}</select>
                    <button type="button" disabled={busyId!==null||!isOnline||!editStarts[b.id]||!editEnds[b.id]} onClick={()=>void mutate(b.id,()=>apiClient.updateBooking(aeId,b.id,{starts_at_utc:fromUtcInput(editStarts[b.id]??utcInput(b.starts_at_utc)),ends_at_utc:fromUtcInput(editEnds[b.id]??utcInput(b.ends_at_utc)),booking_resource_id:editResources[b.id]??b.booking_resource_id},b.version))} className="underline">{isAr?"تعديل":"Update"}</button>
                  </div>}</BookingUpdateGate>
                </div></td>
                <td className="p-2">{customer?.display_name ?? "—"}</td>
                <td className="p-2">{label(b.status)}</td>
                <td className="p-2 text-end font-mono text-xs">{money(b.subtotal_minor,b.price_currency_code)}<div className="text-slate-500">{isAr?"ضريبة":"Tax"}: {money(b.tax_amount_minor,b.price_currency_code)} · {b.tax_rate_bps_snapshot ?? 0} bps</div></td>
                <td className="p-2 text-end font-mono">{money(b.total_minor,b.price_currency_code)}</td>
                <td className="p-2 text-xs">{b.sales_invoice_id ? <span>{isAr?"مسودة مرتبطة":"Draft linked"} · {b.sales_invoice_id.slice(0,8)}</span> : b.status==="completed" ? (isAr?"غير مفوتر":"Not invoiced") : "—"}</td>
                <td className="p-2"><div className="flex flex-wrap gap-2">
                  <BookingUpdateGate allowed={canUpdateBooking}>{b.status==="tentative" && <button type="button" disabled={busyId!==null||!isOnline} onClick={()=>void mutate(b.id,()=>apiClient.updateBooking(aeId,b.id,{status:"confirmed"},b.version))} className="underline">{isAr?"تأكيد":"Confirm"}</button>}</BookingUpdateGate>
                  {b.status==="confirmed" && <button type="button" disabled={busyId!==null||!isOnline} data-testid="m44-check-in" onClick={()=>void mutate(b.id,()=>apiClient.transitionBooking(aeId,b.id,"check-in",b.version))} className="underline">{isAr?"تسجيل الدخول":"Check in"}</button>}
                  {b.status==="checked_in" && <button type="button" disabled={busyId!==null||!isOnline} data-testid="m44-check-out" onClick={()=>void mutate(b.id,()=>apiClient.transitionBooking(aeId,b.id,"check-out",b.version))} className="underline">{isAr?"تسجيل الخروج":"Check out"}</button>}
                  {canCancelBooking && ["tentative","confirmed","checked_in"].includes(b.status) && <button type="button" disabled={busyId!==null||!isOnline} onClick={()=>void mutate(b.id,()=>apiClient.transitionBooking(aeId,b.id,"cancel",b.version,isAr?"إلغاء من الواجهة":"Cancelled from workspace"))} className="text-red-700 underline">{isAr?"إلغاء":"Cancel"}</button>}
                  {b.status==="completed" && !b.sales_invoice_id && <span className="flex items-center gap-1"><input data-testid="m44-invoice-due-date" aria-label={isAr?"تاريخ استحقاق الفاتورة":"Invoice due date"} type="date" min={new Date().toISOString().slice(0,10)} value={dueDates[b.id]??defaultDueDate()} onChange={(e)=>setDueDates((old)=>({...old,[b.id]:e.target.value}))} className="min-h-[32px] rounded border bg-transparent px-1" /><button type="button" disabled={busyId!==null||!isOnline} data-testid="m44-draft-invoice" onClick={()=>void mutate(b.id,()=>apiClient.createBookingDraftInvoice(aeId,b.id,{due_date:dueDates[b.id]??defaultDueDate()}))} className="underline">{isAr?"فاتورة مسودة":"Draft invoice"}</button></span>}
                </div></td>
              </tr>;
            })}</tbody>
          </table>
        )}
      </section>
    </section>
  );
};
