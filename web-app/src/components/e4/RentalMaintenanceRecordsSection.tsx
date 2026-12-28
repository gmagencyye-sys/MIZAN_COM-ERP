import React, { useCallback, useEffect, useState } from "react";
import type {
  CreateRentalMaintenanceRecordPayload,
  MizanWebApiClient,
  RentalMaintenanceRecord,
  RentalMaintenanceStatus,
  RentalMaintenanceType,
  UpdateRentalMaintenanceRecordPayload,
} from "../../api/mizanApiClient";
import type { LocaleCode } from "../../domain/i18n";
import { formatMinorBigInt, parseMajorToMinorBigInt } from "../../domain/monetary";

interface RentalMaintenanceRecordsSectionProps {
  readonly locale: LocaleCode;
  readonly apiClient: MizanWebApiClient;
  readonly accountingEntityId: string;
  readonly contractId: string;
  readonly currencyCode: string;
  readonly currencyScale: number | null;
  readonly canRead: boolean;
  readonly canManage: boolean;
  readonly isOnline: boolean;
  readonly isActiveContract: boolean;
}

const TYPES: readonly RentalMaintenanceType[] = ["preventive", "corrective", "inspection", "repair", "other"];
const label = (locale: LocaleCode, en: string, ar: string) => locale === "ar" ? ar : en;

/** Major-unit text ("125.50") to a non-negative minor-unit string; null when invalid. */
function toMinor(input: string, scale: number | null): string | null {
  try {
    const minor = parseMajorToMinorBigInt(input, scale ?? 0);
    return minor < 0n ? null : minor.toString();
  } catch {
    return null;
  }
}

/** Inverse of toMinor, without grouping separators so the value stays editable. */
function toMajorInput(amountMinor: string, scale: number | null): string {
  if (scale === null || scale === 0) return amountMinor;
  const digits = amountMinor.padStart(scale + 1, "0");
  return digits.slice(0, -scale) + "." + digits.slice(-scale);
}

/** Calendar date in the viewer's time zone (toISOString would give the UTC day). */
function localToday(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

interface EditDraft {
  readonly maintenance_type: RentalMaintenanceType;
  readonly title: string;
  readonly maintenance_date: string;
  readonly vendor_name: string;
  readonly description: string;
}

function formatMaintenanceExpense(
  amountMinor: string,
  currencyScale: number | null,
  currencyCode: string,
  locale: LocaleCode
): string {
  if (currencyScale === null) {
    return label(locale, amountMinor + " minor units " + currencyCode, amountMinor + " وحدة صغرى " + currencyCode);
  }
  try {
    return formatMinorBigInt(amountMinor, currencyScale, currencyCode);
  } catch {
    return label(locale, amountMinor + " minor units " + currencyCode, amountMinor + " وحدة صغرى " + currencyCode);
  }
}

export const RentalMaintenanceRecordsSection: React.FC<RentalMaintenanceRecordsSectionProps> = ({
  locale, apiClient, accountingEntityId, contractId, currencyCode, currencyScale, canRead, canManage, isOnline, isActiveContract,
}) => {
  const [items, setItems] = useState<readonly RentalMaintenanceRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [recordCode, setRecordCode] = useState("");
  const [maintenanceType, setMaintenanceType] = useState<RentalMaintenanceType>("preventive");
  const [title, setTitle] = useState("");
  const [maintenanceDate, setMaintenanceDate] = useState(localToday);
  const [vendorName, setVendorName] = useState("");
  const [description, setDescription] = useState("");
  const [expenseAmount, setExpenseAmount] = useState("0");
  const [expenseDrafts, setExpenseDrafts] = useState<Record<string, string>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<EditDraft | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (!canRead || !accountingEntityId || !contractId || !isOnline) return;
    setLoading(true);
    setError(null);
    try {
      const result = await apiClient.listRentalMaintenanceRecords(accountingEntityId, contractId);
      if (!result.ok || !result.data) {
        throw new Error(result.errorMessage ?? label(locale, "Unable to load maintenance history.", "تعذر تحميل سجل الصيانة."));
      }
      setItems(result.data.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : label(locale, "Unable to load maintenance history.", "تعذر تحميل سجل الصيانة."));
    } finally {
      setLoading(false);
    }
  }, [apiClient, accountingEntityId, canRead, contractId, isOnline, locale]);

  useEffect(() => { void reload(); }, [reload]);

  const submitCreate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManage || !isOnline || busy) return;
    const expenseMinor = toMinor(expenseAmount, currencyScale);
    if (expenseMinor === null) {
      setError(label(locale, "Enter a non-negative amount within the currency's decimal places.", "أدخل مبلغاً غير سالب ضمن الخانات العشرية للعملة."));
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    const payload: CreateRentalMaintenanceRecordPayload = {
      record_code: recordCode.trim(),
      maintenance_type: maintenanceType,
      title: title.trim(),
      maintenance_date: maintenanceDate,
      vendor_name: vendorName.trim() || null,
      description: description.trim() || null,
      expense_amount_minor: expenseMinor,
    };
    try {
      const result = await apiClient.createRentalMaintenanceRecord(accountingEntityId, contractId, payload);
      if (!result.ok) throw new Error(result.errorMessage ?? label(locale, "Could not save maintenance record.", "تعذر حفظ سجل الصيانة."));
      setRecordCode("");
      setTitle("");
      setVendorName("");
      setDescription("");
      setExpenseAmount("0");
      setNotice(label(locale, "Maintenance record saved.", "تم حفظ سجل الصيانة."));
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : label(locale, "Could not save maintenance record.", "تعذر حفظ سجل الصيانة."));
    } finally {
      setBusy(false);
    }
  };

  const updateRecord = async (item: RentalMaintenanceRecord, payload: UpdateRentalMaintenanceRecordPayload) => {
    if (!canManage || !isOnline || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await apiClient.updateRentalMaintenanceRecord(accountingEntityId, contractId, item.id, payload);
      if (!result.ok) throw new Error(result.errorMessage ?? label(locale, "Could not update maintenance record.", "تعذر تحديث سجل الصيانة."));
      setNotice(label(locale, "Maintenance record updated.", "تم تحديث سجل الصيانة."));
      setExpenseDrafts((old) => {
        const next = { ...old };
        delete next[item.id];
        return next;
      });
      setEditingId(null);
      setConfirmCancelId(null);
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : label(locale, "Could not update maintenance record.", "تعذر تحديث سجل الصيانة."));
    } finally {
      setBusy(false);
    }
  };

  const typeLabel = (type: RentalMaintenanceType) => label(
    locale,
    ({ preventive: "Preventive", corrective: "Corrective", inspection: "Inspection", repair: "Repair", other: "Other" } as const)[type],
    ({ preventive: "وقائية", corrective: "تصحيحية", inspection: "فحص", repair: "إصلاح", other: "أخرى" } as const)[type]
  );
  const statusLabel = (status: RentalMaintenanceStatus) => label(
    locale,
    ({ planned: "Planned", in_progress: "In progress", completed: "Completed", cancelled: "Cancelled" } as const)[status],
    ({ planned: "مخطط", in_progress: "قيد التنفيذ", completed: "مكتمل", cancelled: "ملغى" } as const)[status]
  );

  if (!canRead) return null;
  return (
    <section data-testid="rental-maintenance-section" className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h4 className="font-bold text-sm">{label(locale, "Maintenance history & expenses", "سجل الصيانة والمصروفات")}</h4>
          <p className="text-xs text-slate-500">{label(locale, "Operational record only; no journal or cash posting is created.", "سجل تشغيلي فقط؛ لا ينشئ قيداً محاسبياً أو حركة نقدية.")}</p>
        </div>
        <button type="button" data-testid="rental-maintenance-refresh" disabled={!isOnline || loading || busy} onClick={() => void reload()} className="rounded border px-2 py-1 text-xs disabled:opacity-50">
          {label(locale, "Refresh", "تحديث")}
        </button>
      </div>

      {error && <div role="alert" data-testid="rental-maintenance-error" className="rounded border border-rose-300 bg-rose-50 dark:bg-rose-950/30 p-2 text-xs text-rose-700 dark:text-rose-300">{error}</div>}
      {notice && <div role="status" data-testid="rental-maintenance-notice" className="rounded border p-2 text-xs">{notice}</div>}

      {canManage && isActiveContract && (
        <form data-testid="rental-maintenance-create-form" onSubmit={(event) => void submitCreate(event)} className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2 text-xs">
          <label className="space-y-1">
            <span>{label(locale, "Record code", "رقم السجل")}</span>
            <input data-testid="rental-maintenance-record-code" required maxLength={80} value={recordCode} onChange={(event) => setRecordCode(event.target.value)} className="w-full rounded border p-2 bg-transparent" />
          </label>
          <label className="space-y-1">
            <span>{label(locale, "Type", "النوع")}</span>
            <select data-testid="rental-maintenance-type" value={maintenanceType} onChange={(event) => setMaintenanceType(event.target.value as RentalMaintenanceType)} className="w-full rounded border p-2 bg-transparent">
              {TYPES.map((type) => <option key={type} value={type}>{typeLabel(type)}</option>)}
            </select>
          </label>
          <label className="space-y-1">
            <span>{label(locale, "Title", "الوصف المختصر")}</span>
            <input data-testid="rental-maintenance-title" required minLength={2} maxLength={180} value={title} onChange={(event) => setTitle(event.target.value)} className="w-full rounded border p-2 bg-transparent" />
          </label>
          <label className="space-y-1">
            <span>{label(locale, "Date", "التاريخ")}</span>
            <input data-testid="rental-maintenance-date" type="date" required value={maintenanceDate} onChange={(event) => setMaintenanceDate(event.target.value)} className="w-full rounded border p-2 bg-transparent" />
          </label>
          <label className="space-y-1">
            <span>{label(locale, "Vendor", "المورّد")}</span>
            <input data-testid="rental-maintenance-vendor" maxLength={180} value={vendorName} onChange={(event) => setVendorName(event.target.value)} className="w-full rounded border p-2 bg-transparent" />
          </label>
          <label className="space-y-1">
            <span>{currencyScale === null ? label(locale, "Expense (minor units, " + currencyCode + ")", "المصروف (وحدة صغرى، " + currencyCode + ")") : label(locale, "Expense (" + currencyCode + ")", "المصروف (" + currencyCode + ")")}</span>
            <input data-testid="rental-maintenance-expense" inputMode="decimal" required value={expenseAmount} onChange={(event) => setExpenseAmount(event.target.value)} className="w-full rounded border p-2 bg-transparent" />
          </label>
          <label className="space-y-1 md:col-span-2">
            <span>{label(locale, "Details", "التفاصيل")}</span>
            <input data-testid="rental-maintenance-description" maxLength={2000} value={description} onChange={(event) => setDescription(event.target.value)} className="w-full rounded border p-2 bg-transparent" />
          </label>
          <div className="md:col-span-2 xl:col-span-4">
            <button data-testid="rental-maintenance-create-submit" type="submit" disabled={!isOnline || busy} className="rounded bg-[#881C2D] px-3 py-2 font-semibold text-white disabled:opacity-50">
              {busy ? label(locale, "Saving…", "جارٍ الحفظ…") : label(locale, "Add maintenance record", "إضافة سجل صيانة")}
            </button>
          </div>
        </form>
      )}

      {!isOnline && <p className="text-xs text-amber-700 dark:text-amber-300">{label(locale, "Connect to the server to view or change maintenance data.", "اتصل بالخادم لعرض بيانات الصيانة أو تعديلها.")}</p>}
      {loading ? <p className="text-xs text-slate-500">{label(locale, "Loading…", "جارٍ التحميل…")}</p> : (
        <div className="space-y-2">
          {items.length === 0 ? <p data-testid="rental-maintenance-empty" className="text-xs text-slate-500">{label(locale, "No maintenance records yet.", "لا توجد سجلات صيانة بعد.")}</p> : items.map((item) => {
            const terminal = item.status === "completed" || item.status === "cancelled";
            const draftExpense = expenseDrafts[item.id] ?? toMajorInput(item.expense_amount_minor, currencyScale);
            const draftMinor = toMinor(draftExpense, currencyScale);
            return (
              <article key={item.id} data-testid={"rental-maintenance-row-" + item.id} data-status={item.status} className="rounded border p-2 space-y-2 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">{item.record_code} · {item.title}</p>
                    <p className="text-slate-500">{typeLabel(item.maintenance_type)} · {statusLabel(item.status)} · {item.maintenance_date}</p>
                    {item.vendor_name && <p className="text-slate-500">{label(locale, "Vendor", "المورّد")}: {item.vendor_name}</p>}
                    {item.description && <p className="text-slate-500">{item.description}</p>}
                    {item.completion_notes && <p className="text-slate-500">{item.completion_notes}</p>}
                  </div>
                  <p data-testid={"rental-maintenance-expense-display-" + item.id} data-expense-minor={item.expense_amount_minor} className="font-semibold tabular-nums">{formatMaintenanceExpense(item.expense_amount_minor, currencyScale, item.currency_code, locale)}</p>
                </div>
                {canManage && !terminal && (
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-1">
                      <span>{currencyScale === null ? label(locale, "Expense minor units", "المصروف بوحدة صغرى") : label(locale, "Expense", "المصروف")}</span>
                      <input data-testid={"rental-maintenance-expense-edit-" + item.id} inputMode="decimal" value={draftExpense} onChange={(event) => setExpenseDrafts((old) => ({ ...old, [item.id]: event.target.value }))} className="w-28 rounded border p-1 bg-transparent" />
                    </label>
                    <button type="button" data-testid={"rental-maintenance-update-" + item.id} disabled={!isOnline || busy || draftMinor === null} onClick={() => { if (draftMinor !== null) void updateRecord(item, { expense_amount_minor: draftMinor }); }} className="rounded border px-2 py-1 disabled:opacity-50">{label(locale, "Save amount", "حفظ المصروف")}</button>
                    {item.status === "planned" && <button type="button" data-testid={"rental-maintenance-start-" + item.id} disabled={!isOnline || busy} onClick={() => void updateRecord(item, { status: "in_progress" })} className="rounded border px-2 py-1 disabled:opacity-50">{label(locale, "Start", "بدء")}</button>}
                    {item.status === "in_progress" && <button type="button" data-testid={"rental-maintenance-complete-" + item.id} disabled={!isOnline || busy} onClick={() => void updateRecord(item, { status: "completed", completion_notes: label(locale, "Completed", "مكتمل") })} className="rounded border px-2 py-1 disabled:opacity-50">{label(locale, "Complete", "إكمال")}</button>}
                    <button type="button" data-testid={"rental-maintenance-edit-" + item.id} disabled={!isOnline || busy} onClick={() => { setEditingId(item.id); setEditDraft({ maintenance_type: item.maintenance_type, title: item.title, maintenance_date: item.maintenance_date, vendor_name: item.vendor_name ?? "", description: item.description ?? "" }); }} className="rounded border px-2 py-1 disabled:opacity-50">{label(locale, "Edit details", "تعديل البيانات")}</button>
                    {confirmCancelId === item.id ? (
                      <>
                        <span role="alert">{label(locale, "Cancelling is permanent.", "الإلغاء نهائي ولا يمكن التراجع عنه.")}</span>
                        <button type="button" data-testid={"rental-maintenance-cancel-confirm-" + item.id} disabled={!isOnline || busy} onClick={() => void updateRecord(item, { status: "cancelled" })} className="rounded border border-rose-400 px-2 py-1 text-rose-700 dark:text-rose-300 disabled:opacity-50">{label(locale, "Confirm cancel", "تأكيد الإلغاء")}</button>
                        <button type="button" onClick={() => setConfirmCancelId(null)} className="rounded border px-2 py-1">{label(locale, "Keep record", "إبقاء السجل")}</button>
                      </>
                    ) : (
                      <button type="button" data-testid={"rental-maintenance-cancel-" + item.id} disabled={!isOnline || busy} onClick={() => setConfirmCancelId(item.id)} className="rounded border px-2 py-1 disabled:opacity-50">{label(locale, "Cancel", "إلغاء")}</button>
                    )}
                  </div>
                )}
                {canManage && !terminal && editingId === item.id && editDraft && (
                  <form
                    data-testid={"rental-maintenance-edit-form-" + item.id}
                    onSubmit={(event) => {
                      event.preventDefault();
                      void updateRecord(item, {
                        maintenance_type: editDraft.maintenance_type,
                        title: editDraft.title.trim(),
                        maintenance_date: editDraft.maintenance_date,
                        vendor_name: editDraft.vendor_name.trim() || null,
                        description: editDraft.description.trim() || null,
                      });
                    }}
                    className="grid grid-cols-1 md:grid-cols-2 gap-2"
                  >
                    <label className="space-y-1">
                      <span>{label(locale, "Type", "النوع")}</span>
                      <select value={editDraft.maintenance_type} onChange={(event) => setEditDraft({ ...editDraft, maintenance_type: event.target.value as RentalMaintenanceType })} className="w-full rounded border p-2 bg-transparent">
                        {TYPES.map((type) => <option key={type} value={type}>{typeLabel(type)}</option>)}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span>{label(locale, "Title", "الوصف المختصر")}</span>
                      <input data-testid={"rental-maintenance-edit-title-" + item.id} required minLength={2} maxLength={180} value={editDraft.title} onChange={(event) => setEditDraft({ ...editDraft, title: event.target.value })} className="w-full rounded border p-2 bg-transparent" />
                    </label>
                    <label className="space-y-1">
                      <span>{label(locale, "Date", "التاريخ")}</span>
                      <input type="date" required value={editDraft.maintenance_date} onChange={(event) => setEditDraft({ ...editDraft, maintenance_date: event.target.value })} className="w-full rounded border p-2 bg-transparent" />
                    </label>
                    <label className="space-y-1">
                      <span>{label(locale, "Vendor", "المورّد")}</span>
                      <input maxLength={180} value={editDraft.vendor_name} onChange={(event) => setEditDraft({ ...editDraft, vendor_name: event.target.value })} className="w-full rounded border p-2 bg-transparent" />
                    </label>
                    <label className="space-y-1 md:col-span-2">
                      <span>{label(locale, "Details", "التفاصيل")}</span>
                      <input maxLength={2000} value={editDraft.description} onChange={(event) => setEditDraft({ ...editDraft, description: event.target.value })} className="w-full rounded border p-2 bg-transparent" />
                    </label>
                    <div className="flex gap-2 md:col-span-2">
                      <button type="submit" data-testid={"rental-maintenance-edit-save-" + item.id} disabled={!isOnline || busy} className="rounded border px-2 py-1 disabled:opacity-50">{label(locale, "Save details", "حفظ البيانات")}</button>
                      <button type="button" onClick={() => setEditingId(null)} className="rounded border px-2 py-1">{label(locale, "Close", "إغلاق")}</button>
                    </div>
                  </form>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
