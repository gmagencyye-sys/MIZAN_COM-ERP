import React from "react";
import { ArrowLeft, ArrowRight, CheckCircle2 } from "lucide-react";
import type { LocaleCode } from "../../domain/i18n";

export interface WorkflowStepItem {
  readonly id: string;
  readonly label: string;
  readonly active?: boolean;
  readonly completed?: boolean;
  readonly onClick: () => void;
}

export interface WorkflowNextStepBarProps {
  readonly locale: LocaleCode;
  readonly title: string;
  readonly steps: readonly WorkflowStepItem[];
  readonly testId?: string;
}

export const WorkflowNextStepBar: React.FC<WorkflowNextStepBarProps> = ({
  locale,
  title,
  steps,
  testId,
}) => {
  const ArrowIcon = locale === "ar" ? ArrowLeft : ArrowRight;

  return (
    <nav
      data-testid={testId ?? "workflow-next-step-bar"}
      aria-label={title}
      className="no-print bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
    >
      <span className="text-xs font-bold text-slate-700 dark:text-slate-300 shrink-0">
        {title}
      </span>
      <div className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-1 lg:pb-0">
        {steps.map((step, idx) => (
          <React.Fragment key={step.id}>
            <button
              type="button"
              onClick={step.onClick}
              className={`min-h-[44px] lg:min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                step.active
                  ? "bg-[#155E59] text-white"
                  : step.completed
                    ? "bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800 hover:bg-emerald-100"
                    : "bg-slate-50 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700"
              }`}
            >
              {step.completed && !step.active ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <span className="tabular-nums opacity-80">{idx + 1}.</span>
              )}
              <span>{step.label}</span>
            </button>
            {idx < steps.length - 1 && (
              <ArrowIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
            )}
          </React.Fragment>
        ))}
      </div>
    </nav>
  );
};
