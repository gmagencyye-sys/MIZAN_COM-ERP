import React, { useState, useEffect, useCallback } from "react";
import {
  APPROVED_NOTIFICATION_CATEGORIES,
  type MizanWebApiClient,
  type WebNotification,
  type WebNotificationPreferences,
  type EvaluateAlertsResult,
} from "../../api/mizanApiClient";
import {
  formatDomainCodeLabel,
  type LocaleCode,
  type Dictionary,
} from "../../domain/i18n";
import { EmptyOrErrorState } from "../ui/EmptyOrErrorState";
import { ActionHintButton } from "../ui/ActionHintButton";

export interface NotificationsCenterViewProps {
  readonly locale: LocaleCode;
  readonly dict: Dictionary;
  readonly isOnline: boolean;
  readonly apiClient: MizanWebApiClient;
  readonly accountingEntityId: string;
  readonly hasBootstrappedWorkspace?: boolean;
  readonly onUnreadCountChanged?: (count: number) => void;
  readonly initialTab?: "feed" | "preferences";
  readonly initialPrefs?: WebNotificationPreferences | null;
}

export const NotificationsCenterView: React.FC<NotificationsCenterViewProps> = ({
  locale,
  dict,
  isOnline,
  apiClient,
  accountingEntityId,
  hasBootstrappedWorkspace,
  onUnreadCountChanged,
  initialTab = "feed",
  initialPrefs = null,
}) => {
  const isAr = locale === "ar";
  const isWorkspaceReady = hasBootstrappedWorkspace ?? Boolean(accountingEntityId);
  const [tab, setTab] = useState<"feed" | "preferences">(initialTab);
  const [notifications, setNotifications] = useState<readonly WebNotification[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [prefsError, setPrefsError] = useState<string | null>(null);

  // Filters
  const [statusFilter, setStatusFilter] = useState<string>("unread");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");

  // Preferences
  const [prefScope, setPrefScope] = useState<"entity" | "global">(
    initialPrefs?.accounting_entity_id === null
      ? "global"
      : accountingEntityId
      ? "entity"
      : "global"
  );
  const [prefs, setPrefs] = useState<WebNotificationPreferences | null>(initialPrefs);
  const [expiryLeadDaysInput, setExpiryLeadDaysInput] = useState<string>(
    initialPrefs?.expiry_lead_days?.join(", ") ?? "30, 15, 7, 1"
  );
  const [prefsBusy, setPrefsBusy] = useState(false);
  const [evalResult, setEvalResult] = useState<EvaluateAlertsResult | null>(null);
  const [evalBusy, setEvalBusy] = useState(false);

  const scopeAeId = prefScope === "entity" && accountingEntityId ? accountingEntityId : null;

  const loadNotifications = useCallback(async () => {
    if (!isOnline || !isWorkspaceReady) return;
    const hasToken = await apiClient.hasBearerToken();
    if (!hasToken) {
      setError(
        isAr
          ? "يلزم تسجيل الدخول لتحميل الإشعارات."
          : "Sign in is required to load notifications."
      );
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiClient.listMyNotifications({
        status: statusFilter === "all" ? undefined : statusFilter,
        category: categoryFilter === "ALL" ? undefined : categoryFilter,
      });
      if (res.ok && res.data) {
        setNotifications(res.data);
        const unread = res.data.filter((n) => n.status === "unread").length;
        onUnreadCountChanged?.(unread);
      } else {
        setNotifications([]);
        setError(
          res.errorMessage
            ? res.errorMessage
            : res.status === 401
              ? isAr
                ? "انتهت الجلسة أو يلزم تسجيل الدخول لقراءة الإشعارات."
                : "Session expired or authentication required to load notifications."
              : isAr
                ? `تعذّر تحميل الإشعارات من الخادم (رمز ${res.status}).`
                : `Failed to load notifications from server (HTTP ${res.status}).`
        );
      }
    } catch (err) {
      setNotifications([]);
      setError(
        err instanceof Error
          ? err.message
          : isAr
            ? "تعذّر الاتصال بالخادم لتحميل الإشعارات."
            : "Failed to load notifications"
      );
    } finally {
      setLoading(false);
    }
  }, [apiClient, isOnline, isWorkspaceReady, isAr, statusFilter, categoryFilter, onUnreadCountChanged]);

  const loadPreferences = useCallback(async () => {
    if (!isOnline || !isWorkspaceReady) return;
    const hasToken = await apiClient.hasBearerToken();
    if (!hasToken) {
      setPrefsError(
        isAr
          ? "يلزم تسجيل الدخول لتحميل تفضيلات الإشعارات."
          : "Sign in is required to load notification preferences."
      );
      return;
    }
    setPrefsBusy(true);
    setPrefsError(null);
    try {
      const res = await apiClient.getMyNotificationPreferences(scopeAeId);
      if (res.ok && res.data) {
        setPrefs(res.data);
        setExpiryLeadDaysInput(res.data.expiry_lead_days.join(", "));
      } else {
        setPrefsError(
          res.errorMessage
            ? res.errorMessage
            : res.status === 401
              ? isAr
                ? "انتهت الجلسة أو يلزم تسجيل الدخول لقراءة التفضيلات."
                : "Session expired or authentication required to load preferences."
              : isAr
                ? `تعذّر تحميل تفضيلات الإشعارات من الخادم (رمز ${res.status}).`
                : `Failed to load notification preferences (HTTP ${res.status}).`
        );
      }
    } catch (err) {
      setPrefsError(
        err instanceof Error
          ? err.message
          : isAr
            ? "تعذّر الاتصال بالخادم لتحميل التفضيلات."
            : "Failed to load preferences"
      );
    } finally {
      setPrefsBusy(false);
    }
  }, [apiClient, isOnline, isWorkspaceReady, isAr, scopeAeId]);

  useEffect(() => {
    if (!isWorkspaceReady) return;
    if (tab === "feed") {
      void loadNotifications();
    } else {
      void loadPreferences();
    }
  }, [tab, isWorkspaceReady, loadNotifications, loadPreferences]);

  const handleMarkRead = async (id: string) => {
    try {
      const res = await apiClient.markMyNotificationRead(id);
      if (res.ok) {
        await loadNotifications();
      }
    } catch {
      // handled cleanly via UI refresh
    }
  };

  const handleDismiss = async (id: string) => {
    try {
      const res = await apiClient.dismissMyNotification(id);
      if (res.ok) {
        await loadNotifications();
      }
    } catch {
      // handled cleanly via UI refresh
    }
  };

  const handleMarkAllRead = async () => {
    try {
      const res = await apiClient.markAllMyNotificationsRead();
      if (res.ok) {
        setMessage(
          isAr
            ? `تم تحديد ${res.data?.updated_count ?? 0} إشعار كمقروء.`
            : `Marked ${res.data?.updated_count ?? 0} notifications as read.`
        );
        await loadNotifications();
      }
    } catch {
      // handled cleanly
    }
  };

  const handleEvaluateAlerts = async () => {
    if (!accountingEntityId) return;
    setEvalBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiClient.evaluateAlerts(accountingEntityId);
      if (res.ok && res.data) {
        setEvalResult(res.data);
        setMessage(
          isAr
            ? `تم تقييم التنبيهات: تم إنشاء ${res.data.alerts_generated_count} إشعار جديد.`
            : `Evaluated alerts: generated ${res.data.alerts_generated_count} new notifications.`
        );
        await loadNotifications();
      } else {
        setError(res.errorMessage || (isAr ? "تعذّر تقييم التنبيهات." : "Failed to evaluate alerts"));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : isAr ? "خطأ أثناء تقييم التنبيهات." : "Error evaluating alerts");
    } finally {
      setEvalBusy(false);
    }
  };

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prefs) return;

    const rawTokens = expiryLeadDaysInput
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    const parsedLeadDays: number[] = [];
    for (const token of rawTokens) {
      if (!/^[0-9]+$/.test(token)) {
        setError(
          isAr
            ? "أيام الإشعار المسبق يجب أن تكون أرقاماً صحيحة مفصولة بفاصلة (0–365)."
            : "Expiry lead days must be comma-separated integers between 0 and 365."
        );
        return;
      }
      const num = Number.parseInt(token, 10);
      if (num < 0 || num > 365) {
        setError(
          isAr
            ? "كل يوم في أيام الإشعار المسبق يجب أن يكون بين 0 و 365."
            : "Each expiry lead day must be between 0 and 365."
        );
        return;
      }
      if (!parsedLeadDays.includes(num)) {
        parsedLeadDays.push(num);
      }
    }
    if (parsedLeadDays.length === 0 || parsedLeadDays.length > 12) {
      setError(
        isAr
          ? "يجب إدخال من 1 إلى 12 قيمة لأيام الإشعار المسبق."
          : "Provide between 1 and 12 expiry lead days."
      );
      return;
    }

    setPrefsBusy(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiClient.updateMyNotificationPreferences(
        {
          accounting_entity_id: scopeAeId,
          global_enabled: prefs.global_enabled,
          expiry_alerts_enabled: prefs.expiry_alerts_enabled,
          expiry_lead_days: parsedLeadDays,
          reminder_time_local: prefs.reminder_time_local,
          timezone: prefs.timezone,
          quiet_hours_start: prefs.quiet_hours_start,
          quiet_hours_end: prefs.quiet_hours_end,
          categories: { ...prefs.categories, SECURITY_ALERT: true },
          channels: { ...prefs.channels, in_app: true },
        },
        scopeAeId
      );
      if (res.ok && res.data) {
        setPrefs(res.data);
        setExpiryLeadDaysInput(res.data.expiry_lead_days.join(", "));
        setMessage(isAr ? "تم حفظ تفضيلات الإشعارات بنجاح." : "Notification preferences saved successfully.");
      } else {
        setError(res.errorMessage || (isAr ? "تعذّر حفظ التفضيلات." : "Failed to save preferences"));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : isAr ? "خطأ أثناء حفظ التفضيلات." : "Error saving preferences");
    } finally {
      setPrefsBusy(false);
    }
  };

  const filteredNotifications = notifications.filter((n) => {
    if (categoryFilter !== "ALL" && n.category !== categoryFilter) return false;
    return true;
  });

  const isFiltered = categoryFilter !== "ALL" || statusFilter !== "all";
  const evalDisabledReason = !isOnline
    ? dict.reasonOffline
    : !accountingEntityId
      ? dict.reasonNoEntity
      : evalBusy
        ? dict.reasonBusy
        : null;
  const feedActionDisabledReason = !isOnline
    ? dict.reasonOffline
    : loading
      ? dict.reasonBusy
      : null;

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 sm:p-6 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-start justify-between gap-3 mb-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              {dict.notificationsCenterTitle}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {isAr
                ? "تنبيهات قرب انتهاء الصلاحية ونقص المخزون والاعتمادات وأمان الحساب حسب تفضيلاتك الشخصية."
                : "Expiry alerts, low-stock notices, approvals, and security alerts tailored to your account."}
            </p>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <ActionHintButton
              type="button"
              testId="notifications-evaluate-btn"
              onClick={handleEvaluateAlerts}
              disabled={evalBusy || !isOnline || !accountingEntityId}
              disabledReason={evalDisabledReason}
              wrapperClassName="inline-flex flex-col items-stretch sm:items-end gap-0.5 w-full sm:w-auto"
              className="w-full sm:w-auto min-h-[44px] sm:min-h-[36px] px-3 py-1.5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-md transition-colors disabled:opacity-50"
            >
              {evalBusy
                ? isAr
                  ? "جارٍ التقييم..."
                  : "Evaluating..."
                : isAr
                  ? "فحص وتوليد التنبيهات"
                  : "Evaluate Live Alerts"}
            </ActionHintButton>
          </div>
        </div>

        {message && (
          <div className="mb-4 p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-md text-xs text-emerald-700 dark:text-emerald-300">
            {message}
          </div>
        )}

        {evalResult && (
          <div className="mb-4 p-3 bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-800 rounded-md text-xs text-teal-800 dark:text-teal-200 flex flex-wrap items-center justify-between gap-4">
            <div>
              <span className="font-semibold">{isAr ? "التنبيهات المنشأة:" : "Alerts Generated:"}</span>{" "}
              <span dir="ltr" className="tabular-nums">{evalResult.alerts_generated_count}</span>
            </div>
            <div>
              <span className="font-semibold">{isAr ? "وقت التقييم:" : "Evaluated At:"}</span>{" "}
              <span dir="ltr" className="font-mono-tabular">{evalResult.evaluated_at_utc}</span>
            </div>
            <div>
              <span className="font-semibold">{isAr ? "عدد الإشعارات المضافة:" : "Alert Count:"}</span>{" "}
              <span dir="ltr" className="tabular-nums">{evalResult.alerts.length}</span>
            </div>
          </div>
        )}

        {!isWorkspaceReady && (
          <div
            role="status"
            data-testid="notifications-bootstrap-required"
            className="mb-4 p-4 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-md text-sm text-amber-900 dark:text-amber-200"
          >
            {isAr
              ? "أكمل إعداد المنشأة ومساحة العمل أولاً لتفعيل صندوق الإشعارات وتفضيلات التنبيه."
              : "Complete your company and workspace setup first to enable notifications and alert preferences."}
          </div>
        )}

        {error && (
          <div
            role="alert"
            data-testid="notifications-error-banner"
            className="mb-4 p-4 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-md text-sm text-rose-800 dark:text-rose-200 flex flex-wrap items-center justify-between gap-3"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void loadNotifications()}
              className="px-3 py-1 rounded-md border border-rose-300 dark:border-rose-700 text-xs font-semibold hover:bg-rose-100 dark:hover:bg-rose-900/40"
            >
              {dict.actionRetry}
            </button>
          </div>
        )}

        {prefsError && tab === "preferences" && (
          <div
            role="alert"
            data-testid="notification-prefs-error-banner"
            className="mb-4 p-4 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-md text-sm text-rose-800 dark:text-rose-200 flex flex-wrap items-center justify-between gap-3"
          >
            <span>{prefsError}</span>
            <button
              type="button"
              onClick={() => void loadPreferences()}
              className="px-3 py-1 rounded-md border border-rose-300 dark:border-rose-700 text-xs font-semibold hover:bg-rose-100 dark:hover:bg-rose-900/40"
            >
              {dict.actionRetry}
            </button>
          </div>
        )}

        {/* Tab switcher */}
        <div className="flex gap-2 overflow-x-auto max-w-full border-b border-slate-200 dark:border-slate-800 pb-3 mb-6">
          <button
            type="button"
            onClick={() => setTab("feed")}
            className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 transition-colors ${
              tab === "feed"
                ? "bg-[#155E59] text-white"
                : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200"
            }`}
          >
            {isAr ? "صندوق الإشعارات الواردة" : "Notifications Feed"}
          </button>
          <button
            type="button"
            onClick={() => setTab("preferences")}
            className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 transition-colors ${
              tab === "preferences"
                ? "bg-[#155E59] text-white"
                : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200"
            }`}
          >
            {isAr ? "تفضيلات وقنوات التنبيه" : "Alert Preferences & Channels"}
          </button>
        </div>

        {/* Feed Tab */}
        {tab === "feed" && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-between gap-3 p-3 bg-slate-50 dark:bg-slate-800/40 rounded-md border border-slate-200 dark:border-slate-800">
              <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3">
                <div className="flex items-center gap-1.5 text-xs">
                  <span className="text-slate-500 shrink-0">{isAr ? "الحالة:" : "Status:"}</span>
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[34px] px-2 py-1 text-base sm:text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-800"
                  >
                    <option value="unread">{isAr ? "غير المقروءة فقط" : "Unread Only"}</option>
                    <option value="all">{isAr ? "جميع الإشعارات" : "All"}</option>
                  </select>
                </div>

                <div className="flex items-center gap-1.5 text-xs">
                  <span className="text-slate-500 shrink-0">{isAr ? "التصنيف:" : "Category:"}</span>
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="flex-1 sm:flex-none min-h-[44px] sm:min-h-[34px] px-2 py-1 text-base sm:text-xs border border-slate-300 dark:border-slate-700 rounded bg-white dark:bg-slate-800"
                  >
                    <option value="ALL">{isAr ? "الكل" : "All"}</option>
                    {APPROVED_NOTIFICATION_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {formatDomainCodeLabel(cat, locale)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-stretch sm:items-start gap-2">
                <ActionHintButton
                  type="button"
                  testId="notifications-mark-all-btn"
                  onClick={handleMarkAllRead}
                  disabled={loading || !isOnline}
                  disabledReason={feedActionDisabledReason}
                  wrapperClassName="inline-flex flex-col items-stretch sm:items-end gap-0.5 flex-1 sm:flex-none"
                  className="min-h-[44px] sm:min-h-[34px] px-3 py-1 text-xs font-semibold text-teal-700 dark:text-teal-300 border border-teal-600 rounded hover:bg-teal-50 dark:hover:bg-teal-950/30 disabled:opacity-40 transition-colors"
                >
                  {isAr ? "تحديد الكل كمقروء" : "Mark All as Read"}
                </ActionHintButton>
                <ActionHintButton
                  type="button"
                  testId="notifications-refresh-btn"
                  onClick={loadNotifications}
                  disabled={loading || !isOnline}
                  disabledReason={feedActionDisabledReason}
                  wrapperClassName="inline-flex flex-col items-stretch sm:items-end gap-0.5 flex-1 sm:flex-none"
                  className="min-h-[44px] sm:min-h-[34px] px-3 py-1 text-xs font-semibold text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
                >
                  {loading ? (isAr ? "تحميل..." : "Loading...") : dict.actionRefresh}
                </ActionHintButton>
              </div>
            </div>

            {/* Notifications Feed List */}
            <div className="space-y-3">
              {filteredNotifications.length === 0 ? (
                error ? (
                  <EmptyOrErrorState
                    state="error"
                    locale={locale}
                    errorMessage={error}
                    onRetry={() => void loadNotifications()}
                    testId="notifications-error-empty-guard"
                  />
                ) : !isWorkspaceReady ? (
                  <EmptyOrErrorState
                    state="no_context"
                    locale={locale}
                    description={
                      isAr
                        ? "ستظهر إشعارات منشأتك هنا بعد إنشاء مساحة العمل."
                        : "Your company notifications will appear here once your workspace is created."
                    }
                    testId="notifications-no-context"
                  />
                ) : loading ? (
                  <EmptyOrErrorState
                    state="loading"
                    locale={locale}
                    testId="notifications-loading"
                  />
                ) : (
                  <EmptyOrErrorState
                    state="empty"
                    locale={locale}
                    isFiltered={isFiltered}
                    onClearFilters={() => {
                      setCategoryFilter("ALL");
                      setStatusFilter("all");
                    }}
                    title={
                      isFiltered
                        ? dict.stateFilteredEmptyTitle
                        : isAr
                          ? "لا توجد إشعارات حالياً"
                          : "No notifications yet"
                    }
                    testId="notifications-empty"
                  />
                )
              ) : (
                filteredNotifications.map((n) => (
                  <div
                    key={n.id}
                    className={`p-4 rounded-lg border transition-colors ${
                      n.status === "unread"
                        ? "bg-white dark:bg-slate-900 border-teal-500/50 shadow-xs"
                        : "bg-slate-50/50 dark:bg-slate-800/30 border-slate-200 dark:border-slate-800 opacity-80"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3 mb-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            n.severity === "CRITICAL"
                              ? "bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
                              : n.severity === "WARNING"
                              ? "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
                              : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          }`}
                        >
                          {formatDomainCodeLabel(n.severity, locale)}
                        </span>
                        <span className="text-[11px] font-semibold text-teal-700 dark:text-teal-300">
                          {formatDomainCodeLabel(n.category, locale)}
                        </span>
                        <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                          {n.title}
                        </h4>
                      </div>

                      <div dir="ltr" className="text-[10px] font-mono-tabular text-slate-500 whitespace-nowrap">
                        {new Date(n.created_at_utc).toLocaleString()}
                      </div>
                    </div>

                    <p className="text-xs text-slate-700 dark:text-slate-300 mb-3">
                      {n.body}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 border-t border-slate-100 dark:border-slate-800 pt-2">
                      <details>
                        <summary className="cursor-pointer text-[10px] text-slate-400 hover:text-slate-600">
                          {isAr ? "تفاصيل تقنية" : "Technical details"}
                        </summary>
                        <div dir="ltr" className="font-mono-tabular text-[10px] text-slate-500 mt-1">
                          {n.dedupe_key}
                        </div>
                      </details>

                      <div className="flex items-center gap-3">
                        {n.status === "unread" && (
                          <button
                            type="button"
                            onClick={() => handleMarkRead(n.id)}
                            className="min-h-[44px] sm:min-h-0 px-2 text-xs font-semibold text-teal-600 hover:text-teal-800"
                          >
                            {isAr ? "تحديد كمقروء" : "Mark as read"}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDismiss(n.id)}
                          className="min-h-[44px] sm:min-h-0 px-2 text-xs text-slate-400 hover:text-slate-600"
                        >
                          {isAr ? "تجاهل" : "Dismiss"}
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Preferences Tab */}
        {tab === "preferences" && prefs && (
          <form onSubmit={handleSavePreferences} className="space-y-5 max-w-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-slate-50 dark:bg-slate-800/40 rounded-md border border-slate-200 dark:border-slate-800">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {isAr ? "نطاق التفضيلات:" : "Preferences Scope:"}
              </div>
              <div className="flex items-center gap-2">
                {accountingEntityId && (
                  <button
                    type="button"
                    onClick={() => setPrefScope("entity")}
                    className={`px-3 py-1 text-xs font-semibold rounded transition-colors ${
                      prefScope === "entity"
                        ? "bg-[#155E59] text-white"
                        : "bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700"
                    }`}
                  >
                    {isAr ? "المنشأة الحالية" : "Current Entity"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPrefScope("global")}
                  className={`px-3 py-1 text-xs font-semibold rounded transition-colors ${
                    prefScope === "global"
                      ? "bg-[#155E59] text-white"
                      : "bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700"
                  }`}
                >
                  {isAr ? "عام (كل المنشآت)" : "Global (All Entities)"}
                </button>
              </div>
            </div>

            <div className="space-y-3">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={prefs.global_enabled}
                  onChange={(e) => setPrefs({ ...prefs, global_enabled: e.target.checked })}
                  className="rounded text-teal-600"
                />
                {isAr ? "تفعيل نظام الإشعارات والتنبيهات عالمياً" : "Enable Global Notifications"}
              </label>

              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={prefs.expiry_alerts_enabled}
                  onChange={(e) => setPrefs({ ...prefs, expiry_alerts_enabled: e.target.checked })}
                  className="rounded text-teal-600"
                />
                {isAr
                  ? "تفعيل تنبيهات قرب انتهاء الصلاحية للمخزون والدفعات"
                  : "Enable Expiry & Batch Tracking Alerts"}
              </label>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? "وقت التذكير اليومي (HH:MM)" : "Daily Reminder Time (HH:MM)"}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={prefs.reminder_time_local}
                  onChange={(e) => setPrefs({ ...prefs, reminder_time_local: e.target.value })}
                  className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 font-mono-tabular"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAr ? "المنطقة الزمنية" : "Timezone"}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={prefs.timezone}
                  onChange={(e) => setPrefs({ ...prefs, timezone: e.target.value })}
                  className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 font-mono-tabular"
                />
              </div>
            </div>

            <div className="pt-2">
              <label
                htmlFor="expiry_lead_days"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                {isAr
                  ? "أيام الإشعار المسبق قبل انتهاء الصلاحية"
                  : "Expiry Warning Lead Days"}
              </label>
              <input
                id="expiry_lead_days"
                name="expiry_lead_days"
                type="text"
                dir="ltr"
                value={expiryLeadDaysInput}
                onChange={(e) => setExpiryLeadDaysInput(e.target.value)}
                placeholder="30, 15, 7, 1"
                className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs border border-slate-300 dark:border-slate-700 rounded-md bg-white dark:bg-slate-800 font-mono-tabular"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                {isAr
                  ? "أدخل قيماً صحيحة من 0 إلى 365 مفصولة بفاصلة (من 1 إلى 12 موعداً)."
                  : "Comma-separated integers from 0 to 365 (1 to 12 thresholds)."}
              </p>
            </div>

            <div className="pt-2">
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                {isAr ? "تفضيلات فئات الإشعارات (12 فئة معتمدة)" : "Notification Categories (12 Approved)"}
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 bg-slate-50 dark:bg-slate-800/40 rounded-md border border-slate-200 dark:border-slate-800">
                {APPROVED_NOTIFICATION_CATEGORIES.map((cat) => {
                  const isLockedSecurity = cat === "SECURITY_ALERT";
                  const isChecked = isLockedSecurity ? true : (prefs.categories[cat] ?? true);
                  return (
                    <label
                      key={cat}
                      data-testid={`notif-pref-cat-${cat}`}
                      className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-300"
                    >
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          disabled={isLockedSecurity}
                          onChange={(e) => {
                            if (isLockedSecurity) return;
                            setPrefs({
                              ...prefs,
                              categories: { ...prefs.categories, [cat]: e.target.checked },
                            });
                          }}
                          className="rounded text-teal-600"
                        />
                        <span className="text-xs font-medium">
                          {formatDomainCodeLabel(cat, locale)}
                        </span>
                      </span>
                      {isLockedSecurity && (
                        <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                          {isAr ? "مقفلة للأمان" : "Locked"}
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="pt-2">
              <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                {isAr ? "قنوات التسليم الآمنة" : "Delivery Channels"}
              </span>
              <div
                data-delivery-policy="Fail-Closed"
                className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400"
              >
                <div className="flex items-center gap-2">
                  <input
                    data-testid="notif-channel-in_app"
                    type="checkbox"
                    checked={true}
                    disabled
                    className="rounded text-teal-600"
                  />
                  <span>
                    {isAr
                      ? "داخل التطبيق (مفعّلة دائماً لضمان وصول التنبيهات الأمنية)"
                      : "In-App (always enabled for security alerts)"}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    data-testid="notif-channel-email"
                    type="checkbox"
                    checked={prefs.channels["email"] ?? false}
                    onChange={(e) =>
                      setPrefs({
                        ...prefs,
                        channels: { ...prefs.channels, email: e.target.checked },
                      })
                    }
                    className="rounded text-teal-600"
                  />
                  <span>
                    {isAr
                      ? "البريد الإلكتروني (يتوقف بأمان عند عدم تهيئة المزوّد)"
                      : "Email (stops safely if provider unconfigured)"}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    data-testid="notif-channel-sms"
                    type="checkbox"
                    checked={prefs.channels["sms"] ?? false}
                    onChange={(e) =>
                      setPrefs({
                        ...prefs,
                        channels: { ...prefs.channels, sms: e.target.checked },
                      })
                    }
                    className="rounded text-teal-600"
                  />
                  <span>
                    {isAr
                      ? "الرسائل القصيرة SMS (تتوقف بأمان عند عدم تهيئة المزوّد)"
                      : "SMS (stops safely if provider unconfigured)"}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    data-testid="notif-channel-browser_push"
                    type="checkbox"
                    checked={prefs.channels["browser_push"] ?? false}
                    onChange={(e) =>
                      setPrefs({
                        ...prefs,
                        channels: { ...prefs.channels, browser_push: e.target.checked },
                      })
                    }
                    className="rounded text-teal-600"
                  />
                  <span>
                    {isAr
                      ? "إشعارات المتصفح (تتوقف بأمان عند عدم تهيئة المزوّد)"
                      : "Browser Push (stops safely if provider unconfigured)"}
                  </span>
                </div>
              </div>
            </div>

            <ActionHintButton
              type="submit"
              testId="notifications-save-prefs-btn"
              disabled={prefsBusy || !isOnline}
              disabledReason={!isOnline ? dict.reasonOffline : prefsBusy ? dict.reasonBusy : null}
              wrapperClassName="w-full sm:w-auto"
              className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 bg-[#155E59] hover:bg-[#114b47] text-white text-xs font-semibold rounded-md shadow-xs transition-colors disabled:opacity-50"
            >
              {prefsBusy ? (isAr ? "جارٍ الحفظ..." : "Saving...") : isAr ? "حفظ التفضيلات" : "Save Preferences"}
            </ActionHintButton>
          </form>
        )}
      </div>
    </div>
  );
};
