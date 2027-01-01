import React, { useMemo, useState } from "react";
import { Download, Search } from "lucide-react";
import {
  formatDomainCodeLabel,
  type Dictionary,
  type LocaleCode,
} from "../domain/i18n";
import { buildSafeCsv, triggerCsvDownload } from "../domain/csvSanitizer";
import type { AuditEventFilters, AuditEventRecord, RbacCatalogResponse } from "../api/mizanApiClient";
import { runGatedAuditExport, auditFiltersMatch } from "../domain/auditExport";
import { EmptyOrErrorState } from "./ui/EmptyOrErrorState";
import { TableSummaryBar } from "./ui/TableSummaryBar";
import { DataTableToolbar } from "./ui/DataTableToolbar";
import { ActionHintButton } from "./ui/ActionHintButton";
import {
  MobileRecordCard,
  MobileRecordField,
  ResponsiveDataList,
} from "./ui/ResponsiveDataList";

interface GovernanceRbacViewProps {
  readonly locale: LocaleCode;
  readonly dict: Dictionary;
  readonly rbacCatalog: RbacCatalogResponse | null;
  readonly auditEvents: readonly AuditEventRecord[];
  readonly auditTotalCount?: number;
  readonly auditLimit?: number;
  readonly auditOffset?: number;
  readonly isLoading?: boolean;
  readonly loadError?: string | null;
  readonly hasContext?: boolean;
  readonly onRetryAudit?: () => void;
  readonly auditFilters?: AuditEventFilters;
  /** Filters that produced `auditEvents`; export stays off until they match the selected ones. */
  readonly auditResultFilters?: AuditEventFilters;
  readonly auditPending?: boolean;
  readonly onAuditPageChange?: (nextOffset: number, filters?: AuditEventFilters) => void;
  readonly onExportAuditCsv?: (details: {
    rowCount: number;
    actionFilter: string;
    searchQuery: string;
  }) => Promise<boolean> | boolean | void;
}

function formatAuditTimestamp(iso: string): string {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return iso;
  return new Date(parsed).toISOString().replace("T", " ").slice(0, 19) + " UTC";
}

function formatTargetTableLabel(table: string, locale: LocaleCode): string {
  const map: Record<string, { ar: string; en: string }> = {
    journal_entries: { ar: "قيد يومية", en: "Journal Entry" },
    sales_invoices: { ar: "فاتورة مبيعات", en: "Sales Invoice" },
    supplier_invoices: { ar: "فاتورة مورد", en: "Supplier Invoice" },
    fiscal_periods: { ar: "فترة مالية", en: "Fiscal Period" },
    fixed_assets: { ar: "أصل ثابت", en: "Fixed Asset" },
    depreciation_runs: { ar: "دفعة إهلاك", en: "Depreciation Run" },
    expense_claims: { ar: "مطالبة مصروف", en: "Expense Claim" },
    bank_reconciliations: { ar: "تسوية بنكية", en: "Bank Reconciliation" },
    cash_receipts: { ar: "سند قبض", en: "Cash Receipt" },
    supplier_payments: { ar: "سند صرف", en: "Supplier Payment" },
    treasury_transfers: { ar: "تحويل خزينة", en: "Treasury Transfer" },
    exchange_rate_proposals: { ar: "مقترح سعر صرف", en: "FX Proposal" },
    fx_revaluation_batches: { ar: "إعادة تقييم عملات", en: "FX Revaluation" },
  };
  const found = map[table.trim().toLowerCase()];
  if (found) return locale === "ar" ? found.ar : found.en;
  return formatDomainCodeLabel(table, locale);
}

export const GovernanceRbacView: React.FC<GovernanceRbacViewProps> = ({
  locale,
  dict,
  rbacCatalog,
  auditEvents,
  auditTotalCount,
  auditLimit = 50,
  auditOffset = 0,
  isLoading = false,
  loadError = null,
  hasContext = true,
  onRetryAudit,
  auditFilters,
  auditResultFilters,
  auditPending = false,
  onAuditPageChange,
  onExportAuditCsv,
}) => {
  const isAr = locale === "ar";
  const [permQuery, setPermQuery] = useState("");
  const [auditQuery, setAuditQuery] = useState(auditFilters?.actor ?? "");
  const [auditActionFilter, setAuditActionFilter] = useState(auditFilters?.action ?? "");
  const [auditEntityTableFilter, setAuditEntityTableFilter] = useState(auditFilters?.entity_table ?? "");
  const [auditDateFrom, setAuditDateFrom] = useState(auditFilters?.date_from ?? "");
  const [auditDateTo, setAuditDateTo] = useState(auditFilters?.date_to ?? "");
  const [exportingCsv, setExportingCsv] = useState(false);

  const catalogItems = useMemo(() => rbacCatalog?.catalog ?? [], [rbacCatalog]);
  const coreCount = catalogItems.filter((p) => p.category === "core").length;
  const mediaIdentityCount = catalogItems.filter((p) => p.category === "media_identity").length;
  // Fail closed: without the server-reported grants there is no export.
  const canExportAuditCsv = rbacCatalog?.actor_permissions?.includes("audit_event.export") ?? false;

  const activeAuditFilters = useMemo(
    () => ({
      ...(auditActionFilter.trim() ? { action: auditActionFilter.trim() } : {}),
      ...(auditEntityTableFilter.trim() ? { entity_table: auditEntityTableFilter.trim() } : {}),
      ...(auditQuery.trim() ? { actor: auditQuery.trim() } : {}),
      ...(auditDateFrom.trim() ? { date_from: auditDateFrom.trim() } : {}),
      ...(auditDateTo.trim() ? { date_to: auditDateTo.trim() } : {}),
    }),
    [auditActionFilter, auditEntityTableFilter, auditQuery, auditDateFrom, auditDateTo]
  );

  const auditResultsStale =
    auditPending ||
    Boolean(loadError) ||
    !auditFiltersMatch(activeAuditFilters, auditResultFilters ?? auditFilters ?? {});

  const totalCount = auditTotalCount ?? auditEvents.length;
  const hasPagination = Boolean(onAuditPageChange) && totalCount > auditLimit;
  const canPrev = auditOffset > 0;
  const canNext = auditOffset + auditLimit < totalCount;
  const rangeStart = totalCount === 0 ? 0 : auditOffset + 1;
  const rangeEnd = Math.min(auditOffset + auditEvents.length, totalCount);

  const filteredPermissions = useMemo(() => {
    const q = permQuery.trim().toLowerCase();
    if (!q) return catalogItems;
    return catalogItems.filter(
      (p) =>
        p.key.toLowerCase().includes(q) ||
        p.resource.toLowerCase().includes(q) ||
        p.moduleCode.toLowerCase().includes(q)
    );
  }, [catalogItems, permQuery]);

  const auditActionOptions = useMemo(
    () =>
      Array.from(
        new Set([...auditEvents.map((ev) => ev.action_type), auditActionFilter].filter(Boolean))
      ).sort(),
    [auditEvents, auditActionFilter]
  );

  const displayedAuditEvents = auditEvents;
  const hasAuditFilters = Object.keys(activeAuditFilters).length > 0;
  const clearAuditFilters = () => {
    setAuditQuery("");
    setAuditActionFilter("");
    setAuditEntityTableFilter("");
    setAuditDateFrom("");
    setAuditDateTo("");
    onAuditPageChange?.(0, {});
  };

  const handleExportAuditCsv = async () => {
    if (!canExportAuditCsv || exportingCsv || auditResultsStale) return;
    setExportingCsv(true);
    try {
      const headers = [
        "Audit ID",
        "Action",
        "Target Table",
        "Target ID",
        "Actor User ID",
        "Actor Name",
        "Actor Role",
        "Document Number",
        "Summary",
        "Request ID",
        "Site ID",
        "Created At (UTC)",
      ];
      const rows = displayedAuditEvents.map((ev) => [
        ev.id,
        ev.action_type,
        ev.target_table,
        ev.target_id,
        ev.actor_user_id,
        ev.actor_name ?? "",
        ev.actor_role ?? "",
        ev.document_number ?? "",
        ev.summary ?? "",
        ev.request_id ?? "",
        ev.site_id ?? "",
        ev.created_at,
      ]);
      await runGatedAuditExport({
        canExport: canExportAuditCsv && Boolean(onExportAuditCsv),
        record: async () =>
          (await onExportAuditCsv?.({
            rowCount: rows.length,
            actionFilter: auditActionFilter,
            searchQuery: auditQuery.trim(),
          })) === true,
        download: () => triggerCsvDownload("mizan-audit-log.csv", buildSafeCsv(headers, rows)),
      });
    } finally {
      setExportingCsv(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="pb-4 border-b border-slate-200 dark:border-slate-800">
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          {dict.governanceHeading}
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          {dict.governanceSubtitle}
        </p>
      </div>

      {/* Canonical 257-Permission Catalog */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs font-mono-tabular text-slate-700 dark:text-slate-300">
            {rbacCatalog
              ? isAr
                ? `${rbacCatalog.canonical_count} صلاحية (${coreCount} أساسية + ${mediaIdentityCount} وسائط وهوية)`
                : `${rbacCatalog.canonical_count} total (${coreCount} core + ${mediaIdentityCount} media/identity)`
              : isAr
                ? "257 صلاحية معيارية (يتطلب ربط الخادم للعرض الحي)"
                : "257 canonical permissions (connect backend to load live catalog)"}
          </div>

          <div className="relative w-full sm:w-auto">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute top-3.5 sm:top-2.5 start-3 pointer-events-none" />
            <input
              type="search"
              value={permQuery}
              onChange={(e) => setPermQuery(e.target.value)}
              placeholder={isAr ? "تصفية الصلاحيات..." : "Filter permission keys..."}
              className="ps-8 pe-3 py-2 sm:py-1.5 min-h-[44px] sm:min-h-[36px] text-base sm:text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 w-full sm:w-60 max-w-full"
            />
          </div>
        </div>

        {isLoading && !rbacCatalog ? (
          <div className="p-4">
            <EmptyOrErrorState state="loading" locale={locale} testId="rbac-loading" />
          </div>
        ) : filteredPermissions.length === 0 ? (
          <div className="p-4">
            <EmptyOrErrorState
              state={hasContext ? "empty" : "no_context"}
              locale={locale}
              isFiltered={Boolean(permQuery.trim())}
              onClearFilters={() => setPermQuery("")}
              testId="rbac-empty"
            />
          </div>
        ) : (
          <ResponsiveDataList
            items={filteredPermissions}
            getKey={(perm) => perm.key}
            tableContent={
              <div className="max-h-80 overflow-y-auto">
                <table className="w-full text-xs border-collapse">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800">
                    <tr className="text-slate-600 dark:text-slate-400">
                      <th className="py-2 px-4 text-start">
                        {isAr ? "مفتاح الصلاحية" : "Permission Key"}
                      </th>
                      <th className="py-2 px-4 text-start">{isAr ? "الوحدة" : "Module"}</th>
                      <th className="py-2 px-4 text-start">{isAr ? "الفئة" : "Category"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredPermissions.map((perm) => (
                      <tr key={perm.key}>
                        <td dir="ltr" className="py-2 px-4 font-mono-tabular font-medium text-start">
                          {perm.key}
                        </td>
                        <td dir="ltr" className="py-2 px-4 font-mono-tabular text-start">
                          {perm.moduleCode}
                        </td>
                        <td className="py-2 px-4 text-slate-600 dark:text-slate-300">
                          {formatDomainCodeLabel(perm.category, locale)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            }
            mobileCardsClassName="md:hidden p-3 space-y-2.5 max-h-96 overflow-y-auto"
            renderMobileCard={(perm) => (
              <MobileRecordCard
                testId={`mobile-card-perm-${perm.key}`}
                title={
                  <span dir="ltr" className="font-mono-tabular inline-block break-all">
                    {perm.key}
                  </span>
                }
              >
                <MobileRecordField
                  label={isAr ? "الوحدة" : "Module"}
                  value={perm.moduleCode}
                  ltr
                  mono
                />
                <MobileRecordField
                  label={isAr ? "الفئة" : "Category"}
                  value={formatDomainCodeLabel(perm.category, locale)}
                />
              </MobileRecordCard>
            )}
          />
        )}
      </section>

      {/* Immutable Human-Readable Audit Log */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                {dict.auditLogHeading}
              </h2>
              {totalCount > 0 && (
                <span dir="ltr" className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                  ({totalCount})
                </span>
              )}
            </div>
            <ActionHintButton
              type="button"
              testId="audit-export-csv-btn"
              onClick={() => {
                void handleExportAuditCsv();
              }}
              disabled={!canExportAuditCsv || displayedAuditEvents.length === 0 || exportingCsv || auditResultsStale}
              disabledReason={
                !canExportAuditCsv
                  ? isAr
                    ? "يتطلب صلاحية تصدير سجل التدقيق (audit_event.export)"
                    : "Requires audit_event.export permission"
                  : displayedAuditEvents.length === 0
                  ? dict.reasonNoDataToExport
                  : auditResultsStale
                  ? isAr
                    ? "انتظر تحميل نتائج المرشح الحالي"
                    : "Wait for the current filter results"
                  : null
              }
              wrapperClassName="inline-flex flex-col items-stretch sm:items-end gap-0.5 w-full sm:w-auto"
              className="no-print inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 text-xs font-medium disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{dict.exportCsvBtn}</span>
            </ActionHintButton>
          </div>

          <DataTableToolbar
            testId="audit-log-toolbar"
            searchId="audit-log-search"
            statusId="audit-log-action-filter"
            locale={locale}
            searchValue={auditQuery}
            onSearchChange={(val) => {
              setAuditQuery(val);
              onAuditPageChange?.(0, {
                ...activeAuditFilters,
                ...(val.trim() ? { actor: val.trim() } : { actor: undefined }),
              });
            }}
            searchPlaceholder={
              isAr
                ? "بحث باسم المنفّذ أو معرّفه..."
                : "Search by actor name or ID..."
            }
            statusOptions={auditActionOptions}
            statusValue={auditActionFilter}
            onStatusChange={(val) => {
              setAuditActionFilter(val);
              onAuditPageChange?.(0, {
                ...activeAuditFilters,
                ...(val.trim() ? { action: val.trim() } : { action: undefined }),
              });
            }}
            hasActiveFilters={hasAuditFilters}
            onClearFilters={clearAuditFilters}
          />

          <div className="mt-2 grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input
              type="text"
              list="audit-action-suggestions"
              data-testid="audit-filter-action"
              value={auditActionFilter}
              onChange={(e) => {
                const val = e.target.value;
                setAuditActionFilter(val);
                onAuditPageChange?.(0, {
                  ...activeAuditFilters,
                  ...(val.trim() ? { action: val.trim() } : { action: undefined }),
                });
              }}
              placeholder={isAr ? "الإجراء (action)..." : "Action (e.g. journal_entry.post)"}
              aria-label={isAr ? "الإجراء" : "Action"}
              dir="ltr"
              className="px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
            <datalist id="audit-action-suggestions">
              {auditActionOptions.map((a) => (
                <option key={a} value={a} />
              ))}
            </datalist>
            <input
              type="text"
              data-testid="audit-filter-entity-table"
              value={auditEntityTableFilter}
              onChange={(e) => {
                const val = e.target.value;
                setAuditEntityTableFilter(val);
                onAuditPageChange?.(0, {
                  ...activeAuditFilters,
                  ...(val.trim() ? { entity_table: val.trim() } : { entity_table: undefined }),
                });
              }}
              placeholder={isAr ? "الجدول (entity_table)..." : "Entity table (e.g. journal_entries)"}
              className="px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
            <input
              type="date"
              data-testid="audit-filter-date-from"
              value={auditDateFrom}
              onChange={(e) => {
                const val = e.target.value;
                setAuditDateFrom(val);
                onAuditPageChange?.(0, {
                  ...activeAuditFilters,
                  ...(val.trim() ? { date_from: val.trim() } : { date_from: undefined }),
                });
              }}
              aria-label={isAr ? "من تاريخ" : "Date from"}
              className="px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
            <input
              type="date"
              data-testid="audit-filter-date-to"
              value={auditDateTo}
              onChange={(e) => {
                const val = e.target.value;
                setAuditDateTo(val);
                onAuditPageChange?.(0, {
                  ...activeAuditFilters,
                  ...(val.trim() ? { date_to: val.trim() } : { date_to: undefined }),
                });
              }}
              aria-label={isAr ? "إلى تاريخ" : "Date to"}
              className="px-2.5 py-1.5 text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            />
          </div>

          {auditEvents.length > 0 && (
            <TableSummaryBar
              locale={locale}
              loadedCount={auditEvents.length}
              filteredCount={displayedAuditEvents.length}
              pageStart={rangeStart}
              pageEnd={rangeEnd}
              isPartialServerSet={totalCount > auditEvents.length}
            />
          )}
        </div>

        {isLoading && auditEvents.length === 0 ? (
          <div className="p-4">
            <EmptyOrErrorState state="loading" locale={locale} testId="audit-loading" />
          </div>
        ) : loadError ? (
          <div className="p-4">
            <EmptyOrErrorState
              state="error"
              locale={locale}
              errorMessage={loadError}
              onRetry={onRetryAudit}
              testId="audit-error"
            />
          </div>
        ) : !hasContext ? (
          <div className="p-4">
            <EmptyOrErrorState state="no_context" locale={locale} testId="audit-no-context" />
          </div>
        ) : displayedAuditEvents.length === 0 ? (
          <div className="p-4">
            <EmptyOrErrorState
              state="empty"
              locale={locale}
              isFiltered={hasAuditFilters}
              onClearFilters={clearAuditFilters}
              title={
                hasAuditFilters
                  ? dict.stateFilteredEmptyTitle
                  : isAr
                    ? "لا توجد أحداث تدقيق مسجّلة بعد"
                    : "No audit events recorded yet"
              }
              description={
                hasAuditFilters
                  ? dict.stateFilteredEmptyBody
                  : isAr
                    ? "تظهر هنا تلقائياً جميع العمليات المحاسبية والإدارية المعتمدة."
                    : "All committed accounting and governance actions appear here automatically."
              }
              testId="audit-empty"
            />
          </div>
        ) : (
          <ResponsiveDataList
            items={displayedAuditEvents}
            getKey={(ev) => ev.id}
            tableContent={
              <table data-testid="audit-events-table" className="w-full text-xs border-collapse">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                  <tr>
                    <th className="py-2 px-4 text-start">{dict.colAction}</th>
                    <th className="py-2 px-4 text-start">{dict.colTarget}</th>
                    <th className="py-2 px-4 text-start">{dict.colActor}</th>
                    <th className="py-2 px-4 text-end">{dict.colTimestamp}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {displayedAuditEvents.map((ev) => (
                    <tr key={ev.id} className="align-top">
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {formatDomainCodeLabel(ev.action_type, locale)}
                        </div>
                        <details className="mt-1">
                          <summary className="cursor-pointer text-[11px] text-slate-500 hover:text-slate-700 dark:hover:text-slate-300">
                            {isAr ? "تفاصيل تقنية" : "Technical details"}
                          </summary>
                          <div
                            dir="ltr"
                            className="mt-1 p-2 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono-tabular text-[10px] text-slate-600 dark:text-slate-300 space-y-0.5 text-start"
                          >
                            <div>action: {ev.action_type}</div>
                            <div>table: {ev.target_table}</div>
                            <div>target_id: {ev.target_id}</div>
                            <div>event_id: {ev.id}</div>
                            {ev.request_id ? <div>request_id: {ev.request_id}</div> : null}
                            {ev.site_id ? <div>site_id: {ev.site_id}</div> : null}
                          </div>
                        </details>
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                          {formatTargetTableLabel(ev.target_table, locale)}
                        </div>
                        <div dir="ltr" className="font-mono-tabular text-[11px] text-slate-500 text-start">
                          #{ev.target_id.slice(0, 8)}
                        </div>
                        {ev.document_number ? (
                          <div dir="ltr" className="font-mono-tabular text-[11px] text-start">{ev.document_number}</div>
                        ) : null}
                        {ev.summary ? <div className="text-[11px] text-slate-500">{ev.summary}</div> : null}
                      </td>
                      {/* Never invent or fabricate actor names — always show the exact server actor identifier */}
                      <td dir="ltr" className="py-2.5 px-4 font-mono-tabular text-start break-all">
                        {ev.actor_name ? <div className="font-sans font-medium">{ev.actor_name}</div> : null}
                        {ev.actor_role ? <div className="text-[11px] text-slate-500">{ev.actor_role}</div> : null}
                        <div>{ev.actor_user_id}</div>
                      </td>
                      <td dir="ltr" className="py-2.5 px-4 text-end font-mono-tabular whitespace-nowrap">
                        {formatAuditTimestamp(ev.created_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            }
            mobileCardsClassName="md:hidden p-3 space-y-3"
            renderMobileCard={(ev) => (
              <MobileRecordCard
                testId={`mobile-card-audit-${ev.id}`}
                title={formatDomainCodeLabel(ev.action_type, locale)}
                subtitle={formatTargetTableLabel(ev.target_table, locale)}
              >
                <MobileRecordField
                  label={dict.colTarget}
                  value={`#${ev.target_id.slice(0, 8)}`}
                  ltr
                  mono
                />
                <MobileRecordField
                  label={dict.colTimestamp}
                  value={formatAuditTimestamp(ev.created_at)}
                  ltr
                  mono
                />
                <MobileRecordField
                  label={dict.colActor}
                  value={<span className="break-all">{ev.actor_user_id}</span>}
                  ltr
                  mono
                />
                {(
                  [
                    ["actor_name", ev.actor_name],
                    ["actor_role", ev.actor_role],
                    ["document_number", ev.document_number],
                    ["summary", ev.summary],
                    ["request_id", ev.request_id],
                    ["site_id", ev.site_id],
                  ] as const
                ).map(([label, value]) =>
                  value ? <MobileRecordField key={label} label={label} value={value} /> : null
                )}
              </MobileRecordCard>
            )}
          />
        )}

        {hasPagination && (
          <div
            data-testid="audit-pagination-bar"
            className="no-print px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400"
          >
            <span className="tabular-nums">
              {isAr
                ? `عرض ${rangeStart}–${rangeEnd} من ${totalCount}`
                : `Showing ${rangeStart}–${rangeEnd} of ${totalCount}`}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="audit-pagination-prev"
                disabled={!canPrev}
                onClick={() => onAuditPageChange?.(Math.max(0, auditOffset - auditLimit), activeAuditFilters)}
                className="min-h-[44px] sm:min-h-[32px] px-3 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
              >
                {dict.actionPrevious}
              </button>
              <button
                type="button"
                data-testid="audit-pagination-next"
                disabled={!canNext}
                onClick={() => onAuditPageChange?.(auditOffset + auditLimit, activeAuditFilters)}
                className="min-h-[44px] sm:min-h-[32px] px-3 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
              >
                {dict.actionNext}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
