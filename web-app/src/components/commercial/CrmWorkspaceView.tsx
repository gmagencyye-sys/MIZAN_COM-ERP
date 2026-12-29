import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  MizanWebApiClient,
  E3CrmLead,
  E3CrmOpportunity,
  EntityContextData,
  O2cCustomer,
} from "../../api/mizanApiClient";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import type { LocaleCode } from "../../domain/i18n";

interface CrmWorkspaceViewProps {
  readonly locale: LocaleCode;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly entityContext: EntityContextData | null;
  readonly apiClient: MizanWebApiClient;
  readonly customers: readonly O2cCustomer[];
}

export function createCrmRequestGuard() {
  let generation = 0;
  return {
    begin: () => ++generation,
    invalidate: () => {
      generation += 1;
    },
    isCurrent: (requestGeneration: number) => requestGeneration === generation,
  };
}

function formatMinorAmount(raw: string, scale: number | null, currency: string): string {
  try {
    const value = BigInt(raw);
    if (scale === null || !Number.isInteger(scale) || scale < 0) {
      return raw + " " + currency + " (minor)";
    }
    const factor = 10n ** BigInt(scale);
    const whole = value / factor;
    const fraction = value % factor;
    const fractionText = scale > 0 ? "." + fraction.toString().padStart(scale, "0") : "";
    return whole.toLocaleString("en-US") + fractionText + " " + currency;
  } catch {
    return raw + " " + currency;
  }
}

export const CrmWorkspaceView: React.FC<CrmWorkspaceViewProps> = ({
  locale,
  isOnline,
  tenantContext,
  entityContext,
  apiClient,
  customers,
}) => {
  const isAr = locale === "ar";
  const aeId = tenantContext.accountingEntityId.trim();
  const baseCurrency = entityContext?.base_currency?.code ?? tenantContext.currencyCode ?? "";
  const currencyOptions = useMemo<ReadonlyArray<{
    readonly code: string;
    readonly name: string;
    readonly minor_unit_scale: number | null;
  }>>(() => {
    if (entityContext?.currencies?.length) return entityContext.currencies;
    const scale = entityContext?.base_currency?.minor_unit_scale ?? tenantContext.currencyScale;
    return baseCurrency ? [{ code: baseCurrency, name: baseCurrency, minor_unit_scale: scale }] : [];
  }, [entityContext?.currencies, entityContext?.base_currency?.minor_unit_scale, tenantContext.currencyScale, baseCurrency]);

  const [leads, setLeads] = useState<readonly E3CrmLead[]>([]);
  const [opportunities, setOpportunities] = useState<readonly E3CrmOpportunity[]>([]);
  const [dataEntityId, setDataEntityId] = useState(aeId);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [leadCode, setLeadCode] = useState("");
  const [contactName, setContactName] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [opportunityTitle, setOpportunityTitle] = useState("");
  const [expectedValueMinor, setExpectedValueMinor] = useState("");
  const [probabilityBps, setProbabilityBps] = useState("5000");
  const [currencyCode, setCurrencyCode] = useState(baseCurrency);
  const [selectedLeadId, setSelectedLeadId] = useState("");
  const [selectedPartyLinkId, setSelectedPartyLinkId] = useState("");
  const [leadEdits, setLeadEdits] = useState<Record<string, { contact_name: string; organization_name: string; stage: string; existing_party_link_id: string; new_party_name: string }>>({});
  const [opportunityEdits, setOpportunityEdits] = useState<Record<string, { title: string; stage: string }>>({});

  const canRead = tenantContext.actorPermissions.includes("crm_lead.read") && tenantContext.actorPermissions.includes("crm_opportunity.read");
  const canCreate = tenantContext.actorPermissions.includes("crm_lead.create") && tenantContext.actorPermissions.includes("crm_opportunity.create");
  const canUpdateLead = tenantContext.actorPermissions.includes("crm_lead.update");
  const canConvertLead = tenantContext.actorPermissions.includes("crm_lead.convert");
  const canUpdateOpportunity = tenantContext.actorPermissions.includes("crm_opportunity.update");
  const canCloseOpportunity = tenantContext.actorPermissions.includes("crm_opportunity.close");
  const activeCustomers = useMemo(
    () => customers.filter((customer) => customer.is_active && (customer.party_role === "customer" || customer.party_role === "both")),
    [customers]
  );
  const requestGuardRef = useRef(createCrmRequestGuard());
  const activeAeIdRef = useRef(aeId);
  activeAeIdRef.current = aeId;
  const visibleLeads = dataEntityId === aeId ? leads : [];
  const visibleOpportunities = dataEntityId === aeId ? opportunities : [];
  const leadById = useMemo(() => new Map(visibleLeads.map((lead) => [lead.id, lead])), [visibleLeads]);
  const customerById = useMemo(() => new Map(activeCustomers.map((customer) => [customer.id, customer])), [activeCustomers]);

  useEffect(() => {
    const available = currencyOptions.map((currency) => currency.code);
    if (baseCurrency && available.includes(baseCurrency) && !available.includes(currencyCode)) {
      setCurrencyCode(baseCurrency);
    } else if (!available.includes(currencyCode)) {
      setCurrencyCode(available[0] ?? "");
    }
  }, [baseCurrency, currencyOptions, currencyCode]);

  const refresh = useCallback(async () => {
    const requestAeId = aeId;
    const requestGeneration = requestGuardRef.current.begin();
    const isCurrent = () =>
      requestGuardRef.current.isCurrent(requestGeneration) &&
      activeAeIdRef.current === requestAeId;

    setLeads([]);
    setOpportunities([]);
    setDataEntityId(requestAeId);

    if (!requestAeId || !isOnline || !canRead) {
      if (isCurrent()) {
        setLoading(false);
        if (!isOnline) {
          setError(isAr ? "يلزم الاتصال بالإنترنت لعرض بيانات CRM." : "An online connection is required to view CRM data.");
        } else if (!canRead) {
          setError(isAr ? "لا تملك صلاحية قراءة بيانات CRM." : "You do not have permission to read CRM data.");
        }
      }
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const [leadResult, opportunityResult] = await Promise.all([
        apiClient.listCrmLeads(requestAeId),
        apiClient.listCrmOpportunities(requestAeId),
      ]);
      if (!isCurrent()) return;
      if (!leadResult.ok || !leadResult.data) {
        throw new Error(leadResult.errorMessage ?? (isAr ? "تعذر تحميل العملاء المحتملين." : "Could not load CRM leads."));
      }
      if (!opportunityResult.ok || !opportunityResult.data) {
        throw new Error(opportunityResult.errorMessage ?? (isAr ? "تعذر تحميل الفرص." : "Could not load CRM opportunities."));
      }
      setLeads(Array.isArray(leadResult.data.items) ? leadResult.data.items : []);
      setOpportunities(Array.isArray(opportunityResult.data.items) ? opportunityResult.data.items : []);
      setDataEntityId(requestAeId);
    } catch (err) {
      if (isCurrent()) {
        setError(err instanceof Error ? err.message : (isAr ? "تعذر تحميل بيانات CRM." : "Could not load CRM data."));
      }
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [aeId, apiClient, isOnline, canRead, isAr]);

  useEffect(() => {
    void refresh();
    return () => requestGuardRef.current.invalidate();
  }, [refresh]);

  useEffect(() => {
    setBusy(false);
    setError(null);
    setNotice(null);
    setLeads([]);
    setOpportunities([]);
    setDataEntityId(aeId);
    setContactName("");
    setOrganizationName("");
    setOpportunityTitle("");
    setExpectedValueMinor("");
    setSelectedLeadId("");
    setSelectedPartyLinkId("");
  }, [aeId]);

  const handleUpdateLead = async (lead: E3CrmLead) => {
    const edit = leadEdits[lead.id] ?? { contact_name: lead.contact_name, organization_name: lead.organization_name ?? "", stage: lead.stage, existing_party_link_id: "", new_party_name: "" };
    setBusy(true); setError(null); setNotice(null);
    try {
      const result = await apiClient.updateCrmLead(aeId, lead.id, {
        contact_name: edit.contact_name.trim(),
        organization_name: edit.organization_name.trim() || null,
        ...(edit.stage !== lead.stage && edit.stage !== "converted" ? { stage: edit.stage as "new" | "qualified" | "disqualified" } : {}),
      }, lead.version ?? 1);
      if (!result.ok) throw new Error(result.errorMessage ?? "Could not update CRM lead.");
      setNotice(isAr ? "تم تحديث العميل المحتمل." : "CRM lead updated.");
      await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not update CRM lead."); }
    finally { setBusy(false); }
  };

  const handleConvertLead = async (lead: E3CrmLead) => {
    const edit = leadEdits[lead.id] ?? { contact_name: lead.contact_name, organization_name: lead.organization_name ?? "", stage: lead.stage, existing_party_link_id: "", new_party_name: "" };
    if (!edit.existing_party_link_id && edit.new_party_name.trim().length < 2) {
      setError(isAr ? "اختر عميلاً قائماً أو أدخل اسم الطرف الجديد." : "Choose an existing customer or enter a new party name.");
      return;
    }
    setBusy(true); setError(null); setNotice(null);
    try {
      const result = await apiClient.convertCrmLead(aeId, lead.id, edit.existing_party_link_id
        ? { existing_party_link_id: edit.existing_party_link_id }
        : { new_party: { display_name: edit.new_party_name.trim(), ...(baseCurrency ? { currency_code: baseCurrency } : {}) } },
      lead.version ?? 1);
      if (!result.ok) throw new Error(result.errorMessage ?? "Could not convert CRM lead.");
      setNotice(isAr ? "تم تحويل العميل المحتمل ذرياً إلى عميل." : "CRM lead converted atomically to a customer.");
      await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not convert CRM lead."); }
    finally { setBusy(false); }
  };

  const handleUpdateOpportunity = async (opportunity: E3CrmOpportunity) => {
    const edit = opportunityEdits[opportunity.id] ?? { title: opportunity.title, stage: opportunity.stage };
    setBusy(true); setError(null); setNotice(null);
    try {
      const result = await apiClient.updateCrmOpportunity(aeId, opportunity.id, {
        title: edit.title.trim(),
        ...(edit.stage !== opportunity.stage ? { stage: edit.stage as "discovery" | "proposal" | "negotiation" } : {}),
      }, opportunity.version ?? 1);
      if (!result.ok) throw new Error(result.errorMessage ?? "Could not update CRM opportunity.");
      setNotice(isAr ? "تم تحديث الفرصة." : "CRM opportunity updated.");
      await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not update CRM opportunity."); }
    finally { setBusy(false); }
  };

  const handleCloseOpportunity = async (opportunity: E3CrmOpportunity, target: "won" | "lost") => {
    setBusy(true); setError(null); setNotice(null);
    try {
      const result = await apiClient.closeCrmOpportunity(aeId, opportunity.id, target, opportunity.version ?? 1);
      if (!result.ok) throw new Error(result.errorMessage ?? "Could not close CRM opportunity.");
      setNotice(isAr ? (target === "won" ? "تم إغلاق الفرصة كمكسب." : "تم إغلاق الفرصة كخسارة.") : `Opportunity closed as ${target}.`);
      await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not close CRM opportunity."); }
    finally { setBusy(false); }
  };

  const handleCreateLead = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const requestAeId = aeId;
    if (!isOnline || !requestAeId) {
      setError(isAr ? "اختر منشأة متصلة بالإنترنت أولاً." : "Select an online accounting entity first.");
      return;
    }
    if (!canCreate) {
      setError(isAr ? "لا تملك صلاحية إنشاء عميل محتمل." : "You do not have permission to create a lead.");
      return;
    }
    if (contactName.trim().length < 2) {
      setError(isAr ? "اسم جهة الاتصال مطلوب." : "Contact name is required.");
      return;
    }
    setBusy(true);
    try {
      const result = await apiClient.createCrmLead(requestAeId, {
        ...(leadCode.trim() ? { lead_code: leadCode.trim() } : {}),
        contact_name: contactName.trim(),
        ...(organizationName.trim() ? { organization_name: organizationName.trim() } : {}),
      });
      if (activeAeIdRef.current !== requestAeId) return;
      if (!result.ok || !result.data) {
        throw new Error(result.errorMessage ?? (isAr ? "تعذر إنشاء العميل المحتمل." : "Could not create the lead."));
      }
      setContactName("");
      setOrganizationName("");
      setLeadCode("");
      setNotice(isAr ? "تم إنشاء العميل المحتمل وتسجيل حدث التدقيق." : "Lead created and audit event recorded.");
      await refresh();
    } catch (err) {
      if (activeAeIdRef.current === requestAeId) {
        setError(err instanceof Error ? err.message : (isAr ? "تعذر إنشاء العميل المحتمل." : "Could not create the lead."));
      }
    } finally {
      if (activeAeIdRef.current === requestAeId) setBusy(false);
    }
  };

  const handleCreateOpportunity = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const requestAeId = aeId;
    if (!isOnline || !requestAeId) {
      setError(isAr ? "اختر منشأة متصلة بالإنترنت أولاً." : "Select an online accounting entity first.");
      return;
    }
    if (!canCreate) {
      setError(isAr ? "لا تملك صلاحية إنشاء فرصة." : "You do not have permission to create an opportunity.");
      return;
    }
    if (opportunityTitle.trim().length < 2) {
      setError(isAr ? "عنوان الفرصة مطلوب." : "Opportunity title is required.");
      return;
    }
    if (!/^(0|[1-9][0-9]*)$/.test(expectedValueMinor.trim())) {
      setError(isAr ? "القيمة المتوقعة يجب أن تكون عدداً صحيحاً بوحدات العملة الصغرى." : "Expected value must be a non-negative integer in minor currency units.");
      return;
    }
    const probability = Number(probabilityBps.trim());
    if (!Number.isInteger(probability) || probability < 0 || probability > 10000) {
      setError(isAr ? "احتمال الإغلاق يجب أن يكون بين 0 و10000 نقطة أساس." : "Probability must be an integer from 0 to 10,000 basis points.");
      return;
    }
    if (!currencyCode) {
      setError(isAr ? "لا توجد عملة محددة للمنشأة." : "No entity currency is configured.");
      return;
    }
    const leadExists = visibleLeads.some((lead) => lead.id === selectedLeadId);
    if (selectedLeadId && !leadExists) {
      setError(isAr ? "العميل المحتمل المحدد لا ينتمي إلى المنشأة النشطة." : "The selected lead does not belong to the active entity.");
      return;
    }
    const partyExists = activeCustomers.some((customer) => customer.id === selectedPartyLinkId);
    if (selectedPartyLinkId && !partyExists) {
      setError(isAr ? "الطرف المحدد لا ينتمي إلى المنشأة النشطة." : "The selected party does not belong to the active entity.");
      return;
    }

    setBusy(true);
    try {
      const result = await apiClient.createCrmOpportunity(requestAeId, {
        title: opportunityTitle.trim(),
        currency_code: currencyCode,
        expected_value_minor: expectedValueMinor.trim(),
        probability_bps: probability,
        ...(selectedLeadId ? { lead_id: selectedLeadId } : {}),
        ...(selectedPartyLinkId ? { party_link_id: selectedPartyLinkId } : {}),
      });
      if (activeAeIdRef.current !== requestAeId) return;
      if (!result.ok || !result.data) {
        throw new Error(result.errorMessage ?? (isAr ? "تعذر إنشاء الفرصة." : "Could not create the opportunity."));
      }
      setOpportunityTitle("");
      setExpectedValueMinor("");
      setNotice(isAr ? "تم إنشاء الفرصة وتسجيل حدث التدقيق." : "Opportunity created and audit event recorded.");
      await refresh();
    } catch (err) {
      if (activeAeIdRef.current === requestAeId) {
        setError(err instanceof Error ? err.message : (isAr ? "تعذر إنشاء الفرصة." : "Could not create the opportunity."));
      }
    } finally {
      if (activeAeIdRef.current === requestAeId) setBusy(false);
    }
  };

  const formatOpportunityValue = (opportunity: E3CrmOpportunity) =>
    formatMinorAmount(
      opportunity.expected_value_minor,
      currencyOptions.find((currency) => currency.code === opportunity.currency_code)?.minor_unit_scale ??
        (opportunity.currency_code === baseCurrency ? entityContext?.base_currency?.minor_unit_scale ?? tenantContext.currencyScale : null),
      opportunity.currency_code
    );

  return (
    <section className="space-y-5" dir={isAr ? "rtl" : "ltr"} data-testid="e3-crm-workspace" data-can-update-lead={canUpdateLead ? "true" : "false"} data-can-convert-lead={canConvertLead ? "true" : "false"} data-can-update-opportunity={canUpdateOpportunity ? "true" : "false"} data-can-close-opportunity={canCloseOpportunity ? "true" : "false"}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            {isAr ? "إدارة علاقات العملاء (CRM)" : "Customer Relationship Management"}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            {isAr
              ? "متابعة العملاء المحتملين والفرص التجارية. القيم المتوقعة تقديرات لمسار المبيعات وليست إيراداً مرحّلاً."
              : "Track leads and opportunities. Expected values are sales-pipeline estimates, not posted revenue."}
          </p>
        </div>
        <button type="button" onClick={() => void refresh()} disabled={loading || busy || !isOnline || !canRead}
          className="min-h-[40px] rounded-md border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-50 dark:border-slate-700"
          data-testid="crm-refresh">
          {isAr ? "تحديث" : "Refresh"}
        </button>
      </header>

      {!aeId && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          {isAr ? "اختر منشأة محاسبية للمتابعة." : "Select an accounting entity to continue."}
        </div>
      )}
      {!canRead && (
        <div className="rounded-lg border border-slate-200 p-3 text-sm text-slate-700 dark:border-slate-800 dark:text-slate-300" data-testid="crm-readonly">
          {isAr ? "عرض بيانات CRM يتطلب صلاحية قراءة هوية الطرف." : "Viewing CRM data requires crm_lead.read and crm_opportunity.read."}
        </div>
      )}
      {!canCreate && (
        <div className="rounded-lg border border-slate-200 p-3 text-sm text-slate-700 dark:border-slate-800 dark:text-slate-300" data-testid="crm-create-readonly">
          {isAr ? "يمكنك الاستعراض، لكن الإنشاء يتطلب صلاحيات CRM الإدارية." : "You can view CRM records, but creation requires CRM administrator permissions."}
        </div>
      )}
      {!isOnline && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200" data-testid="crm-online-only">
          {isAr ? "CRM يعمل عبر الاتصال المباشر بالخادم فقط." : "CRM requires a live connection to the central server."}
        </div>
      )}
      {error && <div role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">{error}</div>}
      {notice && <div role="status" aria-live="polite" className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">{notice}</div>}

      {canCreate && (
        <div className="grid gap-4 xl:grid-cols-2">
          <form onSubmit={handleCreateLead} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950" data-testid="crm-create-lead-form">
            <h2 className="font-semibold text-slate-900 dark:text-slate-100">{isAr ? "إضافة عميل محتمل" : "Add a Lead"}</h2>
            <label className="grid gap-1 text-sm">
              <span>{isAr ? "رمز العميل (اختياري)" : "Lead Code (optional)"}</span>
              <input value={leadCode} onChange={(event) => setLeadCode(event.target.value)} maxLength={40}
                data-testid="crm-lead-code"
                className="min-h-[42px] rounded-md border border-slate-300 bg-transparent px-3" />
            </label>
            <label className="grid gap-1 text-sm">
              <span>{isAr ? "اسم جهة الاتصال" : "Contact Name"}</span>
              <input value={contactName} onChange={(event) => setContactName(event.target.value)} required minLength={2} maxLength={160}
                data-testid="crm-contact-name"
                className="min-h-[42px] rounded-md border border-slate-300 bg-transparent px-3" />
            </label>
            <label className="grid gap-1 text-sm">
              <span>{isAr ? "المنظمة (اختياري)" : "Organization (optional)"}</span>
              <input value={organizationName} onChange={(event) => setOrganizationName(event.target.value)} maxLength={160}
                data-testid="crm-organization-name"
                className="min-h-[42px] rounded-md border border-slate-300 bg-transparent px-3" />
            </label>
            <button type="submit" disabled={busy || loading || !isOnline || !aeId}
              data-testid="crm-create-lead-submit"
              className="min-h-[42px] rounded-md bg-[#881C2D] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {busy ? (isAr ? "جارٍ الحفظ..." : "Saving...") : (isAr ? "حفظ العميل المحتمل" : "Save Lead")}
            </button>
          </form>

          <form onSubmit={handleCreateOpportunity} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950" data-testid="crm-create-opportunity-form">
            <h2 className="font-semibold text-slate-900 dark:text-slate-100">{isAr ? "إضافة فرصة تجارية" : "Add an Opportunity"}</h2>
            <label className="grid gap-1 text-sm">
              <span>{isAr ? "عنوان الفرصة" : "Opportunity Title"}</span>
              <input value={opportunityTitle} onChange={(event) => setOpportunityTitle(event.target.value)} required minLength={2} maxLength={160}
                data-testid="crm-opportunity-title"
                className="min-h-[42px] rounded-md border border-slate-300 bg-transparent px-3" />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-sm">
                <span>{isAr ? "العميل المحتمل (اختياري)" : "Lead (optional)"}</span>
                <select value={selectedLeadId} onChange={(event) => setSelectedLeadId(event.target.value)}
                  data-testid="crm-opportunity-lead"
                  className="min-h-[42px] rounded-md border border-slate-300 bg-transparent px-3 dark:border-slate-700">
                  <option value="">{isAr ? "بدون ربط" : "No link"}</option>
                  {visibleLeads.map((lead) => <option key={lead.id} value={lead.id}>{lead.lead_code} — {lead.contact_name}</option>)}
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                <span>{isAr ? "العميل (اختياري)" : "Customer (optional)"}</span>
                <select value={selectedPartyLinkId} onChange={(event) => setSelectedPartyLinkId(event.target.value)}
                  data-testid="crm-opportunity-customer"
                  className="min-h-[42px] rounded-md border border-slate-300 bg-transparent px-3 dark:border-slate-700">
                  <option value="">{isAr ? "بدون ربط" : "No link"}</option>
                  {activeCustomers.map((customer) => <option key={customer.id} value={customer.id}>{customer.code ?? customer.id.slice(0, 8)} — {customer.display_name}</option>)}
                </select>
              </label>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-sm">
                <span>{isAr ? "العملة" : "Currency"}</span>
                <select value={currencyCode} onChange={(event) => setCurrencyCode(event.target.value)} required
                  data-testid="crm-opportunity-currency"
                  className="min-h-[42px] rounded-md border border-slate-300 bg-transparent px-3 dark:border-slate-700">
                  <option value="">{isAr ? "اختر العملة" : "Select currency"}</option>
                  {currencyOptions.map((currency) => <option key={currency.code} value={currency.code}>{currency.code} — {currency.name}</option>)}
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                <span>{isAr ? "احتمال الإغلاق (نقاط أساس)" : "Win Probability (basis points)"}</span>
                <input value={probabilityBps} onChange={(event) => setProbabilityBps(event.target.value)} inputMode="numeric" pattern="([0-9]|[1-9][0-9]{1,3}|10000)" required
                  data-testid="crm-opportunity-probability"
                  className="min-h-[42px] rounded-md border border-slate-300 bg-transparent px-3" />
              </label>
            </div>
            <label className="grid gap-1 text-sm">
              <span>{isAr ? "القيمة المتوقعة (وحدات العملة الصغرى)" : "Expected Value (minor currency units)"}</span>
              <input value={expectedValueMinor} onChange={(event) => setExpectedValueMinor(event.target.value)} inputMode="numeric" pattern="(0|[1-9][0-9]*)" required
                data-testid="crm-opportunity-expected-value"
                className="min-h-[42px] rounded-md border border-slate-300 bg-transparent px-3" />
              <span className="text-xs text-slate-500">{isAr ? "قيمة تقديرية لمسار المبيعات فقط؛ لا تنشئ قيداً محاسبياً." : "Pipeline estimate only; this does not create an accounting entry."}</span>
            </label>
            <button type="submit" disabled={busy || loading || !isOnline || !aeId || !currencyCode}
              data-testid="crm-create-opportunity-submit"
              className="min-h-[42px] rounded-md bg-[#881C2D] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {busy ? (isAr ? "جارٍ الحفظ..." : "Saving...") : (isAr ? "حفظ الفرصة" : "Save Opportunity")}
            </button>
          </form>
        </div>
      )}

      <section className="grid gap-4 xl:grid-cols-2">
        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800" aria-labelledby="crm-leads-title">
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 p-3 dark:border-slate-800">
            <h2 id="crm-leads-title" className="font-semibold">{isAr ? "العملاء المحتملون" : "Leads"}</h2>
            <span className="text-xs text-slate-500">{visibleLeads.length}</span>
          </div>
          {!canRead ? (
            <p className="p-4 text-sm text-slate-500">{isAr ? "لا توجد صلاحية للقراءة." : "Read permission is required."}</p>
          ) : loading ? (
            <p className="p-4 text-sm text-slate-500">{isAr ? "جارٍ التحميل..." : "Loading..."}</p>
          ) : visibleLeads.length === 0 ? (
            <p className="p-4 text-sm text-slate-500">{isAr ? "لا يوجد عملاء محتملون." : "No leads recorded."}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-sm">
                <thead className="bg-slate-50 text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                  <tr>
                    <th className="px-3 py-2 text-start">{isAr ? "الرمز" : "Code"}</th>
                    <th className="px-3 py-2 text-start">{isAr ? "جهة الاتصال" : "Contact"}</th>
                    <th className="px-3 py-2 text-start">{isAr ? "المنظمة" : "Organization"}</th>
                    <th className="px-3 py-2 text-start">{isAr ? "المرحلة" : "Stage"}</th>\n                    <th className="px-3 py-2 text-start">{isAr ? "إجراءات" : "Actions"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {visibleLeads.map((lead) => (
                    <tr key={lead.id} data-testid="crm-lead-row">
                      <td className="px-3 py-2 font-mono">{lead.lead_code}</td>
                      <td className="px-3 py-2">{lead.contact_name}</td>
                      <td className="px-3 py-2">{lead.organization_name ?? "—"}</td>
                      <td className="px-3 py-2">{lead.stage}</td>
                      <td className="px-3 py-2">
                        {(() => {
                          const edit = leadEdits[lead.id] ?? { contact_name: lead.contact_name, organization_name: lead.organization_name ?? "", stage: lead.stage, existing_party_link_id: "", new_party_name: "" };
                          const setEdit = (patch: Partial<typeof edit>) => setLeadEdits((old) => ({ ...old, [lead.id]: { ...edit, ...patch } }));
                          return <div className="grid min-w-[260px] gap-2">
                            {canUpdateLead && lead.stage !== "converted" && lead.stage !== "disqualified" && <>
                              <input aria-label="Lead contact name" value={edit.contact_name} onChange={(e) => setEdit({ contact_name: e.target.value })} className="min-h-[34px] rounded border bg-transparent px-2" />
                              <input aria-label="Lead organization" value={edit.organization_name} onChange={(e) => setEdit({ organization_name: e.target.value })} className="min-h-[34px] rounded border bg-transparent px-2" />
                              <select aria-label="Lead stage" value={edit.stage} onChange={(e) => setEdit({ stage: e.target.value })} className="min-h-[34px] rounded border bg-transparent px-2">
                                <option value="new">new</option><option value="qualified">qualified</option><option value="disqualified">disqualified</option>
                              </select>
                              <button type="button" data-testid="crm-lead-update" disabled={busy} onClick={() => void handleUpdateLead(lead)} className="text-start underline">{isAr ? "حفظ التعديلات" : "Save lead changes"}</button>
                            </>}
                            {canConvertLead && lead.stage !== "converted" && lead.stage !== "disqualified" && <>
                              <select aria-label="Existing customer for conversion" value={edit.existing_party_link_id} onChange={(e) => setEdit({ existing_party_link_id: e.target.value, new_party_name: "" })} className="min-h-[34px] rounded border bg-transparent px-2">
                                <option value="">{isAr ? "عميل قائم (اختياري)" : "Existing customer (optional)"}</option>
                                {activeCustomers.map((customer) => <option key={customer.id} value={customer.id}>{customer.display_name}</option>)}
                              </select>
                              <input aria-label="New customer name" value={edit.new_party_name} onChange={(e) => setEdit({ new_party_name: e.target.value, existing_party_link_id: "" })} placeholder={isAr ? "أو اسم طرف جديد" : "Or new party name"} className="min-h-[34px] rounded border bg-transparent px-2" />
                              <button type="button" data-testid="crm-lead-convert" disabled={busy} onClick={() => void handleConvertLead(lead)} className="text-start font-semibold underline">{isAr ? "تحويل العميل" : "Convert lead"}</button>
                            </>}
                          </div>;
                        })()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800" aria-labelledby="crm-opportunities-title">
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 p-3 dark:border-slate-800">
            <h2 id="crm-opportunities-title" className="font-semibold">{isAr ? "الفرص التجارية" : "Opportunities"}</h2>
            <span className="text-xs text-slate-500">{visibleOpportunities.length}</span>
          </div>
          {!canRead ? (
            <p className="p-4 text-sm text-slate-500">{isAr ? "لا توجد صلاحية للقراءة." : "Read permission is required."}</p>
          ) : loading ? (
            <p className="p-4 text-sm text-slate-500">{isAr ? "جارٍ التحميل..." : "Loading..."}</p>
          ) : visibleOpportunities.length === 0 ? (
            <p className="p-4 text-sm text-slate-500">{isAr ? "لا توجد فرص مسجلة." : "No opportunities recorded."}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-sm">
                <thead className="bg-slate-50 text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                  <tr>
                    <th className="px-3 py-2 text-start">{isAr ? "الفرصة" : "Opportunity"}</th>
                    <th className="px-3 py-2 text-start">{isAr ? "الارتباط" : "Linked To"}</th>
                    <th className="px-3 py-2 text-end">{isAr ? "القيمة التقديرية" : "Estimated Value"}</th>
                    <th className="px-3 py-2 text-end">{isAr ? "الاحتمال" : "Probability"}</th>\n                    <th className="px-3 py-2 text-start">{isAr ? "المرحلة والإجراءات" : "Stage & Actions"}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {visibleOpportunities.map((opportunity) => {
                    const lead = opportunity.lead_id ? leadById.get(opportunity.lead_id) : undefined;
                    const customer = opportunity.party_link_id ? customerById.get(opportunity.party_link_id) : undefined;
                    const linked = customer?.display_name ?? lead?.contact_name ?? "—";
                    return (
                      <tr key={opportunity.id} data-testid="crm-opportunity-row">
                        <td className="px-3 py-2">{opportunity.title}</td>
                        <td className="px-3 py-2">{linked}</td>
                        <td className="px-3 py-2 text-end font-mono">{formatOpportunityValue(opportunity)}</td>
                        <td className="px-3 py-2 text-end font-mono">{(opportunity.probability_bps / 100).toFixed(2)}%</td>
                        <td className="px-3 py-2">
                          {(() => {
                            const edit = opportunityEdits[opportunity.id] ?? { title: opportunity.title, stage: opportunity.stage };
                            return <div className="grid min-w-[220px] gap-2">
                              {canUpdateOpportunity && opportunity.stage !== "won" && opportunity.stage !== "lost" && <>
                                <input aria-label="Opportunity title" value={edit.title} onChange={(e) => setOpportunityEdits((old) => ({ ...old, [opportunity.id]: { ...edit, title: e.target.value } }))} className="min-h-[34px] rounded border bg-transparent px-2" />
                                <select aria-label="Opportunity stage" value={edit.stage} onChange={(e) => setOpportunityEdits((old) => ({ ...old, [opportunity.id]: { ...edit, stage: e.target.value } }))} className="min-h-[34px] rounded border bg-transparent px-2">
                                  <option value="discovery">discovery</option><option value="proposal">proposal</option><option value="negotiation">negotiation</option>
                                </select>
                                <button type="button" data-testid="crm-opportunity-update" disabled={busy} onClick={() => void handleUpdateOpportunity(opportunity)} className="text-start underline">{isAr ? "حفظ التعديلات" : "Save changes"}</button>
                              </>}
                              {canCloseOpportunity && opportunity.stage !== "won" && opportunity.stage !== "lost" && <div className="flex gap-2">
                                <button type="button" data-testid="crm-opportunity-close-won" disabled={busy} onClick={() => void handleCloseOpportunity(opportunity,"won")} className="text-emerald-700 underline">{isAr ? "فوز" : "Won"}</button>
                                <button type="button" disabled={busy} onClick={() => void handleCloseOpportunity(opportunity,"lost")} className="text-red-700 underline">{isAr ? "خسارة" : "Lost"}</button>
                              </div>}
                            </div>;
                          })()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </section>
  );
};
