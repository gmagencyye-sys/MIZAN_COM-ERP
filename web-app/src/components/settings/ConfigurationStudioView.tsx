import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Database,
  Layers,
  Lock,
  Play,
  Plus,
  RefreshCw,
  Settings,
  Shield,
  Sliders,
  Smartphone,
} from "lucide-react";
import {
  MizanWebApiClient,
  type AstNode,
  type CompliancePackResponse,
  type ConfigScopeType,
  type ConfigValueType,
  type ConfigurationEntryResponse,
  type CustomFieldDataType,
  type CustomFieldDefResponse,
  type CustomFieldTargetEntity,
  type DeclarativeRuleResponse,
  type DeviceChallengeResponse,
  type DevicePlatform,
  type EffectiveConfigurationResponse,
  type EntityComplianceSubscriptionResponse,
  type EvaluateRuleResult,
  type ExecutionWave,
  type PiiClassification,
  type QuotaReservationResponse,
  type QuotaResourceType,
  type QuotaUsageStatusResponse,
  type RegisteredDeviceResponse,
  type RuleActionType,
  type RuleOperator,
  type RuleTargetEvent,
  type UniversalCatalogResponse,
  type UniversalModuleRuntimeStatus,
} from "../../api/mizanApiClient";
import { getFirebaseBearerIdToken, type AuthSessionSnapshot } from "../../auth/firebaseAuth";
import type { Dictionary, LocaleCode } from "../../domain/i18n";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import { EmptyOrErrorState } from "../ui/EmptyOrErrorState";

export interface ConfigurationStudioViewProps {
  readonly locale: LocaleCode;
  readonly dict: Dictionary;
  readonly tenantContext: ActiveTenantContext;
  readonly apiBaseUrl: string;
  readonly authSession: AuthSessionSnapshot;
}

type StudioTabId =
  | "hierarchy"
  | "catalog"
  | "quotas"
  | "custom_fields"
  | "rules"
  | "compliance"
  | "devices";

interface TabLoadState {
  readonly loading: boolean;
  readonly error: string | null;
}

const DEFAULT_LOAD_STATE: TabLoadState = { loading: false, error: null };

const CUSTOM_FIELD_TARGETS: readonly CustomFieldTargetEntity[] = [
  "CUSTOMER",
  "SUPPLIER",
  "ITEM",
  "SALES_INVOICE",
  "SUPPLIER_INVOICE",
  "STOCK_MOVEMENT",
];

const CUSTOM_FIELD_TYPES: readonly CustomFieldDataType[] = [
  "text",
  "integer",
  "bigint",
  "boolean",
  "date",
  "timestamp",
  "enum",
];

const RULE_EVENTS: readonly RuleTargetEvent[] = [
  "ON_INVOICE_SUBMIT",
  "ON_PAYMENT_SUBMIT",
  "ON_STOCK_MOVEMENT",
  "ON_APPROVAL_REQUEST",
];

const RULE_ACTIONS: readonly RuleActionType[] = [
  "VALIDATE",
  "ROUTE_APPROVAL",
  "SET_FIELD_VISIBILITY",
  "ALERT",
];

const LEAF_OPERATORS: readonly RuleOperator[] = ["EQ", "NEQ", "GT", "GTE", "LT", "LTE"];

const QUOTA_RESOURCES: readonly QuotaResourceType[] = [
  "JOURNAL_ENTRY",
  "STORAGE_BYTES",
  "USER_SEAT",
  "SITE_SEAT",
  "API_CALL",
];

function parseConfigInputValue(raw: string, valueType: ConfigValueType): unknown {
  if (valueType === "boolean") {
    return raw.trim().toLowerCase() === "true";
  }
  if (valueType === "integer") {
    const num = Number.parseInt(raw.trim(), 10);
    if (!Number.isSafeInteger(num)) {
      throw new Error("Invalid safe integer value.");
    }
    return num;
  }
  if (valueType === "bigint") {
    const trimmed = raw.trim();
    if (!/^-?\d+$/.test(trimmed)) {
      throw new Error("Invalid integer string for bigint configuration.");
    }
    return trimmed;
  }
  if (valueType === "json") {
    return JSON.parse(raw);
  }
  return raw;
}

export const ConfigurationStudioView: React.FC<ConfigurationStudioViewProps> = ({
  locale,
  tenantContext,
  apiBaseUrl,
  authSession,
}) => {
  const isAr = locale === "ar";
  const aeId = tenantContext.accountingEntityId;
  const baseUrlTrimmed = apiBaseUrl.trim();

  const apiClient = useMemo(() => {
    if (!baseUrlTrimmed) return null;
    return new MizanWebApiClient({
      baseUrl: baseUrlTrimmed,
      getBearerToken: (forceRefresh) => getFirebaseBearerIdToken(forceRefresh),
    });
  }, [baseUrlTrimmed]);

  const [activeTab, setActiveTab] = useState<StudioTabId>("hierarchy");
  const [feedbackBanner, setFeedbackBanner] = useState<{
    readonly ok: boolean;
    readonly message: string;
  } | null>(null);

  // ---------------------------------------------------------------------------
  // Tab 1: Hierarchy Config State (Live REST)
  // ---------------------------------------------------------------------------
  const [configState, setConfigState] = useState<TabLoadState>(DEFAULT_LOAD_STATE);
  const [configEntries, setConfigEntries] = useState<readonly ConfigurationEntryResponse[]>([]);
  const [cfgScope, setCfgScope] = useState<Exclude<ConfigScopeType, "PLATFORM">>("ACCOUNTING_ENTITY");
  const [cfgSiteId, setCfgSiteId] = useState("");
  const [cfgNamespace, setCfgNamespace] = useState("accounting");
  const [cfgKey, setCfgKey] = useState("default_coa_mode");
  const [cfgValueType, setCfgValueType] = useState<ConfigValueType>("string");
  const [cfgValueText, setCfgValueText] = useState("STANDARD");
  const [cfgIsSecret, setCfgIsSecret] = useState(false);
  const [resolveNamespace, setResolveNamespace] = useState("accounting");
  const [resolveKey, setResolveKey] = useState("default_coa_mode");
  const [resolveSiteId, setResolveSiteId] = useState("");
  const [resolvedConfig, setResolvedConfig] = useState<EffectiveConfigurationResponse | null>(null);

  // ---------------------------------------------------------------------------
  // Tab 2: 60-Module Catalog State (Live REST)
  // ---------------------------------------------------------------------------
  const [catalogState, setCatalogState] = useState<TabLoadState>(DEFAULT_LOAD_STATE);
  const [catalogData, setCatalogData] = useState<UniversalCatalogResponse | null>(null);
  const [catalogSearch, setCatalogSearch] = useState("");
  const [catalogWave, setCatalogWave] = useState<"ALL" | ExecutionWave>("ALL");
  const [mutatingModuleCode, setMutatingModuleCode] = useState<string | null>(null);

  // ---------------------------------------------------------------------------
  // Tab 3: Quotas Ledger & Reservations State (Live REST)
  // ---------------------------------------------------------------------------
  const [quotaState, setQuotaState] = useState<TabLoadState>(DEFAULT_LOAD_STATE);
  const [quotaStatus, setQuotaStatus] = useState<QuotaUsageStatusResponse | null>(null);
  const [reserveResource, setReserveResource] = useState<QuotaResourceType>("JOURNAL_ENTRY");
  const [reserveAmount, setReserveAmount] = useState("10");
  const [reserveTtl, setReserveTtl] = useState("300");
  const [recentReservations, setRecentReservations] = useState<readonly QuotaReservationResponse[]>([]);
  const [consumeResource, setConsumeResource] = useState<QuotaResourceType>("JOURNAL_ENTRY");
  const [consumeAmount, setConsumeAmount] = useState("10");
  const [consumeReservationId, setConsumeReservationId] = useState("");

  // ---------------------------------------------------------------------------
  // Tab 4: Custom Fields Engine State (Live REST)
  // ---------------------------------------------------------------------------
  const [cfState, setCfState] = useState<TabLoadState>(DEFAULT_LOAD_STATE);
  const [cfTargetEntity, setCfTargetEntity] = useState<CustomFieldTargetEntity>("SALES_INVOICE");
  const [cfDefs, setCfDefs] = useState<readonly CustomFieldDefResponse[]>([]);
  const [newCfKey, setNewCfKey] = useState("");
  const [newCfLabelAr, setNewCfLabelAr] = useState("");
  const [newCfLabelEn, setNewCfLabelEn] = useState("");
  const [newCfType, setNewCfType] = useState<CustomFieldDataType>("text");
  const [newCfEnumCsv, setNewCfEnumCsv] = useState("");
  const [newCfRequired, setNewCfRequired] = useState(false);
  const [newCfPii, setNewCfPii] = useState<PiiClassification>("NONE");
  const [cfInspectTargetId, setCfInspectTargetId] = useState("");
  const [cfValuesMap, setCfValuesMap] = useState<Record<string, unknown> | null>(null);
  const [cfWriteKey, setCfWriteKey] = useState("");
  const [cfWriteVal, setCfWriteVal] = useState("");

  // ---------------------------------------------------------------------------
  // Tab 5: Declarative AST Rules Engine State (Live REST)
  // ---------------------------------------------------------------------------
  const [rulesState, setRulesState] = useState<TabLoadState>(DEFAULT_LOAD_STATE);
  const [rulesList, setRulesList] = useState<readonly DeclarativeRuleResponse[]>([]);
  const [ruleFilterEvent, setRuleFilterEvent] = useState<"" | RuleTargetEvent>("");
  const [newRuleCode, setNewRuleCode] = useState("");
  const [newRuleNameAr, setNewRuleNameAr] = useState("");
  const [newRuleNameEn, setNewRuleNameEn] = useState("");
  const [newRuleEvent, setNewRuleEvent] = useState<RuleTargetEvent>("ON_INVOICE_SUBMIT");
  const [newRuleOp, setNewRuleOp] = useState<RuleOperator>("GT");
  const [newRuleField, setNewRuleField] = useState("total_amount_minor");
  const [newRuleValue, setNewRuleValue] = useState("500000");
  const [newRuleAction, setNewRuleAction] = useState<RuleActionType>("ROUTE_APPROVAL");
  const [newRulePayloadJson, setNewRulePayloadJson] = useState('{"required_role":"admin"}');
  const [evalEvent, setEvalEvent] = useState<RuleTargetEvent>("ON_INVOICE_SUBMIT");
  const [evalContextJson, setEvalContextJson] = useState('{"total_amount_minor":"600000"}');
  const [evalResults, setEvalResults] = useState<readonly EvaluateRuleResult[] | null>(null);

  // ---------------------------------------------------------------------------
  // Tab 6: Compliance Packs State (Live REST)
  // ---------------------------------------------------------------------------
  const [complianceState, setComplianceState] = useState<TabLoadState>(DEFAULT_LOAD_STATE);
  const [compliancePacks, setCompliancePacks] = useState<readonly CompliancePackResponse[]>([]);
  const [complianceSubs, setComplianceSubs] = useState<readonly EntityComplianceSubscriptionResponse[]>([]);

  // ---------------------------------------------------------------------------
  // Tab 7: Device Trust State (Live REST)
  // ---------------------------------------------------------------------------
  const [devicesState, setDevicesState] = useState<TabLoadState>(DEFAULT_LOAD_STATE);
  const [myDevices, setMyDevices] = useState<readonly RegisteredDeviceResponse[]>([]);
  const [entityDevices, setEntityDevices] = useState<readonly RegisteredDeviceResponse[]>([]);
  const [entityDevicesForbidden, setEntityDevicesForbidden] = useState(false);
  const [enrollName, setEnrollName] = useState("");
  const [enrollPlatform, setEnrollPlatform] = useState<DevicePlatform>("web");
  const [enrollSpkiBase64, setEnrollSpkiBase64] = useState("");
  const [challengeDeviceId, setChallengeDeviceId] = useState("");
  const [activeChallenge, setActiveChallenge] = useState<DeviceChallengeResponse | null>(null);
  const [verifySigBase64, setVerifySigBase64] = useState("");
  const [verifyPayloadHash, setVerifyPayloadHash] = useState("");
  const [revokeReasonDraft, setRevokeReasonDraft] = useState("");

  // ---------------------------------------------------------------------------
  // Live REST Loaders
  // ---------------------------------------------------------------------------
  const loadHierarchy = useCallback(async () => {
    if (!apiClient || !aeId) return;
    setConfigState({ loading: true, error: null });
    const res = await apiClient.listConfigurations(aeId);
    if (!res.ok || !res.data) {
      setConfigState({
        loading: false,
        error: res.errorMessage || "Failed to load configuration entries.",
      });
      return;
    }
    setConfigEntries(res.data);
    setConfigState({ loading: false, error: null });
  }, [apiClient, aeId]);

  const loadCatalog = useCallback(async () => {
    if (!apiClient || !aeId) return;
    setCatalogState({ loading: true, error: null });
    const res = await apiClient.getUniversalCatalog(aeId);
    if (!res.ok || !res.data) {
      setCatalogState({
        loading: false,
        error: res.errorMessage || "Failed to load universal 60-module catalog.",
      });
      return;
    }
    setCatalogData(res.data);
    setCatalogState({ loading: false, error: null });
  }, [apiClient, aeId]);

  const loadQuotas = useCallback(async () => {
    if (!apiClient || !aeId) return;
    setQuotaState({ loading: true, error: null });
    const res = await apiClient.getQuotaStatus(aeId);
    if (!res.ok || !res.data) {
      setQuotaState({
        loading: false,
        error: res.errorMessage || "Failed to load entity quota balances.",
      });
      return;
    }
    setQuotaStatus(res.data);
    setQuotaState({ loading: false, error: null });
  }, [apiClient, aeId]);

  const loadCustomFields = useCallback(async () => {
    if (!apiClient || !aeId) return;
    setCfState({ loading: true, error: null });
    const res = await apiClient.listCustomFieldDefs(aeId, cfTargetEntity);
    if (!res.ok || !res.data) {
      setCfState({
        loading: false,
        error: res.errorMessage || "Failed to load custom field definitions.",
      });
      return;
    }
    setCfDefs(res.data);
    setCfState({ loading: false, error: null });
  }, [apiClient, aeId, cfTargetEntity]);

  const loadRules = useCallback(async () => {
    if (!apiClient || !aeId) return;
    setRulesState({ loading: true, error: null });
    const res = await apiClient.listDeclarativeRules(
      aeId,
      ruleFilterEvent ? ruleFilterEvent : undefined
    );
    if (!res.ok || !res.data) {
      setRulesState({
        loading: false,
        error: res.errorMessage || "Failed to load declarative business rules.",
      });
      return;
    }
    setRulesList(res.data);
    setRulesState({ loading: false, error: null });
  }, [apiClient, aeId, ruleFilterEvent]);

  const loadCompliance = useCallback(async () => {
    if (!apiClient || !aeId) return;
    setComplianceState({ loading: true, error: null });
    const [packsRes, subsRes] = await Promise.all([
      apiClient.listCompliancePacks(),
      apiClient.listEntityComplianceSubscriptions(aeId),
    ]);
    if (!packsRes.ok || !packsRes.data) {
      setComplianceState({
        loading: false,
        error: packsRes.errorMessage || "Failed to load compliance packs.",
      });
      return;
    }
    if (!subsRes.ok || !subsRes.data) {
      setComplianceState({
        loading: false,
        error: subsRes.errorMessage || "Failed to load entity compliance subscriptions.",
      });
      return;
    }
    setCompliancePacks(packsRes.data);
    setComplianceSubs(subsRes.data);
    setComplianceState({ loading: false, error: null });
  }, [apiClient, aeId]);

  const loadDevices = useCallback(async () => {
    if (!apiClient || !aeId) return;
    setDevicesState({ loading: true, error: null });
    const [myRes, entRes] = await Promise.all([
      apiClient.listMyDevices(),
      apiClient.listEntityDevices(aeId),
    ]);
    if (!myRes.ok || !myRes.data) {
      setDevicesState({
        loading: false,
        error: myRes.errorMessage || "Failed to load user enrolled devices.",
      });
      return;
    }
    setMyDevices(myRes.data);
    if (entRes.ok && entRes.data) {
      setEntityDevices(entRes.data);
      setEntityDevicesForbidden(false);
    } else if (entRes.status === 403) {
      setEntityDevices([]);
      setEntityDevicesForbidden(true);
    } else {
      setDevicesState({
        loading: false,
        error: entRes.errorMessage || "Failed to load entity device inventory.",
      });
      return;
    }
    setDevicesState({ loading: false, error: null });
  }, [apiClient, aeId]);

  useEffect(() => {
    if (!apiClient || !aeId || !authSession.signedIn) return;
    setFeedbackBanner(null);
    if (activeTab === "hierarchy") void loadHierarchy();
    else if (activeTab === "catalog") void loadCatalog();
    else if (activeTab === "quotas") void loadQuotas();
    else if (activeTab === "custom_fields") void loadCustomFields();
    else if (activeTab === "rules") void loadRules();
    else if (activeTab === "compliance") void loadCompliance();
    else if (activeTab === "devices") void loadDevices();
  }, [
    activeTab,
    apiClient,
    aeId,
    authSession.signedIn,
    loadHierarchy,
    loadCatalog,
    loadQuotas,
    loadCustomFields,
    loadRules,
    loadCompliance,
    loadDevices,
  ]);

  const filteredModules = useMemo(() => {
    const modules = catalogData?.modules ?? [];
    return modules.filter((m) => {
      if (catalogWave !== "ALL" && m.execution_wave !== catalogWave) return false;
      if (catalogSearch.trim()) {
        const q = catalogSearch.trim().toLowerCase();
        return (
          m.name_en.toLowerCase().includes(q) ||
          m.name_ar.toLowerCase().includes(q) ||
          m.module_code.toLowerCase().includes(q) ||
          `functional-${m.functional_module_id}`.includes(q) ||
          m.canonical_path.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [catalogData, catalogSearch, catalogWave]);

  // ---------------------------------------------------------------------------
  // Strict No-Context / Unauthenticated Guard (Online-Only)
  // ---------------------------------------------------------------------------
  if (!aeId || !apiClient || !authSession.signedIn) {
    return (
      <div data-testid="configuration-studio-view" className="space-y-4">
        <EmptyOrErrorState
          state="no_context"
          locale={locale}
          testId="configuration-studio-no-context"
          title={isAr ? "يتطلب سياق منشأة نشطة واتصال خادم حي" : "Active Accounting Entity & Live Server Required"}
          description={
            isAr
              ? "استوديو الإعدادات يعمل بنمط الاتصال المباشر (Online-Only) فقط. يرجى تسجيل الدخول واختيار منشأة محاسبية متصلة بالخادم."
              : "Configuration Studio operates strictly Online-Only. Sign in and select an active accounting entity connected to the backend API."
          }
        />
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // Action Handlers (100% Live REST)
  // ---------------------------------------------------------------------------
  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackBanner(null);
    let parsedVal: unknown;
    try {
      parsedVal = parseConfigInputValue(cfgValueText, cfgValueType);
    } catch (err) {
      setFeedbackBanner({
        ok: false,
        message: err instanceof Error ? err.message : "Invalid configuration value",
      });
      return;
    }

    const res = await apiClient.putConfiguration(aeId, {
      scope_type: cfgScope,
      ...(cfgScope === "SITE" && cfgSiteId.trim() ? { site_id: cfgSiteId.trim() } : {}),
      config_namespace: cfgNamespace.trim(),
      config_key: cfgKey.trim(),
      config_value: parsedVal,
      value_type: cfgValueType,
      is_secret: cfgIsSecret,
    });
    if (!res.ok) {
      setFeedbackBanner({
        ok: false,
        message: res.errorMessage || "Failed to save configuration entry.",
      });
      return;
    }
    setFeedbackBanner({
      ok: true,
      message: isAr ? "تم حفظ الإعداد في PostgreSQL بنجاح." : "Configuration saved to PostgreSQL.",
    });
    await loadHierarchy();
  };

  const handleResolveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackBanner(null);
    const res = await apiClient.resolveEffectiveConfig(
      aeId,
      resolveNamespace.trim(),
      resolveKey.trim(),
      resolveSiteId.trim() || null
    );
    if (!res.ok || !res.data) {
      setResolvedConfig(null);
      setFeedbackBanner({
        ok: false,
        message: res.errorMessage || "Failed to resolve effective configuration.",
      });
      return;
    }
    setResolvedConfig(res.data);
  };

  const handleToggleModuleConfig = async (mod: UniversalModuleRuntimeStatus) => {
    setMutatingModuleCode(mod.module_code);
    setFeedbackBanner(null);
    const res = await apiClient.putConfiguration(aeId, {
      scope_type: "ACCOUNTING_ENTITY",
      config_namespace: "modules",
      config_key: `${mod.module_code.toLowerCase()}.enabled`,
      config_value: !mod.enabled,
      value_type: "boolean",
      is_secret: false,
    });
    setMutatingModuleCode(null);
    if (!res.ok) {
      setFeedbackBanner({
        ok: false,
        message: res.errorMessage || `Failed to update module ${mod.module_code} toggle.`,
      });
      return;
    }
    await loadCatalog();
  };

  const handleUpdateModuleEntitlement = async (
    mod: UniversalModuleRuntimeStatus,
    status: "ENABLED" | "DISABLED" | "SUSPENDED"
  ) => {
    setMutatingModuleCode(mod.module_code);
    setFeedbackBanner(null);
    const res = await apiClient.setModuleEntitlement(aeId, mod.module_code, { status });
    setMutatingModuleCode(null);
    if (!res.ok) {
      setFeedbackBanner({
        ok: false,
        message: res.errorMessage || `Failed to update entitlement for ${mod.module_code}.`,
      });
      return;
    }
    setFeedbackBanner({
      ok: true,
      message: `${mod.module_code} entitlement → ${status}`,
    });
    await loadCatalog();
  };

  const handleReserveQuota = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackBanner(null);
    const idemKey = `ui-res-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
    const res = await apiClient.reserveQuota(aeId, {
      resource_type: reserveResource,
      reserved_amount: reserveAmount.trim(),
      ttl_seconds: Number.parseInt(reserveTtl, 10) || 300,
      idempotency_key: idemKey,
    });
    if (!res.ok || !res.data) {
      setFeedbackBanner({
        ok: false,
        message: res.errorMessage || "Quota reservation rejected.",
      });
      return;
    }
    const created = res.data;
    setRecentReservations((prev) => [created, ...prev]);
    setConsumeReservationId(created.id);
    setFeedbackBanner({
      ok: true,
      message: isAr ? `تم حجز ${created.reserved_amount} بنجاح.` : `Reserved ${created.reserved_amount} (${created.id}).`,
    });
    await loadQuotas();
  };

  const handleConsumeQuota = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackBanner(null);
    const idemKey = `ui-con-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
    const res = await apiClient.consumeQuota(aeId, {
      resource_type: consumeResource,
      delta_amount: consumeAmount.trim(),
      idempotency_key: idemKey,
      ...(consumeReservationId.trim() ? { reservation_id: consumeReservationId.trim() } : {}),
    });
    if (!res.ok || !res.data) {
      setFeedbackBanner({
        ok: false,
        message: res.errorMessage || "Quota consumption failed.",
      });
      return;
    }
    const balAfter = res.data.balance_after;
    setRecentReservations((prev) =>
      prev.map((r) => (r.id === consumeReservationId.trim() ? { ...r, status: "CONSUMED" } : r))
    );
    setFeedbackBanner({
      ok: true,
      message: isAr ? `تم الاستهلاك. الرصيد المستهلك: ${balAfter}` : `Consumed. Balance after: ${balAfter}`,
    });
    await loadQuotas();
  };

  const handleReleaseReservation = async (reservationId: string) => {
    setFeedbackBanner(null);
    const res = await apiClient.releaseQuota(aeId, reservationId);
    if (!res.ok) {
      setFeedbackBanner({
        ok: false,
        message: res.errorMessage || "Failed to release quota reservation.",
      });
      return;
    }
    setRecentReservations((prev) =>
      prev.map((r) => (r.id === reservationId ? { ...r, status: "RELEASED" } : r))
    );
    await loadQuotas();
  };

  const handleCreateCustomField = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackBanner(null);
    const enumOpts =
      newCfType === "enum"
        ? newCfEnumCsv
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : [];
    const res = await apiClient.createCustomFieldDef(aeId, {
      target_entity_type: cfTargetEntity,
      field_key: newCfKey.trim(),
      field_label_en: newCfLabelEn.trim(),
      field_label_ar: newCfLabelAr.trim(),
      data_type: newCfType,
      enum_options: enumOpts,
      is_required: newCfRequired,
      pii_classification: newCfPii,
    });
    if (!res.ok) {
      setFeedbackBanner({
        ok: false,
        message: res.errorMessage || "Failed to create custom field definition.",
      });
      return;
    }
    setNewCfKey("");
    setNewCfLabelAr("");
    setNewCfLabelEn("");
    setNewCfEnumCsv("");
    setFeedbackBanner({
      ok: true,
      message: isAr ? "تم تعريف الحقل المخصص بنجاح." : "Custom field definition saved.",
    });
    await loadCustomFields();
  };

  const handleInspectCustomFieldValues = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackBanner(null);
    const targetId = cfInspectTargetId.trim();
    if (!targetId) return;
    const res = await apiClient.getCustomFieldValues(aeId, targetId);
    if (!res.ok || !res.data) {
      setCfValuesMap(null);
      setFeedbackBanner({
        ok: false,
        message: res.errorMessage || "Failed to read custom field values.",
      });
      return;
    }
    setCfValuesMap(res.data);
  };

  const handleWriteCustomFieldValue = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackBanner(null);
    const targetId = cfInspectTargetId.trim();
    if (!targetId) {
      setFeedbackBanner({
        ok: false,
        message: isAr ? "معرّف السجل المستهدف مطلوب." : "Target record UUID is required.",
      });
      return;
    }
    const def = cfDefs.find((d) => d.field_key === cfWriteKey.trim());
    let typedVal: string | number | boolean | null = cfWriteVal;
    if (def?.data_type === "boolean") {
      const norm = cfWriteVal.trim().toLowerCase();
      if (norm !== "true" && norm !== "false") {
        setFeedbackBanner({
          ok: false,
          message: isAr ? "القيمة المنطقية يجب أن تكون true أو false." : "Boolean field requires 'true' or 'false'.",
        });
        return;
      }
      typedVal = norm === "true";
    } else if (def?.data_type === "integer") {
      const rawInt = cfWriteVal.trim();
      if (!/^-?\d+$/.test(rawInt)) {
        setFeedbackBanner({
          ok: false,
          message: isAr ? "القيمة يجب أن تكون عدداً صحيحاً." : "Integer field requires a whole number.",
        });
        return;
      }
      typedVal = Number.parseInt(rawInt, 10);
    }
    const res = await apiClient.setCustomFieldValue(aeId, {
      target_entity_id: targetId,
      field_key: cfWriteKey.trim(),
      value: typedVal,
    });
    if (!res.ok) {
      setFeedbackBanner({
        ok: false,
        message: res.errorMessage || "Failed to save custom field value.",
      });
      return;
    }
    const refreshed = await apiClient.getCustomFieldValues(aeId, cfInspectTargetId.trim());
    if (refreshed.ok && refreshed.data) {
      setCfValuesMap(refreshed.data);
    }
    setFeedbackBanner({
      ok: true,
      message: isAr ? "تم حفظ قيمة الحقل المخصص." : "Custom field value persisted.",
    });
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackBanner(null);
    let parsedActionPayload: Record<string, unknown>;
    try {
      parsedActionPayload = JSON.parse(newRulePayloadJson);
    } catch {
      setFeedbackBanner({
        ok: false,
        message: "Invalid JSON in action_payload.",
      });
      return;
    }
    const trimmedVal = newRuleValue.trim();
    const numericCandidate = /^-?\d+(\.\d+)?$/.test(trimmedVal) ? Number(trimmedVal) : trimmedVal;
    const ast: AstNode = {
      op: newRuleOp,
      field: newRuleField.trim(),
      value: numericCandidate,
    };
    const res = await apiClient.createDeclarativeRule(aeId, {
      rule_code: newRuleCode.trim(),
      rule_name_en: newRuleNameEn.trim(),
      rule_name_ar: newRuleNameAr.trim(),
      target_event: newRuleEvent,
      ast_expression: ast,
      action_type: newRuleAction,
      action_payload: parsedActionPayload,
      is_enabled: true,
    });
    if (!res.ok) {
      setFeedbackBanner({
        ok: false,
        message: res.errorMessage || "Failed to create declarative rule.",
      });
      return;
    }
    setNewRuleCode("");
    setNewRuleNameAr("");
    setNewRuleNameEn("");
    setFeedbackBanner({
      ok: true,
      message: isAr ? "تم حفظ القاعدة التعريفية في AST Allowlist." : "Declarative rule saved.",
    });
    await loadRules();
  };

  const handleEvaluateRules = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackBanner(null);
    let contextData: Record<string, unknown>;
    try {
      contextData = JSON.parse(evalContextJson);
    } catch {
      setFeedbackBanner({
        ok: false,
        message: "Invalid JSON in evaluation context_data.",
      });
      return;
    }
    const res = await apiClient.evaluateDeclarativeRules(aeId, {
      target_event: evalEvent,
      context_data: contextData,
    });
    if (!res.ok || !res.data) {
      setEvalResults(null);
      setFeedbackBanner({
        ok: false,
        message: res.errorMessage || "Rule evaluation failed.",
      });
      return;
    }
    setEvalResults(res.data);
  };

  const handleSetComplianceStatus = async (
    packCode: string,
    status: "ACTIVE" | "INACTIVE" | "SUSPENDED"
  ) => {
    setFeedbackBanner(null);
    const res = await apiClient.subscribeCompliancePack(aeId, {
      pack_code: packCode,
      status,
      configuration_data: status === "ACTIVE" ? { enabled_via: "configuration_studio" } : {},
    });
    if (!res.ok) {
      setFeedbackBanner({
        ok: false,
        message: res.errorMessage || "Failed to update compliance pack subscription.",
      });
      return;
    }
    await loadCompliance();
  };

  const handleEnrollDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackBanner(null);
    const res = await apiClient.enrollMyDevice(aeId, {
      device_name: enrollName.trim(),
      platform: enrollPlatform,
      public_key_spki_base64: enrollSpkiBase64.trim(),
    });
    if (!res.ok || !res.data) {
      setFeedbackBanner({
        ok: false,
        message: res.errorMessage || "Device enrollment rejected.",
      });
      return;
    }
    setEnrollName("");
    setEnrollSpkiBase64("");
    setChallengeDeviceId(res.data.id);
    setFeedbackBanner({
      ok: true,
      message: isAr ? `تم تسجيل الجهاز (${res.data.id}).` : `Enrolled device ${res.data.id}.`,
    });
    await loadDevices();
  };

  const handleCreateChallenge = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackBanner(null);
    const res = await apiClient.createDeviceChallenge({
      device_id: challengeDeviceId.trim(),
      client_timestamp: new Date().toISOString(),
    });
    if (!res.ok || !res.data) {
      setActiveChallenge(null);
      setFeedbackBanner({
        ok: false,
        message: res.errorMessage || "Failed to issue device challenge.",
      });
      return;
    }
    setActiveChallenge(res.data);
  };

  const handleVerifySignature = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChallenge) return;
    setFeedbackBanner(null);
    const res = await apiClient.verifyDeviceSignature({
      device_id: activeChallenge.device_id,
      challenge_nonce: activeChallenge.challenge_nonce,
      signature_base64: verifySigBase64.trim(),
      payload_canonical_hash: verifyPayloadHash.trim(),
    });
    if (!res.ok || !res.data) {
      setFeedbackBanner({
        ok: false,
        message: res.errorMessage || "Signature verification rejected.",
      });
      return;
    }
    setFeedbackBanner({
      ok: true,
      message: isAr
        ? `تم التحقق من التوقيع بنجاح للجهاز ${res.data.device_id}.`
        : `Signature verified for device ${res.data.device_id}.`,
    });
    await loadDevices();
  };

  const handleUpdateEntityDeviceStatus = async (
    deviceId: string,
    status: "ACTIVE" | "SUSPENDED" | "REVOKED"
  ) => {
    setFeedbackBanner(null);
    const res = await apiClient.updateEntityDeviceStatus(aeId, deviceId, {
      status,
      ...(revokeReasonDraft.trim() ? { revocation_reason: revokeReasonDraft.trim() } : {}),
    });
    if (!res.ok) {
      setFeedbackBanner({
        ok: false,
        message: res.errorMessage || "Failed to update device status.",
      });
      return;
    }
    await loadDevices();
  };

  const tabs: readonly { id: StudioTabId; labelAr: string; labelEn: string; icon: React.ReactNode }[] = [
    { id: "hierarchy", labelAr: "هرم الإعدادات", labelEn: "Hierarchy Config", icon: <Layers className="w-4 h-4" /> },
    { id: "catalog", labelAr: "كتالوج 60 وحدة", labelEn: "60 Modules", icon: <Cpu className="w-4 h-4" /> },
    { id: "quotas", labelAr: "الحصص والحجز", labelEn: "Quotas Ledger", icon: <Database className="w-4 h-4" /> },
    { id: "custom_fields", labelAr: "الحقول المخصصة", labelEn: "Custom Fields", icon: <Sliders className="w-4 h-4" /> },
    { id: "rules", labelAr: "محرك القواعد AST", labelEn: "Rules Engine", icon: <Play className="w-4 h-4" /> },
    { id: "compliance", labelAr: "حزم الامتثال", labelEn: "Compliance Packs", icon: <Shield className="w-4 h-4" /> },
    { id: "devices", labelAr: "ثقة الأجهزة", labelEn: "Device Trust", icon: <Smartphone className="w-4 h-4" /> },
  ];

  const inputClass =
    "w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100";
  const primaryBtnClass =
    "min-h-[44px] px-4 py-2 rounded-lg bg-[#881C2D] hover:bg-[#6B1221] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50";
  const secondaryBtnClass =
    "min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50";

  return (
    <div data-testid="configuration-studio-view" className="space-y-5">
      {/* Studio Header */}
      <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Settings className="w-5 h-5 text-[#881C2D] dark:text-[#F2C14E]" />
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
              {isAr ? "استوديو الإعدادات العالمي (E1)" : "Global Configuration Studio (E1)"}
            </h2>
            <span className="px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider rounded bg-[#FCEBEF] dark:bg-[#5A1220] text-[#881C2D] dark:text-[#FFD9DF]">
              LIVE REST
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {isAr
              ? `مرتبط مباشرة بقاعدة PostgreSQL للكيان: ${tenantContext.accountingEntityName || aeId}`
              : `Connected live to PostgreSQL for entity: ${tenantContext.accountingEntityName || aeId}`}
          </p>
        </div>

        <button
          type="button"
          data-testid="studio-refresh-btn"
          onClick={() => {
            if (activeTab === "hierarchy") void loadHierarchy();
            else if (activeTab === "catalog") void loadCatalog();
            else if (activeTab === "quotas") void loadQuotas();
            else if (activeTab === "custom_fields") void loadCustomFields();
            else if (activeTab === "rules") void loadRules();
            else if (activeTab === "compliance") void loadCompliance();
            else if (activeTab === "devices") void loadDevices();
          }}
          className={secondaryBtnClass}
        >
          <RefreshCw className="w-4 h-4" />
          <span>{isAr ? "تحديث من الخادم" : "Refresh Live"}</span>
        </button>
      </div>

      {/* Feedback Banner */}
      {feedbackBanner && (
        <div
          role={feedbackBanner.ok ? "status" : "alert"}
          data-testid="studio-feedback-banner"
          className={`p-3 rounded-lg border text-xs font-semibold flex items-center gap-2 ${
            feedbackBanner.ok
              ? "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200"
              : "bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200"
          }`}
        >
          {feedbackBanner.ok ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedbackBanner.message}</span>
        </div>
      )}

      {/* Navigation Tabs */}
      <div
        role="tablist"
        aria-label={isAr ? "أقسام استوديو الإعدادات" : "Configuration Studio Tabs"}
        className="flex flex-wrap gap-2 p-1.5 rounded-xl bg-slate-100 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800"
      >
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-testid={`studio-tab-${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[44px] flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition-all ${
                isActive
                  ? "bg-[#881C2D] text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800"
              }`}
            >
              {tab.icon}
              <span>{isAr ? tab.labelAr : tab.labelEn}</span>
            </button>
          );
        })}
      </div>

      {/* ===================================================================== */}
      {/* TAB 1: Hierarchy Config */}
      {/* ===================================================================== */}
      {activeTab === "hierarchy" && (
        <div className="space-y-4">
          <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
            <Lock className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {isAr
                ? "نطاق المنصة (PLATFORM) للقراءة والمرجعية فقط ولا يمكن تعديله عبر واجهة المستأجر (Tenant API محمي بـ 403)."
                : "PLATFORM scope is read-only reference data and cannot be modified via Tenant API (enforced 403)."}
            </span>
          </div>

          {configState.loading ? (
            <EmptyOrErrorState state="loading" locale={locale} />
          ) : configState.error ? (
            <EmptyOrErrorState state="error" locale={locale} errorMessage={configState.error} onRetry={loadHierarchy} />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Save Workspace / AE / Site Config Form */}
              <form
                onSubmit={(e) => void handleSaveConfig(e)}
                className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
              >
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {isAr ? "تعيين إعداد هرمي (PUT /config)" : "Set Hierarchical Config (PUT /config)"}
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold mb-1">{isAr ? "النطاق" : "Scope"}</label>
                    <select
                      aria-label={isAr ? "نطاق الإعداد" : "Config Scope"}
                      data-testid="studio-config-scope-select"
                      value={cfgScope}
                      onChange={(e) => setCfgScope(e.target.value as Exclude<ConfigScopeType, "PLATFORM">)}
                      className={inputClass}
                    >
                      <option value="WORKSPACE">WORKSPACE</option>
                      <option value="ACCOUNTING_ENTITY">ACCOUNTING_ENTITY</option>
                      <option value="SITE">SITE</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">{isAr ? "نوع القيمة" : "Value Type"}</label>
                    <select
                      aria-label={isAr ? "نوع قيمة الإعداد" : "Config Value Type"}
                      data-testid="studio-config-value-type-select"
                      value={cfgValueType}
                      onChange={(e) => setCfgValueType(e.target.value as ConfigValueType)}
                      className={inputClass}
                    >
                      <option value="string">string</option>
                      <option value="integer">integer</option>
                      <option value="bigint">bigint</option>
                      <option value="boolean">boolean</option>
                      <option value="json">json</option>
                      <option value="currency_code">currency_code</option>
                    </select>
                  </div>
                </div>
                {cfgScope === "SITE" && (
                  <div>
                    <label className="block text-xs font-semibold mb-1">site_id (UUID)</label>
                    <input
                      type="text"
                      value={cfgSiteId}
                      onChange={(e) => setCfgSiteId(e.target.value)}
                      placeholder="00000000-0000-4000-8000-..."
                      className={inputClass}
                    />
                  </div>
                )}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold mb-1">Namespace</label>
                    <input
                      type="text"
                      data-testid="studio-config-namespace-input"
                      value={cfgNamespace}
                      onChange={(e) => setCfgNamespace(e.target.value)}
                      required
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1">Key</label>
                    <input
                      type="text"
                      data-testid="studio-config-key-input"
                      value={cfgKey}
                      onChange={(e) => setCfgKey(e.target.value)}
                      required
                      className={inputClass}
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">{isAr ? "القيمة" : "Value"}</label>
                  <input
                    type="text"
                    data-testid="studio-config-value-input"
                    value={cfgValueText}
                    onChange={(e) => setCfgValueText(e.target.value)}
                    required
                    className={inputClass}
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 min-h-[44px]">
                  <input
                    type="checkbox"
                    checked={cfgIsSecret}
                    onChange={(e) => setCfgIsSecret(e.target.checked)}
                    className="w-4 h-4 accent-[#881C2D]"
                  />
                  <span>{isAr ? "قيمة سرية (تُقنّع عند القراءة)" : "Secret value (masked on read)"}</span>
                </label>
                <button type="submit" data-testid="studio-save-config-btn" className={primaryBtnClass}>
                  <Plus className="w-4 h-4" />
                  <span>{isAr ? "حفظ الإعداد" : "Save Configuration"}</span>
                </button>
              </form>

              {/* Resolve Effective Config */}
              <form
                onSubmit={(e) => void handleResolveConfig(e)}
                className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
              >
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {isAr ? "حل الإعداد الفعلي (GET /config/resolve)" : "Resolve Effective Config"}
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <input
                    type="text"
                    data-testid="studio-resolve-namespace-input"
                    value={resolveNamespace}
                    onChange={(e) => setResolveNamespace(e.target.value)}
                    placeholder="namespace"
                    className={inputClass}
                  />
                  <input
                    type="text"
                    data-testid="studio-resolve-key-input"
                    value={resolveKey}
                    onChange={(e) => setResolveKey(e.target.value)}
                    placeholder="key"
                    className={inputClass}
                  />
                </div>
                <input
                  type="text"
                  value={resolveSiteId}
                  onChange={(e) => setResolveSiteId(e.target.value)}
                  placeholder="Optional site_id (UUID)"
                  className={inputClass}
                />
                <button type="submit" data-testid="studio-resolve-config-btn" className={secondaryBtnClass}>
                  <Play className="w-4 h-4" />
                  <span>{isAr ? "تنفيذ الاستعلام الهرمي" : "Resolve Hierarchy"}</span>
                </button>
                {resolvedConfig && (
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
                    <div>
                      <strong>Scope:</strong> {resolvedConfig.resolved_scope}
                    </div>
                    <div className="font-mono-tabular">
                      <strong>Value:</strong> {JSON.stringify(resolvedConfig.effective_value)} ({resolvedConfig.value_type})
                    </div>
                  </div>
                )}
              </form>
            </div>
          )}

          {/* Persisted Config Table */}
          {!configState.loading && !configState.error && (
            <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {isAr ? `الإعدادات المخزنة (${configEntries.length})` : `Stored Entries (${configEntries.length})`}
              </h3>
              {configEntries.length === 0 ? (
                <EmptyOrErrorState state="empty" locale={locale} />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-start border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <th className="py-2 px-2">Scope</th>
                        <th className="py-2 px-2">Namespace.Key</th>
                        <th className="py-2 px-2">Value</th>
                        <th className="py-2 px-2">Type</th>
                      </tr>
                    </thead>
                    <tbody>
                      {configEntries.map((entry) => (
                        <tr key={entry.id} className="border-b border-slate-100 dark:border-slate-800/70">
                          <td className="py-2 px-2 font-bold">
                            {entry.scope_type}
                            {entry.scope_type === "PLATFORM" && (
                              <span className="ms-1 text-[10px] text-amber-600">(RO)</span>
                            )}
                          </td>
                          <td className="py-2 px-2 font-mono-tabular">
                            {entry.config_namespace}.{entry.config_key}
                          </td>
                          <td className="py-2 px-2 font-mono-tabular">
                            {entry.is_secret ? "***REDACTED***" : JSON.stringify(entry.config_value)}
                          </td>
                          <td className="py-2 px-2">{entry.value_type}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: 60-Module Canonical Catalog (Live REST) */}
      {/* ===================================================================== */}
      {activeTab === "catalog" && (
        <div className="space-y-4">
          {catalogState.loading ? (
            <EmptyOrErrorState state="loading" locale={locale} />
          ) : catalogState.error ? (
            <EmptyOrErrorState state="error" locale={locale} errorMessage={catalogState.error} onRetry={loadCatalog} />
          ) : !catalogData ? (
            <EmptyOrErrorState state="empty" locale={locale} />
          ) : (
            <>
              <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-900 dark:text-white">
                    {catalogData.release_target} — {catalogData.total_modules} {isAr ? "وحدة" : "Modules"}
                  </span>
                  <div className="flex flex-wrap gap-2 font-mono-tabular">
                    <span>E1: {catalogData.wave_counts.E1}</span>
                    <span>E2: {catalogData.wave_counts.E2}</span>
                    <span>E3: {catalogData.wave_counts.E3}</span>
                    <span>E4: {catalogData.wave_counts.E4}</span>
                    <span>E5: {catalogData.wave_counts.E5}</span>
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row gap-3">
                  <input
                    type="text"
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    placeholder={isAr ? "ابحث بالرمز أو المسار أو الاسم..." : "Search by code, path, or module name..."}
                    className={inputClass}
                  />
                  <select
                    aria-label={isAr ? "تصفية حسب الموجة" : "Filter by Execution Wave"}
                    value={catalogWave}
                    onChange={(e) => setCatalogWave(e.target.value as "ALL" | ExecutionWave)}
                    className={`${inputClass} sm:w-44`}
                  >
                    <option value="ALL">ALL ({catalogData.total_modules})</option>
                    <option value="E1">E1 ({catalogData.wave_counts.E1})</option>
                    <option value="E2">E2 ({catalogData.wave_counts.E2})</option>
                    <option value="E3">E3 ({catalogData.wave_counts.E3})</option>
                    <option value="E4">E4 ({catalogData.wave_counts.E4})</option>
                    <option value="E5">E5 ({catalogData.wave_counts.E5})</option>
                  </select>
                </div>
              </div>

              {filteredModules.length === 0 ? (
                <EmptyOrErrorState
                  state="empty"
                  locale={locale}
                  isFiltered
                  onClearFilters={() => {
                    setCatalogSearch("");
                    setCatalogWave("ALL");
                  }}
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {filteredModules.map((mod) => (
                    <div
                      key={mod.module_code}
                      data-testid={`module-card-${mod.module_code}`}
                      className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-mono-tabular font-bold text-[#881C2D] dark:text-[#F2C14E]">
                            {mod.module_code} • FUNCTIONAL-{mod.functional_module_id} • {mod.execution_wave}
                          </div>
                          <div className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                            {isAr ? mod.name_ar : mod.name_en}
                          </div>
                          <div className="text-[11px] font-mono-tabular text-slate-500">
                            {mod.canonical_path} | {mod.required_read_permission}
                          </div>
                        </div>
                      </div>

                      {/* 6 Independent Lifecycle Booleans */}
                      <div className="grid grid-cols-2 gap-1.5 text-[11px] font-semibold">
                        <div className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800">
                          implemented: {String(mod.implemented)}
                        </div>
                        <div className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800">
                          enabled: {String(mod.enabled)}
                        </div>
                        <div className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800">
                          entitled: {String(mod.entitled)}
                        </div>
                        <div className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800">
                          authorized: {String(mod.authorized)}
                        </div>
                        <div className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800">
                          released: {String(mod.released)}
                        </div>
                        <div className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800">
                          quota_available: {String(mod.quota_available)}
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          disabled={mutatingModuleCode === mod.module_code}
                          onClick={() => void handleToggleModuleConfig(mod)}
                          className={secondaryBtnClass}
                        >
                          {mod.enabled
                            ? isAr
                              ? "تعطيل الإعداد"
                              : "Disable Config"
                            : isAr
                              ? "تفعيل الإعداد"
                              : "Enable Config"}
                        </button>
                        <button
                          type="button"
                          disabled
                          title={
                            isAr
                              ? "الاستحقاقات مملوكة للمنصة (W0-A) وللقراءة فقط عبر واجهة المستأجر."
                              : "Module entitlements are platform-owned (W0-A) and read-only via tenant API."
                          }
                          className={`${secondaryBtnClass} opacity-60 cursor-not-allowed`}
                        >
                          {mod.entitled
                            ? isAr
                              ? "الاستحقاق: مفعّل (المنصة)"
                              : "Entitled (Platform)"
                            : isAr
                              ? "الاستحقاق: معلّق (المنصة)"
                              : "Suspended (Platform)"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: Quotas Ledger & Reservations (Live REST) */}
      {/* ===================================================================== */}
      {activeTab === "quotas" && (
        <div className="space-y-4">
          {quotaState.loading ? (
            <EmptyOrErrorState state="loading" locale={locale} />
          ) : quotaState.error ? (
            <EmptyOrErrorState state="error" locale={locale} errorMessage={quotaState.error} onRetry={loadQuotas} />
          ) : !quotaStatus ? (
            <EmptyOrErrorState state="empty" locale={locale} />
          ) : (
            <>
              <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold">
                  Plan: <span className="font-mono-tabular">{quotaStatus.plan_code}</span>
                </span>
                <span className="font-mono-tabular text-slate-500">
                  {quotaStatus.billing_cycle_start} → {quotaStatus.billing_cycle_end}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {QUOTA_RESOURCES.map((resType) => {
                  const bal = quotaStatus.resources[resType];
                  return (
                    <div
                      key={resType}
                      data-testid={`quota-card-${resType}`}
                      className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs"
                    >
                      <div className="font-bold text-slate-900 dark:text-white">{resType}</div>
                      <div className="font-mono-tabular">Limit: {bal.limit}</div>
                      <div className="font-mono-tabular">Used: {bal.used}</div>
                      <div className="font-mono-tabular">Reserved: {bal.reserved}</div>
                      <div className="font-mono-tabular font-bold text-[#881C2D] dark:text-[#F2C14E]">
                        Available: {bal.available}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <form
                  onSubmit={(e) => void handleReserveQuota(e)}
                  className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
                >
                  <h3 className="text-sm font-bold">{isAr ? "حجز حصة ذرية" : "Reserve Quota Atomically"}</h3>
                  <select
                    data-testid="quota-reserve-resource"
                    value={reserveResource}
                    onChange={(e) => setReserveResource(e.target.value as QuotaResourceType)}
                    className={inputClass}
                  >
                    {QUOTA_RESOURCES.map((rt) => (
                      <option key={rt} value={rt}>
                        {rt}
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      data-testid="quota-reserve-amount"
                      type="text"
                      value={reserveAmount}
                      onChange={(e) => setReserveAmount(e.target.value)}
                      placeholder="Amount"
                      required
                      className={inputClass}
                    />
                    <input
                      data-testid="quota-reserve-ttl"
                      type="text"
                      value={reserveTtl}
                      onChange={(e) => setReserveTtl(e.target.value)}
                      placeholder="TTL seconds"
                      required
                      className={inputClass}
                    />
                  </div>
                  <button data-testid="quota-reserve-submit" type="submit" className={primaryBtnClass}>
                    {isAr ? "إنشاء حجز (POST /quotas/reserve)" : "Reserve (POST /quotas/reserve)"}
                  </button>
                </form>

                <form
                  onSubmit={(e) => void handleConsumeQuota(e)}
                  className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
                >
                  <h3 className="text-sm font-bold">{isAr ? "استهلاك حصة في الدفتر" : "Consume Quota Ledger"}</h3>
                  <select
                    data-testid="quota-consume-resource"
                    value={consumeResource}
                    onChange={(e) => setConsumeResource(e.target.value as QuotaResourceType)}
                    className={inputClass}
                  >
                    {QUOTA_RESOURCES.map((rt) => (
                      <option key={rt} value={rt}>
                        {rt}
                      </option>
                    ))}
                  </select>
                  <input
                    data-testid="quota-consume-amount"
                    type="text"
                    value={consumeAmount}
                    onChange={(e) => setConsumeAmount(e.target.value)}
                    placeholder="Delta amount"
                    required
                    className={inputClass}
                  />
                  <input
                    data-testid="quota-consume-reservation-id"
                    type="text"
                    value={consumeReservationId}
                    onChange={(e) => setConsumeReservationId(e.target.value)}
                    placeholder="Optional reservation_id (UUID)"
                    className={inputClass}
                  />
                  <button data-testid="quota-consume-submit" type="submit" className={secondaryBtnClass}>
                    {isAr ? "تثبيت الاستهلاك (POST /quotas/consume)" : "Consume (POST /quotas/consume)"}
                  </button>
                </form>
              </div>

              {recentReservations.length > 0 && (
                <div
                  data-testid="quota-reservations-list"
                  className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2"
                >
                  <h3 className="text-sm font-bold">
                    {isAr ? "الحجوزات المنشأة في الجلسة" : "Session Reservations"}
                  </h3>
                  {recentReservations.map((res) => (
                    <div
                      key={res.id}
                      data-testid={`quota-reservation-${res.id}`}
                      className="flex flex-wrap items-center justify-between gap-2 p-2 rounded border border-slate-200 dark:border-slate-800 text-xs"
                    >
                      <span className="font-mono-tabular">
                        {res.resource_type}: {res.reserved_amount} ({res.status}) — {res.id}
                      </span>
                      {res.status === "ACTIVE" && (
                        <button
                          data-testid={`quota-release-${res.id}`}
                          type="button"
                          onClick={() => void handleReleaseReservation(res.id)}
                          className={secondaryBtnClass}
                        >
                          {isAr ? "تحرير الحجز" : "Release"}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: Custom Fields Engine (Live REST, Zero Floats) */}
      {/* ===================================================================== */}
      {activeTab === "custom_fields" && (
        <div className="space-y-4">
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-3">
            <label className="text-xs font-bold">{isAr ? "نوع السجل المستهدف" : "Target Entity"}:</label>
            <select
              data-testid="cf-target-entity-select"
              value={cfTargetEntity}
              onChange={(e) => setCfTargetEntity(e.target.value as CustomFieldTargetEntity)}
              className={`${inputClass} w-64`}
            >
              {CUSTOM_FIELD_TARGETS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          {cfState.loading ? (
            <EmptyOrErrorState state="loading" locale={locale} />
          ) : cfState.error ? (
            <EmptyOrErrorState state="error" locale={locale} errorMessage={cfState.error} onRetry={loadCustomFields} />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Create Definition */}
              <form
                onSubmit={(e) => void handleCreateCustomField(e)}
                className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
              >
                <h3 className="text-sm font-bold">
                  {isAr ? "تعريف حقل مخصص جديد (بلا Float)" : "Define Custom Field (Zero-Float)"}
                </h3>
                <input
                  data-testid="cf-new-key"
                  type="text"
                  value={newCfKey}
                  onChange={(e) => setNewCfKey(e.target.value)}
                  placeholder="field_key (e.g. driver_id_card)"
                  required
                  className={inputClass}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    data-testid="cf-new-label-ar"
                    type="text"
                    value={newCfLabelAr}
                    onChange={(e) => setNewCfLabelAr(e.target.value)}
                    placeholder={isAr ? "الاسم بالعربية" : "Arabic Label"}
                    required
                    className={inputClass}
                  />
                  <input
                    data-testid="cf-new-label-en"
                    type="text"
                    value={newCfLabelEn}
                    onChange={(e) => setNewCfLabelEn(e.target.value)}
                    placeholder={isAr ? "الاسم بالإنجليزية" : "English Label"}
                    required
                    className={inputClass}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <select
                    data-testid="cf-new-type"
                    value={newCfType}
                    onChange={(e) => setNewCfType(e.target.value as CustomFieldDataType)}
                    className={inputClass}
                  >
                    {CUSTOM_FIELD_TYPES.map((dt) => (
                      <option key={dt} value={dt}>
                        {dt}
                      </option>
                    ))}
                  </select>
                  <select
                    data-testid="cf-new-pii"
                    value={newCfPii}
                    onChange={(e) => setNewCfPii(e.target.value as PiiClassification)}
                    className={inputClass}
                  >
                    <option value="NONE">PII: NONE</option>
                    <option value="INTERNAL">PII: INTERNAL</option>
                    <option value="CONFIDENTIAL">PII: CONFIDENTIAL</option>
                    <option value="RESTRICTED_PII">PII: RESTRICTED_PII</option>
                  </select>
                </div>
                {newCfType === "enum" && (
                  <input
                    data-testid="cf-new-enum"
                    type="text"
                    value={newCfEnumCsv}
                    onChange={(e) => setNewCfEnumCsv(e.target.value)}
                    placeholder="Enum options comma-separated (A, B, C)"
                    className={inputClass}
                  />
                )}
                <label className="flex items-center gap-2 text-xs min-h-[44px]">
                  <input
                    data-testid="cf-new-required"
                    type="checkbox"
                    checked={newCfRequired}
                    onChange={(e) => setNewCfRequired(e.target.checked)}
                    className="w-4 h-4 accent-[#881C2D]"
                  />
                  <span>{isAr ? "حقل إلزامي" : "Required field"}</span>
                </label>
                <button data-testid="cf-save-def-btn" type="submit" className={primaryBtnClass}>
                  <Plus className="w-4 h-4" />
                  <span>{isAr ? "حفظ التعريف" : "Save Definition"}</span>
                </button>
              </form>

              {/* Definitions List + Values Inspector */}
              <div className="space-y-4">
                <div
                  data-testid="cf-defs-list"
                  className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
                >
                  <h3 className="text-sm font-bold">
                    {isAr ? `الحقول المعرفة (${cfDefs.length})` : `Defined Fields (${cfDefs.length})`}
                  </h3>
                  {cfDefs.length === 0 ? (
                    <EmptyOrErrorState state="empty" locale={locale} />
                  ) : (
                    <div className="space-y-2">
                      {cfDefs.map((def) => (
                        <div
                          key={def.id}
                          data-testid={`cf-def-${def.field_key}`}
                          className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs flex flex-wrap justify-between gap-2"
                        >
                          <div>
                            <div className="font-bold">{isAr ? def.field_label_ar : def.field_label_en}</div>
                            <div className="font-mono-tabular text-slate-500">
                              {def.field_key} ({def.data_type})
                            </div>
                          </div>
                          <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-semibold self-start">
                            {def.pii_classification}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                  <h3 className="text-sm font-bold">
                    {isAr ? "قراءة / كتابة قيم سجل محدد" : "Inspect / Mutate Record Values"}
                  </h3>
                  <form onSubmit={(e) => void handleInspectCustomFieldValues(e)} className="flex flex-col sm:flex-row gap-2">
                    <input
                      data-testid="cf-inspect-target-id"
                      type="text"
                      value={cfInspectTargetId}
                      onChange={(e) => setCfInspectTargetId(e.target.value)}
                      placeholder="target_entity_id (UUID)"
                      required
                      className={inputClass}
                    />
                    <button data-testid="cf-load-values-btn" type="submit" className={secondaryBtnClass}>
                      {isAr ? "جلب القيم" : "Load Values"}
                    </button>
                  </form>
                  {cfValuesMap && (
                    <pre
                      data-testid="cf-values-output"
                      className="p-3 rounded bg-slate-50 dark:bg-slate-800 text-xs font-mono-tabular overflow-x-auto"
                    >
                      {JSON.stringify(cfValuesMap, null, 2)}
                    </pre>
                  )}
                  <form onSubmit={(e) => void handleWriteCustomFieldValue(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      data-testid="cf-write-key"
                      type="text"
                      value={cfWriteKey}
                      onChange={(e) => setCfWriteKey(e.target.value)}
                      placeholder="field_key"
                      required
                      className={inputClass}
                    />
                    <input
                      data-testid="cf-write-val"
                      type="text"
                      value={cfWriteVal}
                      onChange={(e) => setCfWriteVal(e.target.value)}
                      placeholder="value"
                      required
                      className={inputClass}
                    />
                    <button data-testid="cf-write-submit-btn" type="submit" className={primaryBtnClass}>
                      {isAr ? "تحديث القيمة" : "Set Value"}
                    </button>
                  </form>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 5: Declarative AST Rules Engine (Live REST) */}
      {/* ===================================================================== */}
      {activeTab === "rules" && (
        <div className="space-y-4">
          <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-3">
            <label className="text-xs font-bold">{isAr ? "تصفية حسب الحدث" : "Filter Event"}:</label>
            <select
              value={ruleFilterEvent}
              onChange={(e) => setRuleFilterEvent(e.target.value as "" | RuleTargetEvent)}
              className={`${inputClass} w-64`}
            >
              <option value="">ALL</option>
              {RULE_EVENTS.map((ev) => (
                <option key={ev} value={ev}>
                  {ev}
                </option>
              ))}
            </select>
          </div>

          {rulesState.loading ? (
            <EmptyOrErrorState state="loading" locale={locale} />
          ) : rulesState.error ? (
            <EmptyOrErrorState state="error" locale={locale} errorMessage={rulesState.error} onRetry={loadRules} />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <form
                onSubmit={(e) => void handleCreateRule(e)}
                className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
              >
                <h3 className="text-sm font-bold">
                  {isAr ? "إنشاء قاعدة AST تعريفية (بدون eval/JS)" : "Create AST Rule (Zero eval/JS)"}
                </h3>
                <input
                  data-testid="rule-new-code"
                  type="text"
                  value={newRuleCode}
                  onChange={(e) => setNewRuleCode(e.target.value)}
                  placeholder="RULE_CODE (A-Z0-9_)"
                  required
                  className={inputClass}
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    data-testid="rule-new-name-ar"
                    type="text"
                    value={newRuleNameAr}
                    onChange={(e) => setNewRuleNameAr(e.target.value)}
                    placeholder={isAr ? "اسم القاعدة بالعربية" : "Arabic Rule Name"}
                    required
                    className={inputClass}
                  />
                  <input
                    data-testid="rule-new-name-en"
                    type="text"
                    value={newRuleNameEn}
                    onChange={(e) => setNewRuleNameEn(e.target.value)}
                    placeholder={isAr ? "اسم القاعدة بالإنجليزية" : "English Rule Name"}
                    required
                    className={inputClass}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <select
                    data-testid="rule-new-event"
                    value={newRuleEvent}
                    onChange={(e) => setNewRuleEvent(e.target.value as RuleTargetEvent)}
                    className={inputClass}
                  >
                    {RULE_EVENTS.map((ev) => (
                      <option key={ev} value={ev}>
                        {ev}
                      </option>
                    ))}
                  </select>
                  <select
                    data-testid="rule-new-action"
                    value={newRuleAction}
                    onChange={(e) => setNewRuleAction(e.target.value as RuleActionType)}
                    className={inputClass}
                  >
                    {RULE_ACTIONS.map((act) => (
                      <option key={act} value={act}>
                        {act}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    data-testid="rule-new-field"
                    type="text"
                    value={newRuleField}
                    onChange={(e) => setNewRuleField(e.target.value)}
                    placeholder="field"
                    required
                    className={inputClass}
                  />
                  <select
                    data-testid="rule-new-op"
                    value={newRuleOp}
                    onChange={(e) => setNewRuleOp(e.target.value as RuleOperator)}
                    className={inputClass}
                  >
                    {LEAF_OPERATORS.map((op) => (
                      <option key={op} value={op}>
                        {op}
                      </option>
                    ))}
                  </select>
                  <input
                    data-testid="rule-new-value"
                    type="text"
                    value={newRuleValue}
                    onChange={(e) => setNewRuleValue(e.target.value)}
                    placeholder="value"
                    required
                    className={inputClass}
                  />
                </div>
                <input
                  data-testid="rule-new-payload"
                  type="text"
                  value={newRulePayloadJson}
                  onChange={(e) => setNewRulePayloadJson(e.target.value)}
                  placeholder='{"required_role":"admin"}'
                  className={inputClass}
                />
                <button data-testid="rule-save-btn" type="submit" className={primaryBtnClass}>
                  <Plus className="w-4 h-4" />
                  <span>{isAr ? "حفظ القاعدة" : "Save Rule"}</span>
                </button>
              </form>

              <div className="space-y-4">
                <div
                  data-testid="rules-list"
                  className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
                >
                  <h3 className="text-sm font-bold">
                    {isAr ? `القواعد المخزنة (${rulesList.length})` : `Stored Rules (${rulesList.length})`}
                  </h3>
                  {rulesList.length === 0 ? (
                    <EmptyOrErrorState state="empty" locale={locale} />
                  ) : (
                    <div className="space-y-2">
                      {rulesList.map((r) => (
                        <div
                          key={r.id}
                          data-testid={`rule-item-${r.rule_code}`}
                          className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-1"
                        >
                          <div className="font-bold">
                            {r.rule_code} — {isAr ? r.rule_name_ar : r.rule_name_en}
                          </div>
                          <div className="font-mono-tabular text-slate-500">
                            {r.target_event} → {r.action_type} | {JSON.stringify(r.ast_expression)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <form
                  onSubmit={(e) => void handleEvaluateRules(e)}
                  className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
                >
                  <h3 className="text-sm font-bold">
                    {isAr ? "تقييم القواعد عبر الخادم (POST /rules/evaluate)" : "Evaluate Rules Live"}
                  </h3>
                  <select
                    data-testid="rule-eval-event"
                    value={evalEvent}
                    onChange={(e) => setEvalEvent(e.target.value as RuleTargetEvent)}
                    className={inputClass}
                  >
                    {RULE_EVENTS.map((ev) => (
                      <option key={ev} value={ev}>
                        {ev}
                      </option>
                    ))}
                  </select>
                  <textarea
                    data-testid="rule-eval-context"
                    value={evalContextJson}
                    onChange={(e) => setEvalContextJson(e.target.value)}
                    rows={2}
                    className={inputClass}
                  />
                  <button data-testid="rule-eval-btn" type="submit" className={secondaryBtnClass}>
                    <Play className="w-4 h-4" />
                    <span>{isAr ? "تقييم الآن" : "Evaluate"}</span>
                  </button>
                  {evalResults && (
                    <pre
                      data-testid="rule-eval-output"
                      className="p-3 rounded bg-slate-50 dark:bg-slate-800 text-xs font-mono-tabular overflow-x-auto"
                    >
                      {JSON.stringify(evalResults, null, 2)}
                    </pre>
                  )}
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 6: Optional Compliance Packs (Live REST) */}
      {/* ===================================================================== */}
      {activeTab === "compliance" && (
        <div className="space-y-4">
          <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
            {isAr
              ? "حزم الامتثال اختيارية (ZATCA معطّلة افتراضياً). اشتراك الحزمة هنا يسجّل تفضيل الإعداد في قاعدة البيانات فقط ولا يعني اعتماداً قانونياً أو ربطاً حكومياً خارجياً."
              : "Compliance packs are strictly opt-in (ZATCA disabled by default). Subscribing stores entity preferences only and does not represent legal certification or live external authority transmission."}
          </div>

          {complianceState.loading ? (
            <EmptyOrErrorState state="loading" locale={locale} />
          ) : complianceState.error ? (
            <EmptyOrErrorState
              state="error"
              locale={locale}
              errorMessage={complianceState.error}
              onRetry={loadCompliance}
            />
          ) : compliancePacks.length === 0 ? (
            <EmptyOrErrorState state="empty" locale={locale} />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {compliancePacks.map((pack) => {
                const sub = complianceSubs.find((s) => s.pack_code === pack.pack_code);
                const active = sub?.status === "ACTIVE";
                return (
                  <div
                    key={pack.id}
                    data-testid={`compliance-pack-${pack.pack_code}`}
                    className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
                  >
                    <div className="text-xs font-mono-tabular text-[#881C2D] dark:text-[#F2C14E] font-bold">
                      {pack.pack_code} • {pack.country_code} • v{pack.version}
                    </div>
                    <div className="text-sm font-bold text-slate-900 dark:text-white">
                      {isAr ? pack.name_ar : pack.name_en}
                    </div>
                    <div data-testid={`compliance-status-${pack.pack_code}`} className="text-xs text-slate-500">
                      Status: <strong>{sub?.status ?? "INACTIVE (Opt-In)"}</strong>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {!active ? (
                        <button
                          data-testid={`compliance-activate-${pack.pack_code}`}
                          type="button"
                          onClick={() => void handleSetComplianceStatus(pack.pack_code, "ACTIVE")}
                          className={primaryBtnClass}
                        >
                          {isAr ? "تفعيل الاشتراك" : "Activate"}
                        </button>
                      ) : (
                        <button
                          data-testid={`compliance-deactivate-${pack.pack_code}`}
                          type="button"
                          onClick={() => void handleSetComplianceStatus(pack.pack_code, "INACTIVE")}
                          className={secondaryBtnClass}
                        >
                          {isAr ? "تعطيل" : "Deactivate"}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 7: Device Trust Foundation (Live REST) */}
      {/* ===================================================================== */}
      {activeTab === "devices" && (
        <div className="space-y-4">
          <div className="p-4 rounded-xl bg-slate-100 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300">
            {isAr
              ? "واجهة الويب تسجّل المفاتيح العامة ECDSA P-256 SPKI وتختبر تحديات التوقيع الحية عبر الخادم؛ مفاتيح Android Keystore العتادية تُنشأ أصلياً على أجهزة أندرويد فقط."
              : "Web UI enrolls ECDSA P-256 SPKI public keys and executes live challenge/signature handshakes; hardware Android Keystore attestation is native to Android devices."}
          </div>

          {devicesState.loading ? (
            <EmptyOrErrorState state="loading" locale={locale} />
          ) : devicesState.error ? (
            <EmptyOrErrorState state="error" locale={locale} errorMessage={devicesState.error} onRetry={loadDevices} />
          ) : (
            <div className="space-y-5">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Self-Service Enrollment */}
                <form
                  onSubmit={(e) => void handleEnrollDevice(e)}
                  className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
                >
                  <h3 className="text-sm font-bold">
                    {isAr ? "تسجيل جهاز ذاتياً (POST /profile/devices/enroll)" : "Self-Enroll Device"}
                  </h3>
                  <input
                    data-testid="device-enroll-name"
                    type="text"
                    value={enrollName}
                    onChange={(e) => setEnrollName(e.target.value)}
                    placeholder={isAr ? "اسم الجهاز" : "Device Name"}
                    required
                    className={inputClass}
                  />
                  <select
                    data-testid="device-enroll-platform"
                    value={enrollPlatform}
                    onChange={(e) => setEnrollPlatform(e.target.value as DevicePlatform)}
                    className={inputClass}
                  >
                    <option value="web">web</option>
                    <option value="android">android</option>
                    <option value="desktop">desktop</option>
                  </select>
                  <textarea
                    data-testid="device-enroll-spki"
                    value={enrollSpkiBase64}
                    onChange={(e) => setEnrollSpkiBase64(e.target.value)}
                    placeholder="ECDSA P-256 SPKI Base64 Public Key"
                    required
                    rows={3}
                    className={inputClass}
                  />
                  <button data-testid="device-enroll-submit" type="submit" className={primaryBtnClass}>
                    <Plus className="w-4 h-4" />
                    <span>{isAr ? "تسجيل الجهاز" : "Enroll Device"}</span>
                  </button>
                </form>

                {/* Challenge & Signature Verification */}
                <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
                  <h3 className="text-sm font-bold">
                    {isAr ? "تحدي والتحقق من التوقيع (ECDSA P-256)" : "Challenge & Signature Handshake"}
                  </h3>
                  <form onSubmit={(e) => void handleCreateChallenge(e)} className="flex flex-col sm:flex-row gap-2">
                    <input
                      data-testid="device-challenge-id"
                      type="text"
                      value={challengeDeviceId}
                      onChange={(e) => setChallengeDeviceId(e.target.value)}
                      placeholder="device_id (UUID)"
                      required
                      className={inputClass}
                    />
                    <button data-testid="device-challenge-submit" type="submit" className={secondaryBtnClass}>
                      {isAr ? "طلب Nonce" : "Issue Challenge"}
                    </button>
                  </form>
                  {activeChallenge && (
                    <form onSubmit={(e) => void handleVerifySignature(e)} className="space-y-2">
                      <div
                        data-testid="device-challenge-nonce"
                        className="p-2 rounded bg-slate-50 dark:bg-slate-800 text-xs font-mono-tabular break-all"
                      >
                        Nonce: {activeChallenge.challenge_nonce}
                      </div>
                      <input
                        data-testid="device-verify-hash"
                        type="text"
                        value={verifyPayloadHash}
                        onChange={(e) => setVerifyPayloadHash(e.target.value)}
                        placeholder="payload_canonical_hash (64 hex chars)"
                        required
                        className={inputClass}
                      />
                      <input
                        data-testid="device-verify-sig"
                        type="text"
                        value={verifySigBase64}
                        onChange={(e) => setVerifySigBase64(e.target.value)}
                        placeholder="signature_base64"
                        required
                        className={inputClass}
                      />
                      <button data-testid="device-verify-submit" type="submit" className={primaryBtnClass}>
                        {isAr ? "تحقق من التوقيع" : "Verify Signature"}
                      </button>
                    </form>
                  )}
                </div>
              </div>

              {/* My Enrolled Devices */}
              <div
                data-testid="my-devices-list"
                className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
              >
                <h3 className="text-sm font-bold">
                  {isAr ? `أجهزتي المسجلة (${myDevices.length})` : `My Devices (${myDevices.length})`}
                </h3>
                {myDevices.length === 0 ? (
                  <EmptyOrErrorState state="empty" locale={locale} />
                ) : (
                  <div className="space-y-2">
                    {myDevices.map((d) => (
                      <div
                        key={d.id}
                        data-testid={`my-device-${d.id}`}
                        className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs flex flex-wrap justify-between gap-2"
                      >
                        <div>
                          <div className="font-bold">
                            {d.device_name} ({d.platform}) — {d.status}
                          </div>
                          <div className="font-mono-tabular text-slate-500">
                            ID: {d.id} | SHA-256: {d.public_key_fingerprint}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Admin Entity Devices */}
              <div
                data-testid="entity-devices-list"
                className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold">
                    {isAr
                      ? `أجهزة المنشأة — إدارة الحوكمة (${entityDevices.length})`
                      : `Entity Device Inventory (${entityDevices.length})`}
                  </h3>
                  <input
                    data-testid="device-revoke-reason"
                    type="text"
                    value={revokeReasonDraft}
                    onChange={(e) => setRevokeReasonDraft(e.target.value)}
                    placeholder={isAr ? "سبب التعليق/الإلغاء (اختياري)" : "Suspend/Revoke reason (optional)"}
                    className={`${inputClass} sm:w-64`}
                  />
                </div>
                {entityDevicesForbidden ? (
                  <div className="text-xs text-slate-500">
                    {isAr
                      ? "لا تملك صلاحية device.read لعرض كافة أجهزة المنشأة."
                      : "Missing device.read permission to view full entity device inventory."}
                  </div>
                ) : entityDevices.length === 0 ? (
                  <EmptyOrErrorState state="empty" locale={locale} />
                ) : (
                  <div className="space-y-2">
                    {entityDevices.map((d) => (
                      <div
                        key={d.id}
                        data-testid={`entity-device-${d.id}`}
                        className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs flex flex-wrap items-center justify-between gap-3"
                      >
                        <div>
                          <div className="font-bold">
                            {d.device_name} ({d.platform}) — {d.status}
                          </div>
                          <div className="font-mono-tabular text-slate-500">
                            {d.id} | {d.public_key_fingerprint}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {d.status !== "ACTIVE" && (
                            <button
                              data-testid={`device-activate-${d.id}`}
                              type="button"
                              onClick={() => void handleUpdateEntityDeviceStatus(d.id, "ACTIVE")}
                              className={secondaryBtnClass}
                            >
                              {isAr ? "تفعيل" : "Activate"}
                            </button>
                          )}
                          {d.status === "ACTIVE" && (
                            <button
                              data-testid={`device-suspend-${d.id}`}
                              type="button"
                              onClick={() => void handleUpdateEntityDeviceStatus(d.id, "SUSPENDED")}
                              className={secondaryBtnClass}
                            >
                              {isAr ? "تعليق" : "Suspend"}
                            </button>
                          )}
                          {d.status !== "REVOKED" && (
                            <button
                              data-testid={`device-revoke-${d.id}`}
                              type="button"
                              onClick={() => void handleUpdateEntityDeviceStatus(d.id, "REVOKED")}
                              className={primaryBtnClass}
                            >
                              {isAr ? "إلغاء نهائي" : "Revoke"}
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
