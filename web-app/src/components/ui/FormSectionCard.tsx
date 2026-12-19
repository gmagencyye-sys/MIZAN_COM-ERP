import React from "react";
import { AlertCircle, ArrowLeft, ArrowRight, CheckCircle2, Info } from "lucide-react";
import type { LocaleCode } from "../../domain/i18n";

export interface FormSectionCardProps {
  readonly step?: number;
  readonly completed?: boolean;
  readonly title: string;
  readonly subtitle?: string;
  readonly headerRight?: React.ReactNode;
  readonly testId?: string;
  readonly children: React.ReactNode;
}

export const FormSectionCard: React.FC<FormSectionCardProps> = ({
  step,
  completed = false,
  title,
  subtitle,
  headerRight,
  testId,
  children,
}) => {
  return (
    <section
      data-testid={testId}
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-start gap-3 min-w-0">
          {step !== undefined && (
            <span
              aria-hidden="true"
              className={`w-7 h-7 rounded-md inline-flex items-center justify-center text-xs font-bold tabular-nums shrink-0 mt-0.5 ${
                completed
                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                  : "bg-teal-50 text-[#155E59] dark:bg-teal-950/60 dark:text-teal-300"
              }`}
            >
              {completed ? <CheckCircle2 className="w-4 h-4" /> : step}
            </span>
          )}
          <div className="space-y-0.5 min-w-0">
            <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
              {title}
            </h3>
            {subtitle && (
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {subtitle}
              </p>
            )}
          </div>
        </div>
        {headerRight && <div className="shrink-0">{headerRight}</div>}
      </div>
      {children}
    </section>
  );
};

export interface InlineFieldErrorProps {
  readonly message?: string | null;
  readonly id?: string;
}

export const InlineFieldError: React.FC<InlineFieldErrorProps> = ({ message, id }) => {
  if (!message) return null;
  return (
    <p
      id={id}
      role="alert"
      className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-rose-700 dark:text-rose-400"
    >
      <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </p>
  );
};

export interface PrerequisiteGuidanceProps {
  readonly locale: LocaleCode;
  readonly title: string;
  readonly description: string;
  readonly actionLabel?: string;
  readonly onAction?: () => void;
  readonly testId?: string;
}

export const PrerequisiteGuidance: React.FC<PrerequisiteGuidanceProps> = ({
  locale,
  title,
  description,
  actionLabel,
  onAction,
  testId,
}) => {
  const ArrowIcon = locale === "ar" ? ArrowLeft : ArrowRight;
  return (
    <div
      data-testid={testId}
      role="note"
      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-amber-200 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/30 p-4"
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <Info
          className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5"
          aria-hidden="true"
        />
        <div className="space-y-0.5 min-w-0">
          <p className="text-sm font-semibold text-amber-950 dark:text-amber-200">
            {title}
          </p>
          <p className="text-xs text-amber-900/90 dark:text-amber-300/90 leading-relaxed">
            {description}
          </p>
        </div>
      </div>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 hover:bg-amber-50 dark:hover:bg-slate-800 text-xs font-semibold text-amber-950 dark:text-amber-100 whitespace-nowrap shrink-0 self-start sm:self-center transition-colors"
        >
          <span>{actionLabel}</span>
          <ArrowIcon className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
};

export interface ReviewMetricItem {
  readonly label: string;
  readonly value: string;
  readonly tone?: "default" | "success" | "warning" | "danger";
  readonly ltr?: boolean;
}

export interface PrePostingReviewCardProps {
  readonly title: string;
  readonly items: readonly ReviewMetricItem[];
  readonly note?: string;
  readonly tone?: "neutral" | "success" | "warning";
  readonly testId?: string;
}

export const PrePostingReviewCard: React.FC<PrePostingReviewCardProps> = ({
  title,
  items,
  note,
  tone = "neutral",
  testId,
}) => {
  const containerTone =
    tone === "success"
      ? "border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/50 dark:bg-emerald-950/20"
      : tone === "warning"
        ? "border-amber-200 dark:border-amber-800/80 bg-amber-50/50 dark:bg-amber-950/20"
        : "border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60";

  return (
    <div
      data-testid={testId}
      className={`rounded-lg border p-4 space-y-3 ${containerTone}`}
    >
      <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
        {title}
      </div>
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {items.map((item) => {
          const valTone =
            item.tone === "success"
              ? "text-emerald-800 dark:text-emerald-300"
              : item.tone === "warning"
                ? "text-amber-800 dark:text-amber-300"
                : item.tone === "danger"
                  ? "text-rose-800 dark:text-rose-300"
                  : "text-slate-900 dark:text-white";
          return (
            <div key={item.label} className="space-y-0.5 min-w-0">
              <dt className="text-xs text-slate-600 dark:text-slate-400">
                {item.label}
              </dt>
              <dd
                dir={item.ltr ? "ltr" : undefined}
                className={`text-sm font-bold tabular-nums truncate ${valTone} ${item.ltr ? "text-start" : ""}`}
              >
                {item.value}
              </dd>
            </div>
          );
        })}
      </dl>
      {note && (
        <p className="text-xs text-slate-600 dark:text-slate-400 pt-2 border-t border-slate-200/70 dark:border-slate-800 leading-relaxed">
          {note}
        </p>
      )}
    </div>
  );
};
