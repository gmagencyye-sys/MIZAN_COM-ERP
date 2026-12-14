import React, { useEffect, useMemo, useRef, useState } from "react";
import { getDictionary, type LocaleCode } from "./domain/i18n";
import type { WorkspaceSectionId } from "./domain/modulesCatalog";
import {
  EntityScopedVolatileCache,
  type ActiveTenantContext,
} from "./domain/onlineOnlyGuard";
import {
  BackendNotConfiguredError,
  MizanWebApiClient,
  type AuditEventRecord,
  type RbacCatalogResponse,
  type SubledgerReconciliationReport,
  type TrialBalanceRow,
} from "./api/mizanApiClient";
import { useOnlineStatus } from "./hooks/useOnlineStatus";
import { usePWAInstall } from "./hooks/usePWAInstall";
import { LayoutShell } from "./components/LayoutShell";
import { OverviewView } from "./components/OverviewView";
import { JournalLedgerView } from "./components/JournalLedgerView";
import { DebitNoteView } from "./components/DebitNoteView";
import { ReconciliationView } from "./components/ReconciliationView";
import { GovernanceRbacView } from "./components/GovernanceRbacView";
import { OperationalModuleView } from "./components/OperationalModuleView";

const INITIAL_CONTEXT: ActiveTenantContext = {
  workspaceId: "",
  accountingEntityId: "",
  fiscalPeriodId: "",
  branchSiteId: "",
  currencyCode: "USD",
  currencyScale: 2,
};

export const App: React.FC = () => {
  const [locale, setLocale] = useState<LocaleCode>("ar");
  const [darkMode, setDarkMode] = useState(false);
  const [activeSection, setActiveSection] = useState<WorkspaceSectionId>("overview");

  // Strict Online-Only: configuration & auth token remain in volatile React state only
  const [apiBaseUrl, setApiBaseUrl] = useState<string>(
    () =>
      (import.meta.env as Record<string, string | undefined> | undefined)
        ?.VITE_MIZAN_API_BASE_URL ?? ""
  );
  const [bearerToken, setBearerToken] = useState<string>("");
  const [tenantContext, setTenantContext] = useState<ActiveTenantContext>(INITIAL_CONTEXT);

  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncMessage, setLastSyncMessage] = useState<string | null>(null);

  const [trialBalanceRows, setTrialBalanceRows] = useState<TrialBalanceRow[]>([]);
  const [reconciliationReport, setReconciliationReport] =
    useState<SubledgerReconciliationReport | null>(null);
  const [rbacCatalog, setRbacCatalog] = useState<RbacCatalogResponse | null>(null);
  const [auditEvents, setAuditEvents] = useState<AuditEventRecord[]>([]);

  const volatileCacheRef = useRef(new EntityScopedVolatileCache());
  const isOnline = useOnlineStatus();
  const { canInstall, promptInstall } = usePWAInstall();
  const dict = useMemo(() => getDictionary(locale), [locale]);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === "ar" ? "rtl" : "ltr";
  }, [locale]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
  }, [darkMode]);

  const apiClient = useMemo(
    () =>
      new MizanWebApiClient({
        baseUrl: apiBaseUrl,
        bearerToken,
        isOnline: () => isOnline,
      }),
    [apiBaseUrl, bearerToken, isOnline]
  );

  // Immediately wipe all volatile entity financial data whenever accountingEntityId switches
  const handleUpdateConfig = (next: {
    apiBaseUrl: string;
    bearerToken: string;
    tenantContext: ActiveTenantContext;
  }) => {
    const entitySwitched = volatileCacheRef.current.setActiveEntity(
      next.tenantContext.accountingEntityId || null
    );
    if (entitySwitched) {
      setTrialBalanceRows([]);
      setReconciliationReport(null);
      setRbacCatalog(null);
      setAuditEvents([]);
      setLastSyncMessage(null);
    }
    setApiBaseUrl(next.apiBaseUrl);
    setBearerToken(next.bearerToken);
    setTenantContext(next.tenantContext);
  };

  const handleWipeSession = () => {
    volatileCacheRef.current.wipeAll();
    setBearerToken("");
    setTenantContext(INITIAL_CONTEXT);
    setTrialBalanceRows([]);
    setReconciliationReport(null);
    setRbacCatalog(null);
    setAuditEvents([]);
    setLastSyncMessage(
      locale === "ar"
        ? "تم مسح كافة بيانات الجلسة والذاكرة المؤقتة للمنشأة."
        : "All volatile session tokens and entity cache wiped."
    );
  };

  const handleSyncFromBackend = async () => {
    const aeId = tenantContext.accountingEntityId.trim();
    if (!apiBaseUrl.trim() || !aeId) {
      setLastSyncMessage(dict.unconfiguredTitle);
      return;
    }
    setIsSyncing(true);
    try {
      const [tbRes, recRes, rbacRes, auditRes] = await Promise.all([
        apiClient.getTrialBalance(aeId),
        apiClient.getSubledgerReconciliation(aeId, false),
        apiClient.getRbacCatalog(aeId),
        apiClient.getAuditEvents(aeId, 50),
      ]);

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
      if (auditRes.ok && auditRes.data) {
        volatileCacheRef.current.set(aeId, "audit_events", auditRes.data.events);
        setAuditEvents(auditRes.data.events);
      }

      const anyError = [tbRes, recRes, rbacRes, auditRes].find((r) => !r.ok);
      if (anyError) {
        setLastSyncMessage(
          `HTTP ${anyError.status} (${anyError.errorCode ?? "ERROR"}): ${anyError.errorMessage ?? ""}`
        );
      } else {
        setLastSyncMessage(
          locale === "ar"
            ? `تم التحديث المباشر من الخادم الموحّد للمنشأة ${aeId.slice(0, 8)}`
            : `Synced live from unified backend for entity ${aeId.slice(0, 8)}`
        );
      }
    } catch (err) {
      const msg =
        err instanceof BackendNotConfiguredError
          ? dict.unconfiguredTitle
          : err instanceof Error
            ? err.message
            : "Unknown sync error";
      setLastSyncMessage(msg);
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <LayoutShell
      locale={locale}
      dict={dict}
      darkMode={darkMode}
      isOnline={isOnline}
      canInstall={canInstall}
      activeSection={activeSection}
      tenantContext={tenantContext}
      onSelectSection={setActiveSection}
      onToggleLocale={() => setLocale((prev) => (prev === "ar" ? "en" : "ar"))}
      onToggleDarkMode={() => setDarkMode((prev) => !prev)}
      onInstallPwa={() => {
        void promptInstall();
      }}
      onWipeSession={handleWipeSession}
    >
      {activeSection === "overview" && (
        <OverviewView
          locale={locale}
          dict={dict}
          apiBaseUrl={apiBaseUrl}
          bearerToken={bearerToken}
          tenantContext={tenantContext}
          isSyncing={isSyncing}
          lastSyncMessage={lastSyncMessage}
          onUpdateConfig={handleUpdateConfig}
          onTriggerSync={() => {
            void handleSyncFromBackend();
          }}
          onNavigateSection={setActiveSection}
        />
      )}

      {activeSection === "ledger" && (
        <JournalLedgerView
          locale={locale}
          dict={dict}
          isOnline={isOnline}
          tenantContext={tenantContext}
          trialBalanceRows={trialBalanceRows}
          onPostJournal={async (payload) => {
            try {
              const res = await apiClient.postJournalEntry(
                tenantContext.accountingEntityId.trim(),
                payload
              );
              return res.ok
                ? `HTTP ${res.status} POSTED: ${JSON.stringify(res.data)}`
                : `HTTP ${res.status} ${res.errorCode}: ${res.errorMessage}`;
            } catch (err) {
              return err instanceof Error ? err.message : "Failed to post journal entry";
            }
          }}
        />
      )}

      {activeSection === "commercial" && (
        <DebitNoteView
          locale={locale}
          dict={dict}
          isOnline={isOnline}
          tenantContext={tenantContext}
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
      )}

      {activeSection === "reconciliation" && (
        <ReconciliationView
          locale={locale}
          dict={dict}
          isOnline={isOnline}
          tenantContext={tenantContext}
          report={reconciliationReport}
          onRunReconciliation={async (strict) => {
            try {
              const res = await apiClient.getSubledgerReconciliation(
                tenantContext.accountingEntityId.trim(),
                strict
              );
              if (res.data) {
                setReconciliationReport(res.data);
              }
            } catch (err) {
              setLastSyncMessage(err instanceof Error ? err.message : "Reconciliation error");
            }
          }}
        />
      )}

      {activeSection === "governance" && (
        <GovernanceRbacView
          locale={locale}
          dict={dict}
          rbacCatalog={rbacCatalog}
          auditEvents={auditEvents}
        />
      )}

      {(activeSection === "inventory" || activeSection === "operations") && (
        <OperationalModuleView
          locale={locale}
          dict={dict}
          section={activeSection}
          isOnline={isOnline}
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
    </LayoutShell>
  );
};

export default App;
