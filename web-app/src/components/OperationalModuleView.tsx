import React, { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import type {
  MizanWebApiClient,
  V1ModuleManifestItem,
  V1ModuleManifestResponse,
} from "../api/mizanApiClient";
import type { Dictionary, LocaleCode } from "../domain/i18n";
import {
  WEB_V1_0_THIRTY_THREE_MODULES,
  type WorkspaceSectionId,
} from "../domain/modulesCatalog";

interface OperationalModuleViewProps {
  readonly locale: LocaleCode;
  readonly dict: Dictionary;
  readonly section: Extract<WorkspaceSectionId, "inventory" | "operations">;
  readonly isOnline: boolean;
  readonly accountingEntityId?: string;
  readonly apiClient?: MizanWebApiClient;
  readonly v1ManifestOverride?: V1ModuleManifestResponse | null;
  readonly onLookupIdempotency: (key: string) => Promise<string>;
}

export const OperationalModuleView: React.FC<OperationalModuleViewProps> = ({
  locale,
  dict,
  section,
  isOnline,
  accountingEntityId,
  apiClient,
  v1ManifestOverride,
  onLookupIdempotency,
}) => {
  const isAr = locale === "ar";
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [lookupResult, setLookupResult] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [liveManifest, setLiveManifest] = useState<V1ModuleManifestResponse | null>(
    v1ManifestOverride ?? null
  );
  const [manifestError, setManifestError] = useState<string | null>(null);
  const [manifestLoading, setManifestLoading] = useState(false);

  useEffect(() => {
    if (v1ManifestOverride !== undefined) {
      setLiveManifest(v1ManifestOverride);
      setManifestError(null);
      return;
    }
    const aeId = accountingEntityId?.trim() ?? "";
    if (!isOnline || !aeId || !apiClient) {
      setLiveManifest(null);
      return;
    }
    let cancelled = false;
    setManifestLoading(true);
    setManifestError(null);
    void apiClient
      .getV1ModuleManifest(aeId)
      .then((res) => {
        if (cancelled) return;
        if (res.ok && res.data) {
          setLiveManifest(res.data);
          setManifestError(null);
        } else {
          setLiveManifest(null);
          setManifestError(
            `HTTP ${res.status} (${res.errorCode ?? "ERROR"}): ${res.errorMessage ?? ""}`.trim()
          );
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setLiveManifest(null);
        setManifestError(err instanceof Error ? err.message : "Failed to load module manifest");
      })
      .finally(() => {
        if (!cancelled) setManifestLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [accountingEntityId, apiClient, isOnline, v1ManifestOverride]);

  const scopedModules = WEB_V1_0_THIRTY_THREE_MODULES.filter((m) => m.section === section);
  const manifestByCode = useMemo(() => {
    const map = new Map<string, V1ModuleManifestItem>();
    for (const item of liveManifest?.modules ?? []) {
      map.set(item.code, item);
    }
    return map;
  }, [liveManifest]);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!idempotencyKey.trim() || !isOnline) return;
    setLoading(true);
    try {
      const res = await onLookupIdempotency(idempotencyKey.trim());
      setLookupResult(res);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-slate-200 dark:border-slate-800">
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          {section === "inventory" ? dict.inventoryHeading : dict.operationsHeading}
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          {section === "inventory"
            ? isAr
              ? "حراس CON-05 للمستودعات، طبقات FIFO، التحويلات المخزنية، والجرد الدوري عبر الخادم الموحّد."
              : "CON-05 warehouse guards, FIFO layers, stock transfers, and inventory counts via the unified backend."
            : isAr
              ? "النقدية، التحويلات البنكية، الأصول الثابتة، الإهلاك، الاعتمادات، واسترداد مفاتيح منع التكرار."
              : "Cash accounts, treasury transfers, fixed assets, depreciation, approvals, and idempotency recovery."}
        </p>
      </div>

      {section === "operations" && (
        <form
          onSubmit={handleLookup}
          data-testid="idempotency-lookup-form"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              {dict.idempotencyLookupTitle}
            </h2>
            <span className="text-[11px] font-mono-tabular text-slate-500">
              {isAr
                ? "استعلام فقط — لا يوجد إعادة إرسال آلي ولا Outbox مالي على الويب"
                : "Read-only recovery — zero automatic replay, no Web financial outbox"}
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {isAr
              ? "يميز النظام بين LOCAL_COMMITTED (حفظ محلي على Android فقط) وCLOUD_POSTED (ترحيل خادمي مؤكد). تعيد هذه الأداة حالة الطلب الخاص بك فقط."
              : "Distinguishes LOCAL_COMMITTED (Android local-only) from CLOUD_POSTED (authoritative server commit). Scoped strictly to your own submissions."}
          </p>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              dir="ltr"
              required
              data-testid="idempotency-key-input"
              value={idempotencyKey}
              onChange={(e) => setIdempotencyKey(e.target.value)}
              placeholder="Idempotency-Key (UUID)"
              className="flex-1 min-h-[44px] px-3 py-2 text-xs font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <button
              type="submit"
              data-testid="idempotency-check-btn"
              disabled={!isOnline || loading}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-md bg-[#881C2D] hover:bg-[#6B1221] disabled:opacity-40 text-white text-xs font-medium whitespace-nowrap transition-colors"
            >
              <Search className="w-3.5 h-3.5" />
              <span>{dict.checkIdempotencyBtn}</span>
            </button>
          </div>
          {lookupResult && (
            <div
              data-testid="idempotency-lookup-result"
              className={`p-3 rounded-md text-xs font-mono-tabular whitespace-pre-wrap break-all ${
                lookupResult.includes("IDEMPOTENCY_CONFLICT") || lookupResult.includes("HTTP 4") || lookupResult.includes("HTTP 5")
                  ? "bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200"
                  : "bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-900 dark:text-emerald-200"
              }`}
            >
              {lookupResult}
            </div>
          )}
        </form>
      )}

      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-700 dark:text-slate-200">
            {isAr ? "وحدات V1.0 وحالة صلاحيات RBAC" : "V1.0 Modules & Live RBAC Access"}
          </span>
          {manifestLoading ? (
            <span className="text-slate-500">
              {isAr ? "جارٍ تحميل حالة الصلاحيات من الخادم..." : "Syncing module manifest..."}
            </span>
          ) : liveManifest ? (
            <span data-testid="v1-manifest-actor-role" className="font-mono-tabular text-emerald-700 dark:text-emerald-400">
              {isAr ? "الدور الفعلي:" : "Actor Role:"} {liveManifest.actor_role} ({liveManifest.module_count})
            </span>
          ) : manifestError ? (
            <span data-testid="v1-manifest-error" className="text-rose-600 dark:text-rose-400 font-mono-tabular">
              {manifestError}
            </span>
          ) : null}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                <th className="py-2.5 px-4 text-start w-20">
                  {isAr ? "الرمز" : "Code"}
                </th>
                <th className="py-2.5 px-4 text-start">
                  {isAr ? "الوحدة" : "Module"}
                </th>
                <th className="py-2.5 px-4 text-start">
                  {isAr ? "نقطة النهاية" : "REST Endpoint"}
                </th>
                <th className="py-2.5 px-4 text-start">
                  {isAr ? "الصلاحية المطلوبة" : "Required Permission"}
                </th>
                <th className="py-2.5 px-4 text-start">
                  {isAr ? "حالة الوصول" : "Access Status"}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {scopedModules.map((m) => {
                const liveItem = manifestByCode.get(m.code);
                return (
                  <tr key={m.code}>
                    <td className="py-2.5 px-4 font-mono-tabular font-semibold">{m.code}</td>
                    <td className="py-2.5 px-4 font-medium">
                      {isAr ? m.nameAr : m.nameEn}
                    </td>
                    <td dir="ltr" className="py-2.5 px-4 font-mono-tabular text-slate-600 dark:text-slate-400">
                      /api/v1/entities/:aeId{m.canonicalPath}
                    </td>
                    <td dir="ltr" className="py-2.5 px-4 font-mono-tabular text-slate-600 dark:text-slate-400">
                      {liveItem?.requiredReadPermission ?? m.requiredReadPermission}
                    </td>
                    <td className="py-2.5 px-4">
                      {liveItem ? (
                        <span
                          data-testid={`v1-manifest-rbac-badge-${m.code}`}
                          className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold ${
                            liveItem.accessible
                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                              : "bg-rose-100 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                          }`}
                        >
                          {liveItem.accessible
                            ? isAr
                              ? "مصرّح"
                              : "Accessible"
                            : isAr
                              ? "مقيّد"
                              : "Restricted"}
                        </span>
                      ) : (
                        <span
                          data-testid={`v1-manifest-rbac-badge-${m.code}`}
                          className="inline-block px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                        >
                          {isAr ? "مرجع الدليل" : "Catalog"}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
