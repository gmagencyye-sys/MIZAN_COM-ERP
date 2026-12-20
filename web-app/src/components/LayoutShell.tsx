import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  BarChart3,
  Bell,
  BookOpen,
  Boxes,
  Building2,
  CalendarCheck2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  Globe,
  Globe2,
  Landmark,
  LayoutGrid,
  LogOut,
  Menu,
  Moon,
  Package,
  QrCode,
  Receipt,
  Scale,
  Search,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Sun,
  UserPlus,
  WifiOff,
  X,
} from "lucide-react";
import type { Dictionary, LocaleCode } from "../domain/i18n";
import {
  BUSINESS_NAV_GROUPS,
  searchQuickJumpItems,
  type BusinessNavGroupId,
  type WorkspaceSectionId,
} from "../domain/modulesCatalog";
import type { ActiveTenantContext } from "../domain/onlineOnlyGuard";
import type { EntityContextData, MeWorkspacesResult } from "../api/mizanApiClient";

interface LayoutShellProps {
  readonly locale: LocaleCode;
  readonly dict: Dictionary;
  readonly darkMode: boolean;
  readonly isOnline: boolean;
  readonly canInstall: boolean;
  readonly activeSection: WorkspaceSectionId;
  readonly tenantContext: ActiveTenantContext;
  readonly entityContext?: EntityContextData | null;
  readonly unreadNotificationsCount?: number;
  readonly meWorkspaces?: MeWorkspacesResult | null;
  readonly onSwitchWorkspace?: (workspaceId: string, entityId: string) => void;
  readonly onSwitchPeriod?: (periodId: string) => void;
  readonly onSelectSection: (section: WorkspaceSectionId, subTab?: string) => void;
  readonly onToggleLocale: () => void;
  readonly onToggleDarkMode: () => void;
  readonly onInstallPwa: () => void;
  readonly onWipeSession: () => void;
  readonly lastSyncedAtUtc?: string | null;
  readonly onOpenGlobalSearch?: () => void;
  readonly initialMobileNavOpen?: boolean;
  readonly children: React.ReactNode;
}

const GROUP_ICONS: Record<BusinessNavGroupId, React.ComponentType<{ className?: string }>> = {
  dashboard: LayoutGrid,
  sales: FileSpreadsheet,
  purchasing: ShoppingCart,
  inventory: Package,
  accounting: BookOpen,
  treasury: Landmark,
  reports_admin: BarChart3,
};

const ITEM_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  overview: LayoutGrid,
  notifications: Bell,
  commercial: FileSpreadsheet,
  "sales-customers": UserPlus,
  "sales-returns": Receipt,
  "sales-receipts": Landmark,
  "purchasing-suppliers": Building2,
  "purchasing-invoices": ShoppingCart,
  "purchasing-receipts": Package,
  "purchasing-payments": Landmark,
  inventory: Package,
  "inventory-transfers": Boxes,
  "inventory-counts": Scale,
  batches: QrCode,
  "ledger-coa": BookOpen,
  ledger: BookOpen,
  reconciliation: Scale,
  assets: Boxes,
  fx: Globe2,
  expenses: Receipt,
  period_close: CalendarCheck2,
  treasury: Landmark,
  reports: BarChart3,
  governance: ShieldCheck,
  onboarding: UserPlus,
  operations: Activity,
  settings: Settings,
};

export const LayoutShell: React.FC<LayoutShellProps> = ({
  locale,
  dict,
  darkMode,
  isOnline,
  canInstall,
  activeSection,
  tenantContext,
  entityContext = null,
  unreadNotificationsCount = 0,
  meWorkspaces,
  onSwitchWorkspace,
  onSwitchPeriod,
  onSelectSection,
  onToggleLocale,
  onToggleDarkMode,
  onInstallPwa,
  onWipeSession,
  lastSyncedAtUtc = null,
  onOpenGlobalSearch,
  initialMobileNavOpen = false,
  children,
}) => {
  const isAr = locale === "ar";
  const [mobileNavOpen, setMobileNavOpen] = useState(initialMobileNavOpen);
  const [quickJumpQuery, setQuickJumpQuery] = useState("");
  const [expandedGroups, setExpandedGroups] = useState<Record<BusinessNavGroupId, boolean>>({
    dashboard: true,
    sales: true,
    purchasing: true,
    inventory: true,
    accounting: true,
    treasury: true,
    reports_admin: true,
  });

  const toggleGroup = (id: BusinessNavGroupId) => {
    setExpandedGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const quickJumpResults = useMemo(
    () => (quickJumpQuery.trim() ? searchQuickJumpItems(quickJumpQuery) : []),
    [quickJumpQuery]
  );

  const handleNavClick = (section: WorkspaceSectionId, subTab?: string) => {
    onSelectSection(section, subTab);
    setQuickJumpQuery("");
    setMobileNavOpen(false);
  };

  useEffect(() => {
    if (!mobileNavOpen || typeof document === "undefined") return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMobileNavOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileNavOpen]);

  const activePeriodLabel = useMemo(() => {
    if (!tenantContext.fiscalPeriodId) return isAr ? "غير محددة" : "—";
    const found = entityContext?.fiscal_periods.find(
      (p) => p.id === tenantContext.fiscalPeriodId
    );
    if (found) return found.period_code;
    return isAr ? "الفترة النشطة" : "Active";
  }, [entityContext?.fiscal_periods, tenantContext.fiscalPeriodId, isAr]);

  const entityDisplayName =
    tenantContext.accountingEntityName ||
    entityContext?.accounting_entity_name ||
    (isAr ? "اختر منشأة" : "Select company");

  const renderSidebarNav = (isMobileDrawer = false) => (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Quick Jump Search */}
      <div className="p-3 border-b border-slate-100 dark:border-slate-800">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
          <input
            type="search"
            data-testid={isMobileDrawer ? "mobile-sidebar-quick-jump" : "sidebar-quick-jump"}
            aria-label={isAr ? "انتقال سريع إلى شاشة أو مهمة" : "Quick jump to a screen or task"}
            value={quickJumpQuery}
            onChange={(e) => setQuickJumpQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && quickJumpResults.length > 0) {
                e.preventDefault();
                const first = quickJumpResults[0]!;
                handleNavClick(first.section, first.subTab);
              }
            }}
            placeholder={isAr ? "بحث سريع في القائمة..." : "Quick jump..."}
            className="w-full min-h-[44px] lg:min-h-[38px] ps-9 pe-3 py-2 text-base sm:text-sm rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#155E59]"
          />
        </div>
      </div>

      <nav
        className="flex-1 p-3 space-y-2 overflow-y-auto"
        aria-label={
          isMobileDrawer
            ? isAr
              ? "القائمة الرئيسية للجوال"
              : "Mobile main navigation"
            : isAr
              ? "القائمة الرئيسية"
              : "Main navigation"
        }
      >
        {quickJumpQuery.trim() ? (
          quickJumpResults.length === 0 ? (
            <div className="px-3 py-6 text-center text-sm text-slate-500 dark:text-slate-400">
              {isAr ? "لا توجد نتائج مطابقة" : "No matching screens"}
            </div>
          ) : (
            <div className="space-y-1">
              {quickJumpResults.map((item) => {
                const Icon = ITEM_ICONS[item.key] ?? LayoutGrid;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleNavClick(item.section, item.subTab)}
                    className="w-full min-h-[44px] lg:min-h-[36px] flex items-center justify-between gap-2 px-3 py-2 rounded-md text-sm font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 text-start"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className="w-4 h-4 text-[#155E59] dark:text-teal-400 shrink-0" />
                      <span className="truncate">{isAr ? item.labelAr : item.labelEn}</span>
                    </span>
                    <span className="text-xs text-slate-400 shrink-0 truncate max-w-[90px]">
                      {isAr ? item.groupLabelAr : item.groupLabelEn}
                    </span>
                  </button>
                );
              })}
            </div>
          )
        ) : (
          BUSINESS_NAV_GROUPS.map((group) => {
            const GroupIcon = GROUP_ICONS[group.id];
            const isExpanded = expandedGroups[group.id];
            return (
              <div key={group.id} className="space-y-1">
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() => toggleGroup(group.id)}
                  className="w-full min-h-[44px] lg:min-h-[34px] flex items-center justify-between gap-2 px-2.5 py-2 rounded-md text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <GroupIcon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{isAr ? group.labelAr : group.labelEn}</span>
                  </span>
                  {isExpanded ? (
                    <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                  )}
                </button>

                {isExpanded && (
                  <div className="space-y-0.5 ps-2">
                    {group.items.map((item) => {
                      const Icon = ITEM_ICONS[item.key] ?? LayoutGrid;
                      const active = activeSection === item.section && Boolean(item.testId);
                      const resolvedTestId = isMobileDrawer
                        ? item.testId
                          ? `mobile-drawer-${item.testId}`
                          : undefined
                        : item.testId;
                      return (
                        <button
                          key={item.key}
                          type="button"
                          data-testid={resolvedTestId}
                          onClick={() => handleNavClick(item.section, item.subTab)}
                          className={`w-full min-h-[44px] lg:min-h-[36px] flex items-center justify-between gap-2 px-3 py-2 rounded-md text-sm font-medium transition-colors text-start ${
                            active
                              ? "bg-[#155E59] text-white"
                              : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <Icon className="w-4 h-4 shrink-0" />
                            <span className="truncate">{isAr ? item.labelAr : item.labelEn}</span>
                          </span>
                          {item.showUnreadBadge && unreadNotificationsCount > 0 && (
                            <span
                              dir="ltr"
                              className={`text-xs font-bold tabular-nums inline-block shrink-0 ${
                                active ? "text-teal-100" : "text-[#155E59] dark:text-teal-400"
                              }`}
                            >
                              {unreadNotificationsCount > 99 ? "99+" : unreadNotificationsCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </nav>
    </div>
  );

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip flex bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Persistent Sidebar (272px) */}
      <aside className="no-print hidden lg:flex lg:flex-col lg:w-[272px] lg:shrink-0 border-e border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-slate-200 dark:border-slate-800">
          <img
            src="/favicon.svg"
            alt={dict.appTitle}
            className="w-8 h-8 rounded-md shrink-0"
          />
          <div className="min-w-0">
            <div className="text-base font-bold tracking-tight text-slate-900 dark:text-white truncate">
              {dict.appTitle}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {isAr ? "إدارة الأعمال والمحاسبة" : "Business ERP"}
            </div>
          </div>
        </div>

        {renderSidebarNav(false)}
      </aside>

      {/* Mobile & Tablet Navigation Drawer (anchors right in RTL, left in LTR) */}
      {mobileNavOpen && (
        <div
          className="no-print fixed inset-0 z-50 lg:hidden flex justify-start"
          role="dialog"
          aria-modal="true"
          aria-label={isAr ? "قائمة التنقل" : "Navigation menu"}
          data-testid="mobile-nav-drawer"
        >
          <div
            data-testid="mobile-nav-backdrop"
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]"
            onClick={() => setMobileNavOpen(false)}
          />
          <div
            data-testid="mobile-nav-panel"
            className="relative z-10 w-80 max-w-[85vw] max-h-[100dvh] bg-white dark:bg-slate-900 h-full flex flex-col border-e border-slate-200 dark:border-slate-800 shadow-xl"
          >
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <img src="/favicon.svg" alt={dict.appTitle} className="w-7 h-7 rounded shrink-0" />
                <span className="font-bold text-base truncate">{dict.appTitle}</span>
              </div>
              <button
                type="button"
                data-testid="mobile-nav-close-btn"
                onClick={() => setMobileNavOpen(false)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                aria-label={isAr ? "إغلاق القائمة" : "Close navigation"}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Mobile Context Switchers inside Drawer (< sm) */}
            {((meWorkspaces && meWorkspaces.workspaces.length > 0 && onSwitchWorkspace) ||
              (entityContext && entityContext.fiscal_periods.length > 0 && onSwitchPeriod)) && (
              <div className="sm:hidden p-3 space-y-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 shrink-0">
                {meWorkspaces && meWorkspaces.workspaces.length > 0 && onSwitchWorkspace && (
                  <div>
                    <label
                      htmlFor="mobile-drawer-workspace"
                      className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1"
                    >
                      {isAr ? "المنشأة النشطة" : "Active Company"}
                    </label>
                    <select
                      id="mobile-drawer-workspace"
                      className="w-full min-h-[44px] text-base bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-3 py-2 text-slate-900 dark:text-slate-100"
                      value={tenantContext.accountingEntityId || ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        for (const ws of meWorkspaces.workspaces) {
                          const found = ws.entities.find((ent) => ent.accounting_entity_id === val);
                          if (found) {
                            onSwitchWorkspace(ws.workspace_id, found.accounting_entity_id);
                            setMobileNavOpen(false);
                            break;
                          }
                        }
                      }}
                    >
                      {meWorkspaces.workspaces.map((ws) => (
                        <optgroup key={ws.workspace_id} label={ws.workspace_name}>
                          {ws.entities.map((ent) => (
                            <option key={ent.accounting_entity_id} value={ent.accounting_entity_id}>
                              {ent.legal_name}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </div>
                )}

                {entityContext && entityContext.fiscal_periods.length > 0 && onSwitchPeriod && (
                  <div>
                    <label
                      htmlFor="mobile-drawer-period"
                      className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1"
                    >
                      {dict.contextPeriod}
                    </label>
                    <select
                      id="mobile-drawer-period"
                      className="w-full min-h-[44px] text-base bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md px-3 py-2 text-slate-900 dark:text-slate-100"
                      value={tenantContext.fiscalPeriodId || ""}
                      onChange={(e) => {
                        onSwitchPeriod(e.target.value);
                        setMobileNavOpen(false);
                      }}
                    >
                      {entityContext.fiscal_periods.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.period_code}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}

            {renderSidebarNav(true)}

            {/* Mobile Drawer Utility Footer */}
            <div className="sm:hidden p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 pb-safe-nav flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onToggleDarkMode}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-3 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                <span>{dict.switchTheme}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  onWipeSession();
                }}
                className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-3 rounded-md border border-rose-200 dark:border-rose-800 bg-white dark:bg-slate-900 text-xs font-semibold text-rose-700 dark:text-rose-300"
              >
                <LogOut className="w-4 h-4" />
                <span>{dict.wipeSession}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 max-w-full flex flex-col">
        {/* Top Persistent Context Bar */}
        <header className="no-print sticky top-0 z-30 h-14 sm:h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-2.5 sm:px-4 lg:px-6 flex items-center justify-between gap-2 sm:gap-4 max-w-full">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <button
              type="button"
              data-testid="mobile-menu-btn"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 shrink-0"
              aria-label={isAr ? "فتح القائمة" : "Open navigation"}
            >
              <Menu className="w-5 h-5" />
            </button>

            <div
              data-testid="topbar-context"
              data-entity-id={tenantContext.accountingEntityId || undefined}
              data-period-id={tenantContext.fiscalPeriodId || undefined}
              className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300 min-w-0 overflow-hidden"
            >
              <Building2 className="w-4 h-4 text-[#155E59] shrink-0 hidden sm:block" />
              <span className="font-semibold text-slate-900 dark:text-white truncate min-w-0">
                {entityDisplayName}
              </span>
              <span className="hidden md:inline text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
              <span className="hidden md:inline truncate">
                {activePeriodLabel}
              </span>
              {tenantContext.currencyCode && (
                <>
                  <span className="hidden xl:inline text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                  <span className="hidden xl:inline font-medium text-slate-700 dark:text-slate-300" dir="ltr">
                    {tenantContext.currencyCode}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <span
              data-testid="topbar-connection-indicator"
              title={isOnline ? (isAr ? "متصل" : "Online") : (isAr ? "غير متصل" : "Offline")}
              aria-label={isOnline ? (isAr ? "متصل" : "Online") : (isAr ? "غير متصل" : "Offline")}
              className={`sm:hidden w-2.5 h-2.5 rounded-full shrink-0 ${
                isOnline ? "bg-emerald-500" : "bg-amber-500"
              }`}
            />

            {meWorkspaces && meWorkspaces.workspaces.length > 0 && onSwitchWorkspace && (
              <select
                aria-label={isAr ? "تبديل المنشأة" : "Switch company"}
                className="hidden sm:block text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 text-slate-700 dark:text-slate-200 max-w-[160px] truncate"
                value={tenantContext.accountingEntityId || ""}
                onChange={(e) => {
                  const val = e.target.value;
                  for (const ws of meWorkspaces.workspaces) {
                    const found = ws.entities.find((ent) => ent.accounting_entity_id === val);
                    if (found) {
                      onSwitchWorkspace(ws.workspace_id, found.accounting_entity_id);
                      break;
                    }
                  }
                }}
              >
                {meWorkspaces.workspaces.map((ws) => (
                  <optgroup key={ws.workspace_id} label={ws.workspace_name}>
                    {ws.entities.map((ent) => (
                      <option key={ent.accounting_entity_id} value={ent.accounting_entity_id}>
                        {ent.legal_name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            )}

            {entityContext && entityContext.fiscal_periods.length > 0 && onSwitchPeriod && (
              <select
                aria-label={isAr ? "اختيار الفترة المالية" : "Select fiscal period"}
                className="hidden sm:block text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 text-slate-700 dark:text-slate-200 max-w-[130px] truncate"
                value={tenantContext.fiscalPeriodId || ""}
                onChange={(e) => onSwitchPeriod(e.target.value)}
              >
                {entityContext.fiscal_periods.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.period_code}
                  </option>
                ))}
              </select>
            )}

            {lastSyncedAtUtc && (
              <span
                data-testid="topbar-last-sync"
                dir="ltr"
                title={isAr ? `آخر تحديث: ${lastSyncedAtUtc}` : `Last synced: ${lastSyncedAtUtc}`}
                className="hidden xl:inline-flex items-center px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-mono-tabular text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0"
              >
                {lastSyncedAtUtc.slice(11, 19)} UTC
              </span>
            )}

            <button
              type="button"
              data-testid="global-search-trigger"
              onClick={() => onOpenGlobalSearch?.()}
              aria-label={isAr ? "بحث شامل في النظام (Ctrl+K)" : "Global search (Ctrl+K)"}
              title={isAr ? "بحث شامل (Ctrl+K)" : "Global Search (Ctrl+K)"}
              className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-0 sm:px-2.5 inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium whitespace-nowrap shrink-0"
            >
              <Search className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="hidden md:inline">{isAr ? "بحث" : "Search"}</span>
              <kbd
                dir="ltr"
                className="hidden xl:inline-block px-1.5 py-0.5 text-[10px] font-mono-tabular rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
              >
                ⌘K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => onSelectSection("notifications")}
              className="relative min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
              aria-label={dict.navNotifications}
              title={dict.navNotifications}
            >
              <Bell className="w-4 h-4" />
              {unreadNotificationsCount > 0 && (
                <span
                  dir="ltr"
                  className="absolute -top-1 -end-1 px-1.5 min-w-[18px] text-center bg-[#155E59] text-white rounded-full text-xs font-bold leading-tight tabular-nums"
                >
                  {unreadNotificationsCount > 99 ? "99+" : unreadNotificationsCount}
                </span>
              )}
            </button>

            {canInstall && (
              <button
                type="button"
                onClick={onInstallPwa}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#155E59] hover:bg-[#0F4C48] text-white text-sm font-medium whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4" />
                <span>{dict.installApp}</span>
              </button>
            )}

            <button
              type="button"
              data-testid="locale-toggle-btn"
              onClick={onToggleLocale}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-2.5 sm:px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Globe className="w-4 h-4 shrink-0" />
              <span>{dict.switchLang}</span>
            </button>

            <button
              type="button"
              onClick={onToggleDarkMode}
              className="hidden sm:inline-flex items-center justify-center min-h-[36px] min-w-[36px] rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
              aria-label={dict.switchTheme}
              title={dict.switchTheme}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onWipeSession}
              className="hidden sm:inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/40 dark:hover:text-rose-300 whitespace-nowrap shrink-0"
              title={dict.wipeSession}
              aria-label={dict.wipeSession}
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden md:inline">{dict.wipeSession}</span>
            </button>
          </div>
        </header>

        {/* Offline Banner (only renders when actually offline) */}
        {!isOnline && (
          <div
            role="alert"
            className="no-print bg-amber-50 dark:bg-amber-950/60 border-b border-amber-300 dark:border-amber-800 px-4 lg:px-6 py-3 flex items-start gap-3"
          >
            <WifiOff className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="text-sm min-w-0">
              <div className="font-semibold text-amber-900 dark:text-amber-200">
                {dict.offlineLockTitle}
              </div>
              <div className="text-amber-800 dark:text-amber-300 text-sm mt-0.5 break-words">
                {dict.offlineLockBody}
              </div>
            </div>
          </div>
        )}

        {/* Main Viewport */}
        <main className="flex-1 p-3.5 sm:p-4 lg:p-6 pb-24 md:pb-6 max-w-[1440px] w-full min-w-0 mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Quick Bar (md:hidden, strictly distinct mobile-quick-* testIds) */}
      <nav
        aria-label={isAr ? "شريط الوصول السريع للجوال" : "Mobile quick navigation"}
        data-testid="mobile-quick-bar"
        className="no-print md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-t border-slate-200 dark:border-slate-800 pb-safe-nav px-1 pt-1 grid grid-cols-5 gap-0.5"
      >
        {[
          {
            testId: "mobile-quick-overview",
            label: isAr ? "الرئيسية" : "Home",
            active: activeSection === "overview",
            Icon: LayoutGrid,
            onClick: () => handleNavClick("overview"),
          },
          {
            testId: "mobile-quick-sales",
            label: isAr ? "المبيعات" : "Sales",
            active: activeSection === "commercial",
            Icon: FileSpreadsheet,
            onClick: () => handleNavClick("commercial"),
          },
          {
            testId: "mobile-quick-ledger",
            label: isAr ? "القيود" : "Ledger",
            active: activeSection === "ledger",
            Icon: BookOpen,
            onClick: () => handleNavClick("ledger"),
          },
          {
            testId: "mobile-quick-notifications",
            label: isAr ? "التنبيهات" : "Alerts",
            active: activeSection === "notifications",
            Icon: Bell,
            badge: unreadNotificationsCount,
            onClick: () => handleNavClick("notifications"),
          },
          {
            testId: "mobile-quick-menu",
            label: isAr ? "القائمة" : "Menu",
            active: mobileNavOpen,
            Icon: Menu,
            onClick: () => setMobileNavOpen(true),
          },
        ].map((btn) => {
          const QuickIcon = btn.Icon;
          return (
            <button
              key={btn.testId}
              type="button"
              data-testid={btn.testId}
              onClick={btn.onClick}
              className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-md px-1 text-[11px] font-medium transition-colors ${
                btn.active
                  ? "text-[#155E59] dark:text-teal-300 bg-teal-50/80 dark:bg-teal-950/50 font-semibold"
                  : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              }`}
            >
              <span className="relative inline-flex">
                <QuickIcon className="w-5 h-5" />
                {btn.badge !== undefined && btn.badge > 0 && (
                  <span
                    dir="ltr"
                    className="absolute -top-1.5 -end-2.5 min-w-[16px] px-1 rounded-full bg-[#155E59] text-white text-[10px] font-bold leading-tight tabular-nums text-center"
                  >
                    {btn.badge > 99 ? "99+" : btn.badge}
                  </span>
                )}
              </span>
              <span className="truncate max-w-full">{btn.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
