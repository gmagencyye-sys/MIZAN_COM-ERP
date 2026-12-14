import React, { useMemo, useState } from "react";
import { RefreshCw, Search, Server } from "lucide-react";
import type { Dictionary, LocaleCode } from "../domain/i18n";
import {
  WEB_V1_0_THIRTY_THREE_MODULES,
  type ModulePriority,
  type WorkspaceSectionId,
} from "../domain/modulesCatalog";
import type { ActiveTenantContext } from "../domain/onlineOnlyGuard";

interface OverviewViewProps {
  readonly locale: LocaleCode;
  readonly dict: Dictionary;
  readonly apiBaseUrl: string;
  readonly bearerToken: string;
  readonly tenantContext: ActiveTenantContext;
  readonly isSyncing: boolean;
  readonly lastSyncMessage: string | null;
  readonly onUpdateConfig: (next: {
    apiBaseUrl: string;
    bearerToken: string;
    tenantContext: ActiveTenantContext;
  }) => void;
  readonly onTriggerSync: () => void;
  readonly onNavigateSection: (section: WorkspaceSectionId) => void;
}

const PRIORITY_OPTIONS: readonly ("ALL" | ModulePriority)[] = [
  "ALL",
  "P0",
  "P1",
  "P2A",
  "P2B",
  "P2C",
];

export const OverviewView: React.FC<OverviewViewProps> = ({
  locale,
  dict,
  apiBaseUrl,
  bearerToken,
  tenantContext,
  isSyncing,
  lastSyncMessage,
  onUpdateConfig,
  onTriggerSync,
  onNavigateSection,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [priorityFilter, setPriorityFilter] = useState<"ALL" | ModulePriority>("ALL");

  const filteredModules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return WEB_V1_0_THIRTY_THREE_MODULES.filter((mod) => {
      if (priorityFilter !== "ALL" && mod.priority !== priorityFilter) {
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
  }, [searchQuery, priorityFilter]);

  return (
    <div className="space-y-6">
      {/* Page Title */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            {dict.appTitle} — {dict.navOverview}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {dict.appSubtitle}
          </p>
        </div>
        <button
          type="button"
          onClick={onTriggerSync}
          disabled={isSyncing}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md bg-[#155E59] hover:bg-[#0F4C48] disabled:opacity-50 text-white text-sm font-medium whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${isSyncing ? "animate-spin" : ""}`} />
          <span>{dict.connectAndRefresh}</span>
        </button>
      </div>

      {/* Unified Backend Connection & Tenant Context Panel */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
        <div className="flex items-start gap-3 mb-4">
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

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {dict.apiBaseUrlLabel}
            </label>
            <input
              type="url"
              dir="ltr"
              value={apiBaseUrl}
              onChange={(e) =>
                onUpdateConfig({
                  apiBaseUrl: e.target.value,
                  bearerToken,
                  tenantContext,
                })
              }
              placeholder="https://api.example.com"
              className="w-full px-3 py-2 text-xs font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {dict.entityIdLabel}
            </label>
            <input
              type="text"
              dir="ltr"
              value={tenantContext.accountingEntityId}
              onChange={(e) =>
                onUpdateConfig({
                  apiBaseUrl,
                  bearerToken,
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
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {dict.periodIdLabel}
            </label>
            <input
              type="text"
              dir="ltr"
              value={tenantContext.fiscalPeriodId}
              onChange={(e) =>
                onUpdateConfig({
                  apiBaseUrl,
                  bearerToken,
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

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              {dict.bearerTokenLabel}
            </label>
            <input
              type="password"
              dir="ltr"
              value={bearerToken}
              onChange={(e) =>
                onUpdateConfig({
                  apiBaseUrl,
                  bearerToken: e.target.value,
                  tenantContext,
                })
              }
              placeholder="eyJhbGciOi..."
              className="w-full px-3 py-2 text-xs font-mono-tabular rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="text-slate-600 dark:text-slate-400">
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
          <div className="flex items-center gap-2 font-mono-tabular text-slate-700 dark:text-slate-300">
            <span>{dict.currencyLabel}:</span>
            <input
              type="text"
              dir="ltr"
              maxLength={3}
              value={tenantContext.currencyCode}
              onChange={(e) =>
                onUpdateConfig({
                  apiBaseUrl,
                  bearerToken,
                  tenantContext: {
                    ...tenantContext,
                    currencyCode: e.target.value.toUpperCase(),
                  },
                })
              }
              className="w-16 px-2 py-1 text-xs uppercase rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <select
              value={tenantContext.currencyScale}
              onChange={(e) =>
                onUpdateConfig({
                  apiBaseUrl,
                  bearerToken,
                  tenantContext: {
                    ...tenantContext,
                    currencyScale: Number(e.target.value),
                  },
                })
              }
              className="px-2 py-1 text-xs rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              aria-label="Currency decimal scale"
            >
              {[0, 2, 3, 4].map((scale) => (
                <option key={scale} value={scale}>
                  scale {scale}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Authoritative 33-Module V1.0 Directory */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              {dict.v1ModulesHeading}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular mt-0.5">
              {filteredModules.length} / {WEB_V1_0_THIRTY_THREE_MODULES.length}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute top-2.5 start-3 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={dict.searchModulesPlaceholder}
                className="ps-8 pe-3 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 w-64 max-w-full"
              />
            </div>

            <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden">
              {PRIORITY_OPTIONS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPriorityFilter(p)}
                  className={`px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                    priorityFilter === p
                      ? "bg-[#155E59] text-white"
                      : "bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                  }`}
                >
                  {p === "ALL" ? dict.allPriorities : p}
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
                  {locale === "ar" ? "الرمز" : "Code"}
                </th>
                <th className="py-2.5 px-4 text-start w-20">
                  {locale === "ar" ? "الأولوية" : "Tier"}
                </th>
                <th className="py-2.5 px-4 text-start">
                  {locale === "ar" ? "الوحدة التشغيلية" : "Operational Module"}
                </th>
                <th className="py-2.5 px-4 text-start">
                  {locale === "ar" ? "مسار REST الموحّد" : "Canonical API Path"}
                </th>
                <th className="py-2.5 px-4 text-start">
                  {locale === "ar" ? "صلاحية القراءة" : "Read Permission"}
                </th>
                <th className="py-2.5 px-4 text-end w-28">
                  {locale === "ar" ? "الفتح" : "Open"}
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
                    {mod.priority}
                  </td>
                  <td className="py-2.5 px-4 text-xs font-medium text-slate-900 dark:text-slate-100">
                    {locale === "ar" ? mod.nameAr : mod.nameEn}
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
                    <button
                      type="button"
                      onClick={() => onNavigateSection(mod.section)}
                      className="text-xs font-medium text-[#155E59] hover:underline dark:text-teal-400 whitespace-nowrap"
                    >
                      {locale === "ar" ? "انتقال" : "Open"}
                    </button>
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
