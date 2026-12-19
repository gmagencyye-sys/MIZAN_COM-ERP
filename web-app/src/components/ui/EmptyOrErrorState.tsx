import React from "react";
import { AlertCircle, CheckCircle2, FolderOpen, Loader2, RefreshCw, SearchX } from "lucide-react";
import { getDictionary, type LocaleCode } from "../../domain/i18n";

export type DataViewState = "loading" | "error" | "no_context" | "empty";

export interface EmptyOrErrorStateProps {
  readonly state: DataViewState;
  readonly locale: LocaleCode;
  readonly title?: string;
  readonly description?: string;
  readonly errorMessage?: string | null;
  readonly isFiltered?: boolean;
  readonly onRetry?: () => void;
  readonly onClearFilters?: () => void;
  readonly testId?: string;
}

/**
 * Strictly separates loading, error, no_context, and empty states (DEFECT-004).
 * Never maps an API error or network failure to an empty state.
 */
export const EmptyOrErrorState: React.FC<EmptyOrErrorStateProps> = ({
  state,
  locale,
  title,
  description,
  errorMessage,
  isFiltered = false,
  onRetry,
  onClearFilters,
  testId,
}) => {
  const dict = getDictionary(locale);

  if (state === "loading") {
    return (
      <div
        data-testid={testId ?? "view-state-loading"}
        role="status"
        aria-live="polite"
        className="flex flex-col items-center justify-center gap-2.5 p-8 text-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50"
      >
        <Loader2 className="w-5 h-5 text-[#155E59] animate-spin" aria-hidden="true" />
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
          {title ?? dict.stateLoadingTitle}
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {description ?? dict.stateLoadingBody}
        </p>
      </div>
    );
  }

  if (state === "error") {
    return (
      <div
        data-testid={testId ?? "view-state-error"}
        role="alert"
        className="flex flex-col items-center justify-center gap-3 p-6 text-center rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30"
      >
        <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400" aria-hidden="true" />
        <div className="space-y-1 max-w-lg">
          <p className="text-sm font-bold text-rose-900 dark:text-rose-200">
            {title ?? dict.stateErrorTitle}
          </p>
          <p className="text-xs text-rose-800/90 dark:text-rose-300 break-words">
            {errorMessage || description || (locale === "ar" ? "تحقق من الاتصال بالخادم وأعد المحاولة." : "Check your server connection and try again.")}
          </p>
        </div>
        {onRetry && (
          <button
            type="button"
            data-testid="state-retry-btn"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-xs font-semibold text-rose-900 dark:text-rose-100 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{dict.actionRetry}</span>
          </button>
        )}
      </div>
    );
  }

  if (state === "no_context") {
    return (
      <div
        data-testid={testId ?? "view-state-no-context"}
        role="status"
        className="flex flex-col items-center justify-center gap-2 p-7 text-center rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50/60 dark:bg-amber-950/20"
      >
        <FolderOpen className="w-5 h-5 text-amber-700 dark:text-amber-400" aria-hidden="true" />
        <p className="text-sm font-semibold text-amber-950 dark:text-amber-200">
          {title ?? dict.stateNoContextTitle}
        </p>
        <p className="text-xs text-amber-900/90 dark:text-amber-300/90 max-w-md">
          {description ?? dict.stateNoContextBody}
        </p>
      </div>
    );
  }

  return (
    <div
      data-testid={testId ?? (isFiltered ? "view-state-empty-filtered" : "view-state-empty")}
      className="flex flex-col items-center justify-center gap-2.5 p-7 text-center rounded-lg border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/30"
    >
      {isFiltered ? (
        <SearchX className="w-5 h-5 text-slate-400" aria-hidden="true" />
      ) : (
        <CheckCircle2 className="w-5 h-5 text-slate-400" aria-hidden="true" />
      )}
      <div className="space-y-1 max-w-md">
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
          {title ?? (isFiltered ? dict.stateFilteredEmptyTitle : dict.noDataEmptyTitle)}
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {description ?? (isFiltered ? dict.stateFilteredEmptyBody : dict.noDataEmptyBody)}
        </p>
      </div>
      {isFiltered && onClearFilters && (
        <button
          type="button"
          data-testid="state-clear-filters-btn"
          onClick={onClearFilters}
          className="mt-1 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors"
        >
          {dict.actionClearFilters}
        </button>
      )}
    </div>
  );
};
