import React, { useMemo, useState } from "react";
import { Download, Search } from "lucide-react";
import {
  formatDomainCodeLabel,
  type Dictionary,
  type LocaleCode,
} from "../domain/i18n";
import { buildSafeCsv, triggerCsvDownload } from "../domain/csvSanitizer";
import type { AuditEventRecord, RbacCatalogResponse } from "../api/mizanApiClient";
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
  readonly onAuditPageChange?: (nextOffset: number) => void;
  readonly onExportAuditCsv?: (details: {
    rowCount: number;
    actionFilter: string;
    searchQuery: string;
  }) => void;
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
  onAuditPageChange,
  onExportAuditCsv,
}) => {
  const isAr = locale === "ar";
  const [permQuery, setPermQuery] = useState("");
  const [auditQuery, setAuditQuery] = useState("");
  const [auditActionFilter, setAuditActionFilter] = useState("");

  const totalCount = auditTotalCount ?? auditEvents.length;
  const hasPagination = Boolean(onAuditPageChange) && totalCount > auditLimit;
  const canPrev = auditOffset > 0;
  const canNext = auditOffset + auditLimit < totalCount;
  const rangeStart = totalCount === 0 ? 0 : auditOffset + 1;
  const rangeEnd = Math.min(auditOffset + auditEvents.length, totalCount);

  const filteredPermissions = useMemo(() => {
    const perms = rbacCatalog?.permissions ?? [];
    const q = permQuery.trim().toLowerCase();
    if (!q) return perms;
    return perms.filter(
      (p) =>
        p.key.toLowerCase().includes(q) ||
        p.resource.toLowerCase().includes(q) ||
        p.moduleCode.toLowerCase().includes(q)
    );
  }, [rbacCatalog, permQuery]);

  const auditActionOptions = useMemo(
    () => Array.from(new Set(auditEvents.map((ev) => ev.action_type).filter(Boolean))).sort(),
    [auditEvents]
  );

  const filteredAuditEvents = useMemo(() => {
    const q = auditQuery.trim().toLowerCase();
    return auditEvents.filter((ev) => {
      if (auditActionFilter && ev.action_type !== auditActionFilter) return false;
      if (!q) return true;
      return (
        ev.action_type.toLowerCase().includes(q) ||
        ev.target_table.toLowerCase().includes(q) ||
        ev.target_id.toLowerCase().includes(q) ||
        ev.actor_user_id.toLowerCase().includes(q) ||
        formatDomainCodeLabel(ev.action_type, locale).toLowerCase().includes(q)
      );
    });
  }, [auditEvents, auditQuery, auditActionFilter, locale]);

  const handleExportAuditCsv = () => {
    const headers = [
      "Audit ID",
      "Action",
      "Target Table",
      "Target ID",
      "Actor User ID",
      "Created At (UTC)",
    ];
    const rows = filteredAuditEvents.map((ev) => [
      ev.id,
      ev.action_type,
      ev.target_table,
      ev.target_id,
      ev.actor_user_id,
      ev.created_at,
    ]);
    triggerCsvDownload("mizan-audit-log.csv", buildSafeCsv(headers, rows));
    onExportAuditCsv?.({
      rowCount: rows.length,
      actionFilter: auditActionFilter,
      searchQuery: auditQuery.trim(),
    });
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
                ? `${rbacCatalog.canonical_count} صلاحية (${rbacCatalog.core_count} أساسية + ${rbacCatalog.media_identity_count} وسائط وهوية)`
                : `${rbacCatalog.canonical_count} total (${rbacCatalog.core_count} core + ${rbacCatalog.media_identity_count} media/identity)`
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
              onClick={handleExportAuditCsv}
              disabled={filteredAuditEvents.length === 0}
              disabledReason={filteredAuditEvents.length === 0 ? dict.reasonNoDataToExport : null}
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
            onSearchChange={setAuditQuery}
            searchPlaceholder={
              isAr
                ? "بحث بالعملية أو السجل أو معرّف المنفّذ..."
                : "Search by action, target, or actor ID..."
            }
            statusOptions={auditActionOptions}
            statusValue={auditActionFilter}
            onStatusChange={setAuditActionFilter}
            hasActiveFilters={Boolean(auditQuery.trim() || auditActionFilter)}
            onClearFilters={() => {
              setAuditQuery("");
              setAuditActionFilter("");
            }}
          />

          {auditEvents.length > 0 && (
            <TableSummaryBar
              locale={locale}
              loadedCount={auditEvents.length}
              filteredCount={filteredAuditEvents.length}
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
        ) : filteredAuditEvents.length === 0 ? (
          <div className="p-4">
            <EmptyOrErrorState
              state="empty"
              locale={locale}
              isFiltered={Boolean(auditQuery.trim() || auditActionFilter)}
              onClearFilters={() => {
                setAuditQuery("");
                setAuditActionFilter("");
              }}
              title={
                auditQuery.trim() || auditActionFilter
                  ? dict.stateFilteredEmptyTitle
                  : isAr
                    ? "لا توجد أحداث تدقيق مسجّلة بعد"
                    : "No audit events recorded yet"
              }
              description={
                auditQuery.trim() || auditActionFilter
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
            items={filteredAuditEvents}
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
                  {filteredAuditEvents.map((ev) => (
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
                            {(ev as unknown as Record<string, unknown>).actor_name ? (
                              <div>actor_name: {String((ev as unknown as Record<string, unknown>).actor_name)}</div>
                            ) : null}
                            {(ev as unknown as Record<string, unknown>).actor_role ? (
                              <div>actor_role: {String((ev as unknown as Record<string, unknown>).actor_role)}</div>
                            ) : null}
                            {(ev as unknown as Record<string, unknown>).document_number ? (
                              <div>document_number: {String((ev as unknown as Record<string, unknown>).document_number)}</div>
                            ) : null}
                            {(ev as unknown as Record<string, unknown>).summary ? (
                              <div>summary: {String((ev as unknown as Record<string, unknown>).summary)}</div>
                            ) : null}
                            {(ev as unknown as Record<string, unknown>).request_id ? (
                              <div>request_id: {String((ev as unknown as Record<string, unknown>).request_id)}</div>
                            ) : null}
                            {(ev as unknown as Record<string, unknown>).site_id ? (
                              <div>site_id: {String((ev as unknown as Record<string, unknown>).site_id)}</div>
                            ) : null}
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
                      </td>
                      {/* Never invent or fabricate actor names — always show the exact server actor identifier */}
                      <td dir="ltr" className="py-2.5 px-4 font-mono-tabular text-start break-all">
                        {ev.actor_user_id}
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
                onClick={() => onAuditPageChange?.(Math.max(0, auditOffset - auditLimit))}
                className="min-h-[44px] sm:min-h-[32px] px-3 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
              >
                {dict.actionPrevious}
              </button>
              <button
                type="button"
                data-testid="audit-pagination-next"
                disabled={!canNext}
                onClick={() => onAuditPageChange?.(auditOffset + auditLimit)}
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
