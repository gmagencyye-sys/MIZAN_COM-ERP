import React from "react";
import { Info } from "lucide-react";

export interface ActionHintButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  readonly disabledReason?: string | null;
  readonly hintId?: string;
  readonly wrapperClassName?: string;
  readonly testId?: string;
}

/**
 * Accessible button that keeps real disabled state and pairs it with BOTH title
 * and a visible explanatory hint connected via aria-describedby (DEFECT-003).
 */
export const ActionHintButton: React.FC<ActionHintButtonProps> = ({
  disabled,
  disabledReason,
  hintId,
  wrapperClassName,
  testId,
  title,
  children,
  ...rest
}) => {
  const autoId = React.useId();
  const resolvedHintId = hintId ?? `action-hint-${autoId}`;
  const showHint = Boolean(disabled && disabledReason);

  return (
    <div className={wrapperClassName ?? "inline-flex flex-col items-start gap-1"}>
      <button
        {...rest}
        data-testid={testId}
        disabled={disabled}
        title={showHint ? disabledReason ?? title : title}
        aria-describedby={showHint ? resolvedHintId : rest["aria-describedby"]}
      >
        {children}
      </button>
      {showHint && (
        <span
          id={resolvedHintId}
          data-testid={testId ? `${testId}-reason` : undefined}
          className="text-[11px] leading-snug text-amber-800 dark:text-amber-300"
        >
          {disabledReason}
        </span>
      )}
    </div>
  );
};

export interface InlineImpactNoteProps {
  readonly text: string;
  readonly tone?: "info" | "warning";
  readonly testId?: string;
}

/**
 * Non-blocking inline accounting impact hint placed near sensitive actions
 * (post, reverse, close, lock) without intercepting clicks or opening modals.
 */
export const InlineImpactNote: React.FC<InlineImpactNoteProps> = ({
  text,
  tone = "info",
  testId,
}) => {
  return (
    <p
      data-testid={testId}
      className={`flex items-start gap-1.5 text-[11px] leading-relaxed rounded-md px-2.5 py-1.5 border ${
        tone === "warning"
          ? "bg-amber-50/70 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-200"
          : "bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400"
      }`}
    >
      <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
      <span>{text}</span>
    </p>
  );
};
