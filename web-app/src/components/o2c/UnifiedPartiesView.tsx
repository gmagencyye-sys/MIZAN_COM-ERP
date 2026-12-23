import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Edit2,
  Filter,
  Link as LinkIcon,
  Plus,
  RefreshCw,
  Search,
  Users,
} from "lucide-react";
import type { LocaleCode } from "../../domain/i18n";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import type {
  EntityContextData,
  MizanWebApiClient,
  UnifiedPartyItem,
  UnifiedPartyRole,
} from "../../api/mizanApiClient";
import { formatApiError, formatMoneySafe } from "../batch3/Batch3Shared";

interface UnifiedPartiesViewProps {
  readonly locale: LocaleCode;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly entityContext: EntityContextData | null;
  readonly apiClient: MizanWebApiClient;
}

export const UnifiedPartiesView: React.FC<UnifiedPartiesViewProps> = ({
  locale,
  isOnline,
  tenantContext,
  entityContext,
  apiClient,
}) => {
  const isAr = locale === "ar";
  const aeId = tenantContext.accountingEntityId.trim();
  const baseCurrency = entityContext?.base_currency?.code ?? tenantContext.currencyCode ?? "";
  const baseScale = entityContext?.base_currency?.minor_unit_scale ?? tenantContext.currencyScale ?? 2;

  const [parties, setParties] = useState<readonly UnifiedPartyItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | UnifiedPartyRole | "unlinked">("all");

  // Modal / Form state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingParty, setEditingParty] = useState<UnifiedPartyItem | null>(null);

  const [formDisplayName, setFormDisplayName] = useState("");
  const [formCode, setFormCode] = useState("");
  const [formTaxNumber, setFormTaxNumber] = useState("");
  const [formEmail, setFormEmail] = useState("");
  const [formPhone, setFormPhone] = useState("");
  const [formLinkRole, setFormLinkRole] = useState<"" | UnifiedPartyRole>("customer");
  const [formCreditLimit, setFormCreditLimit] = useState("0");
  const [formPaymentTerms, setFormPaymentTerms] = useState("0");
  const [formNotes, setFormNotes] = useState("");
  const [formIsActive, setFormIsActive] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const loadParties = useCallback(async () => {
    if (!aeId || !isOnline) return;
    setLoading(true);
    setFeedback(null);
    try {
      const res = await apiClient.listUnifiedParties(aeId, {
        q: searchQuery.trim() || undefined,
        role: roleFilter === "all" ? undefined : roleFilter,
      });
      if (res.ok && res.data) {
        setParties(res.data.parties);
      } else {
        setFeedback({
          kind: "error",
          text: formatApiError(res, locale),
        });
      }
    } catch {
      setFeedback({
        kind: "error",
        text: isAr ? "حدث خطأ أثناء الاتصال بالخادم" : "Network error loading parties",
      });
    } finally {
      setLoading(false);
    }
  }, [aeId, isOnline, apiClient, searchQuery, roleFilter, locale, isAr]);

  useEffect(() => {
    void loadParties();
  }, [loadParties]);

  const openCreateModal = () => {
    setEditingParty(null);
    setFormDisplayName("");
    setFormCode("");
    setFormTaxNumber("");
    setFormEmail("");
    setFormPhone("");
    setFormLinkRole("customer");
    setFormCreditLimit("0");
    setFormPaymentTerms("0");
    setFormNotes("");
    setFormIsActive(true);
    setShowCreateModal(true);
  };

  const openEditModal = (p: UnifiedPartyItem) => {
    setEditingParty(p);
    setFormDisplayName(p.display_name);
    setFormCode(p.code ?? "");
    setFormTaxNumber(p.tax_number ?? "");
    setFormEmail(p.email ?? "");
    setFormPhone(p.phone ?? "");
    setFormLinkRole(p.party_role ?? "");
    setFormCreditLimit(p.credit_limit_minor ?? "0");
    setFormPaymentTerms(String(p.payment_terms_days ?? 0));
    setFormNotes(p.notes ?? "");
    setFormIsActive(p.is_active ?? true);
    setShowCreateModal(true);
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aeId || !isOnline) return;
    if (!formDisplayName.trim()) {
      setFeedback({
        kind: "error",
        text: isAr ? "الاسم القانوني / التجاري مطلوب" : "Display name is required",
      });
      return;
    }

    const parsedTerms = Number.parseInt(formPaymentTerms, 10);
    const paymentTermsDays = Number.isFinite(parsedTerms) && parsedTerms >= 0 ? parsedTerms : 0;

    setSubmitting(true);
    setFeedback(null);
    try {
      if (editingParty) {
        const payload: Record<string, unknown> = {
          display_name: formDisplayName.trim(),
          tax_number: formTaxNumber.trim() || null,
          phone: formPhone.trim() || null,
          email: formEmail.trim() || null,
          credit_limit_minor: formCreditLimit.trim() || "0",
          payment_terms_days: paymentTermsDays,
          notes: formNotes.trim() || null,
          is_active: formIsActive,
        };
        if (formLinkRole) payload.link_role = formLinkRole;
        if (formCode.trim()) payload.code = formCode.trim();

        const res = await apiClient.updateUnifiedParty(
          aeId,
          editingParty.party_identity_id,
          editingParty.version ?? undefined,
          payload
        );
        if (res.ok) {
          setFeedback({
            kind: "success",
            text: isAr ? "تم تحديث الطرف الموحد بنجاح" : "Party updated successfully",
          });
          setShowCreateModal(false);
          void loadParties();
        } else {
          setFeedback({ kind: "error", text: formatApiError(res, locale) });
        }
      } else {
        const payload: Record<string, unknown> = {
          display_name: formDisplayName.trim(),
          tax_number: formTaxNumber.trim() || null,
          phone: formPhone.trim() || null,
          email: formEmail.trim() || null,
          credit_limit_minor: formCreditLimit.trim() || "0",
          payment_terms_days: paymentTermsDays,
          notes: formNotes.trim() || null,
        };
        if (formLinkRole) payload.link_role = formLinkRole;
        if (formCode.trim()) payload.code = formCode.trim();

        const res = await apiClient.createUnifiedParty(aeId, payload);
        if (res.ok) {
          setFeedback({
            kind: "success",
            text: isAr ? "تم إنشاء الطرف الموحد بنجاح" : "Unified party created successfully",
          });
          setShowCreateModal(false);
          void loadParties();
        } else {
          setFeedback({ kind: "error", text: formatApiError(res, locale) });
        }
      }
    } catch {
      setFeedback({
        kind: "error",
        text: isAr ? "حدث خطأ غير متوقع" : "Unexpected error saving party",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const getRoleBadge = (role: UnifiedPartyRole | null) => {
    switch (role) {
      case "customer":
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300">
            {isAr ? "عميل" : "Customer"}
          </span>
        );
      case "supplier":
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
            {isAr ? "مورد" : "Supplier"}
          </span>
        );
      case "both":
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300">
            {isAr ? "عميل ومورد معاً" : "Both (Cust & Supp)"}
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
            {isAr ? "غير مرتبط" : "Unlinked"}
          </span>
        );
    }
  };

  return (
    <div className="space-y-6" data-testid="unified-parties-view">
      {/* Header */}
      <div className="pb-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="w-5 h-5 text-[#881C2D]" />
            <span>
              {isAr
                ? "سجل الأطراف الموحدة والهوية المشتركة (M06)"
                : "Unified Parties & Counterparty Identity (M06)"}
            </span>
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
            {isAr
              ? "إدارة هوية العملاء والموردين المشتركة، تفادي التكرار، وربط الأدوار المزدوجة برقم ضريبي موحد."
              : "Manage single legal identity for customers & suppliers, avoid duplication, and unify dual-role counterparty links."}
          </p>
        </div>

        <button
          type="button"
          data-testid="create-party-btn"
          onClick={openCreateModal}
          disabled={!isOnline}
          className="min-h-[44px] lg:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#881C2D] text-white text-xs font-semibold shadow hover:bg-[#6e1624] transition disabled:opacity-40"
        >
          <Plus className="w-4 h-4" />
          <span>{isAr ? "إضافة طرف جديد" : "New Unified Party"}</span>
        </button>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          role="alert"
          className={`p-3 rounded-lg text-xs flex items-center gap-2 ${
            feedback.kind === "success"
              ? "bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300"
              : "bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300"
          }`}
        >
          {feedback.kind === "success" ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Filter / Search Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[200px] relative">
          <label htmlFor="party-search-input" className="sr-only">
            {isAr ? "بحث عن طرف" : "Search Party"}
          </label>
          <Search className="w-4 h-4 absolute top-1/2 -translate-y-1/2 start-3 text-slate-400 pointer-events-none" />
          <input
            id="party-search-input"
            type="text"
            data-testid="party-search-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              isAr ? "ابحث بالاسم أو الرقم الضريبي أو الرمز..." : "Search name, tax ID, or code..."
            }
            className="w-full ps-9 pe-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
        </div>

        <div className="flex items-center gap-1.5">
          <label
            htmlFor="party-role-filter"
            className="text-xs text-slate-600 dark:text-slate-400 font-medium"
          >
            <Filter className="w-3.5 h-3.5 inline me-1" />
            {isAr ? "الدور:" : "Role:"}
          </label>
          <select
            id="party-role-filter"
            data-testid="party-role-filter"
            value={roleFilter}
            onChange={(e) =>
              setRoleFilter(e.target.value as "all" | UnifiedPartyRole | "unlinked")
            }
            className="px-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          >
            <option value="all">{isAr ? "جميع الأدوار" : "All Roles"}</option>
            <option value="customer">{isAr ? "عملاء فقط" : "Customers only"}</option>
            <option value="supplier">{isAr ? "موردون فقط" : "Suppliers only"}</option>
            <option value="both">{isAr ? "مزدوج (عميل ومورد)" : "Both (Cust & Supp)"}</option>
            <option value="unlinked">{isAr ? "غير مرتبط" : "Unlinked"}</option>
          </select>
        </div>

        <button
          type="button"
          data-testid="party-refresh-btn"
          disabled={!isOnline || loading}
          onClick={() => void loadParties()}
          className="min-h-[44px] lg:min-h-[36px] inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 text-xs font-semibold disabled:opacity-40"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>{isAr ? "تحديث" : "Refresh"}</span>
        </button>
      </div>

      {/* Directory Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden shadow-sm">
        <div className="p-3 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center text-xs text-slate-500">
          <span>{isAr ? `إجمالي الأطراف: ${parties.length}` : `Total Parties: ${parties.length}`}</span>
          {loading && (
            <span className="animate-pulse">{isAr ? "جاري التحميل..." : "Loading..."}</span>
          )}
        </div>

        {parties.length === 0 ? (
          <div className="p-8 text-center text-slate-500 text-xs">
            <Building2 className="w-8 h-8 mx-auto mb-2 text-slate-400" />
            <p>{isAr ? "لا توجد أطراف موحدة تطابق معايير البحث." : "No unified parties found."}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300">
                  <th className="py-2.5 px-3 text-start font-semibold">
                    {isAr ? "الاسم القانوني / التجاري" : "Display Name"}
                  </th>
                  <th className="py-2.5 px-3 text-start font-semibold">
                    {isAr ? "الرمز" : "Code"}
                  </th>
                  <th className="py-2.5 px-3 text-start font-semibold">
                    {isAr ? "الرقم الضريبي" : "Tax ID"}
                  </th>
                  <th className="py-2.5 px-3 text-start font-semibold">
                    {isAr ? "الدور الفعال" : "Effective Role"}
                  </th>
                  <th className="py-2.5 px-3 text-start font-semibold">
                    {isAr ? "الحد الائتماني / السداد" : "Credit Limit / Terms"}
                  </th>
                  <th className="py-2.5 px-3 text-start font-semibold">
                    {isAr ? "معلومات الاتصال" : "Contact"}
                  </th>
                  <th className="py-2.5 px-3 text-end font-semibold">
                    {isAr ? "إجراءات" : "Actions"}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {parties.map((p) => (
                  <tr
                    key={p.party_identity_id}
                    className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40"
                  >
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {p.display_name}
                      </div>
                      {p.is_active === false && (
                        <div className="text-[11px] text-rose-600">
                          {isAr ? "مؤرشف" : "ARCHIVED"}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono-tabular text-slate-600 dark:text-slate-400">
                      {p.code ?? "—"}
                    </td>
                    <td className="py-2.5 px-3 font-mono-tabular">
                      {p.tax_number ? (
                        <span className="font-semibold">{p.tax_number}</span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3">{getRoleBadge(p.party_role)}</td>
                    <td className="py-2.5 px-3 font-mono-tabular text-[11px]">
                      <div>
                        {formatMoneySafe(p.credit_limit_minor, baseScale, baseCurrency)}
                      </div>
                      <div className="text-slate-400">
                        {isAr ? `${p.payment_terms_days} يوم` : `${p.payment_terms_days}d`}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 font-mono-tabular text-[11px]">
                      <div>{p.phone ?? "—"}</div>
                      <div className="text-slate-400">{p.email ?? "—"}</div>
                    </td>
                    <td className="py-2.5 px-3 text-end">
                      <button
                        type="button"
                        data-testid={`party-edit-btn-${p.party_identity_id}`}
                        onClick={() => openEditModal(p)}
                        className="min-h-[44px] lg:min-h-[30px] inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-[#881C2D] font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                      >
                        <Edit2 className="w-3 h-3" />
                        <span>{isAr ? "تعديل" : "Edit"}</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal for Create / Edit */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl w-full max-w-lg p-6 space-y-4">
            <div className="flex justify-between items-center pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Building2 className="w-4 h-4 text-[#881C2D]" />
                <span>
                  {editingParty
                    ? isAr
                      ? "تعديل بيانات الطرف الموحد"
                      : "Edit Unified Party"
                    : isAr
                      ? "إنشاء طرف موحد جديد (M06)"
                      : "Create Unified Party (M06)"}
                </span>
              </h3>
              <button
                type="button"
                aria-label={isAr ? "إغلاق" : "Close"}
                onClick={() => setShowCreateModal(false)}
                className="min-h-[44px] min-w-[44px] lg:min-h-[32px] lg:min-w-[32px] text-slate-400 hover:text-slate-600 text-lg leading-none"
              >
                ✕
              </button>
            </div>

            <form onSubmit={(e) => void handleFormSubmit(e)} className="space-y-4 text-xs">
              <div>
                <label
                  htmlFor="party-display-name-input"
                  className="block font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  {isAr ? "الاسم القانوني / التجاري *" : "Display Name *"}
                </label>
                <input
                  id="party-display-name-input"
                  type="text"
                  data-testid="party-display-name-input"
                  required
                  value={formDisplayName}
                  onChange={(e) => setFormDisplayName(e.target.value)}
                  placeholder={isAr ? "شركة الأفق للتجارة" : "Horizon Trading Co."}
                  className="w-full px-3 py-2 text-sm rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="party-code-input"
                    className="block font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {isAr ? "الرمز التعريفي" : "Code"}
                  </label>
                  <input
                    id="party-code-input"
                    type="text"
                    data-testid="party-code-input"
                    value={formCode}
                    onChange={(e) => setFormCode(e.target.value)}
                    placeholder="PARTY-001"
                    className="w-full px-3 py-2 text-sm font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label
                    htmlFor="party-tax-number-input"
                    className="block font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {isAr ? "الرقم الضريبي (اختياري)" : "Tax ID (Optional)"}
                  </label>
                  <input
                    id="party-tax-number-input"
                    type="text"
                    data-testid="party-tax-number-input"
                    dir="ltr"
                    value={formTaxNumber}
                    onChange={(e) => setFormTaxNumber(e.target.value)}
                    placeholder={isAr ? "اختياري" : "Optional"}
                    className="w-full px-3 py-2 text-sm font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="party-phone-input"
                    className="block font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {isAr ? "الهاتف" : "Phone"}
                  </label>
                  <input
                    id="party-phone-input"
                    type="text"
                    data-testid="party-phone-input"
                    dir="ltr"
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    placeholder="+..."
                    className="w-full px-3 py-2 text-sm font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label
                    htmlFor="party-email-input"
                    className="block font-semibold text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {isAr ? "البريد الإلكتروني" : "Email"}
                  </label>
                  <input
                    id="party-email-input"
                    type="email"
                    data-testid="party-email-input"
                    dir="ltr"
                    value={formEmail}
                    onChange={(e) => setFormEmail(e.target.value)}
                    placeholder="info@..."
                    className="w-full px-3 py-2 text-sm font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              <div className="p-3 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg space-y-3">
                <div className="font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <LinkIcon className="w-3.5 h-3.5 text-[#881C2D]" />
                  <span>
                    {isAr ? "دور الطرف في المنشأة (M06)" : "Entity Link Role (M06)"}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label
                      htmlFor="party-link-role-select"
                      className="block font-medium text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {isAr ? "الدور" : "Role"}
                    </label>
                    <select
                      id="party-link-role-select"
                      data-testid="party-link-role-select"
                      value={formLinkRole}
                      onChange={(e) =>
                        setFormLinkRole(e.target.value as "" | UnifiedPartyRole)
                      }
                      className="w-full px-2.5 py-1.5 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="">{isAr ? "هوية فقط (غير مرتبط)" : "Identity only"}</option>
                      <option value="customer">{isAr ? "عميل" : "Customer"}</option>
                      <option value="supplier">{isAr ? "مورد" : "Supplier"}</option>
                      <option value="both">{isAr ? "عميل ومورد معاً" : "Both"}</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="party-credit-limit-input"
                      className="block font-medium text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {isAr ? "حد الائتمان (وحدة صغرى)" : "Credit Limit (Minor)"}
                    </label>
                    <input
                      id="party-credit-limit-input"
                      type="text"
                      data-testid="party-credit-limit-input"
                      dir="ltr"
                      inputMode="numeric"
                      value={formCreditLimit}
                      onChange={(e) => setFormCreditLimit(e.target.value)}
                      placeholder="0"
                      className="w-full px-2.5 py-1.5 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="party-payment-terms-input"
                      className="block font-medium text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {isAr ? "أيام السداد" : "Payment Terms (Days)"}
                    </label>
                    <input
                      id="party-payment-terms-input"
                      type="number"
                      min={0}
                      max={3650}
                      data-testid="party-payment-terms-input"
                      dir="ltr"
                      value={formPaymentTerms}
                      onChange={(e) => setFormPaymentTerms(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono-tabular rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                </div>

                {editingParty && (
                  <label className="flex items-center gap-2 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      data-testid="party-active-check"
                      checked={formIsActive}
                      onChange={(e) => setFormIsActive(e.target.checked)}
                      className="rounded border-slate-300 text-[#881C2D] focus:ring-[#881C2D]"
                    />
                    <span>{isAr ? "نشط في هذه المنشأة" : "Active in this entity"}</span>
                  </label>
                )}
              </div>

              <div>
                <label
                  htmlFor="party-notes-input"
                  className="block font-semibold text-slate-700 dark:text-slate-300 mb-1"
                >
                  {isAr ? "ملاحظات" : "Notes"}
                </label>
                <textarea
                  id="party-notes-input"
                  data-testid="party-notes-input"
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="min-h-[44px] lg:min-h-[36px] px-4 py-1.5 rounded border border-slate-300 dark:border-slate-700 font-semibold"
                >
                  {isAr ? "إلغاء" : "Cancel"}
                </button>
                <button
                  type="submit"
                  data-testid="party-save-btn"
                  disabled={submitting}
                  className="min-h-[44px] lg:min-h-[36px] px-5 py-1.5 rounded bg-[#881C2D] text-white font-semibold hover:bg-[#6e1624] disabled:opacity-50"
                >
                  {submitting
                    ? isAr
                      ? "جاري الحفظ..."
                      : "Saving..."
                    : isAr
                      ? "حفظ الطرف"
                      : "Save Party"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
