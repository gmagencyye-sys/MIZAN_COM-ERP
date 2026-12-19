import React from "react";
import { getDictionary, type LocaleCode } from "../../domain/i18n";
import { formatMinorBigInt } from "../../domain/monetary";

export interface CurrencyAmountEntry {
  readonly currencyCode: string | null | undefined;
  readonly minor: string | bigint | null | undefined;
  readonly scale?: number | null;
}

export interface CurrencySummaryTotal {
  readonly currencyCode: string;
  readonly scale: number | null;
  readonly totalMinor: bigint;
  readonly count: number;
}

/**
 * Sums amounts strictly per currency using BigInt only (zero IEEE-754 floats,
 * zero cross-currency summation).
 */
export function summarizeAmountsByCurrencyBigInt(
  entries: readonly CurrencyAmountEntry[]
): CurrencySummaryTotal[] {
  const map = new Map<string, { scale: number | null; total: bigint; count: number }>();

  for (const entry of entries) {
    const code = (entry.currencyCode ?? "").trim().toUpperCase();
    if (!code || entry.minor === null || entry.minor === undefined || entry.minor === "") {
      continue;
    }
    let val: bigint;
    try {
      val = typeof entry.minor === "bigint" ? entry.minor : BigInt(String(entry.minor).trim());
    } catch {
      continue;
    }
    const existing = map.get(code);
    if (existing) {
      existing.total += val;
      existing.count += 1;
      if (existing.scale === null && typeof entry.scale === "number") {
        existing.scale = entry.scale;
      }
    } else {
      map.set(code, {
        scale: typeof entry.scale === "number" ? entry.scale : null,
        total: val,
        count: 1,
      });
    }
  }

  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currencyCode, data]) => ({
      currencyCode,
      scale: data.scale,
      totalMinor: data.total,
      count: data.count,
    }));
}

export interface TableSummaryBarProps {
  readonly locale: LocaleCode;
  readonly loadedCount: number;
  readonly filteredCount: number;
  readonly pageStart?: number;
  readonly pageEnd?: number;
  readonly amountLabel?: string;
  readonly currencyAmounts?: readonly CurrencyAmountEntry[];
  readonly isPartialServerSet?: boolean;
  readonly testId?: string;
}

export const TableSummaryBar: React.FC<TableSummaryBarProps> = ({
  locale,
  loadedCount,
  filteredCount,
  pageStart,
  pageEnd,
  amountLabel,
  currencyAmounts,
  isPartialServerSet = false,
  testId,
}) => {
  const dict = getDictionary(locale);
  const currencyTotals = currencyAmounts ? summarizeAmountsByCurrencyBigInt(currencyAmounts) : [];
  const isMultiCurrency = currencyTotals.length > 1;
  const showFiltered = filteredCount !== loadedCount;
  const showPageRange =
    typeof pageStart === "number" &&
    typeof pageEnd === "number" &&
    filteredCount > 0 &&
    (pageStart > 1 || pageEnd < filteredCount);

  return (
    <div
      data-testid={testId ?? "table-summary-bar"}
      className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 text-xs"
    >
      <div className="flex flex-wrap items-center gap-3 text-slate-700 dark:text-slate-300">
        <span className="font-semibold text-slate-800 dark:text-slate-100">
          {dict.tableLoadedSummary}
        </span>
        <span className="tabular-nums" dir="ltr">
          {loadedCount}
        </span>
        {showFiltered && (
          <span className="text-slate-600 dark:text-slate-400">
            {locale === "ar"
              ? `· المطابق للفلتر: ${filteredCount}`
              : `· Matching: ${filteredCount}`}
          </span>
        )}
        {showPageRange && (
          <span className="text-slate-600 dark:text-slate-400 tabular-nums">
            {locale === "ar"
              ? `· الصفحة الحالية: ${pageStart}–${pageEnd}`
              : `· Page: ${pageStart}–${pageEnd}`}
          </span>
        )}
        {isPartialServerSet && (
          <span className="text-[11px] text-amber-800 dark:text-amber-300">
            {locale === "ar"
              ? "(ضمن السجلات المحمّلة حالياً فقط)"
              : "(loaded page subset only)"}
          </span>
        )}
      </div>

      {currencyTotals.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {amountLabel && (
            <span className="text-slate-500 dark:text-slate-400">{amountLabel}:</span>
          )}
          {currencyTotals.map((ct) => {
            const formatted =
              ct.scale !== null
                ? formatMinorBigInt(ct.totalMinor, ct.scale, ct.currencyCode)
                : `${ct.totalMinor.toString()} ${ct.currencyCode}`;
            return (
              <span
                key={ct.currencyCode}
                dir="ltr"
                data-testid={
                  testId
                    ? `${testId}-total-${ct.currencyCode}`
                    : `table-summary-total-${ct.currencyCode}`
                }
                className="font-mono-tabular font-bold px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                {formatted}
              </span>
            );
          })}
          {isMultiCurrency && (
            <span
              data-testid={
                testId
                  ? `${testId}-multicurrency-notice`
                  : "table-summary-multicurrency-notice"
              }
              className="text-[11px] font-medium text-amber-800 dark:text-amber-300"
            >
              {dict.tableMultiCurrencyNotice}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
