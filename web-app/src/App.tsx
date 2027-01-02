import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getDictionary, type LocaleCode } from "./domain/i18n";
import type { WorkspaceSectionId } from "./domain/modulesCatalog";
import {
  EntityScopedVolatileCache,
  createEmptyTenantContext,
  type ActiveTenantContext,
} from "./domain/onlineOnlyGuard";
import {
  BackendNotConfiguredError,
  UntrustedOriginError,
  MizanWebApiClient,
  type AuditEventFilters,
  type AuditEventRecord,
  type Batch3DepreciationRun,
  type Batch3ExchangeRate,
  type Batch3ExchangeRateProposal,
  type Batch3ExpenseClaim,
  type Batch3FiscalPeriodDetail,
  type Batch3FixedAsset,
  type Batch3FixedAssetCategory,
  type Batch3FixedAssetsReconReport,
  type Batch3FxRevaluationBatch,
  type EntityContextData,
  type RbacCatalogResponse,
  type SubledgerReconciliationReport,
  type TrialBalanceRow,
  type MeWorkspacesResult,
} from "./api/mizanApiClient";
import {
  getFirebaseBearerIdToken,
  isFirebaseConfigured,
  sendFirebasePasswordReset,
  signInWithFirebaseEmail,
  signInWithFirebaseGoogle,
  signUpWithFirebaseEmail,
  signOutFirebaseSession,
  subscribeFirebaseAuthState,
  type AuthSessionSnapshot,
} from "./auth/firebaseAuth";
import { useOnlineStatus } from "./hooks/useOnlineStatus";
import { usePWAInstall } from "./hooks/usePWAInstall";
import { LayoutShell } from "./components/LayoutShell";
import { OverviewView, type QuickActionId } from "./components/OverviewView";
import { DeveloperDiagnosticsView } from "./components/settings/DeveloperDiagnosticsView";
import { ConfigurationStudioView } from "./components/settings/ConfigurationStudioView";
import { GlobalSearchModal } from "./components/ui/GlobalSearchModal";
import { JournalLedgerView } from "./components/JournalLedgerView";
import { DebitNoteView } from "./components/DebitNoteView";
import { ReconciliationView } from "./components/ReconciliationView";
import { GovernanceRbacView } from "./components/GovernanceRbacView";
import { ChartOfAccountsView } from "./components/accounting/ChartOfAccountsView";
import { ApprovalsInboxView } from "./components/governance/ApprovalsInboxView";
import { ApprovalWorkflowsView } from "./components/governance/ApprovalWorkflowsView";
import { OperationalModuleView } from "./components/OperationalModuleView";
import { OnboardingWizardView } from "./components/onboarding/OnboardingWizardView";
import { TeamInvitationsView } from "./components/onboarding/TeamInvitationsView";
import { BarcodeBatchesView } from "./components/inventory/BarcodeBatchesView";
import { NotificationsCenterView } from "./components/notifications/NotificationsCenterView";
import {
  EMPTY_O2C_BUNDLE,
  O2cWorkspaceView,
  type O2cDataBundle,
  type O2cTabId,
} from "./components/o2c/O2cWorkspaceView";
import {
  EMPTY_P2P_BUNDLE,
  P2pInventoryWorkspaceView,
  type P2pDataBundle,
  type P2pTabId,
} from "./components/p2p/P2pInventoryWorkspaceView";
import {
  EMPTY_TREASURY_BUNDLE,
  TreasuryBankReconView,
  type TreasuryBundle,
} from "./components/batch3/TreasuryBankReconView";
import { ExpenseClaimsView } from "./components/batch3/ExpenseClaimsView";
import { FixedAssetsView } from "./components/batch3/FixedAssetsView";
import { FxRatesRevalView } from "./components/batch3/FxRatesRevalView";
import { PeriodCloseView } from "./components/batch3/PeriodCloseView";
import { FinancialReportsView } from "./components/batch3/FinancialReportsView";
import { UnifiedPartiesView } from "./components/o2c/UnifiedPartiesView";
import { PriceTiersView } from "./components/commercial/PriceTiersView";
import { CrmWorkspaceView } from "./components/commercial/CrmWorkspaceView";
import { BookingsWorkspaceView } from "./components/e4/BookingsWorkspaceView";
import { RecurringBillingView } from "./components/commercial/RecurringBillingView";
import { E3OperationalWorkspaceView } from "./components/commercial/E3OperationalWorkspaceView";
import { CostCentersView } from "./components/e4/CostCentersView";
import { BudgetsView } from "./components/e4/BudgetsView";
import { EmployeesView } from "./components/e4/EmployeesView";
import { PayrollRunsView } from "./components/e4/PayrollRunsView";
import { RentalLeasesView } from "./components/e4/RentalLeasesView";
import { ProjectsTimeView } from "./components/e4/ProjectsTimeView";
import { WorkOrdersView } from "./components/e4/WorkOrdersView";
import { BomView } from "./components/e4/BomView";
import { ProductionOrdersView } from "./components/e4/ProductionOrdersView";
import { SitesAttachmentsView } from "./components/e4/SitesAttachmentsView";

export const App: React.FC = () => {
  const [locale, setLocale] = useState<LocaleCode>("ar");
  const [darkMode, setDarkMode] = useState(false);
  const [activeSection, setActiveSection] = useState<WorkspaceSectionId>("overview");
  const [ledgerSubTab, setLedgerSubTab] = useState<"journal" | "coa" | "cost_centers" | "budgets" | "employees" | "payroll">("journal");
  const [assetsSubTab, setAssetsSubTab] = useState<"fixed_assets" | "rentals">("fixed_assets");
  const [operationsSubTab, setOperationsSubTab] = useState<"projects" | "work-orders" | "boms" | "production-orders" | "workbench" | "bookings" | "sites-attachments">("projects");
  const [governanceSubTab, setGovernanceSubTab] = useState<"rbac" | "approvals" | "workflows">("rbac");
  const [commercialSubTab, setCommercialSubTab] = useState<"o2c" | "debit_note" | "parties" | "price_tiers" | "crm" | "recurring" | "e3_operations">("o2c");
  const [settingsSubTab, setSettingsSubTab] = useState<"general" | "studio" | "diagnostics">("general");
  const [o2cTabReq, setO2cTabReq] = useState<{ readonly tab: O2cTabId; readonly nonce: number } | null>(null);
  const [p2pTabReq, setP2pTabReq] = useState<{ readonly tab: P2pTabId; readonly nonce: number } | null>(null);
  const tabNonceRef = useRef(0);

  // Strict Online-Only: configuration & Firebase Auth session remain strictly in volatile memory
  const [apiBaseUrl, setApiBaseUrl] = useState<string>(() =>
    import.meta.env ? (import.meta.env.VITE_MIZAN_API_BASE_URL ?? "") : ""
  );
  const [authSession, setAuthSession] = useState<AuthSessionSnapshot>(() => ({
    configured: isFirebaseConfigured(),
    signedIn: false,
    uid: null,
    email: null,
    displayName: null,
    emailVerified: false,
  }));
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Zero hardcoded USD / scale / tax / country defaults (CON-13)
  const [tenantContext, setTenantContext] = useState<ActiveTenantContext>(() =>
    createEmptyTenantContext()
  );
  const [entityContext, setEntityContext] = useState<EntityContextData | null>(null);

  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncMessage, setLastSyncMessage] = useState<string | null>(null);
  const [lastSyncedAtUtc, setLastSyncedAtUtc] = useState<string | null>(null);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);

  const [trialBalanceRows, setTrialBalanceRows] = useState<TrialBalanceRow[]>([]);
  const [reconciliationReport, setReconciliationReport] =
    useState<SubledgerReconciliationReport | null>(null);
  const [rbacCatalog, setRbacCatalog] = useState<RbacCatalogResponse | null>(null);
  const [auditEvents, setAuditEvents] = useState<AuditEventRecord[]>([]);
  const [auditTotalCount, setAuditTotalCount] = useState<number>(0);
  const [auditOffset, setAuditOffset] = useState<number>(0);
  const [auditFilters, setAuditFilters] = useState<AuditEventFilters>({});
  const auditFiltersRef = useRef<AuditEventFilters>({});
  const [auditResultFilters, setAuditResultFilters] = useState<AuditEventFilters>({});
  const [auditPending, setAuditPending] = useState(false);
  const auditRequestSeqRef = useRef(0);
  // Bumped whenever entity/session data is wiped; in-flight audit work from before must not apply.
  const auditContextRef = useRef(0);
  const auditPageLimit = 25;
  const [o2cData, setO2cData] = useState<O2cDataBundle>(EMPTY_O2C_BUNDLE);
  const [p2pData, setP2pData] = useState<P2pDataBundle>(EMPTY_P2P_BUNDLE);
  const [treasuryData, setTreasuryData] = useState<TreasuryBundle>(EMPTY_TREASURY_BUNDLE);
  const [expenses, setExpenses] = useState<Batch3ExpenseClaim[]>([]);
  const [faCategories, setFaCategories] = useState<Batch3FixedAssetCategory[]>([]);
  const [fixedAssets, setFixedAssets] = useState<Batch3FixedAsset[]>([]);
  const [depreciationRuns, setDepreciationRuns] = useState<Batch3DepreciationRun[]>([]);
  const [faReconReport, setFaReconReport] = useState<Batch3FixedAssetsReconReport | null>(null);
  const [exchangeRates, setExchangeRates] = useState<Batch3ExchangeRate[]>([]);
  const [fxProposals, setFxProposals] = useState<Batch3ExchangeRateProposal[]>([]);
  const [fxRevaluations, setFxRevaluations] = useState<Batch3FxRevaluationBatch[]>([]);
  const [fiscalPeriodsDetail, setFiscalPeriodsDetail] = useState<Batch3FiscalPeriodDetail[]>([]);
  const [onboardingTab, setOnboardingTab] = useState<"wizard" | "invitations">("wizard");
  const [meWorkspaces, setMeWorkspaces] = useState<MeWorkspacesResult | null>(null);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState<number>(0);
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState<number>(0);
  const [resourceErrors, setResourceErrors] = useState<Record<string, string | null>>({});

  const volatileCacheRef = useRef(new EntityScopedVolatileCache());
  const syncContextRef = useRef<{
    generation: number;
    uid: string | null;
    origin: string;
    accountingEntityId: string;
    abortController: AbortController | null;
  }>({
    generation: 0,
    uid: null,
    origin: "",
    accountingEntityId: "",
    abortController: null,
  });
  const isOnline = useOnlineStatus();
  const { canInstall, promptInstall } = usePWAInstall();
  const dict = useMemo(() => getDictionary(locale), [locale]);

  const clearVolatileFinancialState = useCallback(() => {
    setEntityContext(null);
    setTrialBalanceRows([]);
    setReconciliationReport(null);
    setRbacCatalog(null);
    setAuditEvents([]);
    setAuditTotalCount(0);
    setAuditOffset(0);
    setAuditFilters({});
    auditFiltersRef.current = {};
    setAuditResultFilters({});
    setAuditPending(false);
    auditRequestSeqRef.current += 1;
    auditContextRef.current += 1;
    setO2cData(EMPTY_O2C_BUNDLE);
    setP2pData(EMPTY_P2P_BUNDLE);
    setTreasuryData(EMPTY_TREASURY_BUNDLE);
    setExpenses([]);
    setFaCategories([]);
    setFixedAssets([]);
    setDepreciationRuns([]);
    setFaReconReport(null);
    setExchangeRates([]);
    setFxProposals([]);
    setFxRevaluations([]);
    setFiscalPeriodsDetail([]);
    setPendingApprovalsCount(0);
    setResourceErrors({});
    setLastSyncMessage(null);
    setLastSyncedAtUtc(null);
    setGlobalSearchOpen(false);
  }, []);

  // Principal-scoped state survives an entity switch (the workspace switcher needs it);
  // it is wiped only when the signed-in user or the API origin changes.
  const clearPrincipalState = useCallback(() => {
    setMeWorkspaces(null);
    setUnreadNotificationsCount(0);
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
  }, [locale]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
  }, [darkMode]);

  useEffect(() => {
    const isEditableElement = (el: EventTarget | null): boolean => {
      if (!el || typeof el !== "object") return false;
      const htmlEl = el as HTMLElement;
      const tag = htmlEl.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
        return true;
      }
      return Boolean(htmlEl.isContentEditable);
    };

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        if (isEditableElement(e.target) || isEditableElement(document.activeElement)) {
          return;
        }
        e.preventDefault();
        setGlobalSearchOpen((prev) => !prev);
      }
    };

    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, []);

  useEffect(() => {
    return subscribeFirebaseAuthState((snapshot) => {
      setAuthSession((prev) => {
        // Strict session isolation: compare previous UID with next UID explicitly
        const uidChanged = prev.uid !== snapshot.uid;
        const signedOut = prev.signedIn && !snapshot.signedIn;
        if (uidChanged || signedOut) {
          syncContextRef.current.abortController?.abort();
          syncContextRef.current.generation++;
          volatileCacheRef.current.wipeAll();
          clearVolatileFinancialState();
          clearPrincipalState();
          setTenantContext(createEmptyTenantContext());
        }
        return snapshot;
      });
    });
  }, [clearVolatileFinancialState, clearPrincipalState]);

  const apiClient = useMemo(
    () =>
      new MizanWebApiClient({
        baseUrl: apiBaseUrl,
        getBearerToken: (forceRefresh) => getFirebaseBearerIdToken(forceRefresh),
        isOnline: () => isOnline,
      }),
    [apiBaseUrl, isOnline]
  );

  // Immediately wipe all volatile entity financial data whenever accountingEntityId or origin switches
  const handleUpdateConfig = (next: {
    apiBaseUrl: string;
    tenantContext: ActiveTenantContext;
  }) => {
    const originChanged = next.apiBaseUrl.trim() !== apiBaseUrl.trim();
    const entitySwitched = volatileCacheRef.current.setActiveEntity(
      next.tenantContext.accountingEntityId || null
    );
    if (originChanged || entitySwitched) {
      syncContextRef.current.abortController?.abort();
      syncContextRef.current.generation++;
      volatileCacheRef.current.wipeAll();
      clearVolatileFinancialState();
      if (originChanged) clearPrincipalState();
      setTenantContext({
        ...createEmptyTenantContext(),
        accountingEntityId: next.tenantContext.accountingEntityId,
        fiscalPeriodId: next.tenantContext.fiscalPeriodId,
      });
    } else {
      setTenantContext(next.tenantContext);
    }
    setApiBaseUrl(next.apiBaseUrl);
  };

  const handleSignInEmail = async (email: string, password: string) => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const snapshot = await signInWithFirebaseEmail(email, password);
      setAuthSession(snapshot);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignUpEmail = async (email: string, pass: string) => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const snapshot = await signUpWithFirebaseEmail(email, pass);
      setAuthSession(snapshot);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Sign up failed");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignInGoogle = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const snapshot = await signInWithFirebaseGoogle();
      setAuthSession(snapshot);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Google authentication failed");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSendPasswordReset = async (
    email: string
  ): Promise<{ ok: boolean; message: string }> => {
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes("@")) {
      return {
        ok: false,
        message:
          locale === "ar"
            ? "أدخل بريداً إلكترونياً صالحاً لإرسال رابط إعادة التعيين."
            : "Enter a valid email address to receive a password reset link.",
      };
    }
    setAuthBusy(true);
    setAuthError(null);
    try {
      await sendFirebasePasswordReset(trimmed);
      return {
        ok: true,
        message:
          locale === "ar"
            ? "إذا كان البريد الإلكتروني مسجلاً فسيتم إرسال رابط إعادة تعيين كلمة المرور إليه."
            : "If an account exists for that email address, a password reset link has been sent.",
      };
    } catch (err) {
      const code = (err as { code?: string } | undefined)?.code ?? "";
      if (code === "auth/user-not-found") {
        return {
          ok: true,
          message:
            locale === "ar"
              ? "إذا كان البريد الإلكتروني مسجلاً فسيتم إرسال رابط إعادة تعيين كلمة المرور إليه."
              : "If an account exists for that email address, a password reset link has been sent.",
        };
      }
      return {
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : locale === "ar"
              ? "تعذر إرسال رابط إعادة تعيين كلمة المرور."
              : "Failed to send password reset email.",
      };
    } finally {
      setAuthBusy(false);
    }
  };

  const loadWorkspaces = useCallback(async () => {
    if (!authSession.signedIn || !isOnline) return;
    try {
      const res = await apiClient.getMeWorkspaces();
      if (res.ok && res.data) {
        setMeWorkspaces(res.data);
        const firstEntity = res.data.workspaces[0]?.entities[0];
        const firstWorkspace = res.data.workspaces[0];
        if (firstEntity && !tenantContext.accountingEntityId) {
          setTenantContext({
            ...createEmptyTenantContext(),
            workspaceId: firstWorkspace?.workspace_id ?? "",
            accountingEntityId: firstEntity.accounting_entity_id,
            accountingEntityName: firstEntity.legal_name,
            currencyCode: firstEntity.base_currency_code,
            currencyScale: null,
          });
        }
      }
    } catch {
      // Fail-closed
    }
  }, [apiClient, authSession.signedIn, isOnline, tenantContext.accountingEntityId]);

  const handleSwitchWorkspace = (workspaceId: string, entityId: string) => {
    const ws = meWorkspaces?.workspaces.find((w) => w.workspace_id === workspaceId);
    const ent = ws?.entities.find((e) => e.accounting_entity_id === entityId);
    if (ent) {
      syncContextRef.current.abortController?.abort();
      syncContextRef.current.generation++;
      clearVolatileFinancialState();
      setTenantContext({
        ...createEmptyTenantContext(),
        workspaceId,
        accountingEntityId: ent.accounting_entity_id,
        accountingEntityName: ent.legal_name,
        currencyCode: ent.base_currency_code,
        currencyScale: null,
      });
    }
  };

  const hasBootstrappedWorkspace = Boolean(
    meWorkspaces && meWorkspaces.principal && meWorkspaces.workspaces.length > 0
  );

  const handleSwitchPeriod = useCallback((periodId: string) => {
    setTenantContext((prev) => ({ ...prev, fiscalPeriodId: periodId }));
  }, []);

  const handleSelectSection = useCallback((section: WorkspaceSectionId, subTab?: string) => {
    setActiveSection(section);
    if (!subTab) return;
    if (subTab.startsWith("o2c:")) {
      const targetTab = subTab.slice(4) as O2cTabId;
      setCommercialSubTab("o2c");
      tabNonceRef.current += 1;
      setO2cTabReq({ tab: targetTab, nonce: tabNonceRef.current });
      return;
    }
    if (subTab.startsWith("p2p:")) {
      const targetTab = subTab.slice(4) as P2pTabId;
      tabNonceRef.current += 1;
      setP2pTabReq({ tab: targetTab, nonce: tabNonceRef.current });
      return;
    }
    if (subTab.startsWith("assets:")) {
      const target = subTab.slice(7);
      setAssetsSubTab(target === "rentals" ? "rentals" : "fixed_assets");
      return;
    }
    if (subTab.startsWith("ledger:")) {
      const target = subTab.slice(7);
      setLedgerSubTab(
        target === "coa"
          ? "coa"
          : target === "cost_centers"
            ? "cost_centers"
            : target === "budgets"
              ? "budgets"
              : target === "employees"
                ? "employees"
                : target === "payroll"
                  ? "payroll"
                  : "journal"
      );
      return;
    }
    if (subTab === "governance:rbac" || subTab === "governance:approvals") {
      setGovernanceSubTab(subTab === "governance:approvals" ? "approvals" : "rbac");
      return;
    }
    if (subTab === "settings:general" || subTab === "settings:diagnostics") {
      setSettingsSubTab(subTab === "settings:diagnostics" ? "diagnostics" : "general");
      return;
    }
    if (subTab === "operations:projects" || subTab === "operations:workbench") {
      setOperationsSubTab(subTab === "operations:workbench" ? "workbench" : "projects");
      return;
    }
    if (subTab === "onboarding:wizard" || subTab === "onboarding:invitations") {
      setOnboardingTab(subTab === "onboarding:invitations" ? "invitations" : "wizard");
    }
  }, []);

  const handleQuickAction = useCallback(
    (action: QuickActionId) => {
      switch (action) {
        case "new-sales-invoice":
          handleSelectSection("commercial", "o2c:invoices");
          break;
        case "new-journal-entry":
          handleSelectSection("ledger", "ledger:journal");
          break;
        case "new-cash-receipt":
          handleSelectSection("commercial", "o2c:receipts");
          break;
        case "add-customer":
          handleSelectSection("commercial", "o2c:customers");
          break;
        case "add-item":
          handleSelectSection("commercial", "o2c:catalog");
          break;
        case "stock-movement":
          handleSelectSection("inventory", "p2p:transfers");
          break;
        case "review-coa":
          handleSelectSection("ledger", "ledger:coa");
          break;
        case "setup-entity":
          handleSelectSection("onboarding", "onboarding:wizard");
          break;
        case "open-approvals":
          handleSelectSection("governance", "governance:approvals");
          break;
        case "open-notifications":
          handleSelectSection("notifications");
          break;
        case "open-reconciliation":
          handleSelectSection("reconciliation");
          break;
      }
    },
    [handleSelectSection]
  );

  // Effect 1: Fetch workspaces once authenticated, online, and API URL configured
  useEffect(() => {
    if (authSession.signedIn && isOnline && apiBaseUrl.trim()) {
      void loadWorkspaces();
    }
  }, [authSession.signedIn, isOnline, apiBaseUrl, loadWorkspaces]);

  // Effect 2 (P1 Fix): Do NOT fetch notifications before workspace & principal are bootstrapped
  useEffect(() => {
    if (!authSession.signedIn || !isOnline || !apiBaseUrl.trim() || !hasBootstrappedWorkspace) {
      setUnreadNotificationsCount(0);
      return;
    }
    let cancelled = false;
    void (async () => {
      const hasToken = await apiClient.hasBearerToken();
      if (!hasToken || cancelled) return;
      try {
        const res = await apiClient.listMyNotifications({ status: "unread" });
        if (!cancelled && res.ok && res.data) {
          setUnreadNotificationsCount(res.data.length);
        }
      } catch {
        // Keep current unread count unchanged on transient network failure
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authSession.signedIn, isOnline, apiBaseUrl, hasBootstrappedWorkspace, apiClient]);

  const handleWipeSession = async () => {
    syncContextRef.current.abortController?.abort();
    syncContextRef.current.generation++;
    volatileCacheRef.current.wipeAll();
    clearVolatileFinancialState();
    clearPrincipalState();
    setTenantContext(createEmptyTenantContext());
    setAuthError(null);
    try {
      await signOutFirebaseSession();
    } catch {
      // ignore signOut failure on unconfigured Firebase
    }
    setLastSyncMessage(
      locale === "ar"
        ? "تم تسجيل الخروج ومسح كافة بيانات الجلسة والذاكرة المؤقتة للمنشأة."
        : "Signed out and wiped all volatile session tokens and entity cache."
    );
  };

  const handleSyncFromBackend = useCallback(async () => {
    const aeId = tenantContext.accountingEntityId.trim();
    if (!apiBaseUrl.trim() || !aeId) {
      setLastSyncMessage(dict.unconfiguredTitle);
      return;
    }

    // Cancel any previous in-flight sync operation and bump generation
    syncContextRef.current.abortController?.abort();
    const abortController = new AbortController();
    const nextGeneration = syncContextRef.current.generation + 1;
    const currentUid = authSession.uid;
    const currentOrigin = apiBaseUrl.trim();
    const currentAeId = aeId;

    syncContextRef.current = {
      generation: nextGeneration,
      uid: currentUid,
      origin: currentOrigin,
      accountingEntityId: currentAeId,
      abortController,
    };

    const isStillValid = () => {
      const ctx = syncContextRef.current;
      return (
        ctx.generation === nextGeneration &&
        ctx.uid === currentUid &&
        ctx.origin === currentOrigin &&
        ctx.accountingEntityId === currentAeId &&
        !abortController.signal.aborted
      );
    };

    setIsSyncing(true);
    setResourceErrors({});
    try {
      const ctxRes = await apiClient.getEntityContext(aeId);
      if (!isStillValid()) return;
      if (!ctxRes.ok || !ctxRes.data) {
        setLastSyncMessage(
          `HTTP ${ctxRes.status} (${ctxRes.errorCode ?? "ERROR"}): ${ctxRes.errorMessage ?? ""}`
        );
        return;
      }

      const ctxData = ctxRes.data;
      setEntityContext(ctxData);
      volatileCacheRef.current.set(aeId, "entity_context", ctxData);

      const defaultOpenPeriod =
        tenantContext.fiscalPeriodId.trim() ||
        ctxData.fiscal_periods.find((p) => p.status === "open")?.id ||
        "";
      const defaultSite = ctxData.sites.find((s) => s.is_active)?.id ?? "";

      setTenantContext({
        workspaceId: ctxData.workspace_id,
        accountingEntityId: ctxData.accounting_entity_id,
        accountingEntityName: ctxData.accounting_entity_name,
        fiscalPeriodId: defaultOpenPeriod,
        branchSiteId: defaultSite,
        countryCode: ctxData.country_code,
        currencyCode: ctxData.base_currency?.code ?? null,
        currencyScale: ctxData.base_currency?.minor_unit_scale ?? null,
        actorRoleCode: ctxData.actor.role_code,
        actorPermissions: ctxData.actor.permissions,
      });

      const syncedAuditFilters = auditFiltersRef.current;
      const syncedAuditSeq = auditRequestSeqRef.current;
      const [
        tbRes,
        recRes,
        rbacRes,
        auditRes,
        custRes,
        uomRes,
        itemRes,
        whRes,
        invRes,
        retRes,
        rcptRes,
        allocRes,
        supRes,
        tolRes,
        grRes,
        sinvRes,
        pretRes,
        sdnRes,
        spayRes,
        apAgingRes,
        trRes,
        cntRes,
        stockRes,
        valRes,
        caRes,
        baRes,
        ttrRes,
        bsiRes,
        brRes,
        expRes,
        facRes,
        faRes,
        deprRes,
        faRecRes,
        fxRes,
        fxpRes,
        fxrRes,
        fpRes,
        approvalsRes,
      ] = await Promise.all([
        apiClient.getTrialBalance(aeId),
        apiClient.getSubledgerReconciliation(aeId, false),
        apiClient.getRbacCatalog(aeId),
        apiClient.getAuditEvents(aeId, auditPageLimit, 0, syncedAuditFilters),
        apiClient.listCustomers(aeId, true),
        apiClient.listUoms(aeId),
        apiClient.listItems(aeId, true),
        apiClient.listWarehouses(aeId),
        apiClient.listSalesInvoices(aeId),
        apiClient.listSalesReturns(aeId),
        apiClient.listCashReceipts(aeId),
        apiClient.listAllocations(aeId),
        apiClient.listSuppliers(aeId),
        apiClient.getMatchingTolerances(aeId),
        apiClient.listGoodsReceipts(aeId),
        apiClient.listSupplierInvoices(aeId),
        apiClient.listPurchaseReturns(aeId),
        apiClient.listSupplierDebitNotes(aeId),
        apiClient.listSupplierPayments(aeId),
        apiClient.getPayablesAging(aeId),
        apiClient.listStockTransfers(aeId),
        apiClient.listStockCounts(aeId),
        apiClient.getStockCard(aeId),
        apiClient.getInventoryValuation(aeId),
        apiClient.listCashAccounts(aeId),
        apiClient.listBankAccounts(aeId),
        apiClient.listTreasuryTransfers(aeId),
        apiClient.listBankStatementImports(aeId),
        apiClient.listBankReconciliations(aeId),
        apiClient.listExpenses(aeId),
        apiClient.listFixedAssetCategories(aeId),
        apiClient.listFixedAssets(aeId),
        apiClient.listDepreciationRuns(aeId),
        apiClient.getFixedAssetsReconciliation(aeId),
        apiClient.listExchangeRates(aeId),
        apiClient.listExchangeRateProposals(aeId),
        apiClient.listFxRevaluations(aeId),
        apiClient.listFiscalPeriodsDetail(aeId),
        apiClient.listApprovals(aeId, { status: "pending", limit: 1 }),
      ]);

      if (!isStillValid()) return;

      if (tbRes.ok && tbRes.data) {
        volatileCacheRef.current.set(aeId, "trial_balance", tbRes.data.rows);
        setTrialBalanceRows(tbRes.data.rows);
      }
      if (recRes.ok && recRes.data) {
        volatileCacheRef.current.set(aeId, "reconciliation", recRes.data);
        setReconciliationReport(recRes.data);
      }
      if (rbacRes.ok && rbacRes.data) {
        volatileCacheRef.current.set(aeId, "rbac_catalog", rbacRes.data);
        setRbacCatalog(rbacRes.data);
      }
      // A filter request started during this sync owns the audit state; do not overwrite it.
      if (auditRes.ok && auditRes.data && auditRequestSeqRef.current === syncedAuditSeq) {
        setAuditResultFilters(syncedAuditFilters);
        volatileCacheRef.current.set(aeId, "audit_events", auditRes.data.events);
        setAuditEvents(auditRes.data.events);
        setAuditTotalCount(auditRes.data.total_count ?? auditRes.data.events.length);
        setAuditOffset(0);
      }

      setO2cData({
        customers: custRes.ok && custRes.data ? custRes.data.items : [],
        uoms: uomRes.ok && uomRes.data ? uomRes.data.items : ctxData.uoms,
        items: itemRes.ok && itemRes.data ? itemRes.data.items : [],
        warehouses: whRes.ok && whRes.data ? whRes.data.items : [],
        salesInvoices: invRes.ok && invRes.data ? invRes.data.items : [],
        salesReturns: retRes.ok && retRes.data ? retRes.data.items : [],
        cashReceipts: rcptRes.ok && rcptRes.data ? rcptRes.data.items : [],
        allocations: allocRes.ok && allocRes.data ? allocRes.data.items : [],
      });

      setP2pData({
        suppliers: supRes.ok && supRes.data ? supRes.data.suppliers : [],
        tolerances: tolRes.ok && tolRes.data ? tolRes.data : null,
        goodsReceipts: grRes.ok && grRes.data ? grRes.data.goods_receipts : [],
        supplierInvoices: sinvRes.ok && sinvRes.data ? sinvRes.data.supplier_invoices : [],
        purchaseReturns: pretRes.ok && pretRes.data ? pretRes.data.purchase_returns : [],
        supplierDebitNotes: sdnRes.ok && sdnRes.data ? sdnRes.data.supplier_debit_notes : [],
        payments: spayRes.ok && spayRes.data ? spayRes.data.payments : [],
        payablesAging: apAgingRes.ok && apAgingRes.data ? apAgingRes.data : null,
        transfers: trRes.ok && trRes.data ? trRes.data.transfers : [],
        counts: cntRes.ok && cntRes.data ? cntRes.data.counts : [],
        stockCard: stockRes.ok && stockRes.data ? stockRes.data : null,
        valuation: valRes.ok && valRes.data ? valRes.data : null,
      });

      setTreasuryData({
        cashAccounts: caRes.ok && caRes.data ? caRes.data : [],
        bankAccounts: baRes.ok && baRes.data ? baRes.data : [],
        transfers: ttrRes.ok && ttrRes.data ? ttrRes.data : [],
        statementImports: bsiRes.ok && bsiRes.data ? bsiRes.data : [],
        reconSessions: brRes.ok && brRes.data ? brRes.data : [],
      });
      setExpenses(expRes.ok && expRes.data ? expRes.data : []);
      setFaCategories(facRes.ok && facRes.data ? facRes.data : []);
      setFixedAssets(faRes.ok && faRes.data ? faRes.data : []);
      setDepreciationRuns(deprRes.ok && deprRes.data ? deprRes.data : []);
      setFaReconReport(faRecRes.ok && faRecRes.data ? faRecRes.data : null);
      setExchangeRates(fxRes.ok && fxRes.data ? fxRes.data : []);
      setFxProposals(fxpRes.ok && fxpRes.data ? fxpRes.data : []);
      setFxRevaluations(fxrRes.ok && fxrRes.data ? fxrRes.data : []);
      setFiscalPeriodsDetail(fpRes.ok && fpRes.data ? fpRes.data : []);
      const fmtResErr = (r: { ok: boolean; status: number; errorCode?: string; errorMessage?: string }) =>
        r.ok
          ? null
          : `HTTP ${r.status} (${r.errorCode ?? "ERROR"}): ${r.errorMessage ?? ""}`.trim();

      const firstErr = (...list: Array<{ ok: boolean; status: number; errorCode?: string; errorMessage?: string }>) => {
        const failed = list.find((item) => !item.ok);
        return failed ? fmtResErr(failed) : null;
      };

      setResourceErrors({
        reconciliation: fmtResErr(recRes),
        audit: fmtResErr(auditRes),
        treasury: firstErr(caRes, baRes, ttrRes, bsiRes, brRes),
        expenses: fmtResErr(expRes),
        assets: firstErr(facRes, faRes, deprRes, faRecRes),
        fx: firstErr(fxRes, fxpRes, fxrRes),
        period_close: fmtResErr(fpRes),
      });

      setPendingApprovalsCount(
        approvalsRes.ok && approvalsRes.data
          ? (approvalsRes.data.total_count ?? approvalsRes.data.items.length)
          : 0
      );

      setLastSyncedAtUtc(new Date().toISOString());
      setLastSyncMessage(
        locale === "ar"
          ? `تم التحميل المباشر من الخادم للمنشأة ${ctxData.accounting_entity_name} (${ctxData.base_currency?.code ?? "—"})`
          : `Synced live from unified backend for ${ctxData.accounting_entity_name} (${ctxData.base_currency?.code ?? "—"})`
      );
    } catch (err) {
      if (!isStillValid()) return;
      const msg =
        err instanceof BackendNotConfiguredError
          ? dict.unconfiguredTitle
          : err instanceof UntrustedOriginError
            ? err.message
            : err instanceof Error
              ? err.message
              : "Unknown sync error";
      setLastSyncMessage(msg);
    } finally {
      if (syncContextRef.current.generation === nextGeneration) {
        setIsSyncing(false);
      }
    }
  }, [apiBaseUrl, apiClient, authSession.uid, dict.unconfiguredTitle, locale, tenantContext.accountingEntityId, tenantContext.fiscalPeriodId]);

  const handleAuditPageChange = useCallback(
    async (nextOffset: number, filters?: AuditEventFilters) => {
      const aeId = tenantContext.accountingEntityId.trim();
      if (!aeId || !isOnline) return;
      const expectedGen = syncContextRef.current.generation;
      const expectedAeId = aeId;
      const nextFilters = filters ?? {};
      auditFiltersRef.current = nextFilters;
      setAuditFilters(nextFilters);
      // Only the newest request may write: typing fires one request per keystroke.
      const requestSeq = ++auditRequestSeqRef.current;
      setAuditPending(true);
      try {
        const res = await apiClient.getAuditEvents(aeId, auditPageLimit, nextOffset, filters);
        if (requestSeq !== auditRequestSeqRef.current) return;
        if (
          syncContextRef.current.generation !== expectedGen ||
          syncContextRef.current.accountingEntityId !== expectedAeId
        ) {
          return;
        }
        if (res.ok && res.data) {
          setResourceErrors((prev) => {
            const next = { ...prev };
            delete next.audit;
            return next;
          });
          setAuditEvents(res.data.events);
          setAuditTotalCount(res.data.total_count ?? res.data.events.length);
          setAuditOffset(nextOffset);
          setAuditResultFilters(nextFilters);
        } else {
          setResourceErrors((prev) => ({
            ...prev,
            audit: res.errorMessage ?? `Failed to load audit events (HTTP ${res.status})`,
          }));
        }
      } catch (err) {
        if (
          requestSeq !== auditRequestSeqRef.current ||
          syncContextRef.current.generation !== expectedGen ||
          syncContextRef.current.accountingEntityId !== expectedAeId
        ) {
          return;
        }
        setResourceErrors((prev) => ({
          ...prev,
          audit: err instanceof Error ? err.message : "Failed to load audit events",
        }));
      } finally {
        if (requestSeq === auditRequestSeqRef.current) setAuditPending(false);
      }
    },
    [apiClient, auditPageLimit, isOnline, tenantContext.accountingEntityId]
  );

  return (
    <LayoutShell
      locale={locale}
      dict={dict}
      darkMode={darkMode}
      isOnline={isOnline}
      canInstall={canInstall}
      activeSection={activeSection}
      tenantContext={tenantContext}
      entityContext={entityContext}
      unreadNotificationsCount={unreadNotificationsCount}
      meWorkspaces={meWorkspaces}
      lastSyncedAtUtc={lastSyncedAtUtc}
      onOpenGlobalSearch={() => setGlobalSearchOpen(true)}
      onSwitchWorkspace={handleSwitchWorkspace}
      onSwitchPeriod={handleSwitchPeriod}
      onSelectSection={handleSelectSection}
      onToggleLocale={() => setLocale((prev) => (prev === "ar" ? "en" : "ar"))}
      onToggleDarkMode={() => setDarkMode((prev) => !prev)}
      onInstallPwa={() => {
        void promptInstall();
      }}
      onWipeSession={() => {
        void handleWipeSession();
      }}
    >
      <GlobalSearchModal
        open={globalSearchOpen}
        locale={locale}
        onClose={() => setGlobalSearchOpen(false)}
        onNavigate={handleSelectSection}
        entityContext={entityContext}
        customers={o2cData.customers}
        suppliers={p2pData.suppliers}
        salesInvoices={o2cData.salesInvoices}
        supplierInvoices={p2pData.supplierInvoices}
        items={o2cData.items}
        fixedAssets={fixedAssets}
        bankAccounts={treasuryData.bankAccounts}
        expenses={expenses}
      />

      {activeSection === "overview" && (
        <OverviewView
          locale={locale}
          dict={dict}
          apiBaseUrl={apiBaseUrl}
          isOnline={isOnline}
          authSession={authSession}
          authError={authError}
          authBusy={authBusy}
          tenantContext={tenantContext}
          entityContext={entityContext}
          meWorkspaces={meWorkspaces}
          salesInvoices={o2cData.salesInvoices}
          supplierInvoices={p2pData.supplierInvoices}
          expenses={expenses}
          reconciliationReport={reconciliationReport}
          customersCount={o2cData.customers.length}
          suppliersCount={p2pData.suppliers.length}
          itemsCount={o2cData.items.length}
          unreadNotificationsCount={unreadNotificationsCount}
          pendingApprovalsCount={pendingApprovalsCount}
          isSyncing={isSyncing}
          lastSyncMessage={lastSyncMessage}
          lastSyncedAtUtc={lastSyncedAtUtc}
          onUpdateConfig={handleUpdateConfig}
          onSignInEmail={handleSignInEmail}
          onSignUpEmail={handleSignUpEmail}
          onSignInGoogle={handleSignInGoogle}
          onSendPasswordReset={handleSendPasswordReset}
          onSignOut={handleWipeSession}
          onTriggerSync={() => {
            void handleSyncFromBackend();
          }}
          onNavigateSection={(sec) => handleSelectSection(sec)}
          onQuickAction={handleQuickAction}
        />
      )}

      {activeSection === "ledger" && (
        <div className="space-y-5">
          <div className="no-print w-full min-w-0 flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              data-testid="ledger-tab-journal"
              onClick={() => setLedgerSubTab("journal")}
              className={`min-h-[44px] inline-flex items-center px-3.5 py-2 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 ${
                ledgerSubTab === "journal"
                  ? "bg-[#881C2D] text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
              }`}
            >
              {locale === "ar" ? "سجل القيود واليومية" : "Journal & Ledger"}
            </button>
            <button
              type="button"
              data-testid="ledger-tab-coa"
              onClick={() => setLedgerSubTab("coa")}
              className={`min-h-[44px] inline-flex items-center px-3.5 py-2 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 ${
                ledgerSubTab === "coa"
                  ? "bg-[#881C2D] text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
              }`}
            >
              {locale === "ar" ? "دليل الحسابات والربط" : "Chart of Accounts & Maps"}
            </button>
            <button
              type="button"
              data-testid="ledger-tab-cost-centers"
              onClick={() => setLedgerSubTab("cost_centers")}
              className={`min-h-[44px] inline-flex items-center px-3.5 py-2 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 ${
                ledgerSubTab === "cost_centers"
                  ? "bg-[#881C2D] text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
              }`}
            >
              {locale === "ar" ? "مراكز التكلفة والأبعاد (M35)" : "Cost Centers & Dimensions (M35)"}
            </button>
            <button
              type="button"
              data-testid="ledger-tab-budgets"
              onClick={() => setLedgerSubTab("budgets")}
              className={`min-h-[44px] inline-flex items-center px-3.5 py-2 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 ${
                ledgerSubTab === "budgets"
                  ? "bg-[#881C2D] text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
              }`}
            >
              {locale === "ar" ? "الموازنات والانحرافات (M36)" : "Budgets & Variance (M36)"}
            </button>
            <button type="button" data-testid="ledger-tab-employees" onClick={() => setLedgerSubTab("employees")} className={`min-h-[44px] inline-flex items-center px-3.5 py-2 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 ${ledgerSubTab === "employees" ? "bg-[#881C2D] text-white" : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"}`}>{dict.m37Title}</button>
            <button type="button" data-testid="ledger-tab-payroll" onClick={() => setLedgerSubTab("payroll")} className={`min-h-[44px] inline-flex items-center px-3.5 py-2 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 ${ledgerSubTab === "payroll" ? "bg-[#881C2D] text-white" : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"}`}>{dict.m38Title}</button>
          </div>

          {ledgerSubTab === "journal" ? (
            <JournalLedgerView
              locale={locale}
              dict={dict}
              isOnline={isOnline}
              tenantContext={tenantContext}
              entityContext={entityContext}
              apiClient={apiClient}
              trialBalanceRows={trialBalanceRows}
              onOpenCoa={() => setLedgerSubTab("coa")}
              onNavigateSection={handleSelectSection}
              onPostJournal={async (payload) => {
                try {
                  const res = await apiClient.postJournalEntry(
                    tenantContext.accountingEntityId.trim(),
                    payload
                  );
                  return res.ok
                    ? `HTTP ${res.status} POSTED: ${JSON.stringify(res.data)}`
                    : `HTTP ${res.status} ${res.errorCode}${res.conflictReason ? ` (${res.conflictReason})` : ""}: ${res.errorMessage}`;
                } catch (err) {
                  return err instanceof Error ? err.message : "Failed to post journal entry";
                }
              }}
            />
          ) : ledgerSubTab === "coa" ? (
            <ChartOfAccountsView
              locale={locale}
              isOnline={isOnline}
              tenantContext={tenantContext}
              entityContext={entityContext}
              apiClient={apiClient}
              onRefreshEntityContext={handleSyncFromBackend}
            />
          ) : ledgerSubTab === "cost_centers" ? (
            <CostCentersView
              locale={locale}
              isOnline={isOnline}
              tenantContext={tenantContext}
              entityContext={entityContext}
              apiClient={apiClient}
            />
          ) : ledgerSubTab === "budgets" ? (
            <BudgetsView locale={locale} isOnline={isOnline} tenantContext={tenantContext} entityContext={entityContext} apiClient={apiClient} />
          ) : ledgerSubTab === "employees" ? (
            <EmployeesView locale={locale} dict={dict} isOnline={isOnline} tenantContext={tenantContext} entityContext={entityContext} apiClient={apiClient} />
          ) : (
            <PayrollRunsView locale={locale} dict={dict} isOnline={isOnline} tenantContext={tenantContext} entityContext={entityContext} apiClient={apiClient} />
          )}
        </div>
      )}

      {activeSection === "commercial" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2 max-w-full" data-testid="commercial-subtabs">
            <button
              type="button"
              onClick={() => setCommercialSubTab("o2c")}
              className={`min-h-[44px] px-3.5 py-2 rounded-md text-xs font-semibold ${
                commercialSubTab === "o2c"
                  ? "bg-[#881C2D] text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
              }`}
            >
              {locale === "ar" ? "دورة المبيعات والتحصيل (O2C)" : "Order-to-Cash (O2C)"}
            </button>
            <button
              type="button"
              onClick={() => setCommercialSubTab("debit_note")}
              className={`min-h-[44px] px-3.5 py-2 rounded-md text-xs font-semibold ${
                commercialSubTab === "debit_note"
                  ? "bg-[#881C2D] text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
              }`}
            >
              {locale === "ar" ? "إشعارات المدين المالية" : "Pure Financial Debit Notes"}
            </button>
            <button
              type="button"
              data-testid="commercial-tab-parties"
              onClick={() => setCommercialSubTab("parties")}
              className={`min-h-[44px] px-3.5 py-2 rounded-md text-xs font-semibold ${
                commercialSubTab === "parties"
                  ? "bg-[#881C2D] text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
              }`}
            >
              {locale === "ar" ? "الأطراف الموحدة (M06)" : "Unified Parties (M06)"}
            </button>
            <button
              type="button"
              data-testid="commercial-tab-price-tiers"
              onClick={() => setCommercialSubTab("price_tiers")}
              className={`min-h-[44px] px-3.5 py-2 rounded-md text-xs font-semibold ${
                commercialSubTab === "price_tiers"
                  ? "bg-[#881C2D] text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
              }`}
            >
              {locale === "ar" ? "التسعير حسب الشرائح" : "Price Tiers"}
            </button>
            <button
              type="button"
              data-testid="commercial-tab-recurring"
              onClick={() => setCommercialSubTab("recurring")}
              className={`min-h-[44px] px-3.5 py-2 rounded-md text-xs font-semibold ${
                commercialSubTab === "recurring"
                  ? "bg-[#881C2D] text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
              }`}
            >
              {locale === "ar" ? "الفوترة المتكررة والأقساط (M13)" : "Recurring Billing & Installments (M13)"}
            </button>
            <button
              type="button"
              data-testid="commercial-tab-e3-operations"
              onClick={() => setCommercialSubTab("e3_operations")}
              className={`min-h-[44px] px-3.5 py-2 rounded-md text-xs font-semibold ${commercialSubTab === "e3_operations"
                ? "bg-[#881C2D] text-white"
                : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"}`}
            >
              {locale === "ar" ? "عمليات E3 (M07/M08/M09/M11/M14/M56)" : "E3 Operations (M07/M08/M09/M11/M14/M56)"}
            </button>
            <button
              type="button"
              data-testid="commercial-tab-crm"
              onClick={() => setCommercialSubTab("crm")}
              className={`min-h-[44px] px-3.5 py-2 rounded-md text-xs font-semibold ${commercialSubTab === "crm" ? "bg-[#881C2D] text-white" : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"}`}
            >
              {locale === "ar" ? "إدارة علاقات العملاء (M46)" : "CRM Leads & Opportunities (M46)"}
            </button>

          </div>

          {commercialSubTab === "o2c" ? (
            <O2cWorkspaceView
              locale={locale}
              isOnline={isOnline}
              tenantContext={tenantContext}
              entityContext={entityContext}
              apiClient={apiClient}
              data={o2cData}
              isLoading={isSyncing}
              onRefreshAll={handleSyncFromBackend}
              requestedTab={o2cTabReq}
            />
          ) : commercialSubTab === "debit_note" ? (
            <DebitNoteView
              locale={locale}
              dict={dict}
              isOnline={isOnline}
              tenantContext={tenantContext}
              suppliers={p2pData.suppliers}
              supplierInvoices={p2pData.supplierInvoices}
              ledgerAccounts={entityContext?.ledger_accounts ?? []}
              onPostDebitNote={async (payload) => {
                try {
                  const res = await apiClient.postDebitNote(
                    tenantContext.accountingEntityId.trim(),
                    payload as never
                  );
                  return res.ok
                    ? `HTTP ${res.status} POSTED: ${JSON.stringify(res.data)}`
                    : `HTTP ${res.status} ${res.errorCode}: ${res.errorMessage}`;
                } catch (err) {
                  return err instanceof Error ? err.message : "Failed to post debit note";
                }
              }}
            />
          ) : commercialSubTab === "parties" ? (
            <UnifiedPartiesView
              locale={locale}
              isOnline={isOnline}
              tenantContext={tenantContext}
              entityContext={entityContext}
              apiClient={apiClient}
            />
          ) : commercialSubTab === "price_tiers" ? (
            <PriceTiersView
              locale={locale}
              isOnline={isOnline}
              tenantContext={tenantContext}
              entityContext={entityContext}
              apiClient={apiClient}
              items={o2cData.items}
            />
          ) : commercialSubTab === "recurring" ? (
            <RecurringBillingView
              locale={locale}
              isOnline={isOnline}
              tenantContext={tenantContext}
              entityContext={entityContext}
              apiClient={apiClient}
            />
          ) : commercialSubTab === "e3_operations" ? (
            <E3OperationalWorkspaceView
              locale={locale}
              isOnline={isOnline}
              tenantContext={tenantContext}
              entityContext={entityContext}
              apiClient={apiClient}
            />
          ) : (
            <CrmWorkspaceView locale={locale} isOnline={isOnline} tenantContext={tenantContext} entityContext={entityContext} apiClient={apiClient} customers={o2cData.customers} />
          )}
        </div>
      )}

      {activeSection === "reconciliation" && (
        <ReconciliationView
          locale={locale}
          dict={dict}
          isOnline={isOnline}
          tenantContext={tenantContext}
          report={reconciliationReport}
          isLoading={isSyncing}
          loadError={resourceErrors.reconciliation ?? null}
          onRunReconciliation={async (strict) => {
            try {
              const res = await apiClient.getSubledgerReconciliation(
                tenantContext.accountingEntityId.trim(),
                strict
              );
              if (res.ok && res.data) {
                setResourceErrors((prev) => ({ ...prev, reconciliation: null }));
                setReconciliationReport(res.data);
              } else {
                setResourceErrors((prev) => ({
                  ...prev,
                  reconciliation: `HTTP ${res.status} (${res.errorCode ?? "ERROR"}): ${res.errorMessage ?? ""}`.trim(),
                }));
              }
            } catch (err) {
              const msg = err instanceof Error ? err.message : "Reconciliation error";
              setResourceErrors((prev) => ({ ...prev, reconciliation: msg }));
              setLastSyncMessage(msg);
            }
          }}
        />
      )}

      {activeSection === "governance" && (
        <div className="space-y-5">
          <div className="no-print flex items-center gap-2">
            <button
              type="button"
              data-testid="governance-tab-rbac"
              onClick={() => setGovernanceSubTab("rbac")}
              className={`px-3.5 py-2 rounded-md text-xs font-semibold ${
                governanceSubTab === "rbac"
                  ? "bg-[#881C2D] text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
              }`}
            >
              {locale === "ar" ? "الصلاحيات وسجل التدقيق" : "Permissions & Audit Log"}
            </button>
            <button
              type="button"
              data-testid="governance-tab-workflows"
              onClick={() => setGovernanceSubTab("workflows")}
              className={`px-3.5 py-2 rounded-md text-xs font-semibold ${governanceSubTab === "workflows"
                ? "bg-[#881C2D] text-white"
                : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"}`}
            >
              {locale === "ar" ? "سلاسل الاعتماد" : "Approval Workflows"}
            </button>
            <button
              type="button"
              data-testid="governance-tab-approvals"
              onClick={() => setGovernanceSubTab("approvals")}
              className={`px-3.5 py-2 rounded-md text-xs font-semibold ${
                governanceSubTab === "approvals"
                  ? "bg-[#881C2D] text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
              }`}
            >
              {locale === "ar" ? "صندوق الاعتمادات الموحد" : "Approvals Inbox"}
            </button>
          </div>

          {governanceSubTab === "rbac" ? (
            <GovernanceRbacView
              key={tenantContext.accountingEntityId}
              locale={locale}
              dict={dict}
              rbacCatalog={rbacCatalog}
              auditEvents={auditEvents}
              auditTotalCount={auditTotalCount}
              auditLimit={auditPageLimit}
              auditOffset={auditOffset}
              auditFilters={auditFilters}
              auditResultFilters={auditResultFilters}
              auditPending={auditPending}
              isLoading={isSyncing}
              loadError={resourceErrors.audit ?? null}
              hasContext={Boolean(tenantContext.accountingEntityId.trim())}
              onRetryAudit={() => {
                void handleSyncFromBackend();
              }}
              onAuditPageChange={(nextOffset, filters) => {
                void handleAuditPageChange(nextOffset, filters);
              }}
              onExportAuditCsv={async ({ rowCount, filters }) => {
                const aeId = tenantContext.accountingEntityId.trim();
                if (!aeId) return false;
                const contextAtStart = auditContextRef.current;
                try {
                  const res = await apiClient.recordAuditCsvExport(aeId, {
                    row_count: rowCount,
                    filters,
                  });
                  if (auditContextRef.current !== contextAtStart) return false;
                  if (!res.ok) {
                    setResourceErrors((prev) => ({
                      ...prev,
                      audit: res.errorMessage ?? `Audit CSV export forbidden (HTTP ${res.status})`,
                    }));
                    return false;
                  }
                  return true;
                } catch (err) {
                  if (auditContextRef.current !== contextAtStart) return false;
                  setResourceErrors((prev) => ({
                    ...prev,
                    audit: err instanceof Error ? err.message : "Audit CSV export failed",
                  }));
                  return false;
                }
              }}
            />
          ) : governanceSubTab === "approvals" ? (
            <ApprovalsInboxView
              locale={locale}
              isOnline={isOnline}
              tenantContext={tenantContext}
              apiClient={apiClient}
              onRefreshAll={handleSyncFromBackend}
            />
          ) : (
            <ApprovalWorkflowsView
              locale={locale}
              isOnline={isOnline}
              tenantContext={tenantContext}
              apiClient={apiClient}
            />
          )}
        </div>
      )}

      {activeSection === "inventory" && (
        <P2pInventoryWorkspaceView
          locale={locale}
          isOnline={isOnline}
          tenantContext={tenantContext}
          entityContext={entityContext}
          apiClient={apiClient}
          items={o2cData.items}
          uoms={o2cData.uoms}
          warehouses={o2cData.warehouses}
          data={p2pData}
          isLoading={isSyncing}
          onRefreshAll={handleSyncFromBackend}
          requestedTab={p2pTabReq}
        />
      )}

      {activeSection === "treasury" && (
        <TreasuryBankReconView
          locale={locale}
          isOnline={isOnline}
          tenantContext={tenantContext}
          entityContext={entityContext}
          apiClient={apiClient}
          data={treasuryData}
          isLoading={isSyncing}
          loadError={resourceErrors.treasury ?? null}
          onRefreshAll={handleSyncFromBackend}
        />
      )}

      {activeSection === "expenses" && (
        <ExpenseClaimsView
          locale={locale}
          isOnline={isOnline}
          tenantContext={tenantContext}
          entityContext={entityContext}
          apiClient={apiClient}
          expenses={expenses}
          cashAccounts={treasuryData.cashAccounts}
          bankAccounts={treasuryData.bankAccounts}
          isLoading={isSyncing}
          loadError={resourceErrors.expenses ?? null}
          onRefreshAll={handleSyncFromBackend}
        />
      )}

      {activeSection === "assets" && (
        <div className="space-y-5">
          <div className="no-print flex flex-wrap items-center gap-2 max-w-full" data-testid="assets-subtabs">
            <button
              type="button"
              data-testid="assets-tab-fixed"
              onClick={() => setAssetsSubTab("fixed_assets")}
              className={`min-h-[44px] inline-flex items-center px-3.5 py-2 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 ${
                assetsSubTab === "fixed_assets"
                  ? "bg-[#881C2D] text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
              }`}
            >
              {dict.navAssets}
            </button>
            <button
              type="button"
              data-testid="assets-tab-rentals"
              onClick={() => setAssetsSubTab("rentals")}
              className={`min-h-[44px] inline-flex items-center px-3.5 py-2 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 ${
                assetsSubTab === "rentals"
                  ? "bg-[#881C2D] text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
              }`}
            >
              {dict.m39Title}
            </button>
          </div>
          {assetsSubTab === "fixed_assets" ? (
            <FixedAssetsView
              locale={locale}
              isOnline={isOnline}
              tenantContext={tenantContext}
              entityContext={entityContext}
              apiClient={apiClient}
              categories={faCategories}
              assets={fixedAssets}
              depreciationRuns={depreciationRuns}
              reconReport={faReconReport}
              cashAccounts={treasuryData.cashAccounts}
              bankAccounts={treasuryData.bankAccounts}
              isLoading={isSyncing}
              loadError={resourceErrors.assets ?? null}
              onRefreshAll={handleSyncFromBackend}
            />
          ) : (
            <RentalLeasesView
              locale={locale}
              dict={dict}
              isOnline={isOnline}
              tenantContext={tenantContext}
              entityContext={entityContext}
              apiClient={apiClient}
              customers={o2cData.customers}
              cashAccounts={treasuryData.cashAccounts}
              bankAccounts={treasuryData.bankAccounts}
            />
          )}
        </div>
      )}

      {activeSection === "fx" && (
        <FxRatesRevalView
          locale={locale}
          isOnline={isOnline}
          tenantContext={tenantContext}
          entityContext={entityContext}
          apiClient={apiClient}
          exchangeRates={exchangeRates}
          proposals={fxProposals}
          revaluations={fxRevaluations}
          isLoading={isSyncing}
          loadError={resourceErrors.fx ?? null}
          onRefreshAll={handleSyncFromBackend}
        />
      )}

      {activeSection === "period_close" && (
        <PeriodCloseView
          locale={locale}
          isOnline={isOnline}
          tenantContext={tenantContext}
          apiClient={apiClient}
          periods={fiscalPeriodsDetail}
          isLoading={isSyncing}
          loadError={resourceErrors.period_close ?? null}
          onRefreshAll={handleSyncFromBackend}
        />
      )}

      {activeSection === "reports" && (
        <FinancialReportsView
          locale={locale}
          isOnline={isOnline}
          tenantContext={tenantContext}
          entityContext={entityContext}
          apiClient={apiClient}
          customers={o2cData.customers}
          suppliers={p2pData.suppliers}
        />
      )}

      {activeSection === "onboarding" && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 border-b border-border pb-2">
            <button
              type="button"
              onClick={() => setOnboardingTab("wizard")}
              className={`px-4 py-2 text-sm font-semibold rounded-lg transition-colors ${
                onboardingTab === "wizard"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "bg-muted/50 hover:bg-muted text-muted-foreground"
              }`}
            >
              {locale === "ar" ? "معالج الإعداد والأوضاع" : "Onboarding & Modes"}
            </button>
            <button
              type="button"
              onClick={() => setOnboardingTab("invitations")}
              className={`px-4 py-2 text-sm font-semibold rounded-lg transition-colors ${
                onboardingTab === "invitations"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "bg-muted/50 hover:bg-muted text-muted-foreground"
              }`}
            >
              {locale === "ar" ? "دعوات الفريق والأعضاء" : "Team & Invitations"}
            </button>
          </div>

          {onboardingTab === "wizard" ? (
            <OnboardingWizardView
              locale={locale}
              dict={dict}
              isOnline={isOnline}
              apiClient={apiClient}
              meWorkspaces={meWorkspaces}
              onWorkspaceSwitched={(_wsId, entId) => {
                handleUpdateConfig({
                  apiBaseUrl,
                  tenantContext: {
                    ...tenantContext,
                    accountingEntityId: entId,
                  },
                });
              }}
              onRefreshWorkspaces={loadWorkspaces}
              currentAccountingEntityId={tenantContext.accountingEntityId}
              onNavigateToSection={handleSelectSection}
              readinessCounts={{
                accountsCount: entityContext?.ledger_accounts.length ?? 0,
                customersCount: o2cData.customers.length,
                suppliersCount: p2pData.suppliers.length,
                itemsCount: o2cData.items.length,
                warehousesCount: o2cData.warehouses.length,
                transactionsCount:
                  o2cData.salesInvoices.length +
                  p2pData.supplierInvoices.length +
                  trialBalanceRows.length,
              }}
            />
          ) : (
            <TeamInvitationsView
              key={tenantContext.accountingEntityId}
              locale={locale}
              dict={dict}
              isOnline={isOnline}
              apiClient={apiClient}
              accountingEntityId={tenantContext.accountingEntityId}
              actorPermissions={tenantContext.actorPermissions}
            />
          )}
        </div>
      )}

      {activeSection === "batches" && (
        <BarcodeBatchesView
          locale={locale}
          dict={dict}
          isOnline={isOnline}
          apiClient={apiClient}
          accountingEntityId={tenantContext.accountingEntityId}
          items={o2cData.items}
          uoms={o2cData.uoms.length > 0 ? o2cData.uoms : (entityContext?.uoms ?? [])}
          warehouses={o2cData.warehouses}
          suppliers={p2pData.suppliers.map((s) => ({
            id: s.id,
            code: s.code,
            name: s.display_name,
          }))}
        />
      )}

      {activeSection === "notifications" && (
        <NotificationsCenterView
          locale={locale}
          dict={dict}
          isOnline={isOnline}
          apiClient={apiClient}
          accountingEntityId={tenantContext.accountingEntityId}
          hasBootstrappedWorkspace={hasBootstrappedWorkspace}
          onUnreadCountChanged={(count) => setUnreadNotificationsCount(count)}
        />
      )}

      {activeSection === "operations" && (
        <div className="space-y-6">
          <div className="no-print flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            <button
              type="button"
              data-testid="operations-tab-projects"
              onClick={() => setOperationsSubTab("projects")}
              className={`min-h-[44px] inline-flex items-center px-4 py-2 rounded-md text-sm font-semibold transition-colors ${
                operationsSubTab === "projects"
                  ? "bg-[#881C2D] text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              }`}
            >
              {locale === "ar" ? "المشاريع وساعات العمل (M40)" : "Projects & Time Tracking (M40)"}
            </button>
            <button type="button" data-testid="operations-tab-boms" onClick={() => setOperationsSubTab("boms")} className={`min-h-[44px] inline-flex items-center px-4 py-2 rounded-md text-sm font-semibold ${operationsSubTab === "boms" ? "bg-[#881C2D] text-white" : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"}`}>
              {locale === "ar" ? "قوائم المكونات (M42)" : "Bill of Materials (M42)"}
            </button>
            <button type="button" data-testid="operations-tab-work-orders" onClick={() => setOperationsSubTab("work-orders")} className={`min-h-[44px] inline-flex items-center px-4 py-2 rounded-md text-sm font-semibold ${operationsSubTab === "work-orders" ? "bg-[#881C2D] text-white" : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"}`}>
              {locale === "ar" ? "أوامر العمل والصيانة (M41)" : "Work Orders & Maintenance (M41)"}
            </button>
            <button type="button" data-testid="operations-tab-production-orders" onClick={() => setOperationsSubTab("production-orders")} className={`min-h-[44px] inline-flex items-center px-4 py-2 rounded-md text-sm font-semibold ${operationsSubTab === "production-orders" ? "bg-[#881C2D] text-white" : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"}`}>
              {locale === "ar" ? "أوامر الإنتاج (M43)" : "Production Orders (M43)"}
            </button>
            <button type="button" data-testid="operations-tab-bookings" onClick={() => setOperationsSubTab("bookings")} className={`min-h-[44px] inline-flex items-center px-4 py-2 rounded-md text-sm font-semibold ${operationsSubTab === "bookings" ? "bg-[#881C2D] text-white" : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"}`}>
              {locale === "ar" ? "حجوزات الموارد (M44)" : "Resource Bookings (M44)"}
            </button>
            {(entityContext?.actor.permissions.includes("site.read") || entityContext?.actor.permissions.includes("attachment.read")) && (
              <button type="button" data-testid="operations-tab-sites-attachments" onClick={() => setOperationsSubTab("sites-attachments")} className={`min-h-[44px] inline-flex items-center px-4 py-2 rounded-md text-sm font-semibold ${operationsSubTab === "sites-attachments" ? "bg-[#881C2D] text-white" : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"}`}>
                {locale === "ar" ? "الفروع والمرفقات (M47/M49)" : "Sites & Attachments (M47/M49)"}
              </button>
            )}
            <button
              type="button"
              data-testid="operations-tab-workbench"
              onClick={() => setOperationsSubTab("workbench")}
              className={`min-h-[44px] inline-flex items-center px-4 py-2 rounded-md text-sm font-semibold transition-colors ${
                operationsSubTab === "workbench"
                  ? "bg-[#881C2D] text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              }`}
            >
              {locale === "ar" ? "منصة العمليات الموحدة" : "Unified Operations Workbench"}
            </button>
          </div>
          {operationsSubTab === "projects" ? (
            <ProjectsTimeView
              locale={locale}
              dict={dict}
              isOnline={isOnline}
              tenantContext={tenantContext}
              entityContext={entityContext}
              apiClient={apiClient}
            />
          ) : operationsSubTab === "boms" ? (
            <BomView locale={locale} dict={dict} isOnline={isOnline} tenantContext={tenantContext} entityContext={entityContext} apiClient={apiClient} />
          ) : operationsSubTab === "work-orders" ? (
            <WorkOrdersView locale={locale} dict={dict} isOnline={isOnline} tenantContext={tenantContext} entityContext={entityContext} apiClient={apiClient} />
          ) : operationsSubTab === "production-orders" ? (
            <ProductionOrdersView locale={locale} dict={dict} isOnline={isOnline} tenantContext={tenantContext} entityContext={entityContext} apiClient={apiClient} />
          ) : operationsSubTab === "bookings" ? (
            <BookingsWorkspaceView locale={locale} isOnline={isOnline} tenantContext={tenantContext} entityContext={entityContext} apiClient={apiClient} customers={o2cData.customers} />
          ) : operationsSubTab === "sites-attachments" ? (
            <SitesAttachmentsView locale={locale} isOnline={isOnline} tenantContext={tenantContext} entityContext={entityContext} apiClient={apiClient} />
          ) : (
            <OperationalModuleView
              locale={locale}
              dict={dict}
              section={activeSection}
              isOnline={isOnline}
              accountingEntityId={tenantContext.accountingEntityId}
              apiClient={apiClient}
              onLookupIdempotency={async (key) => {
                try {
                  const res = await apiClient.checkIdempotencyKey(
                    tenantContext.accountingEntityId.trim(),
                    key
                  );
                  return res.ok
                    ? `HTTP ${res.status}: ${JSON.stringify(res.data)}`
                    : `HTTP ${res.status} ${res.errorCode}: ${res.errorMessage}`;
                } catch (err) {
                  return err instanceof Error ? err.message : "Idempotency lookup error";
                }
              }}
            />
          )}
        </div>
      )}

      {activeSection === "settings" && (
        <div className="space-y-6">
          <div className="no-print flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
            <button
              type="button"
              data-testid="settings-tab-general"
              onClick={() => setSettingsSubTab("general")}
              className={`min-h-[44px] inline-flex items-center px-4 py-2 rounded-md text-sm font-semibold transition-colors ${
                settingsSubTab === "general"
                  ? "bg-[#881C2D] text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              }`}
            >
              {locale === "ar" ? "الإعدادات العامة" : "General Settings"}
            </button>
            <button
              type="button"
              data-testid="settings-tab-studio"
              onClick={() => setSettingsSubTab("studio")}
              className={`min-h-[44px] inline-flex items-center px-4 py-2 rounded-md text-sm font-semibold transition-colors ${
                settingsSubTab === "studio"
                  ? "bg-[#881C2D] text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              }`}
            >
              {locale === "ar"
                ? "استوديو التكوين (Configuration Studio)"
                : "Configuration Studio (Global)"}
            </button>
            <button
              type="button"
              data-testid="settings-tab-diagnostics"
              onClick={() => setSettingsSubTab("diagnostics")}
              className={`min-h-[44px] inline-flex items-center px-4 py-2 rounded-md text-sm font-semibold transition-colors ${
                settingsSubTab === "diagnostics"
                  ? "bg-[#881C2D] text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              }`}
            >
              {locale === "ar"
                ? "التشخيص التقني (للمسؤولين والدعم التقني)"
                : "Developer Diagnostics (Admins & Support)"}
            </button>
          </div>

          {settingsSubTab === "general" ? (
            <div data-testid="settings-general-panel" className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                    {locale === "ar" ? "بيانات المنشأة النشطة" : "Active Entity Profile"}
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                    {locale === "ar"
                      ? "ملخص السياق المالي الحالي دون عرض معرّفات تقنية."
                      : "Summary of your current financial workspace context."}
                  </p>
                </div>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">
                      {locale === "ar" ? "المنشأة" : "Entity"}
                    </dt>
                    <dd className="font-semibold text-slate-900 dark:text-white mt-0.5">
                      {tenantContext.accountingEntityName ||
                        (locale === "ar" ? "لم تُحدد بعد" : "Not selected yet")}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">
                      {locale === "ar" ? "العملة الأساسية" : "Base Currency"}
                    </dt>
                    <dd className="font-semibold text-slate-900 dark:text-white mt-0.5 tabular-nums">
                      {tenantContext.currencyCode || "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">
                      {locale === "ar" ? "الفترة المالية" : "Fiscal Period"}
                    </dt>
                    <dd className="font-semibold text-slate-900 dark:text-white mt-0.5">
                      {entityContext?.fiscal_periods.find(
                        (p) => p.id === tenantContext.fiscalPeriodId
                      )?.period_code ?? (locale === "ar" ? "غير محددة" : "Not selected")}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">
                      {locale === "ar" ? "الدور الحالي" : "Your Role"}
                    </dt>
                    <dd className="font-semibold text-slate-900 dark:text-white mt-0.5">
                      {tenantContext.actorRoleCode || "—"}
                    </dd>
                  </div>
                </dl>
                <div className="flex flex-wrap gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => handleSelectSection("onboarding", "onboarding:wizard")}
                    className="px-4 py-2 rounded-md text-sm font-semibold bg-[#881C2D] hover:bg-[#6B1221] text-white transition-colors"
                  >
                    {locale === "ar" ? "إعداد المنشأة" : "Company Setup"}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectSection("onboarding", "onboarding:invitations")}
                    className="px-4 py-2 rounded-md text-sm font-semibold bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                  >
                    {locale === "ar" ? "إدارة الفريق والدعوات" : "Team & Invitations"}
                  </button>
                </div>
              </section>

              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                    {locale === "ar" ? "تفضيلات العرض" : "Display Preferences"}
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                    {locale === "ar"
                      ? "تخصيص لغة الواجهة والمظهر بما يناسب فريق العمل."
                      : "Customize interface language and appearance for your workspace."}
                  </p>
                </div>
                <div className="flex flex-col gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                      {locale === "ar" ? "اللغة والاتجاه" : "Language & Direction"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setLocale((prev) => (prev === "ar" ? "en" : "ar"))}
                      className="px-3.5 py-2 rounded-md text-sm font-semibold border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                    >
                      {locale === "ar" ? "English (LTR)" : "العربية (RTL)"}
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                      {locale === "ar" ? "المظهر" : "Theme"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setDarkMode((prev) => !prev)}
                      className="px-3.5 py-2 rounded-md text-sm font-semibold border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                    >
                      {darkMode
                        ? locale === "ar"
                          ? "التبديل إلى الوضع النهاري"
                          : "Switch to Light Mode"
                        : locale === "ar"
                          ? "التبديل إلى الوضع الداكن"
                          : "Switch to Dark Mode"}
                    </button>
                  </div>
                </div>
              </section>
            </div>
          ) : settingsSubTab === "studio" ? (
            <ConfigurationStudioView
              locale={locale}
              dict={dict}
              tenantContext={tenantContext}
              apiBaseUrl={apiBaseUrl}
              authSession={authSession}
            />
          ) : (
            <DeveloperDiagnosticsView
              locale={locale}
              dict={dict}
              apiBaseUrl={apiBaseUrl}
              authSession={authSession}
              tenantContext={tenantContext}
              isSyncing={isSyncing}
              lastSyncMessage={lastSyncMessage}
              onUpdateConfig={handleUpdateConfig}
              onTriggerSync={() => {
                void handleSyncFromBackend();
              }}
              onNavigateSection={(sec) => handleSelectSection(sec)}
            />
          )}
        </div>
      )}
    </LayoutShell>
  );
};

export default App;
