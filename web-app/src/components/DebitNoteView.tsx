import React, { useMemo, useState } from "react";
import { FileCheck2, Send } from "lucide-react";
import type {
  EntityContextData,
  P2pSupplier,
  P2pSupplierInvoice,
} from "../api/mizanApiClient";
import type { Dictionary, LocaleCode } from "../domain/i18n";
import { validatePureFinancialDebitNotePayload } from "../domain/monetary";
import type { ActiveTenantContext } from "../domain/onlineOnlyGuard";

interface DebitNoteViewProps {
  readonly locale: LocaleCode;
  readonly dict: Dictionary;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly suppliers?: readonly P2pSupplier[];
  readonly supplierInvoices?: readonly P2pSupplierInvoice[];
  readonly ledgerAccounts?: EntityContextData["ledger_accounts"];
  readonly onPostDebitNote: (payload: Record<string, unknown>) => Promise<string>;
}

export const DebitNoteView: React.FC<DebitNoteViewProps> = ({
  locale,
  dict,
  isOnline,
  tenantContext,
  suppliers = [],
  supplierInvoices = [],
  ledgerAccounts = [],
  onPostDebitNote,
}) => {
  const isAr = locale === "ar";
  const [partyLinkId, setPartyLinkId] = useState("");
  const [supplierInvoiceId, setSupplierInvoiceId] = useState("");
  const [apAccountId, setApAccountId] = useState("");
  const [offsetAccountId, setOffsetAccountId] = useState("");
  const [amountMinor, setAmountMinor] = useState("");
  const [issueDate, setIssueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const activeSuppliers = useMemo(
    () => suppliers.filter((s) => s.is_active !== false && s.supplier_status !== "closed"),
    [suppliers]
  );

  const filteredInvoices = useMemo(
    () =>
      partyLinkId
        ? supplierInvoices.filter((inv) => inv.party_link_id === partyLinkId)
        : supplierInvoices,
    [partyLinkId, supplierInvoices]
  );

  const apAccounts = useMemo(
    () =>
      ledgerAccounts.filter(
        (acc) => acc.is_postable && acc.account_class === "liability"
      ),
    [ledgerAccounts]
  );

  const offsetAccounts = useMemo(
    () => ledgerAccounts.filter((acc) => acc.is_postable && acc.id !== apAccountId),
    [apAccountId, ledgerAccounts]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) return;

    if (!tenantContext.currencyCode) {
      setStatusMessage("ENTITY_BASE_CURRENCY_REQUIRED: Sync /context before posting.");
      return;
    }
    if (!partyLinkId || !apAccountId || !offsetAccountId) {
      setStatusMessage(
        isAr
          ? "يرجى اختيار المورد وحساب الذمم الدائنة وحساب التسوية المقابل."
          : "Select supplier, AP control account, and offset account before posting."
      );
      return;
    }

    const raw = {
      party_link_id: partyLinkId,
      supplier_invoice_id: supplierInvoiceId || undefined,
      fiscal_period_id: tenantContext.fiscalPeriodId,
      issue_date: issueDate,
      currency_code: tenantContext.currencyCode,
      exchange_rate: "1",
      amount_minor: amountMinor,
      ap_account_id: apAccountId,
      offset_account_id: offsetAccountId,
      reason,
    };

    const validated = validatePureFinancialDebitNotePayload(raw);
    if (!validated.ok) {
      setStatusMessage(`422 Validation Error: ${validated.errors.join(", ")}`);
      return;
    }

    setSubmitting(true);
    try {
      const response = await onPostDebitNote(validated.payload as unknown as Record<string, unknown>);
      setStatusMessage(response);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-slate-200 dark:border-slate-800">
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          {dict.debitNoteHeading}
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          {dict.debitNoteSubtitle}
        </p>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
        <div className="flex items-start gap-3 p-3 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300">
          <FileCheck2 className="w-4 h-4 text-[#155E59] shrink-0 mt-0.5" />
          <span>{dict.pureFinancialInvariantNote}</span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {isAr ? "المورد *" : "Supplier *"}
              </label>
              <select
                data-testid="debit-note-supplier-select"
                required
                value={partyLinkId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setPartyLinkId(nextId);
                  setSupplierInvoiceId("");
                  const picked = activeSuppliers.find((s) => s.id === nextId);
                  if (picked) {
                    const defaultAp = picked.ap_account_id || picked.control_account_id;
                    if (defaultAp && apAccounts.some((a) => a.id === defaultAp)) {
                      setApAccountId(defaultAp);
                    }
                  }
                }}
                className="w-full min-h-[44px] px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">
                  {activeSuppliers.length > 0
                    ? isAr
                      ? "— اختر المورد —"
                      : "— Select Supplier —"
                    : isAr
                      ? "— لا يوجد موردون محمّلون —"
                      : "— No Suppliers Loaded —"}
                </option>
                {activeSuppliers.map((sup) => (
                  <option key={sup.id} value={sup.id}>
                    {sup.code} — {sup.display_name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {isAr ? "فاتورة المورد المرجعية (اختياري)" : "Reference Supplier Invoice (Optional)"}
              </label>
              <select
                data-testid="debit-note-invoice-select"
                value={supplierInvoiceId}
                onChange={(e) => setSupplierInvoiceId(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">
                  {isAr ? "— بدون ربط بفاتورة محددة —" : "— Unlinked (Supplier-Level) —"}
                </option>
                {filteredInvoices.map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.document_number} ({inv.currency_code} · {inv.issue_date})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {isAr ? "تاريخ الإشعار" : "Issue Date"}
              </label>
              <input
                type="date"
                dir="ltr"
                required
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-xs font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {isAr ? "حساب الذمم الدائنة (AP Control) *" : "AP Control Account *"}
              </label>
              <select
                data-testid="debit-note-ap-account-select"
                required
                value={apAccountId}
                onChange={(e) => setApAccountId(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">
                  {apAccounts.length > 0
                    ? isAr
                      ? "— اختر حساب الذمم الدائنة —"
                      : "— Select AP Account —"
                    : isAr
                      ? "— لا توجد حسابات التزامات مرحّلة —"
                      : "— Sync Context for Accounts —"}
                </option>
                {apAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.code} — {acc.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {isAr ? "حساب التسوية المقابل *" : "Offset Account *"}
              </label>
              <select
                data-testid="debit-note-offset-account-select"
                required
                value={offsetAccountId}
                onChange={(e) => setOffsetAccountId(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">
                  {offsetAccounts.length > 0
                    ? isAr
                      ? "— اختر الحساب المقابل —"
                      : "— Select Offset Account —"
                    : isAr
                      ? "— لا توجد حسابات متاحة —"
                      : "— Sync Context for Accounts —"}
                </option>
                {offsetAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.code} — {acc.name} ({acc.account_class})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                {isAr
                  ? `المبلغ بالوحدات الصغرى (${tenantContext.currencyCode ?? "—"})`
                  : `Amount in Minor Units (${tenantContext.currencyCode ?? "—"})`}
              </label>
              <input
                type="text"
                dir="ltr"
                inputMode="numeric"
                required
                value={amountMinor}
                onChange={(e) => setAmountMinor(e.target.value)}
                placeholder="15000"
                className="w-full min-h-[44px] px-3 py-2 text-xs font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {isAr ? "سبب إشعار المدين المالي" : "Financial Adjustment Reason"}
            </label>
            <input
              type="text"
              required
              minLength={3}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                isAr
                  ? "خصم تجاري لاحق / تسوية فروقات أسعار بدون حركة مخزنية"
                  : "Post-invoice commercial rebate / price adjustment (no inventory movement)"
              }
              className="w-full min-h-[44px] px-3 py-2 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div className="flex items-center justify-end">
            <button
              type="submit"
              disabled={!isOnline || submitting}
              className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-md bg-[#155E59] hover:bg-[#0F4C48] disabled:opacity-40 text-white text-xs font-medium whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{dict.postDebitNoteBtn}</span>
            </button>
          </div>
        </form>

        {statusMessage && (
          <div className="p-3 rounded-md bg-slate-100 dark:bg-slate-800 text-xs font-mono-tabular text-slate-800 dark:text-slate-200">
            {statusMessage}
          </div>
        )}
      </div>
    </div>
  );
};
