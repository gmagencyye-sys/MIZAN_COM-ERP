import React from "react";

interface MizanBrandLogoProps {
  readonly variant?: "mark" | "horizontal" | "stacked";
  readonly size?: "sm" | "md" | "lg";
  readonly onDark?: boolean;
  readonly showTagline?: boolean;
  readonly tagline?: string;
  readonly className?: string;
}

const MARK_SIZES = {
  sm: "w-7 h-7",
  md: "w-9 h-9",
  lg: "w-12 h-12",
} as const;

/**
 * MIZANCOM ERP360 — Meridian Orbit Brand Mark & Lockup (Red & Gold Enterprise).
 * Renders crisp inline SVG geometry with Sovereign Gold pivot accent and
 * strict Arabic/English brand-name lock ("MIZANCOM ERP360").
 */
export const MizanBrandLogo: React.FC<MizanBrandLogoProps> = ({
  variant = "horizontal",
  size = "md",
  onDark = false,
  showTagline = false,
  tagline,
  className = "",
}) => {
  const markSvg = (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      aria-hidden="true"
      className={`${MARK_SIZES[size]} shrink-0 rounded-lg`}
    >
      <rect
        width="64"
        height="64"
        rx="14"
        className={onDark ? "fill-[#881C2D]" : "fill-[#881C2D] dark:fill-[#5A1220]"}
      />
      {/* 360 Segmented Orbital Ring */}
      <circle
        cx="32"
        cy="32"
        r="24"
        fill="none"
        stroke="#FFFFFF"
        strokeOpacity="0.22"
        strokeWidth="1.5"
        strokeDasharray="34 10"
        strokeLinecap="round"
      />
      {/* Balance Datum Axis */}
      <path d="M12 34 H17 M47 34 H52" stroke="#F2C14E" strokeWidth="2.5" strokeLinecap="round" />
      {/* Geometric M Architecture */}
      <path
        d="M19 46 V18 L32 34 L45 18 V46"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="4.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Sovereign Gold Axis Pivot Node */}
      <circle cx="32" cy="34" r="3.4" fill="#F2C14E" />
    </svg>
  );

  if (variant === "mark") {
    return (
      <span className={`inline-flex items-center ${className}`} aria-label="MIZANCOM ERP360">
        {markSvg}
      </span>
    );
  }

  const titleClass = onDark
    ? "text-white font-bold tracking-tight"
    : "text-[#1D2430] dark:text-[#F4F3F1] font-bold tracking-tight";

  const subClass = onDark
    ? "text-[#F2C14E] text-[11px] font-medium"
    : "text-[#525C6A] dark:text-[#B4BCC8] text-xs";

  if (variant === "stacked") {
    return (
      <div className={`inline-flex flex-col items-center text-center gap-2 ${className}`}>
        {markSvg}
        <div className="space-y-0.5">
          <div dir="ltr" className={`${titleClass} ${size === "lg" ? "text-lg" : "text-base"}`}>
            MIZANCOM <span className="text-[#F2C14E]">ERP360</span>
          </div>
          {showTagline && tagline && <div className={subClass}>{tagline}</div>}
        </div>
      </div>
    );
  }

  return (
    <div className={`inline-flex items-center gap-3 min-w-0 ${className}`}>
      {markSvg}
      <div className="min-w-0">
        <div
          dir="ltr"
          className={`${titleClass} ${size === "sm" ? "text-sm" : "text-base"} truncate`}
        >
          MIZANCOM ERP360
        </div>
        {showTagline && tagline && <div className={`${subClass} truncate`}>{tagline}</div>}
      </div>
    </div>
  );
};
