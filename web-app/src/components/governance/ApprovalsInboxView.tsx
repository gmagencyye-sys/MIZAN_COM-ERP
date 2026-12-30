import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, ClipboardCheck, RefreshCw, XCircle } from "lucide-react";
import type { LocaleCode } from "../../domain/i18n";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import type { MizanWebApiClient, Wave3ApprovalItem } from "../../api/mizanApiClient";
import { Batch3FeedbackBanner, formatApiError, hasPerm, type Batch3Feedback } from "../batch3/Batch3Shared";

interface ApprovalsInboxViewProps {
  readonly locale: LocaleCode;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly apiClient: MizanWebApiClient;
  readonly onRefreshAll?: () => Promise<void>;
}

const DOC_TYPES = [
  "supplier_invoice",
  "supplier_payment",
  "stock_transfer",
  "expense_claim",
  "depreciation_run",
  "fx_revaluation",
  "remittance_change_request",
  "exchange_rate_proposal",
] as const;

export const ApprovalsInboxView: React.FC<ApprovalsInboxViewProps> = ({
  locale,
  isOnline,
  tenantContext,
  apiClient,
  onRefreshAll,
}) => {
  const isAr = locale === "ar";
  const aeId = tenantContext.accountingEntityId.trim();

  const [statusFilter, setStatusFilter] = useState<"pending" | "approved" | "rejected" | "">("pending");
  const [docTypeFilter, setDocTypeFilter] = useState("");
  const [items, setItems] = useState<Wave3ApprovalItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [offset, setOffset] = useState(0);
  const limit = 25;
  const [selected, setSelected] = useState<Wave3ApprovalItem | null>(null);
  const [decisionNote, setDecisionNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Batch3Feedback | null>(null);

  const loadApprovals = useCallback(async () => {
    if (!aeId || !isOnline) return;
    setLoading(true);
    try {
      const res = await apiClient.listApprovals(aeId, {
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(docTypeFilter ? { document_type: docTypeFilter } : {}),
        limit,
        offset,
      });
      if (res.ok && res.data) {
        setItems([...res.data.items]);
        setTotalCount(res.data.total_count);
      } else {
        setFeedback({ kind: "error", text: formatApiError(res, locale) });
      }
    } finally {
      setLoading(false);
    }
  }, [aeId, isOnline, statusFilter, docTypeFilter, offset, apiClient, locale]);

  useEffect(() => {
    void loadApprovals();
  }, [loadApprovals]);

  const handleDecide = async (item: Wave3ApprovalItem, decision: "approve" | "reject") => {
    if (!aeId || !isOnline) return;
    if (decision === "reject" && decisionNote.trim().length < 3) {
      setFeedback({
        kind: "error",
        text: isAr ? "يجب إدخال سبب الرفض (3 أحرف على الأقل)." : "Rejection note must be at least 3 characters.",
      });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiClient.decideApproval(aeId, item.id, {
        decision,
        ...(decisionNote.trim() ? { note: decisionNote.trim() } : {}),
        ...(item.version ? { expected_version: item.version } : {}),
      });
      if (res.ok) {
        setFeedback({
          kind: "success",
          text:
            decision === "approve"
              ? isAr ? `تم اعتماد ${item.document_number}` : `Approved ${item.document_number}`
              : isAr ? `تم رفض ${item.document_number}` : `Rejected ${item.document_number}`,
        });
        setDecisionNote("");
        setSelected(null);
        await loadApprovals();
        await onRefreshAll?.();
      } else {
        setFeedback({ kind: "error", text: formatApiError(res, locale) });
        await loadApprovals();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5" data-testid="approvals-inbox-view">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <ClipboardCheck className="w-5 h-5 text-[#155E59]" />
            <span>{isAr ? "صندوق الاعتمادات الموحّد — Maker-Checker (M45)" : "Unified Approvals Inbox — Maker-Checker (M45)"}</span>
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            {isAr
              ? "مراجعة واعتماد المستندات التشغيلية الفعلية مع منع الاعتماد الذاتي وتوثيق سجل القرار."
              : "Review and decide real operational documents with enforced maker-checker separation and audit history."}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadApprovals()}
          disabled={!isOnline || loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 text-xs font-medium"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>{isAr ? "تحديث" : "Refresh"}</span>
        </button>
      </div>

      <Batch3FeedbackBanner feedback={feedback} />

      <div className="flex flex-wrap items-center gap-2 text-xs">
        {(
          [
            ["pending", isAr ? "بانتظار الاعتماد" : "Pending"],
            ["approved", isAr ? "معتمدة" : "Approved"],
            ["rejected", isAr ? "مرفوضة" : "Rejected"],
            ["", isAr ? "الكل" : "All"],
          ] as const
        ).map(([val, label]) => (
          <button
            key={val || "all"}
            type="button"
            data-testid={`approvals-filter-${val || "all"}`}
            onClick={() => {
              setStatusFilter(val);
              setOffset(0);
            }}
            className={`px-3 py-1.5 rounded font-semibold ${
              statusFilter === val
                ? "bg-[#155E59] text-white"
                : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
            }`}
          >
            {label}
          </button>
        ))}

        <select
          value={docTypeFilter}
          onChange={(e) => {
            setDocTypeFilter(e.target.value);
            setOffset(0);
          }}
          className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
        >
          <option value="">{isAr ? "كل أنواع المستندات" : "All Document Types"}</option>
          {DOC_TYPES.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
        {items.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            {isAr ? "لا توجد طلبات اعتماد في هذا التصنيف." : "No approval requests found for the selected filter."}
          </div>
        ) : (
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400">
                <th className="py-2 px-3 text-start">{isAr ? "المستند" : "Document"}</th>
                <th className="py-2 px-3 text-start">{isAr ? "النوع" : "Type"}</th>
                <th className="py-2 px-3 text-start">{isAr ? "المُعدّ (Maker)" : "Maker"}</th>
                <th className="py-2 px-3 text-end">{isAr ? "المبلغ" : "Amount"}</th>
                <th className="py-2 px-3 text-start">{isAr ? "تقدم المراحل" : "Stage Progress"}</th>
                <th className="py-2 px-3 text-start">{isAr ? "الحالة" : "Status"}</th>
                <th className="py-2 px-3 text-end">{isAr ? "الإجراء" : "Action"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="py-2 px-3 font-mono-tabular font-semibold">{item.document_number}</td>
                  <td className="py-2 px-3 font-mono-tabular">{item.document_type}</td>
                  <td className="py-2 px-3">{item.maker_name}</td>
                  <td className="py-2 px-3 text-end font-mono-tabular">
                    {item.amount_minor ? `${item.amount_minor} ${item.currency_code ?? ""}` : "—"}
                  </td>
                  <td className="py-2 px-3">
                    {item.workflow_id && item.step_order && item.total_steps
                      ? `${isAr ? "المرحلة" : "Stage"} ${item.step_order} / ${item.total_steps}`
                      : (isAr ? "مرحلة واحدة" : "Single stage")}
                  </td>
                  <td className="py-2 px-3 uppercase font-semibold">{item.status}</td>
                  <td className="py-2 px-3 text-end">
                    <button
                      type="button"
                      data-testid={`approval-open-${item.id}`}
                      onClick={() => {
                        setSelected(item);
                        setDecisionNote("");
                      }}
                      className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px] font-medium"
                    >
                      {isAr ? "التفاصيل" : "Inspect"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {totalCount > limit && (
        <div className="flex items-center justify-between text-xs">
          <span>{`${offset + 1} - ${Math.min(offset + limit, totalCount)} / ${totalCount}`}</span>
          <div className="space-x-2">
            <button
              type="button"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - limit))}
              className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
            >
              {isAr ? "السابق" : "Prev"}
            </button>
            <button
              type="button"
              disabled={offset + limit >= totalCount}
              onClick={() => setOffset(offset + limit)}
              className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700 disabled:opacity-40"
            >
              {isAr ? "التالي" : "Next"}
            </button>
          </div>
        </div>
      )}

      {selected && (
        <section
          data-testid="approval-detail-card"
          className="bg-white dark:bg-slate-900 border border-[#155E59]/40 rounded-lg p-5 space-y-3 text-xs"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-sm">{selected.document_number} — {selected.document_type}</h3>
            <button type="button" onClick={() => setSelected(null)} className="text-slate-500 hover:underline">
              {isAr ? "إغلاق" : "Close"}
            </button>
          </div>
          <p className="text-slate-700 dark:text-slate-300">{selected.summary}</p>
          {selected.workflow_id && (
            <div data-testid="approval-stage-progress" className="rounded border border-slate-200 dark:border-slate-700 p-3 space-y-2">
              <div className="font-semibold">
                {isAr ? "تقدم سلسلة الاعتماد" : "Approval workflow progress"}:
                {" "}{selected.step_order} / {selected.total_steps}
                {selected.step_order === selected.total_steps
                  ? (isAr ? " — المرحلة النهائية" : " — Final stage")
                  : (isAr ? " — مرحلة وسيطة" : " — Intermediate stage")}
              </div>
              <div className="text-slate-500">
                {isAr ? "الدور المطلوب:" : "Required role:"} {selected.required_role_code ?? "—"}
              </div>
              <ol className="list-decimal ps-5 space-y-1">
                {(selected.prior_approvers ?? []).map((approver) => (
                  <li key={approver.step_order}>
                    {isAr ? "المرحلة" : "Stage"} {approver.step_order}: {approver.name ?? approver.user_id ?? "—"} — {approver.status}
                  </li>
                ))}
              </ol>
            </div>
          )}
          <p className="text-slate-500">{isAr ? "الأثر المتوقع:" : "Expected impact:"} {selected.expected_impact}</p>
          <div className="flex flex-wrap gap-4 text-[11px] font-mono-tabular text-slate-500">
            <span>Maker: {selected.maker_name}</span>
            <span>Workflow: {selected.workflow_status}</span>
            {selected.checker_name && <span>Checker: {selected.checker_name}</span>}
            {selected.decision_note && <span>Note: {selected.decision_note}</span>}
          </div>

          {selected.status === "pending" && (
            <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              {!selected.can_current_actor_decide ? (
                <div className="text-amber-700 dark:text-amber-300 font-semibold">
                  {isAr
                    ? "لا يمكنك اعتماد أو رفض طلب أعددته بنفسك (سياسة Maker-Checker)."
                    : "Maker-Checker policy forbids deciding your own submission."}
                </div>
              ) : (
                <>
                  <textarea
                    data-testid="approval-decision-note"
                    value={decisionNote}
                    onChange={(e) => setDecisionNote(e.target.value)}
                    placeholder={isAr ? "ملاحظة القرار (إلزامية عند الرفض)" : "Decision note (required when rejecting)"}
                    className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    rows={2}
                  />
                  <div className="flex items-center gap-2">
                    {hasPerm(tenantContext, "approval.approve") && (
                      <button
                        type="button"
                        data-testid="approval-approve-btn"
                        disabled={!isOnline || busy}
                        onClick={() => void handleDecide(selected, "approve")}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-[#155E59] text-white font-semibold disabled:opacity-40"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{isAr ? "اعتماد" : "Approve"}</span>
                      </button>
                    )}
                    {hasPerm(tenantContext, "approval.reject") && selected.supports_reject && (
                      <button
                        type="button"
                        data-testid="approval-reject-btn"
                        disabled={!isOnline || busy}
                        onClick={() => void handleDecide(selected, "reject")}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-rose-700 text-white font-semibold disabled:opacity-40"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>{isAr ? "رفض" : "Reject"}</span>
                      </button>
                    )}
                    {!selected.supports_reject && (
                      <div
                        data-testid="approval-reject-blocked"
                        className="px-3 py-1.5 rounded border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 text-[11px] font-semibold"
                      >
                        {isAr
                          ? `الرفض محجوب (BLOCKED): لا يوجد مسار رفض أصلي لـ ${selected.document_type}.`
                          : `Reject BLOCKED: ${selected.reject_block_reason ?? `No native reject workflow for '${selected.document_type}'.`}`}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
