import { createHash, createVerify, randomBytes } from "node:crypto";
import { CANONICAL_PERMISSION_SET } from "../security/permissions.js";
import {
  UNIVERSAL_60_MODULE_DEFINITIONS,
  type UniversalModuleRuntimeStatus,
  type UniversalCatalogResponse,
  type PutConfigurationEntryPayload,
  type ConfigurationEntryResponse,
  type EffectiveConfigurationResponse,
  type ReserveQuotaPayload,
  type ConsumeQuotaPayload,
  type QuotaReservationResponse,
  type QuotaUsageStatusResponse,
  type CreateCustomFieldDefPayload,
  type CustomFieldDefResponse,
  type SetCustomFieldValuePayload,
  type CreateDeclarativeRulePayload,
  type DeclarativeRuleResponse,
  type EvaluateRuleResult,
  type AstNode,
  type CompliancePackResponse,
  type SubscribeCompliancePackPayload,
  type EntityComplianceSubscriptionResponse,
  type EnrollDevicePayload,
  type DeviceChallengeResponse,
  type RegisteredDeviceResponse,
} from "../contracts/universal-registry-schemas.js";

export class UniversalFoundationError extends Error {
  constructor(
    public readonly httpStatus: number,
    public readonly errorCode: string,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = "UniversalFoundationError";
  }
}

export interface UniversalFoundationPort {
  // A: Modules Catalog
  getUniversalCatalog(accountingEntityId: string, actorRolePermissions: ReadonlySet<string>): Promise<UniversalCatalogResponse>;

  // B: Configuration Studio
  putConfiguration(
    accountingEntityId: string,
    workspaceId: string,
    payload: PutConfigurationEntryPayload,
    actorPrincipalId: string
  ): Promise<ConfigurationEntryResponse>;
  resolveEffectiveConfig(
    accountingEntityId: string,
    workspaceId: string,
    siteId: string | null,
    namespace: string,
    key: string
  ): Promise<EffectiveConfigurationResponse>;

  // D: Quota
  reserveQuota(accountingEntityId: string, payload: ReserveQuotaPayload, actorPrincipalId: string): Promise<QuotaReservationResponse>;
  consumeQuota(accountingEntityId: string, payload: ConsumeQuotaPayload, actorPrincipalId: string): Promise<{ balance_after: string; recorded_at_utc: string }>;
  releaseQuota(accountingEntityId: string, reservationId: string, actorPrincipalId: string): Promise<{ released: boolean }>;
  getQuotaStatus(accountingEntityId: string): Promise<QuotaUsageStatusResponse>;

  // E: Custom Fields
  createCustomFieldDef(accountingEntityId: string, payload: CreateCustomFieldDefPayload, actorPrincipalId: string): Promise<CustomFieldDefResponse>;
  listCustomFieldDefs(accountingEntityId: string, targetEntityType: string): Promise<readonly CustomFieldDefResponse[]>;
  setCustomFieldValue(accountingEntityId: string, payload: SetCustomFieldValuePayload): Promise<{ success: boolean }>;
  getCustomFieldValues(accountingEntityId: string, targetEntityId: string): Promise<Record<string, unknown>>;

  // F: Safe Rule Engine
  createDeclarativeRule(accountingEntityId: string, payload: CreateDeclarativeRulePayload, actorPrincipalId: string): Promise<DeclarativeRuleResponse>;
  listDeclarativeRules(accountingEntityId: string, targetEvent?: string): Promise<readonly DeclarativeRuleResponse[]>;
  evaluateRules(accountingEntityId: string, targetEvent: string, contextData: Record<string, unknown>): Promise<readonly EvaluateRuleResult[]>;

  // G: Compliance Packs
  listCompliancePacks(): Promise<readonly CompliancePackResponse[]>;
  subscribeCompliancePack(
    accountingEntityId: string,
    payload: SubscribeCompliancePackPayload,
    actorPrincipalId: string
  ): Promise<EntityComplianceSubscriptionResponse>;
  getEntityComplianceSubscriptions(accountingEntityId: string): Promise<readonly EntityComplianceSubscriptionResponse[]>;

  // H: Device Trust
  enrollDevice(
    accountingEntityId: string,
    userUid: string,
    actorPrincipalId: string,
    payload: EnrollDevicePayload
  ): Promise<RegisteredDeviceResponse>;
  createDeviceChallenge(deviceId: string): Promise<DeviceChallengeResponse>;
  verifyDeviceSignature(
    deviceId: string,
    challengeNonce: string,
    signatureBase64: string,
    payloadCanonicalHash: string
  ): Promise<{ valid: boolean; device_id: string }>;
  listMyDevices(userUid: string): Promise<readonly RegisteredDeviceResponse[]>;
  listEntityDevices(accountingEntityId: string): Promise<readonly RegisteredDeviceResponse[]>;
  updateDeviceStatus(
    accountingEntityId: string,
    deviceId: string,
    status: "ACTIVE" | "SUSPENDED" | "REVOKED",
    reason?: string
  ): Promise<RegisteredDeviceResponse>;
}

// In-Memory Implementation for fast unit testing & execution environments
export class InMemoryUniversalFoundationPort implements UniversalFoundationPort {
  private readonly configEntries = new Map<string, ConfigurationEntryResponse>();
  private readonly quotaReservations = new Map<string, QuotaReservationResponse>();
  private readonly quotaLedger = new Map<string, { balance_after: string; recorded_at_utc: string }>();
  private readonly customFieldDefs = new Map<string, CustomFieldDefResponse>();
  private readonly customFieldVals = new Map<string, Map<string, unknown>>(); // entityId -> (key -> value)
  private readonly rules = new Map<string, DeclarativeRuleResponse>();
  private readonly complianceSubs = new Map<string, EntityComplianceSubscriptionResponse>();
  private readonly devices = new Map<string, RegisteredDeviceResponse & { public_key_spki_base64: string }>();
  private readonly challenges = new Map<string, { nonce: string; device_id: string; expires_at: Date; consumed: boolean }>();

  constructor() {
    // Seed default Platform Config
    const platformCoaKey = "platform:accounting:default_coa_mode";
    this.configEntries.set(platformCoaKey, {
      id: "00000000-0000-4000-8000-000000000001",
      scope_type: "PLATFORM",
      workspace_id: null,
      accounting_entity_id: null,
      site_id: null,
      config_namespace: "accounting",
      config_key: "default_coa_mode",
      config_value: "STANDARD",
      value_type: "string",
      is_secret: false,
      effective_from_utc: "2026-01-01T00:00:00.000Z",
      updated_by_principal_id: null,
      created_at_utc: "2026-01-01T00:00:00.000Z",
      updated_at_utc: "2026-01-01T00:00:00.000Z",
    });
  }

  // A: Modules Catalog
  async getUniversalCatalog(
    accountingEntityId: string,
    actorRolePermissions: ReadonlySet<string>
  ): Promise<UniversalCatalogResponse> {
    const modules: UniversalModuleRuntimeStatus[] = UNIVERSAL_60_MODULE_DEFINITIONS.map((def) => {
      const authorized = actorRolePermissions.has(def.required_read_permission);
      const enabled = true; // In V1.0 Universal, all implemented modules are enabled by default
      const entitled = true;
      return {
        functional_module_id: def.functional_module_id,
        module_code: def.module_code,
        name_en: def.name_en,
        name_ar: def.name_ar,
        execution_wave: def.execution_wave,
        release_target: def.release_target,
        canonical_path: def.canonical_path,
        required_read_permission: def.required_read_permission,
        dependencies: [...def.dependencies],
        implemented: def.is_implemented,
        enabled,
        entitled,
        authorized,
      };
    });

    return {
      accounting_entity_id: accountingEntityId,
      release_target: "V1.0 Universal",
      total_modules: 60,
      modules,
      wave_counts: {
        E1: modules.filter((m) => m.execution_wave === "E1").length,
        E2: modules.filter((m) => m.execution_wave === "E2").length,
        E3: modules.filter((m) => m.execution_wave === "E3").length,
        E4: modules.filter((m) => m.execution_wave === "E4").length,
        E5: modules.filter((m) => m.execution_wave === "E5").length,
      },
    };
  }

  // B: Configuration Studio
  async putConfiguration(
    accountingEntityId: string,
    workspaceId: string,
    payload: PutConfigurationEntryPayload,
    actorPrincipalId: string
  ): Promise<ConfigurationEntryResponse> {
    if (payload.scope_type === ("PLATFORM" as any)) {
      throw new UniversalFoundationError(403, "FORBIDDEN", "Tenant owners and users cannot modify PLATFORM scope configuration");
    }

    const scopeKey =
      payload.scope_type === "WORKSPACE"
        ? `ws:${workspaceId}:${payload.config_namespace}:${payload.config_key}`
        : payload.scope_type === "SITE" && payload.site_id
        ? `site:${payload.site_id}:${payload.config_namespace}:${payload.config_key}`
        : `ae:${accountingEntityId}:${payload.config_namespace}:${payload.config_key}`;

    const now = new Date().toISOString();
    const entry: ConfigurationEntryResponse = {
      id: "10000000-0000-4000-8000-" + randomBytes(6).toString("hex"),
      scope_type: payload.scope_type,
      workspace_id: payload.scope_type === "WORKSPACE" ? workspaceId : null,
      accounting_entity_id: payload.scope_type !== "WORKSPACE" ? accountingEntityId : null,
      site_id: payload.site_id ?? null,
      config_namespace: payload.config_namespace,
      config_key: payload.config_key,
      config_value: payload.config_value,
      value_type: payload.value_type,
      is_secret: payload.is_secret,
      effective_from_utc: payload.effective_from_utc ?? now,
      updated_by_principal_id: actorPrincipalId,
      created_at_utc: now,
      updated_at_utc: now,
    };

    this.configEntries.set(scopeKey, entry);
    return entry;
  }

  async resolveEffectiveConfig(
    accountingEntityId: string,
    workspaceId: string,
    siteId: string | null,
    namespace: string,
    key: string
  ): Promise<EffectiveConfigurationResponse> {
    // Hierarchical search: Site -> AE -> Workspace -> Platform
    if (siteId) {
      const siteEntry = this.configEntries.get(`site:${siteId}:${namespace}:${key}`);
      if (siteEntry) {
        return {
          accounting_entity_id: accountingEntityId,
          config_namespace: namespace,
          config_key: key,
          effective_value: siteEntry.config_value,
          value_type: siteEntry.value_type,
          resolved_scope: "SITE",
          effective_from_utc: siteEntry.effective_from_utc,
        };
      }
    }

    const aeEntry = this.configEntries.get(`ae:${accountingEntityId}:${namespace}:${key}`);
    if (aeEntry) {
      return {
        accounting_entity_id: accountingEntityId,
        config_namespace: namespace,
        config_key: key,
        effective_value: aeEntry.config_value,
        value_type: aeEntry.value_type,
        resolved_scope: "ACCOUNTING_ENTITY",
        effective_from_utc: aeEntry.effective_from_utc,
      };
    }

    const wsEntry = this.configEntries.get(`ws:${workspaceId}:${namespace}:${key}`);
    if (wsEntry) {
      return {
        accounting_entity_id: accountingEntityId,
        config_namespace: namespace,
        config_key: key,
        effective_value: wsEntry.config_value,
        value_type: wsEntry.value_type,
        resolved_scope: "WORKSPACE",
        effective_from_utc: wsEntry.effective_from_utc,
      };
    }

    const platformEntry = this.configEntries.get(`platform:${namespace}:${key}`);
    if (platformEntry) {
      return {
        accounting_entity_id: accountingEntityId,
        config_namespace: namespace,
        config_key: key,
        effective_value: platformEntry.config_value,
        value_type: platformEntry.value_type,
        resolved_scope: "PLATFORM",
        effective_from_utc: platformEntry.effective_from_utc,
      };
    }

    // Fail-Closed when required config does not exist
    throw new UniversalFoundationError(404, "CONFIG_NOT_FOUND", `Configuration ${namespace}.${key} not found across all inheritance scopes`);
  }

  // D: Quota
  async reserveQuota(
    accountingEntityId: string,
    payload: ReserveQuotaPayload,
    actorPrincipalId: string
  ): Promise<QuotaReservationResponse> {
    const existingKey = Array.from(this.quotaReservations.values()).find(
      (r) => r.accounting_entity_id === accountingEntityId && r.idempotency_key === payload.idempotency_key
    );
    if (existingKey) {
      return existingKey;
    }

    const status = await this.getQuotaStatus(accountingEntityId);
    const quota = status.resources[payload.resource_type];
    if (quota && BigInt(payload.reserved_amount) > BigInt(quota.available)) {
      throw new UniversalFoundationError(
        503,
        "QUOTA_EXCEEDED",
        `Insufficient quota available for ${payload.resource_type}`
      );
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + payload.ttl_seconds * 1000);
    const reservation: QuotaReservationResponse = {
      id: "20000000-0000-4000-8000-" + randomBytes(6).toString("hex"),
      accounting_entity_id: accountingEntityId,
      resource_type: payload.resource_type,
      reserved_amount: payload.reserved_amount,
      status: "ACTIVE",
      idempotency_key: payload.idempotency_key,
      expires_at_utc: expiresAt.toISOString(),
      created_at_utc: now.toISOString(),
    };

    this.quotaReservations.set(reservation.id, reservation);
    return reservation;
  }

  async consumeQuota(
    accountingEntityId: string,
    payload: ConsumeQuotaPayload,
    actorPrincipalId: string
  ): Promise<{ balance_after: string; recorded_at_utc: string }> {
    const ledgerKey = `${accountingEntityId}:${payload.idempotency_key}`;
    const existing = this.quotaLedger.get(ledgerKey);
    if (existing) {
      return existing;
    }

    if (payload.reservation_id) {
      const res = this.quotaReservations.get(payload.reservation_id);
      if (res) {
        (res as any).status = "CONSUMED";
      }
    }

    // For testing and simulation, calculate cumulative balance
    const now = new Date().toISOString();
    const result = {
      balance_after: payload.delta_amount,
      recorded_at_utc: now,
    };
    this.quotaLedger.set(ledgerKey, result);
    return result;
  }

  async releaseQuota(
    accountingEntityId: string,
    reservationId: string,
    actorPrincipalId: string
  ): Promise<{ released: boolean }> {
    const res = this.quotaReservations.get(reservationId);
    if (!res || res.accounting_entity_id !== accountingEntityId) {
      throw new UniversalFoundationError(404, "NOT_FOUND", "Reservation not found");
    }
    (res as any).status = "RELEASED";
    return { released: true };
  }

  async getQuotaStatus(accountingEntityId: string): Promise<QuotaUsageStatusResponse> {
    return {
      accounting_entity_id: accountingEntityId,
      plan_code: "ENTERPRISE",
      resources: {
        JOURNAL_ENTRY: { limit: "100000", used: "1500", reserved: "200", available: "98300" },
        STORAGE_BYTES: { limit: "10737418240", used: "52428800", reserved: "10485760", available: "10674503680" },
        USER_SEAT: { limit: "50", used: "5", reserved: "0", available: "45" },
        SITE_SEAT: { limit: "20", used: "2", reserved: "0", available: "18" },
        API_CALL: { limit: "1000000", used: "12000", reserved: "0", available: "988000" },
      },
      billing_cycle_start: "2026-01-01",
      billing_cycle_end: "2026-12-31",
    };
  }

  // E: Custom Fields
  async createCustomFieldDef(
    accountingEntityId: string,
    payload: CreateCustomFieldDefPayload,
    actorPrincipalId: string
  ): Promise<CustomFieldDefResponse> {
    const key = `${accountingEntityId}:${payload.target_entity_type}:${payload.field_key}`;
    if (this.customFieldDefs.has(key)) {
      throw new UniversalFoundationError(409, "CONFLICT", `Custom field ${payload.field_key} already exists on ${payload.target_entity_type}`);
    }

    const now = new Date().toISOString();
    const def: CustomFieldDefResponse = {
      id: "30000000-0000-4000-8000-" + randomBytes(6).toString("hex"),
      accounting_entity_id: accountingEntityId,
      target_entity_type: payload.target_entity_type,
      field_key: payload.field_key,
      field_label_en: payload.field_label_en,
      field_label_ar: payload.field_label_ar,
      data_type: payload.data_type,
      enum_options: payload.enum_options,
      is_required: payload.is_required,
      pii_classification: payload.pii_classification,
      version: 1,
      is_active: true,
      created_at_utc: now,
      updated_at_utc: now,
    };
    this.customFieldDefs.set(key, def);
    return def;
  }

  async listCustomFieldDefs(accountingEntityId: string, targetEntityType: string): Promise<readonly CustomFieldDefResponse[]> {
    return Array.from(this.customFieldDefs.values()).filter(
      (d) => d.accounting_entity_id === accountingEntityId && d.target_entity_type === targetEntityType
    );
  }

  async setCustomFieldValue(accountingEntityId: string, payload: SetCustomFieldValuePayload): Promise<{ success: boolean }> {
    let entityVals = this.customFieldVals.get(payload.target_entity_id);
    if (!entityVals) {
      entityVals = new Map<string, unknown>();
      this.customFieldVals.set(payload.target_entity_id, entityVals);
    }
    entityVals.set(payload.field_key, payload.value);
    return { success: true };
  }

  async getCustomFieldValues(accountingEntityId: string, targetEntityId: string): Promise<Record<string, unknown>> {
    const entityVals = this.customFieldVals.get(targetEntityId);
    if (!entityVals) return {};
    return Object.fromEntries(entityVals.entries());
  }

  // F: Safe Rule Engine (AST Allowlist)
  async createDeclarativeRule(
    accountingEntityId: string,
    payload: CreateDeclarativeRulePayload,
    actorPrincipalId: string
  ): Promise<DeclarativeRuleResponse> {
    const key = `${accountingEntityId}:${payload.rule_code}`;
    const now = new Date().toISOString();
    const rule: DeclarativeRuleResponse = {
      id: "40000000-0000-4000-8000-" + randomBytes(6).toString("hex"),
      accounting_entity_id: accountingEntityId,
      rule_code: payload.rule_code,
      rule_name_en: payload.rule_name_en,
      rule_name_ar: payload.rule_name_ar,
      target_event: payload.target_event,
      ast_expression: payload.ast_expression,
      action_type: payload.action_type,
      action_payload: payload.action_payload,
      is_enabled: payload.is_enabled,
      version: 1,
      created_at_utc: now,
      updated_at_utc: now,
    };
    this.rules.set(key, rule);
    return rule;
  }

  async listDeclarativeRules(accountingEntityId: string, targetEvent?: string): Promise<readonly DeclarativeRuleResponse[]> {
    return Array.from(this.rules.values()).filter(
      (r) => r.accounting_entity_id === accountingEntityId && (!targetEvent || r.target_event === targetEvent)
    );
  }

  async evaluateRules(
    accountingEntityId: string,
    targetEvent: string,
    contextData: Record<string, unknown>
  ): Promise<readonly EvaluateRuleResult[]> {
    const applicableRules = Array.from(this.rules.values()).filter(
      (r) => r.accounting_entity_id === accountingEntityId && r.target_event === targetEvent && r.is_enabled
    );

    const results: EvaluateRuleResult[] = [];
    for (const rule of applicableRules) {
      const matched = this.evalAstNode(rule.ast_expression, contextData);
      results.push({
        rule_code: rule.rule_code,
        matched,
        action_type: rule.action_type,
        action_payload: rule.action_payload,
      });
    }
    return results;
  }

  private evalAstNode(node: AstNode, context: Record<string, unknown>): boolean {
    switch (node.op) {
      case "AND":
        return (node.children ?? []).every((child) => this.evalAstNode(child, context));
      case "OR":
        return (node.children ?? []).some((child) => this.evalAstNode(child, context));
      case "NOT":
        return !(node.children?.[0] && this.evalAstNode(node.children[0], context));
      case "EQ":
        return node.field ? context[node.field] === node.value : false;
      case "NEQ":
        return node.field ? context[node.field] !== node.value : false;
      case "GT": {
        if (!node.field) return false;
        const val = context[node.field];
        return typeof val === "number" && typeof node.value === "number" ? val > node.value : false;
      }
      case "GTE": {
        if (!node.field) return false;
        const val = context[node.field];
        return typeof val === "number" && typeof node.value === "number" ? val >= node.value : false;
      }
      case "LT": {
        if (!node.field) return false;
        const val = context[node.field];
        return typeof val === "number" && typeof node.value === "number" ? val < node.value : false;
      }
      case "LTE": {
        if (!node.field) return false;
        const val = context[node.field];
        return typeof val === "number" && typeof node.value === "number" ? val <= node.value : false;
      }
      case "IN":
        return node.field && Array.isArray(node.value) ? (node.value as unknown[]).includes(context[node.field]) : false;
      case "NOT_IN":
        return node.field && Array.isArray(node.value) ? !(node.value as unknown[]).includes(context[node.field]) : false;
      default:
        return false;
    }
  }

  // G: Compliance Packs
  async listCompliancePacks(): Promise<readonly CompliancePackResponse[]> {
    return [
      {
        id: "50000000-0000-4000-8000-000000000001",
        pack_code: "ZATCA_PHASE_2",
        name_en: "Saudi ZATCA E-Invoicing Phase 2",
        name_ar: "هيئة الزكاة والضريبة والجمارك — الفوترة الإلكترونية المرحلة 2",
        country_code: "SA",
        version: "2.0.0",
        config_schema: { seller_id: { type: "string" }, certificate: { type: "string" } },
        default_enabled: false,
        documentation_url: "https://zatca.gov.sa",
        created_at_utc: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "50000000-0000-4000-8000-000000000002",
        pack_code: "GCC_VAT_STANDARD",
        name_en: "GCC Unified VAT 5% / 15%",
        name_ar: "الاتفاقية الموحدة لضريبة القيمة المضافة لدول مجلس التعاون",
        country_code: "SA",
        version: "1.0.0",
        config_schema: { tax_rates: { type: "array" } },
        default_enabled: false,
        documentation_url: null,
        created_at_utc: "2026-01-01T00:00:00.000Z",
      },
      {
        id: "50000000-0000-4000-8000-000000000003",
        pack_code: "EGYPT_ETA_E_INVOICE",
        name_en: "Egyptian ETA E-Invoicing",
        name_ar: "مصلحة الضرائب المصرية — منظومة الفاتورة الإلكترونية",
        country_code: "EG",
        version: "1.0.0",
        config_schema: { issuer_id: { type: "string" } },
        default_enabled: false,
        documentation_url: null,
        created_at_utc: "2026-01-01T00:00:00.000Z",
      },
    ];
  }

  async subscribeCompliancePack(
    accountingEntityId: string,
    payload: SubscribeCompliancePackPayload,
    actorPrincipalId: string
  ): Promise<EntityComplianceSubscriptionResponse> {
    const key = `${accountingEntityId}:${payload.pack_code}`;
    const now = new Date().toISOString();
    const sub: EntityComplianceSubscriptionResponse = {
      id: "51000000-0000-4000-8000-" + randomBytes(6).toString("hex"),
      accounting_entity_id: accountingEntityId,
      pack_code: payload.pack_code,
      status: payload.status,
      configuration_data: payload.configuration_data,
      activated_at_utc: payload.status === "ACTIVE" ? now : null,
      created_at_utc: now,
      updated_at_utc: now,
    };
    this.complianceSubs.set(key, sub);
    return sub;
  }

  async getEntityComplianceSubscriptions(accountingEntityId: string): Promise<readonly EntityComplianceSubscriptionResponse[]> {
    return Array.from(this.complianceSubs.values()).filter((s) => s.accounting_entity_id === accountingEntityId);
  }

  // H: Device Trust
  async enrollDevice(
    accountingEntityId: string,
    userUid: string,
    actorPrincipalId: string,
    payload: EnrollDevicePayload
  ): Promise<RegisteredDeviceResponse> {
    const fingerprint = createHash("sha256").update(payload.public_key_spki_base64).digest("hex");
    const deviceId = "60000000-0000-4000-8000-" + randomBytes(6).toString("hex");
    const now = new Date().toISOString();

    const deviceRecord = {
      id: deviceId,
      accounting_entity_id: accountingEntityId,
      user_uid: userUid,
      device_name: payload.device_name,
      platform: payload.platform,
      public_key_fingerprint: fingerprint,
      public_key_spki_base64: payload.public_key_spki_base64,
      status: "ACTIVE" as const,
      last_seen_at_utc: now,
      enrolled_at_utc: now,
      revoked_at_utc: null,
    };
    this.devices.set(deviceId, deviceRecord);

    return {
      id: deviceRecord.id,
      accounting_entity_id: deviceRecord.accounting_entity_id,
      user_uid: deviceRecord.user_uid,
      device_name: deviceRecord.device_name,
      platform: deviceRecord.platform,
      public_key_fingerprint: deviceRecord.public_key_fingerprint,
      status: deviceRecord.status,
      last_seen_at_utc: deviceRecord.last_seen_at_utc,
      enrolled_at_utc: deviceRecord.enrolled_at_utc,
      revoked_at_utc: deviceRecord.revoked_at_utc,
    };
  }

  async createDeviceChallenge(deviceId: string): Promise<DeviceChallengeResponse> {
    const device = this.devices.get(deviceId);
    if (!device || device.status !== "ACTIVE") {
      throw new UniversalFoundationError(403, "DEVICE_NOT_ACTIVE", "Device is not enrolled or active");
    }

    const nonce = randomBytes(32).toString("hex");
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 300 * 1000); // 5 min TTL

    this.challenges.set(nonce, {
      nonce,
      device_id: deviceId,
      expires_at: expiresAt,
      consumed: false,
    });

    return {
      challenge_nonce: nonce,
      device_id: deviceId,
      server_timestamp: now.toISOString(),
      expires_at_utc: expiresAt.toISOString(),
    };
  }

  async verifyDeviceSignature(
    deviceId: string,
    challengeNonce: string,
    signatureBase64: string,
    payloadCanonicalHash: string
  ): Promise<{ valid: boolean; device_id: string }> {
    const challenge = this.challenges.get(challengeNonce);
    if (!challenge) {
      throw new UniversalFoundationError(401, "INVALID_CHALLENGE", "Challenge nonce not found");
    }
    if (challenge.consumed) {
      throw new UniversalFoundationError(401, "CHALLENGE_REPLAYED", "Challenge nonce already consumed");
    }
    if (new Date() > challenge.expires_at) {
      throw new UniversalFoundationError(401, "CHALLENGE_EXPIRED", "Challenge nonce expired");
    }
    if (challenge.device_id !== deviceId) {
      throw new UniversalFoundationError(403, "DEVICE_MISMATCH", "Challenge does not belong to this device");
    }

    const device = this.devices.get(deviceId);
    if (!device || device.status !== "ACTIVE") {
      throw new UniversalFoundationError(403, "DEVICE_NOT_ACTIVE", "Device is not active");
    }

    // Verify ECDSA signature
    const messageToSign = `${challengeNonce}:${payloadCanonicalHash}`;
    const pubKeyPem = `-----BEGIN PUBLIC KEY-----\n${device.public_key_spki_base64}\n-----END PUBLIC KEY-----`;

    try {
      const verifier = createVerify("SHA256");
      verifier.update(messageToSign);
      const isVerified = verifier.verify(pubKeyPem, Buffer.from(signatureBase64, "base64"));
      if (!isVerified) {
        throw new UniversalFoundationError(401, "SIGNATURE_INVALID", "Cryptographic signature verification failed");
      }
    } catch (err) {
      if (err instanceof UniversalFoundationError) throw err;
      throw new UniversalFoundationError(401, "SIGNATURE_VERIFICATION_ERROR", "Failed to verify signature");
    }

    challenge.consumed = true;
    (device as any).last_seen_at_utc = new Date().toISOString();
    return { valid: true, device_id: deviceId };
  }

  async listMyDevices(userUid: string): Promise<readonly RegisteredDeviceResponse[]> {
    return Array.from(this.devices.values())
      .filter((d) => d.user_uid === userUid)
      .map((d) => ({
        id: d.id,
        accounting_entity_id: d.accounting_entity_id,
        user_uid: d.user_uid,
        device_name: d.device_name,
        platform: d.platform,
        public_key_fingerprint: d.public_key_fingerprint,
        status: d.status,
        last_seen_at_utc: d.last_seen_at_utc,
        enrolled_at_utc: d.enrolled_at_utc,
        revoked_at_utc: d.revoked_at_utc,
      }));
  }

  async listEntityDevices(accountingEntityId: string): Promise<readonly RegisteredDeviceResponse[]> {
    return Array.from(this.devices.values())
      .filter((d) => d.accounting_entity_id === accountingEntityId)
      .map((d) => ({
        id: d.id,
        accounting_entity_id: d.accounting_entity_id,
        user_uid: d.user_uid,
        device_name: d.device_name,
        platform: d.platform,
        public_key_fingerprint: d.public_key_fingerprint,
        status: d.status,
        last_seen_at_utc: d.last_seen_at_utc,
        enrolled_at_utc: d.enrolled_at_utc,
        revoked_at_utc: d.revoked_at_utc,
      }));
  }

  async updateDeviceStatus(
    accountingEntityId: string,
    deviceId: string,
    status: "ACTIVE" | "SUSPENDED" | "REVOKED",
    reason?: string
  ): Promise<RegisteredDeviceResponse> {
    const device = this.devices.get(deviceId);
    if (!device || device.accounting_entity_id !== accountingEntityId) {
      throw new UniversalFoundationError(404, "NOT_FOUND", "Device not found");
    }
    (device as any).status = status;
    if (status === "REVOKED") {
      (device as any).revoked_at_utc = new Date().toISOString();
      (device as any).revocation_reason = reason ?? "Admin revocation";
    }
    return {
      id: device.id,
      accounting_entity_id: device.accounting_entity_id,
      user_uid: device.user_uid,
      device_name: device.device_name,
      platform: device.platform,
      public_key_fingerprint: device.public_key_fingerprint,
      status: device.status,
      last_seen_at_utc: device.last_seen_at_utc,
      enrolled_at_utc: device.enrolled_at_utc,
      revoked_at_utc: device.revoked_at_utc,
    };
  }
}
