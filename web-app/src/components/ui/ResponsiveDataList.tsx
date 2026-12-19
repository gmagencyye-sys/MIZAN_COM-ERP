import React from "react";
import type { LocaleCode } from "../../domain/i18n";

export interface ResponsiveDataListProps<T> {
  readonly locale?: LocaleCode;
  readonly items: readonly T[];
  readonly getKey: (item: T, index: number) => string;
  /** Desktop/tablet (>= 768px) table markup with original E2E data-testid attributes */
  readonly renderTable?: () => React.ReactNode;
  /** Alternative prop accepting pre-rendered desktop/tablet table markup */
  readonly tableContent?: React.ReactNode;
  /** Mobile (< 768px) card markup using distinct mobile-card-* data-testid attributes */
  readonly renderCard?: (item: T, index: number) => React.ReactNode;
  /** Alternative prop for mobile (< 768px) card renderer */
  readonly renderMobileCard?: (item: T, index: number) => React.ReactNode;
  /** Shown across all viewports when items.length === 0 */
  readonly emptyState?: React.ReactNode;
  readonly desktopTestId?: string;
  readonly mobileListTestId?: string;
  readonly mobileCardsClassName?: string;
  readonly className?: string;
}

/**
 * Unified responsive container that preserves full desktop tables (>= md) with
 * their original E2E data-testid attributes while rendering touch-friendly
 * stacked record cards on mobile (< md). Never duplicate desktop data-testid
 * values inside renderCard / renderMobileCard.
 */
export function ResponsiveDataList<T>({
  items,
  getKey,
  renderTable,
  tableContent,
  renderCard,
  renderMobileCard,
  emptyState,
  desktopTestId,
  mobileListTestId,
  mobileCardsClassName = "space-y-3",
  className = "",
}: ResponsiveDataListProps<T>): React.ReactElement {
  if (items.length === 0 && emptyState) {
    return <div className={className}>{emptyState}</div>;
  }

  const desktopNode = renderTable ? renderTable() : tableContent;
  const cardRenderer = renderCard ?? renderMobileCard;

  return (
    <div className={className}>
      {/* Desktop & Wide Tablet Table View */}
      <div
        data-testid={desktopTestId}
        className="hidden md:block overflow-x-auto max-w-full"
      >
        {desktopNode}
      </div>

      {/* Mobile Touch Card View */}
      <div
        data-testid={mobileListTestId}
        className={`md:hidden ${mobileCardsClassName}`}
      >
        {cardRenderer &&
          items.map((item, idx) => (
            <React.Fragment key={getKey(item, idx)}>
              {cardRenderer(item, idx)}
            </React.Fragment>
          ))}
      </div>
    </div>
  );
}

export interface MobileRecordCardProps {
  readonly title: React.ReactNode;
  readonly subtitle?: React.ReactNode;
  readonly subtitleLtr?: boolean;
  readonly badge?: React.ReactNode;
  readonly highlightAmount?: React.ReactNode;
  readonly highlightLabel?: string;
  readonly highlightClassName?: string;
  readonly testId?: string;
  readonly footer?: React.ReactNode;
  readonly children?: React.ReactNode;
}

export const MobileRecordCard: React.FC<MobileRecordCardProps> = ({
  title,
  subtitle,
  subtitleLtr = false,
  badge,
  highlightAmount,
  highlightLabel,
  highlightClassName = "text-slate-900 dark:text-white",
  testId,
  footer,
  children,
}) => (
  <article
    data-testid={testId}
    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 shadow-xs min-w-0 max-w-full"
  >
    <div className="flex items-start justify-between gap-2.5 min-w-0">
      <div className="min-w-0 space-y-0.5 flex-1">
        <div className="text-sm font-bold text-slate-900 dark:text-white break-words leading-snug">
          {title}
        </div>
        {subtitle && (
          <div
            dir={subtitleLtr ? "ltr" : undefined}
            className={`text-xs text-slate-500 dark:text-slate-400 break-words ${
              subtitleLtr ? "font-mono-tabular inline-block text-start" : ""
            }`}
          >
            {subtitle}
          </div>
        )}
      </div>
      {badge && <div className="shrink-0">{badge}</div>}
    </div>

    {highlightAmount !== undefined && (
      <div className="flex items-baseline justify-between gap-2 rounded-md bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 px-3 py-2">
        {highlightLabel && (
          <span className="text-xs text-slate-600 dark:text-slate-400 min-w-0">
            {highlightLabel}
          </span>
        )}
        <span
          dir="ltr"
          className={`text-sm font-bold font-mono-tabular tabular-nums inline-block shrink-0 ${highlightClassName}`}
        >
          {highlightAmount}
        </span>
      </div>
    )}

    {children && (
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs min-w-0">
        {children}
      </dl>
    )}

    {footer && (
      <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2 [&>button]:min-h-[44px] [&>a]:min-h-[44px]">
        {footer}
      </div>
    )}
  </article>
);

export interface MobileRecordFieldProps {
  readonly label: string;
  readonly value: React.ReactNode;
  readonly ltr?: boolean;
  readonly mono?: boolean;
  readonly fullWidth?: boolean;
  readonly valueClassName?: string;
}

export const MobileRecordField: React.FC<MobileRecordFieldProps> = ({
  label,
  value,
  ltr = false,
  mono = false,
  fullWidth = false,
  valueClassName = "text-slate-800 dark:text-slate-200",
}) => (
  <div className={`${fullWidth ? "col-span-2" : ""} min-w-0 space-y-0.5`}>
    <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
      {label}
    </dt>
    <dd className={`text-xs font-medium break-words ${valueClassName}`}>
      {ltr ? (
        <span
          dir="ltr"
          className={`${mono ? "font-mono-tabular" : "font-mono-tabular"} tabular-nums inline-block`}
        >
          {value}
        </span>
      ) : mono ? (
        <span className="font-mono-tabular tabular-nums">{value}</span>
      ) : (
        value
      )}
    </dd>
  </div>
);
