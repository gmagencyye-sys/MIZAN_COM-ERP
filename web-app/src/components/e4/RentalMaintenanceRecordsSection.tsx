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
import { formatMinorBigInt } from "../../domain/monetary";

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
  const [maintenanceDate, setMaintenanceDate] = useState(new Date().toISOString().slice(0, 10));
  const [vendorName, setVendorName] = useState("");
  const [description, setDescription] = useState("");
  const [expenseAmountMinor, setExpenseAmountMinor] = useState("0");
  const [expenseDrafts, setExpenseDrafts] = useState<Record<string, string>>({});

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
    if (!/^[0-9]+$/.test(expenseAmountMinor.trim())) {
      setError(label(locale, "Expense must be a non-negative minor-unit integer.", "يجب إدخال المصروف كعدد صحيح غير سالب بوحدة العملة الصغرى."));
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
      expense_amount_minor: expenseAmountMinor.trim(),
    };
    try {
      const result = await apiClient.createRentalMaintenanceRecord(accountingEntityId, contractId, payload);
      if (!result.ok) throw new Error(result.errorMessage ?? label(locale, "Could not save maintenance record.", "تعذر حفظ سجل الصيانة."));
      setRecordCode("");
      setTitle("");
      setVendorName("");
      setDescription("");
      setExpenseAmountMinor("0");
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
            <span>{label(locale, "Expense (minor units, " + currencyCode + ")", "المصروف (وحدة صغرى، " + currencyCode + ")")}</span>
            <input data-testid="rental-maintenance-expense" inputMode="numeric" pattern="[0-9]+" required value={expenseAmountMinor} onChange={(event) => setExpenseAmountMinor(event.target.value)} className="w-full rounded border p-2 bg-transparent" />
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
            const draftExpense = expenseDrafts[item.id] ?? item.expense_amount_minor;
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
                      <span>{label(locale, "Expense minor units", "المصروف بوحدة صغرى")}</span>
                      <input data-testid={"rental-maintenance-expense-edit-" + item.id} inputMode="numeric" pattern="[0-9]+" value={draftExpense} onChange={(event) => setExpenseDrafts((old) => ({ ...old, [item.id]: event.target.value }))} className="w-28 rounded border p-1 bg-transparent" />
                    </label>
                    <button type="button" data-testid={"rental-maintenance-update-" + item.id} disabled={!isOnline || busy || !/^[0-9]+$/.test(draftExpense)} onClick={() => void updateRecord(item, { expense_amount_minor: draftExpense })} className="rounded border px-2 py-1 disabled:opacity-50">{label(locale, "Save amount", "حفظ المصروف")}</button>
                    {item.status === "planned" && <button type="button" data-testid={"rental-maintenance-start-" + item.id} disabled={!isOnline || busy} onClick={() => void updateRecord(item, { status: "in_progress" })} className="rounded border px-2 py-1 disabled:opacity-50">{label(locale, "Start", "بدء")}</button>}
                    {item.status === "in_progress" && <button type="button" data-testid={"rental-maintenance-complete-" + item.id} disabled={!isOnline || busy} onClick={() => void updateRecord(item, { status: "completed", completion_notes: label(locale, "Completed", "مكتمل") })} className="rounded border px-2 py-1 disabled:opacity-50">{label(locale, "Complete", "إكمال")}</button>}
                    <button type="button" data-testid={"rental-maintenance-cancel-" + item.id} disabled={!isOnline || busy} onClick={() => void updateRecord(item, { status: "cancelled" })} className="rounded border px-2 py-1 disabled:opacity-50">{label(locale, "Cancel", "إلغاء")}</button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
