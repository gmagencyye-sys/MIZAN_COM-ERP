import React, { useMemo, useState } from "react";
import { RefreshCw, Search, Server, ShieldAlert } from "lucide-react";
import type { Dictionary, LocaleCode } from "../../domain/i18n";
import {
  WEB_UNIVERSAL_60_MODULES,
  type ExecutionWave,
  type WorkspaceSectionId,
} from "../../domain/modulesCatalog";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import type { AuthSessionSnapshot } from "../../auth/firebaseAuth";
import { validateApiOrigin } from "../../security/originGuard";

export interface DeveloperDiagnosticsViewProps {
  readonly locale: LocaleCode;
  readonly dict: Dictionary;
  readonly apiBaseUrl: string;
  readonly authSession: AuthSessionSnapshot;
  readonly tenantContext: ActiveTenantContext;
  readonly isSyncing: boolean;
  readonly lastSyncMessage: string | null;
  readonly onUpdateConfig: (next: {
    apiBaseUrl: string;
    tenantContext: ActiveTenantContext;
  }) => void;
  readonly onTriggerSync: () => void;
  readonly onNavigateSection: (section: WorkspaceSectionId) => void;
}

const WAVE_OPTIONS: readonly ("ALL" | ExecutionWave)[] = [
  "ALL",
  "E1",
  "E2",
  "E3",
  "E4",
  "E5",
];

export const DeveloperDiagnosticsView: React.FC<DeveloperDiagnosticsViewProps> = ({
  locale,
  dict,
  apiBaseUrl,
  authSession,
  tenantContext,
  isSyncing,
  lastSyncMessage,
  onUpdateConfig,
  onTriggerSync,
  onNavigateSection,
}) => {
  const isAr = locale === "ar";
  const [searchQuery, setSearchQuery] = useState("");
  const [waveFilter, setWaveFilter] = useState<"ALL" | ExecutionWave>("ALL");

  const filteredModules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return WEB_UNIVERSAL_60_MODULES.filter((mod) => {
      if (waveFilter !== "ALL" && mod.executionWave !== waveFilter) {
        return false;
      }
      if (!q) return true;
      return (
        mod.code.toLowerCase().includes(q) ||
        mod.nameEn.toLowerCase().includes(q) ||
        mod.nameAr.toLowerCase().includes(q) ||
        mod.canonicalPath.toLowerCase().includes(q) ||
        mod.requiredReadPermission.toLowerCase().includes(q)
      );
    });
  }, [searchQuery, waveFilter]);

  return (
    <div data-testid="developer-diagnostics-view" className="space-y-6">
      {/* Admin Notice */}
      <div className="bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg p-4 flex items-start gap-3">
        <ShieldAlert className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="text-sm text-amber-900 dark:text-amber-200 space-y-1">
          <div className="font-semibold">
            {isAr
              ? "قسم التشخيص التقني (للمسؤولين والمطورين فقط)"
              : "Developer Diagnostics (Administrators Only)"}
          </div>
          <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
            {isAr
              ? "المعمارية: ADR-023 · Online-Only · الدقة المالية: BigInt (صفر أرقام عائمة) · المصادقة: Firebase Auth ID Token عبر Authorization: Bearer في الذاكرة المتطايرة فقط · إغلاق آمن: Fail-Closed."
              : "Architecture: ADR-023 · Online-Only · Monetary Precision: BigInt (zero floats) · Auth: Firebase Auth ID Token via Authorization: Bearer in volatile memory only · Policy: Fail-Closed."}
          </p>
        </div>
      </div>

      {/* Firebase Env Diagnostics */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-2">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
          {isAr ? "حالة مصادقة الهوية (Firebase Auth)" : "Identity Authentication Diagnostics"}
        </h2>
        {!authSession.configured ? (
          <p className="text-xs font-mono-tabular text-amber-700 dark:text-amber-300">
            {isAr
              ? "إغلاق آمن (Fail-Closed): متغيرات VITE_FIREBASE_* غير مهيأة في البيئة الحالية."
              : "Fail-Closed: VITE_FIREBASE_* environment variables are not configured in this build."}
          </p>
        ) : (
          <div className="text-xs font-mono-tabular text-slate-700 dark:text-slate-300 space-y-1">
            <div>configured: true</div>
            <div>signedIn: {String(authSession.signedIn)}</div>
            <div>emailVerified: {String(authSession.emailVerified)}</div>
            {authSession.uid && <div>uid: {authSession.uid}</div>}
          </div>
        )}
      </section>

      {/* Unified Backend Connection & Raw UUID Controls */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <Server className="w-5 h-5 text-[#155E59] shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                {dict.backendConnectionTitle}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                {dict.backendConnectionDesc}
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="connect-refresh-btn"
            onClick={onTriggerSync}
            disabled={isSyncing}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md bg-[#155E59] hover:bg-[#0F4C48] disabled:opacity-50 text-white text-sm font-medium whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-4 h-4 ${isSyncing ? "animate-spin" : ""}`} />
            <span>{dict.connectAndRefresh}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label
              htmlFor="diag-api-url"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              {dict.apiBaseUrlLabel}
            </label>
            <input
              id="diag-api-url"
              type="url"
              data-testid="config-api-url"
              dir="ltr"
              value={apiBaseUrl}
              onChange={(e) =>
                onUpdateConfig({
                  apiBaseUrl: e.target.value,
                  tenantContext,
                })
              }
              placeholder="https://api.example.com"
              className="w-full px-3 py-2 text-xs font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
            {Boolean(apiBaseUrl.trim() && !validateApiOrigin(apiBaseUrl).ok) && (
              <p
                data-testid="origin-guard-warning"
                className="text-xs text-amber-600 dark:text-amber-400 mt-1 font-mono-tabular"
              >
                {validateApiOrigin(apiBaseUrl).reason}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="diag-entity-id"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              {dict.entityIdLabel}
            </label>
            <input
              id="diag-entity-id"
              type="text"
              data-testid="config-entity-id"
              dir="ltr"
              value={tenantContext.accountingEntityId}
              onChange={(e) =>
                onUpdateConfig({
                  apiBaseUrl,
                  tenantContext: {
                    ...tenantContext,
                    accountingEntityId: e.target.value,
                  },
                })
              }
              placeholder="00000000-0000-4000-8000-000000000001"
              className="w-full px-3 py-2 text-xs font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="diag-period-id"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              {dict.periodIdLabel}
            </label>
            <input
              id="diag-period-id"
              type="text"
              data-testid="config-period-id"
              dir="ltr"
              value={tenantContext.fiscalPeriodId}
              onChange={(e) =>
                onUpdateConfig({
                  apiBaseUrl,
                  tenantContext: {
                    ...tenantContext,
                    fiscalPeriodId: e.target.value,
                  },
                })
              }
              placeholder="00000000-0000-4000-8000-000000000002"
              className="w-full px-3 py-2 text-xs font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="mt-2 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div data-testid="sync-status-msg" className="text-slate-600 dark:text-slate-400">
            {!apiBaseUrl.trim() ? (
              <span>
                <strong className="text-slate-800 dark:text-slate-200">
                  {dict.unconfiguredTitle}:
                </strong>{" "}
                {dict.unconfiguredBody}
              </span>
            ) : (
              <span>{lastSyncMessage ?? dict.onlineOnlyNotice}</span>
            )}
          </div>
          <div
            data-testid="loaded-currency-summary"
            className="flex items-center gap-3 font-mono-tabular text-slate-700 dark:text-slate-300"
          >
            <span>
              {dict.currencyLabel}:{" "}
              <strong>
                {tenantContext.currencyCode && tenantContext.currencyScale !== null
                  ? `${tenantContext.currencyCode} (10^${tenantContext.currencyScale})`
                  : isAr
                    ? "يُحمّل من الخادم (لا افتراضي)"
                    : "Loaded from /context (no default)"}
              </strong>
            </span>
            {tenantContext.countryCode && (
              <span>
                {isAr ? "الدولة:" : "Country:"} {tenantContext.countryCode}
              </span>
            )}
          </div>
        </div>
      </section>

      {/* Authoritative 60-Module V1.0 Universal Technical Directory */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              {dict.v1ModulesHeading}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular mt-0.5">
              {filteredModules.length} / {WEB_UNIVERSAL_60_MODULES.length}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute top-2.5 start-3 pointer-events-none" />
              <input
                type="search"
                aria-label={dict.searchModulesPlaceholder}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={dict.searchModulesPlaceholder}
                className="ps-8 pe-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 w-64 max-w-full"
              />
            </div>

            <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden">
              {WAVE_OPTIONS.map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setWaveFilter(w)}
                  className={`px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                    waveFilter === w
                      ? "bg-[#155E59] text-white"
                      : "bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                  }`}
                >
                  {w === "ALL" ? (isAr ? "كل الموجات" : "All Waves") : w}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-start border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-400">
                <th className="py-2.5 px-4 text-start w-20">
                  {isAr ? "الرمز" : "Code"}
                </th>
                <th className="py-2.5 px-4 text-start w-20">
                  {isAr ? "الموجة" : "Wave"}
                </th>
                <th className="py-2.5 px-4 text-start">
                  {isAr ? "الوحدة التشغيلية" : "Operational Module"}
                </th>
                <th className="py-2.5 px-4 text-start">
                  {isAr ? "مسار REST الموحّد" : "Canonical API Path"}
                </th>
                <th className="py-2.5 px-4 text-start">
                  {isAr ? "صلاحية القراءة" : "Read Permission"}
                </th>
                <th className="py-2.5 px-4 text-end w-28">
                  {isAr ? "الحالة" : "Status"}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredModules.map((mod) => (
                <tr
                  key={mod.code}
                  className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                >
                  <td className="py-2.5 px-4 font-mono-tabular text-xs font-semibold text-slate-900 dark:text-white">
                    {mod.code}
                  </td>
                  <td className="py-2.5 px-4 font-mono-tabular text-xs text-slate-600 dark:text-slate-400">
                    {mod.executionWave}
                  </td>
                  <td className="py-2.5 px-4 text-xs font-medium text-slate-900 dark:text-slate-100">
                    {isAr ? mod.nameAr : mod.nameEn}
                  </td>
                  <td
                    dir="ltr"
                    className="py-2.5 px-4 font-mono-tabular text-xs text-slate-600 dark:text-slate-400"
                  >
                    /api/v1/entities/:aeId{mod.canonicalPath}
                  </td>
                  <td
                    dir="ltr"
                    className="py-2.5 px-4 font-mono-tabular text-xs text-slate-600 dark:text-slate-400"
                  >
                    {mod.requiredReadPermission}
                  </td>
                  <td className="py-2.5 px-4 text-end">
                    {mod.isImplemented ? (
                      <button
                        type="button"
                        onClick={() => onNavigateSection(mod.section)}
                        className="text-xs font-medium text-[#155E59] hover:underline dark:text-teal-400 whitespace-nowrap"
                      >
                        {isAr ? "مفعّلة — فتح" : "Active — Open"}
                      </button>
                    ) : (
                      <span className="text-xs font-medium text-slate-400 dark:text-slate-500 whitespace-nowrap">
                        {isAr ? "مخطط لها (V1.0)" : "Planned (V1.0)"}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
