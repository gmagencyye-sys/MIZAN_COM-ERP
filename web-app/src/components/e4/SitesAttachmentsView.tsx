import React, { useCallback, useEffect, useMemo, useState } from "react";
import type {
  EntityContextData,
  M47SiteRecord,
  M49AttachmentRecord,
  M49AttachmentTargetTable,
  MizanWebApiClient,
} from "../../api/mizanApiClient";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import type { LocaleCode } from "../../domain/i18n";

interface SitesAttachmentsViewProps {
  readonly locale: LocaleCode;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly entityContext?: EntityContextData | null;
  readonly apiClient: MizanWebApiClient;
}

const TARGETS: readonly { table: M49AttachmentTargetTable; permission: string; labelAr: string; labelEn: string }[] = [
  { table: "sales_invoices", permission: "sales_invoice.read", labelAr: "فواتير المبيعات", labelEn: "Sales invoices" },
  { table: "supplier_invoices", permission: "supplier_invoice.read", labelAr: "فواتير الموردين", labelEn: "Supplier invoices" },
  { table: "sales_orders", permission: "sales_invoice.read", labelAr: "أوامر البيع", labelEn: "Sales orders" },
  { table: "purchase_orders", permission: "supplier_invoice.read", labelAr: "أوامر الشراء", labelEn: "Purchase orders" },
  { table: "expenses", permission: "expense_claim.read", labelAr: "المصروفات", labelEn: "Expenses" },
  { table: "work_orders", permission: "work_order.read", labelAr: "أوامر العمل", labelEn: "Work orders" },
  { table: "projects", permission: "project.read", labelAr: "المشاريع", labelEn: "Projects" },
];

const bytesLabel = (raw: string, isAr: boolean) => {
  try {
    const value = BigInt(raw);
    if (value < 1024n) return `${value} ${isAr ? "بايت" : "B"}`;
    if (value < 1048576n) return `${(Number(value) / 1024).toFixed(1)} KB`;
    return `${(Number(value) / 1048576).toFixed(2)} MB`;
  } catch {
    return "—";
  }
};

export function canShowSiteEditButton(permissions: ReadonlySet<string>): boolean {
  return permissions.has("site.update");
}

export function getSiteParentOptions(sites: readonly M47SiteRecord[], editingSiteId: string): M47SiteRecord[] {
  return sites.filter((site) => site.is_active && site.id !== editingSiteId);
}

export function buildSiteEditPayload(input: {
  code: string; displayName: string; parentSiteId: string; active: boolean; wasActive: boolean;
}) {
  const base = { code: input.code, display_name: input.displayName, parent_site_id: input.parentSiteId || null };
  return input.active && !input.wasActive ? { ...base, is_active: true as const } : base;
}

export function getPurgeConfirmationCopy(locale: LocaleCode) {
  return locale === "ar"
    ? {
        title: "تأكيد الإتلاف النهائي",
        description: "هذا الإجراء نهائي ولا يمكن التراجع عنه، وسيحذف الملف ويحرر مساحة التخزين.",
        confirm: "أؤكد الإتلاف النهائي",
        cancel: "إلغاء",
      }
    : {
        title: "Confirm permanent purge",
        description: "This action is permanent and cannot be undone. It destroys the file and releases storage.",
        confirm: "Confirm permanent purge",
        cancel: "Cancel",
      };
}

export function getAttachmentActionVisibility(
  permissions: ReadonlySet<string>,
  actorRoleCode: string | null,
  status: M49AttachmentRecord["status"],
  purgeStage: M49AttachmentRecord["purge_stage"] = null
) {
  const isOwnerOrAdmin = actorRoleCode === "owner" || actorRoleCode === "admin";
  return {
    canDownload: permissions.has("attachment.read") && status !== "purged",
    canArchive: permissions.has("attachment.delete") && status === "active",
    canPurge: permissions.has("attachment.delete") && isOwnerOrAdmin && (status === "archived" || status === "purge_pending"),
    canCancelPurge: permissions.has("attachment.delete") && isOwnerOrAdmin && status === "purge_pending" && purgeStage === "requested",
  };
}

const statusLabel = (status: M49AttachmentRecord["status"], isAr: boolean) => {
  const values = {
    active: ["نشط", "Active"],
    archived: ["مؤرشف", "Archived"],
    purge_pending: ["جاري الإتلاف النهائي", "Purge Pending"],
    purged: ["محذوف نهائياً", "Purged"],
  } as const;
  return values[status][isAr ? 0 : 1];
};

export const SitesAttachmentsView: React.FC<SitesAttachmentsViewProps> = ({
  locale,
  isOnline,
  tenantContext,
  entityContext,
  apiClient,
}) => {
  const isAr = locale === "ar";
  const aeId = tenantContext.accountingEntityId.trim();
  const permissions = useMemo(() => new Set(entityContext?.actor.permissions ?? []), [entityContext?.actor.permissions]);
  const hasPerm = useCallback((key: string) => permissions.has(key), [permissions]);
  const canReadSites = hasPerm("site.read");
  const canCreateSite = hasPerm("site.create");
  const canUpdateSite = canShowSiteEditButton(permissions);
  const purgeCopy = getPurgeConfirmationCopy(locale);
  const canDeactivateSite = hasPerm("site.deactivate");
  const canReadAttachments = hasPerm("attachment.read");
  const canUploadAttachments = hasPerm("attachment.upload");
  const targetOptions = useMemo(() => TARGETS.filter((item) => hasPerm(item.permission)), [hasPerm]);

  const [sites, setSites] = useState<M47SiteRecord[]>([]);
  const [attachments, setAttachments] = useState<M49AttachmentRecord[]>([]);
  const [storage, setStorage] = useState<{ used_storage_bytes: string; max_storage_bytes: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [siteCode, setSiteCode] = useState("");
  const [siteName, setSiteName] = useState("");
  const [siteParentId, setSiteParentId] = useState("");
  const [editingSite, setEditingSite] = useState<M47SiteRecord | null>(null);
  const [editSiteCode, setEditSiteCode] = useState("");
  const [editSiteName, setEditSiteName] = useState("");
  const [editParentId, setEditParentId] = useState("");
  const [editSiteActive, setEditSiteActive] = useState(true);
  const [purgeCandidate, setPurgeCandidate] = useState<M49AttachmentRecord | null>(null);
  const [targetTable, setTargetTable] = useState<M49AttachmentTargetTable>("projects");
  const [targetId, setTargetId] = useState("");
  const [file, setFile] = useState<File | null>(null);

  const refresh = useCallback(async () => {
    if (!isOnline || !aeId) return;
    setLoading(true);
    setError(null);
    try {
      const [siteResult, attachmentResult] = await Promise.all([
        canReadSites ? apiClient.listSites(aeId) : Promise.resolve(null),
        canReadAttachments ? apiClient.listAttachments(aeId) : Promise.resolve(null),
      ]);
      if (siteResult) {
        if (siteResult.ok && siteResult.data) setSites(siteResult.data.sites);
        else setError(siteResult.errorMessage ?? (isAr ? "تعذر تحميل الفروع." : "Could not load sites."));
      } else {
        setSites([]);
      }
      if (attachmentResult) {
        if (attachmentResult.ok && attachmentResult.data) {
          setAttachments(attachmentResult.data.attachments);
          setStorage(attachmentResult.data.storage);
        } else {
          setError(attachmentResult.errorMessage ?? (isAr ? "تعذر تحميل المرفقات." : "Could not load attachments."));
        }
      } else {
        setAttachments([]);
        setStorage(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : (isAr ? "حدث خطأ غير متوقع." : "Unexpected error."));
    } finally {
      setLoading(false);
    }
  }, [aeId, apiClient, canReadAttachments, canReadSites, isAr, isOnline]);

  useEffect(() => { void refresh(); }, [refresh]);

  const showResult = (ok: boolean, message?: string) => {
    if (ok) {
      setError(null);
      setNotice(message ?? (isAr ? "تم الحفظ بنجاح." : "Saved successfully."));
      void refresh();
    } else {
      setNotice(null);
      setError(message ?? (isAr ? "تعذر تنفيذ العملية." : "The operation failed."));
    }
  };

  const createSite = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isOnline || busy || !siteCode.trim() || !siteName.trim()) return;
    setBusy(true);
    try {
      const result = await apiClient.createSite(aeId, { code: siteCode.trim(), display_name: siteName.trim(), parent_site_id: siteParentId || null });
      showResult(result.ok, result.errorMessage);
      if (result.ok) { setSiteCode(""); setSiteName(""); setSiteParentId(""); }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
    } finally { setBusy(false); }
  };

  const beginEditSite = (site: M47SiteRecord) => {
    setEditingSite(site); setEditSiteCode(site.code); setEditSiteName(site.display_name);
    setEditParentId(site.parent_site_id ?? ""); setEditSiteActive(site.is_active);
  };
  const saveSite = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editingSite || !isOnline || busy || !editSiteCode.trim() || !editSiteName.trim()) return;
    setBusy(true);
    try {
      const trimmedCode = editSiteCode.trim();
      const trimmedName = editSiteName.trim();
      const nextParent = editParentId || null;
      const fieldsChanged =
        trimmedCode !== editingSite.code ||
        trimmedName !== editingSite.display_name ||
        nextParent !== editingSite.parent_site_id;

      if (!editSiteActive && editingSite.is_active) {
        if (!canDeactivateSite) { setError(isAr ? "ليست لديك صلاحية تعطيل الفرع." : "You do not have permission to deactivate this site."); return; }
        let targetVersion = editingSite.version;
        if (fieldsChanged) {
          const updRes = await apiClient.updateSite(aeId, editingSite.id, buildSiteEditPayload({
            code: trimmedCode, displayName: trimmedName, parentSiteId: editParentId,
            active: true, wasActive: true,
          }), targetVersion);
          if (!updRes.ok) {
            showResult(false, updRes.errorMessage);
            return;
          }
          if (updRes.data?.site) {
            setEditingSite(updRes.data.site);
            targetVersion = updRes.data.site.version;
          }
        }
        const result = await apiClient.deactivateSite(aeId, editingSite.id, targetVersion);
        showResult(result.ok, result.errorMessage);
        if (result.ok) setEditingSite(null);
      } else {
        const result = await apiClient.updateSite(aeId, editingSite.id, buildSiteEditPayload({
          code: trimmedCode, displayName: trimmedName, parentSiteId: editParentId,
          active: editSiteActive, wasActive: editingSite.is_active,
        }), editingSite.version);
        showResult(result.ok, result.errorMessage);
        if (result.ok) setEditingSite(null);
      }
    } catch (err) { setError(err instanceof Error ? err.message : "Request failed"); }
    finally { setBusy(false); }
  };

  const transferMain = async (site: M47SiteRecord) => {
    setBusy(true);
    try {
      const result = await apiClient.updateSite(aeId, site.id, { is_main: true }, site.version);
      showResult(result.ok, result.errorMessage);
    } catch (err) { setError(err instanceof Error ? err.message : "Request failed"); }
    finally { setBusy(false); }
  };

  const deactivateSite = async (site: M47SiteRecord) => {
    setBusy(true);
    try {
      const result = await apiClient.deactivateSite(aeId, site.id, site.version);
      showResult(result.ok, result.errorMessage);
    } catch (err) { setError(err instanceof Error ? err.message : "Request failed"); }
    finally { setBusy(false); }
  };

  const upload = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isOnline || busy || !file || !targetId.trim()) return;
    if (file.size <= 0 || file.size > 10 * 1024 * 1024) {
      setError(isAr ? "حجم الملف يجب ألا يتجاوز 10 ميغابايت." : "File size must not exceed 10 MiB.");
      return;
    }
    if (!["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError(isAr ? "الصيغ المسموحة: PDF وJPEG وPNG وWebP." : "Allowed types: PDF, JPEG, PNG and WebP.");
      return;
    }
    setBusy(true);
    try {
      const result = await apiClient.uploadAttachment(aeId, targetTable, targetId.trim(), file);
      showResult(result.ok, result.errorMessage);
      if (result.ok) { setFile(null); const input = document.getElementById("m47-m49-file") as HTMLInputElement | null; if (input) input.value = ""; }
    } catch (err) { setError(err instanceof Error ? err.message : "Request failed"); }
    finally { setBusy(false); }
  };

  const download = async (attachment: M49AttachmentRecord) => {
    setBusy(true);
    try {
      const result = await apiClient.downloadAttachment(aeId, attachment.id);
      if (!result.ok || !result.data) { setError(result.errorMessage ?? "Download failed"); return; }
      const url = URL.createObjectURL(result.data);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = attachment.file_name;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) { setError(err instanceof Error ? err.message : "Download failed"); }
    finally { setBusy(false); }
  };

  const archive = async (attachment: M49AttachmentRecord) => {
    setBusy(true);
    try {
      const result = await apiClient.archiveAttachment(aeId, attachment.id, attachment.version);
      showResult(result.ok, result.errorMessage);
    } catch (err) { setError(err instanceof Error ? err.message : "Request failed"); }
    finally { setBusy(false); }
  };

  const purge = async (attachment: M49AttachmentRecord) => setPurgeCandidate(attachment);
  const confirmPurge = async () => {
    if (!purgeCandidate || !isOnline || busy) return;
    const needsOverride = !!purgeCandidate.purge_after_utc && Date.parse(purgeCandidate.purge_after_utc) > Date.now();
    setBusy(true);
    try {
      const result = await apiClient.purgeAttachment(aeId, purgeCandidate.id, purgeCandidate.version, needsOverride);
      showResult(result.ok, result.errorMessage);
      if (result.ok) setPurgeCandidate(null);
    } catch (err) { setError(err instanceof Error ? err.message : "Request failed"); }
    finally { setBusy(false); }
  };

  const panel = "rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4";
  const button = "min-h-[40px] rounded-md px-3 py-2 text-sm font-semibold border border-slate-300 dark:border-slate-700 disabled:opacity-50 disabled:cursor-not-allowed";
  const primary = "min-h-[40px] rounded-md px-4 py-2 text-sm font-semibold bg-[#881C2D] text-white disabled:opacity-50 disabled:cursor-not-allowed";

  return (
    <div dir={isAr ? "rtl" : "ltr"} className="space-y-6" data-testid="m47-m49-workspace">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">{isAr ? "الفروع والمواقع والمرفقات" : "Sites, Branches & Attachments"}</h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{isAr ? "إدارة الفروع وملفات المستندات عبر اتصال مركزي مباشر فقط." : "Manage branches and document files through the central online service only."}</p>
        </div>
        <button type="button" className={button} onClick={() => void refresh()} disabled={!isOnline || loading || busy} data-testid="m47-m49-refresh">{isAr ? "تحديث" : "Refresh"}</button>
      </header>

      {!isOnline && <div role="status" className="rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 p-3 text-sm text-amber-900 dark:text-amber-200">{isAr ? "هذه الوحدة متاحة عبر الإنترنت فقط. اتصل بالخادم للمتابعة." : "Online-only module. Connect to the server to continue."}</div>}
      {error && <div role="alert" className="rounded-md border border-red-300 bg-red-50 dark:bg-red-950/30 dark:border-red-900 p-3 text-sm text-red-800 dark:text-red-200">{error}</div>}
      {notice && <div role="status" className="rounded-md border border-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 dark:border-emerald-900 p-3 text-sm text-emerald-800 dark:text-emerald-200">{notice}</div>}
      {loading && <p className="text-sm text-slate-500 dark:text-slate-400">{isAr ? "جارٍ التحميل..." : "Loading..."}</p>}

      {canReadSites && (
        <section className={panel} data-testid="m47-sites-panel">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold text-slate-900 dark:text-white">{isAr ? "الفروع والمواقع" : "Sites & Branches"}</h3>
            <span className="text-xs text-slate-500 dark:text-slate-400">{isAr ? `${sites.length} موقع` : `${sites.length} sites`}</span>
          </div>
          {canCreateSite && (
            <form onSubmit={createSite} className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input aria-label={isAr ? "رمز الفرع" : "Site code"} value={siteCode} onChange={(e) => setSiteCode(e.target.value)} maxLength={32} placeholder={isAr ? "رمز الفرع" : "Site code"} data-testid="m47-site-code" className="min-h-[42px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm" required />
              <input aria-label={isAr ? "اسم الفرع" : "Site name"} value={siteName} onChange={(e) => setSiteName(e.target.value)} maxLength={160} placeholder={isAr ? "اسم الفرع" : "Site name"} data-testid="m47-site-name" className="min-h-[42px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm" required />
              <select aria-label={isAr ? "الفرع الأب" : "Parent site"} data-testid="m47-site-parent" value={siteParentId} onChange={(e) => setSiteParentId(e.target.value)} className="min-h-[42px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"><option value="">{isAr ? "بدون فرع أب" : "No parent"}</option>{sites.filter((s) => s.is_active).map((s) => <option key={s.id} value={s.id}>{s.code} — {s.display_name}</option>)}</select>
              <button type="submit" className={primary} disabled={!isOnline || busy || !siteCode.trim() || !siteName.trim()} data-testid="m47-create-site">{isAr ? "إضافة فرع" : "Create site"}</button>
            </form>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-start">
              <thead><tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500"><th className="py-2 pe-3">{isAr ? "الرمز" : "Code"}</th><th className="py-2 pe-3">{isAr ? "الاسم" : "Name"}</th><th className="py-2 pe-3">{isAr ? "الحالة" : "Status"}</th><th className="py-2 pe-3">{isAr ? "الإجراءات" : "Actions"}</th></tr></thead>
              <tbody>
                {sites.map((site) => (
                  <tr key={site.id} className="border-b border-slate-100 dark:border-slate-800/70" data-testid={`m47-site-${site.id}`}>
                    <td className="py-3 pe-3 font-semibold">{site.code}</td>
                    <td className="py-3 pe-3">{site.display_name}{site.is_main && <span className="ms-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">{isAr ? "الرئيسي" : "Main"}</span>}<span className="block text-xs text-slate-500 dark:text-slate-400">{site.parent_site_id ? (isAr ? "الأب: " : "Parent: ") + (sites.find((p) => p.id === site.parent_site_id)?.display_name ?? site.parent_site_id) : (isAr ? "فرع بلا أب" : "Top-level site")}</span></td>
                    <td className="py-3 pe-3">{site.is_active ? (isAr ? "نشط" : "Active") : (isAr ? "غير نشط" : "Inactive")}</td>
                    <td className="py-3 pe-3"><div className="flex flex-wrap gap-2">
                      {canUpdateSite && <button type="button" className={button} data-testid={`m47-edit-site-${site.id}`} disabled={!isOnline || busy} onClick={() => beginEditSite(site)}>{isAr ? "تعديل" : "Edit"}</button>}
                      {canUpdateSite && !site.is_main && site.is_active && <button type="button" className={button} data-testid={`m47-main-site-${site.id}`} disabled={!isOnline || busy} onClick={() => void transferMain(site)}>{isAr ? "تعيين رئيسي" : "Make main"}</button>}
                      {canDeactivateSite && site.is_active && <button type="button" className={button} disabled={!isOnline || busy || site.is_main} onClick={() => void deactivateSite(site)}>{isAr ? "تعطيل" : "Deactivate"}</button>}
                    </div></td>
                  </tr>
                ))}
                {sites.length === 0 && <tr><td colSpan={4} className="py-5 text-center text-slate-500">{isAr ? "لا توجد فروع لعرضها." : "No sites to display."}</td></tr>}
              </tbody>
            </table>
          </div>
           {editingSite && canUpdateSite && (
             <form onSubmit={saveSite} className="grid grid-cols-1 md:grid-cols-5 gap-3 border-t border-slate-200 dark:border-slate-800 pt-4" data-testid="m47-edit-site-form">
               <input aria-label={isAr ? "رمز الفرع" : "Site code"} data-testid="m47-edit-site-code" value={editSiteCode} onChange={(e) => setEditSiteCode(e.target.value)} maxLength={32} required className="min-h-[42px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm" />
               <input aria-label={isAr ? "اسم الفرع" : "Site name"} data-testid="m47-edit-site-name" value={editSiteName} onChange={(e) => setEditSiteName(e.target.value)} maxLength={160} required className="min-h-[42px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm" />
               <select aria-label={isAr ? "الفرع الأب" : "Parent site"} data-testid="m47-edit-site-parent" value={editParentId} onChange={(e) => setEditParentId(e.target.value)} className="min-h-[42px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"><option value="">{isAr ? "بدون فرع أب" : "No parent"}</option>{getSiteParentOptions(sites, editingSite.id).map((s) => <option key={s.id} value={s.id}>{s.code} — {s.display_name}</option>)}</select>
               <select aria-label={isAr ? "حالة الفرع" : "Site status"} data-testid="m47-edit-site-status" value={editSiteActive ? "active" : "inactive"} onChange={(e) => setEditSiteActive(e.target.value === "active")} className="min-h-[42px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"><option value="active">{isAr ? "نشط" : "Active"}</option><option value="inactive" disabled={!canDeactivateSite || editingSite.is_main}>{isAr ? "غير نشط" : "Inactive"}</option></select>
               <div className="flex gap-2"><button type="submit" className={primary} disabled={!isOnline || busy}>{isAr ? "حفظ التعديلات" : "Save changes"}</button><button type="button" className={button} onClick={() => setEditingSite(null)}>{isAr ? "إلغاء" : "Cancel"}</button></div>
             </form>
           )}
        </section>
      )}

      {purgeCandidate && (
        <section role="alertdialog" aria-modal="true" aria-labelledby="m49-purge-title" className={panel} data-testid="m49-purge-confirm">
          <h3 id="m49-purge-title" className="font-bold">{purgeCopy.title}</h3>
          <p className="text-sm">{purgeCopy.description}</p>
          {purgeCandidate.purge_after_utc && Date.parse(purgeCandidate.purge_after_utc) > Date.now() && <p className="text-sm text-amber-700 dark:text-amber-300">{isAr ? "لم تنتهِ مهلة الاحتفاظ البالغة 30 يوماً. التأكيد هنا يعني تجاوز المهلة." : "The 30-day retention period has not ended. Confirming here explicitly overrides the retention period."}</p>}
          <div className="flex gap-2"><button type="button" className={primary} data-testid="m49-confirm-purge" disabled={busy} onClick={() => void confirmPurge()}>{purgeCopy.confirm}</button><button type="button" className={button} onClick={() => setPurgeCandidate(null)}>{purgeCopy.cancel}</button></div>
        </section>
      )}

      {canReadAttachments && (
        <section className={panel} data-testid="m49-attachments-panel">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-bold text-slate-900 dark:text-white">{isAr ? "المرفقات والوسائط الخاصة" : "Attachments & Private Media"}</h3>
            {storage && <p className="text-xs tabular-nums text-slate-500 dark:text-slate-400">{bytesLabel(storage.used_storage_bytes, isAr)} / {bytesLabel(storage.max_storage_bytes, isAr)}</p>}
          </div>
          {canUploadAttachments && targetOptions.length > 0 && (
            <form onSubmit={upload} className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <label className="space-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                <span>{isAr ? "نوع المستند" : "Target document type"}</span>
                <select data-testid="m49-target-table" value={targetTable} onChange={(e) => setTargetTable(e.target.value as M49AttachmentTargetTable)} className="w-full min-h-[42px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm">
                  {targetOptions.map((option) => <option key={option.table} value={option.table}>{isAr ? option.labelAr : option.labelEn}</option>)}
                </select>
              </label>
              <label className="space-y-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                <span>{isAr ? "معرّف المستند" : "Target document ID"}</span>
                <input data-testid="m49-target-id" value={targetId} onChange={(e) => setTargetId(e.target.value)} placeholder="UUID" className="w-full min-h-[42px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm" required />
              </label>
              <label className="space-y-1 text-xs font-medium text-slate-600 dark:text-slate-300 md:col-span-2">
                <span>{isAr ? "الملف (PDF / JPEG / PNG / WebP، حتى 10 ميغابايت)" : "File (PDF / JPEG / PNG / WebP, up to 10 MiB)"}</span>
                <input id="m47-m49-file" data-testid="m49-file-input" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="w-full min-h-[42px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm" />
              </label>
              <button type="submit" className={primary} disabled={!isOnline || busy || !file || !targetId.trim()} data-testid="m49-upload">{isAr ? "رفع المرفق" : "Upload attachment"}</button>
            </form>
          )}
          <div className="space-y-2">
            {attachments.map((attachment) => {
              const actions = getAttachmentActionVisibility(permissions, tenantContext.actorRoleCode, attachment.status, attachment.purge_stage ?? null);
              return (
                <article key={attachment.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 dark:border-slate-800 p-3" data-testid={`m49-attachment-${attachment.id}`}>
                  <div className="min-w-0">
                    <p className="font-semibold text-sm text-slate-900 dark:text-white break-all">{attachment.file_name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{attachment.target_table} · {bytesLabel(attachment.size_bytes, isAr)} · {statusLabel(attachment.status, isAr)}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {actions.canDownload && <button type="button" className={button} disabled={!isOnline || busy} onClick={() => void download(attachment)}>{isAr ? "تنزيل" : "Download"}</button>}
                    {actions.canArchive && <button type="button" className={button} disabled={!isOnline || busy} onClick={() => void archive(attachment)}>{isAr ? "أرشفة" : "Archive"}</button>}
                    {actions.canPurge && <button type="button" className={button} data-testid={`m49-purge-${attachment.id}`} disabled={!isOnline || busy} onClick={() => void purge(attachment)}>{attachment.status === "purge_pending" ? (isAr ? "استئناف الإتلاف" : "Resume Purge") : (isAr ? "إتلاف نهائي" : "Purge")}</button>}
                    {actions.canCancelPurge && <button type="button" className={button} data-testid={`m49-cancel-purge-${attachment.id}`} disabled={!isOnline || busy} onClick={() => void (async () => {
                      setBusy(true);
                      try {
                        const result = await apiClient.cancelAttachmentPurge(aeId, attachment.id, attachment.version);
                        showResult(result.ok, result.errorMessage);
                      } catch (err) { setError(err instanceof Error ? err.message : "Request failed"); }
                      finally { setBusy(false); }
                    })()}>{isAr ? "إلغاء الإتلاف" : "Cancel Purge"}</button>}
                  </div>
                </article>
              );
            })}
            {attachments.length === 0 && <p className="py-4 text-center text-sm text-slate-500">{isAr ? "لا توجد مرفقات متاحة." : "No attachments available."}</p>}
          </div>
        </section>
      )}
    </div>
  );
};
