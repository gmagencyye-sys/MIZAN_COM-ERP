import React, { useEffect, useRef, useState } from "react";
import { Columns3, Search, X } from "lucide-react";
import { formatDomainCodeLabel, getDictionary, type LocaleCode } from "../../domain/i18n";

export interface SortOption {
  readonly value: string;
  readonly label: string;
}

export interface ColumnToggleOption {
  readonly key: string;
  readonly label: string;
}

export interface DataTableToolbarProps {
  readonly locale: LocaleCode;
  readonly searchValue: string;
  readonly onSearchChange: (next: string) => void;
  readonly searchPlaceholder?: string;
  readonly searchId?: string;
  readonly statusOptions?: readonly string[];
  readonly statusValue?: string;
  readonly onStatusChange?: (next: string) => void;
  readonly statusId?: string;
  readonly sortOptions?: readonly SortOption[];
  readonly sortValue?: string;
  readonly onSortChange?: (next: string) => void;
  readonly sortId?: string;
  readonly columns?: readonly ColumnToggleOption[];
  readonly hiddenColumnKeys?: ReadonlySet<string> | readonly string[];
  readonly onToggleColumn?: (key: string) => void;
  readonly columnsBtnTestId?: string;
  readonly hasActiveFilters?: boolean;
  readonly onClearFilters?: () => void;
  readonly rightExtra?: React.ReactNode;
  readonly testId?: string;
}

export const DataTableToolbar: React.FC<DataTableToolbarProps> = ({
  locale,
  searchValue,
  onSearchChange,
  searchPlaceholder,
  searchId,
  statusOptions,
  statusValue = "",
  onStatusChange,
  statusId,
  sortOptions,
  sortValue,
  onSortChange,
  sortId,
  columns,
  hiddenColumnKeys,
  onToggleColumn,
  columnsBtnTestId,
  hasActiveFilters = false,
  onClearFilters,
  rightExtra,
  testId,
}) => {
  const dict = getDictionary(locale);
  const isAr = locale === "ar";
  const autoId = React.useId();
  const sId = searchId ?? `tbl-search-${autoId}`;
  const stId = statusId ?? `tbl-status-${autoId}`;
  const srId = sortId ?? `tbl-sort-${autoId}`;
  const [columnsOpen, setColumnsOpen] = useState(false);
  const menuWrapRef = useRef<HTMLDivElement | null>(null);

  const hiddenSet = React.useMemo(() => {
    if (!hiddenColumnKeys) return new Set<string>();
    return hiddenColumnKeys instanceof Set
      ? hiddenColumnKeys
      : new Set(hiddenColumnKeys);
  }, [hiddenColumnKeys]);

  useEffect(() => {
    if (!columnsOpen || typeof document === "undefined") return;
    const onDocClick = (e: MouseEvent) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target as Node)) {
        setColumnsOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setColumnsOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [columnsOpen]);

  return (
    <div
      data-testid={testId ?? "data-table-toolbar"}
      className="no-print flex flex-wrap items-center justify-between gap-2.5"
    >
      <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0 w-full sm:w-auto">
        <div className="relative flex-1 min-w-0 w-full sm:min-w-[180px] sm:max-w-xs">
          <label htmlFor={sId} className="sr-only">
            {searchPlaceholder ?? dict.tableSearchPlaceholder}
          </label>
          <Search
            className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none"
            aria-hidden="true"
          />
          <input
            id={sId}
            type="search"
            value={searchValue}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder ?? dict.tableSearchPlaceholder}
            className="w-full min-h-[44px] sm:min-h-[38px] ps-9 pe-3 py-2 sm:py-1.5 text-base sm:text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#155E59]"
          />
        </div>

        {statusOptions && statusOptions.length > 0 && onStatusChange && (
          <div className="flex items-center gap-1.5 flex-1 sm:flex-none min-w-[130px]">
            <label htmlFor={stId} className="sr-only">
              {dict.colStatus}
            </label>
            <select
              id={stId}
              value={statusValue}
              onChange={(e) => onStatusChange(e.target.value)}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] px-2.5 py-2 sm:py-1.5 text-base sm:text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="">{dict.tableAllStatuses}</option>
              {statusOptions.map((st) => (
                <option key={st} value={st}>
                  {formatDomainCodeLabel(st, locale)}
                </option>
              ))}
            </select>
          </div>
        )}

        {sortOptions && sortOptions.length > 0 && onSortChange && (
          <div className="flex items-center gap-1.5 flex-1 sm:flex-none min-w-[130px]">
            <label htmlFor={srId} className="sr-only">
              {dict.tableSortLabel}
            </label>
            <select
              id={srId}
              value={sortValue ?? sortOptions[0]?.value ?? ""}
              onChange={(e) => onSortChange(e.target.value)}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[38px] px-2.5 py-2 sm:py-1.5 text-base sm:text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              {sortOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        )}

        {columns && columns.length > 0 && onToggleColumn && (
          <div className="relative" ref={menuWrapRef}>
            <button
              type="button"
              data-testid={columnsBtnTestId ?? "toolbar-columns-btn"}
              aria-expanded={columnsOpen}
              onClick={() => setColumnsOpen((prev) => !prev)}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3 py-2 sm:py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap"
            >
              <Columns3 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isAr ? "الأعمدة" : "Columns"}</span>
            </button>
            {columnsOpen && (
              <div
                data-testid="toolbar-columns-menu"
                className="absolute z-30 mt-1.5 end-0 min-w-[180px] rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-2 space-y-1"
              >
                {columns.map((col) => {
                  const checked = !hiddenSet.has(col.key);
                  return (
                    <label
                      key={col.key}
                      className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-slate-50 dark:hover:bg-slate-800 text-xs text-slate-800 dark:text-slate-200 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => onToggleColumn(col.key)}
                        className="rounded border-slate-300 dark:border-slate-600 text-[#155E59]"
                      />
                      <span>{col.label}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {hasActiveFilters && onClearFilters && (
          <button
            type="button"
            data-testid="toolbar-clear-filters-btn"
            onClick={onClearFilters}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3 py-2 sm:py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{dict.actionClearFilters}</span>
          </button>
        )}
      </div>

      {rightExtra && <div className="flex flex-wrap items-center gap-2 shrink-0">{rightExtra}</div>}
    </div>
  );
};

export interface LocalPaginationBarProps {
  readonly locale: LocaleCode;
  readonly page: number;
  readonly pageSize: number;
  readonly totalItems: number;
  readonly onPageChange: (nextPage: number) => void;
  readonly testId?: string;
}

export const LocalPaginationBar: React.FC<LocalPaginationBarProps> = ({
  locale,
  page,
  pageSize,
  totalItems,
  onPageChange,
  testId,
}) => {
  const dict = getDictionary(locale);
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalItems <= pageSize) return null;
  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, totalItems);

  return (
    <div
      data-testid={testId ?? "local-pagination-bar"}
      className="no-print flex items-center justify-between gap-3 pt-2.5 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400"
    >
      <span className="tabular-nums">
        {locale === "ar"
          ? `عرض ${start}–${end} من ${totalItems}`
          : `Showing ${start}–${end} of ${totalItems}`}
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
          className="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 sm:py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          {dict.actionPrevious}
        </button>
        <span className="tabular-nums inline-block" dir="ltr">
          {page} / {totalPages}
        </span>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          className="min-h-[44px] sm:min-h-[34px] px-3 py-1.5 sm:py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          {dict.actionNext}
        </button>
      </div>
    </div>
  );
};
