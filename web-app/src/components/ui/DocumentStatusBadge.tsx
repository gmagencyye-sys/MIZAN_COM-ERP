import React from "react";
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  Eye,
  FileEdit,
  GitCompare,
  Lock,
  PackageCheck,
  RotateCcw,
  Send,
  ShieldCheck,
  Truck,
  XCircle,
} from "lucide-react";
import type { LocaleCode } from "../../domain/i18n";

export type DocumentStatusKind =
  | "draft"
  | "validated"
  | "pending"
  | "submitted"
  | "requested"
  | "matched"
  | "exception"
  | "inspected"
  | "partially_accepted"
  | "accepted"
  | "approved"
  | "rejected"
  | "posted"
  | "partially_paid"
  | "paid"
  | "disputed"
  | "void"
  | "voided"
  | "reversed"
  | "reversal"
  | "dispatched"
  | "partially_received"
  | "received"
  | "recount_required"
  | "reviewed"
  | "open"
  | "closing"
  | "closed"
  | "locked"
  | "active"
  | "on_hold"
  | "inactive"
  | "cancelled"
  | "proposed"
  | "capitalized"
  | "disposed"
  | "calculated"
  | "preview"
  | "reimbursed"
  | "reopened"
  | "reconciled"
  | "unreconciled_fail_closed";

type StatusTone = "slate" | "emerald" | "teal" | "amber" | "rose" | "sky" | "indigo";

interface StatusMeta {
  readonly labelAr: string;
  readonly labelEn: string;
  readonly tone: StatusTone;
  readonly Icon: React.ComponentType<{ className?: string }>;
}

const STATUS_META_MAP: Record<string, StatusMeta> = {
  draft: {
    labelAr: "مسودة",
    labelEn: "Draft",
    tone: "slate",
    Icon: FileEdit,
  },
  validated: {
    labelAr: "تم التحقق",
    labelEn: "Validated",
    tone: "indigo",
    Icon: ShieldCheck,
  },
  pending: {
    labelAr: "قيد الانتظار",
    labelEn: "Pending",
    tone: "amber",
    Icon: Clock,
  },
  submitted: {
    labelAr: "مُرسل للمراجعة",
    labelEn: "Submitted",
    tone: "sky",
    Icon: Send,
  },
  requested: {
    labelAr: "مطلوب",
    labelEn: "Requested",
    tone: "sky",
    Icon: Send,
  },
  matched: {
    labelAr: "مطابق",
    labelEn: "Matched",
    tone: "sky",
    Icon: GitCompare,
  },
  exception: {
    labelAr: "فرق مطابقة",
    labelEn: "Exception",
    tone: "amber",
    Icon: AlertTriangle,
  },
  inspected: {
    labelAr: "تم الفحص",
    labelEn: "Inspected",
    tone: "sky",
    Icon: Eye,
  },
  partially_accepted: {
    labelAr: "مقبول جزئياً",
    labelEn: "Partially Accepted",
    tone: "amber",
    Icon: PackageCheck,
  },
  accepted: {
    labelAr: "مقبول",
    labelEn: "Accepted",
    tone: "indigo",
    Icon: CheckCircle2,
  },
  approved: {
    labelAr: "معتمد",
    labelEn: "Approved",
    tone: "indigo",
    Icon: ShieldCheck,
  },
  rejected: {
    labelAr: "مرفوض",
    labelEn: "Rejected",
    tone: "rose",
    Icon: XCircle,
  },
  posted: {
    labelAr: "مرحّل",
    labelEn: "Posted",
    tone: "emerald",
    Icon: CheckCircle2,
  },
  partially_paid: {
    labelAr: "مدفوع جزئياً",
    labelEn: "Partially Paid",
    tone: "teal",
    Icon: Clock,
  },
  paid: {
    labelAr: "مدفوع بالكامل",
    labelEn: "Paid",
    tone: "emerald",
    Icon: CheckCircle2,
  },
  disputed: {
    labelAr: "محل خلاف",
    labelEn: "Disputed",
    tone: "amber",
    Icon: AlertTriangle,
  },
  void: {
    labelAr: "ملغى محاسبياً",
    labelEn: "Void",
    tone: "rose",
    Icon: Ban,
  },
  voided: {
    labelAr: "ملغى محاسبياً",
    labelEn: "Voided",
    tone: "rose",
    Icon: Ban,
  },
  reversed: {
    labelAr: "معكوس",
    labelEn: "Reversed",
    tone: "amber",
    Icon: RotateCcw,
  },
  reversal: {
    labelAr: "قيد عكسي",
    labelEn: "Reversal",
    tone: "amber",
    Icon: RotateCcw,
  },
  dispatched: {
    labelAr: "تم الشحن",
    labelEn: "Dispatched",
    tone: "sky",
    Icon: Truck,
  },
  partially_received: {
    labelAr: "مستلم جزئياً",
    labelEn: "Partially Received",
    tone: "amber",
    Icon: PackageCheck,
  },
  received: {
    labelAr: "مستلم",
    labelEn: "Received",
    tone: "indigo",
    Icon: PackageCheck,
  },
  recount_required: {
    labelAr: "يتطلب إعادة جرد",
    labelEn: "Recount Required",
    tone: "amber",
    Icon: AlertTriangle,
  },
  reviewed: {
    labelAr: "تمت المراجعة",
    labelEn: "Reviewed",
    tone: "sky",
    Icon: Eye,
  },
  open: {
    labelAr: "مفتوحة",
    labelEn: "Open",
    tone: "emerald",
    Icon: CheckCircle2,
  },
  closing: {
    labelAr: "قيد الإقفال",
    labelEn: "Closing",
    tone: "amber",
    Icon: Clock,
  },
  closed: {
    labelAr: "مغلق",
    labelEn: "Closed",
    tone: "slate",
    Icon: Lock,
  },
  locked: {
    labelAr: "مقفلة نهائياً",
    labelEn: "Locked",
    tone: "slate",
    Icon: Lock,
  },
  active: {
    labelAr: "نشط",
    labelEn: "Active",
    tone: "emerald",
    Icon: CheckCircle2,
  },
  on_hold: {
    labelAr: "معلّق",
    labelEn: "On Hold",
    tone: "amber",
    Icon: AlertTriangle,
  },
  inactive: {
    labelAr: "معطّل",
    labelEn: "Inactive",
    tone: "slate",
    Icon: Ban,
  },
  cancelled: {
    labelAr: "ملغى",
    labelEn: "Cancelled",
    tone: "rose",
    Icon: XCircle,
  },
  proposed: {
    labelAr: "مقترح",
    labelEn: "Proposed",
    tone: "sky",
    Icon: FileEdit,
  },
  capitalized: {
    labelAr: "مرسمل",
    labelEn: "Capitalized",
    tone: "emerald",
    Icon: CheckCircle2,
  },
  disposed: {
    labelAr: "مستبعد",
    labelEn: "Disposed",
    tone: "slate",
    Icon: Ban,
  },
  calculated: {
    labelAr: "تم الاحتساب",
    labelEn: "Calculated",
    tone: "sky",
    Icon: Clock,
  },
  preview: {
    labelAr: "معاينة",
    labelEn: "Preview",
    tone: "sky",
    Icon: Eye,
  },
  reimbursed: {
    labelAr: "تم سداده وتعويضه",
    labelEn: "Reimbursed",
    tone: "emerald",
    Icon: CheckCircle2,
  },
  reopened: {
    labelAr: "أعيد فتحها",
    labelEn: "Reopened",
    tone: "amber",
    Icon: AlertTriangle,
  },
  reconciled: {
    labelAr: "مطابق",
    labelEn: "Reconciled",
    tone: "emerald",
    Icon: CheckCircle2,
  },
  unreconciled_fail_closed: {
    labelAr: "غير مطابق — إيقاف آمن",
    labelEn: "Unreconciled (Fail-Closed)",
    tone: "rose",
    Icon: AlertTriangle,
  },
};

const TONE_CLASSES: Record<StatusTone, string> = {
  slate:
    "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800/80 dark:text-slate-200 dark:border-slate-700",
  emerald:
    "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800",
  teal:
    "bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800",
  amber:
    "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800",
  rose:
    "bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800",
  sky:
    "bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800",
  indigo:
    "bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800",
};

export interface DocumentStatusBadgeProps {
  readonly status: string;
  readonly locale: LocaleCode;
  readonly testId?: string;
}

export function getDocumentStatusLabel(status: string, locale: LocaleCode): string {
  const normalized = status.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const meta = STATUS_META_MAP[normalized];
  if (meta) {
    return locale === "ar" ? meta.labelAr : meta.labelEn;
  }
  return locale === "ar" ? "غير محددة" : "Unknown";
}

export const DocumentStatusBadge: React.FC<DocumentStatusBadgeProps> = ({
  status,
  locale,
  testId,
}) => {
  const normalized = status.trim().toLowerCase().replace(/[\s-]+/g, "_");
  const meta = STATUS_META_MAP[normalized];
  const label = meta
    ? locale === "ar"
      ? meta.labelAr
      : meta.labelEn
    : locale === "ar"
      ? "غير محددة"
      : "Unknown";
  const toneClass = meta ? TONE_CLASSES[meta.tone] : TONE_CLASSES.slate;
  const Icon = meta ? meta.Icon : Clock;

  return (
    <span
      data-testid={testId}
      data-status={normalized}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold whitespace-nowrap shrink-0 ${toneClass}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
};
