import React, { useMemo, useState } from "react";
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
  children,
}) => {
  const isAr = locale === "ar";
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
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

  const renderSidebarNav = () => (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Quick Jump Search */}
      <div className="p-3 border-b border-slate-100 dark:border-slate-800">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute top-2.5 start-3 pointer-events-none" />
          <input
            type="search"
            data-testid="sidebar-quick-jump"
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
            className="w-full ps-9 pe-3 py-2 text-sm rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#155E59]"
          />
        </div>
      </div>

      <nav
        className="flex-1 p-3 space-y-2 overflow-y-auto"
        aria-label={isAr ? "القائمة الرئيسية" : "Main navigation"}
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
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-md text-sm font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 text-start"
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
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-md text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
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
                      return (
                        <button
                          key={item.key}
                          type="button"
                          data-testid={item.testId}
                          onClick={() => handleNavClick(item.section, item.subTab)}
                          className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-md text-sm font-medium transition-colors text-start ${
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
                              className={`text-xs font-bold tabular-nums shrink-0 ${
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
    <div className="min-h-screen flex bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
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

        {renderSidebarNav()}
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="relative z-10 w-80 max-w-[85vw] bg-white dark:bg-slate-900 h-full flex flex-col border-e border-slate-200 dark:border-slate-800">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <img src="/favicon.svg" alt={dict.appTitle} className="w-7 h-7 rounded" />
                <span className="font-bold text-base">{dict.appTitle}</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="p-2 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label={isAr ? "إغلاق القائمة" : "Close navigation"}
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderSidebarNav()}
          </div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Persistent Context Bar */}
        <header className="no-print sticky top-0 z-30 h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
              aria-label={isAr ? "فتح القائمة" : "Open navigation"}
            >
              <Menu className="w-4 h-4" />
            </button>

            <div
              data-testid="topbar-context"
              data-entity-id={tenantContext.accountingEntityId || undefined}
              data-period-id={tenantContext.fiscalPeriodId || undefined}
              className="flex items-center gap-2.5 text-sm text-slate-600 dark:text-slate-300 min-w-0 overflow-hidden"
            >
              <Building2 className="w-4 h-4 text-[#155E59] shrink-0" />
              <span className="font-semibold text-slate-900 dark:text-white truncate max-w-[180px] sm:max-w-[260px]">
                {entityDisplayName}
              </span>
              <span className="hidden md:inline text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
              <span className="hidden md:inline truncate">
                {activePeriodLabel}
              </span>
              {tenantContext.currencyCode && (
                <>
                  <span className="hidden xl:inline text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                  <span className="hidden xl:inline font-medium text-slate-700 dark:text-slate-300">
                    {tenantContext.currencyCode}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {meWorkspaces && meWorkspaces.workspaces.length > 0 && onSwitchWorkspace && (
              <select
                aria-label={isAr ? "تبديل المنشأة" : "Switch company"}
                className="text-sm bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2.5 py-1.5 text-slate-700 dark:text-slate-200 max-w-[160px] truncate"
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

            <button
              type="button"
              onClick={() => onSelectSection("notifications")}
              className="relative p-2 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
              aria-label={dict.navNotifications}
              title={dict.navNotifications}
            >
              <Bell className="w-4 h-4" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute -top-1 -end-1 px-1.5 min-w-[18px] text-center bg-[#155E59] text-white rounded-full text-xs font-bold leading-tight tabular-nums">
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
              onClick={onToggleLocale}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Globe className="w-4 h-4" />
              <span>{dict.switchLang}</span>
            </button>

            <button
              type="button"
              onClick={onToggleDarkMode}
              className="p-2 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
              aria-label={dict.switchTheme}
              title={dict.switchTheme}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onWipeSession}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/40 dark:hover:text-rose-300 whitespace-nowrap shrink-0"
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
            <div className="text-sm">
              <div className="font-semibold text-amber-900 dark:text-amber-200">
                {dict.offlineLockTitle}
              </div>
              <div className="text-amber-800 dark:text-amber-300 text-sm mt-0.5">
                {dict.offlineLockBody}
              </div>
            </div>
          </div>
        )}

        {/* Main Viewport */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
};
