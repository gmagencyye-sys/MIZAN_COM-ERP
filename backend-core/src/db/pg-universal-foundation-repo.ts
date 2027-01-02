import { createHash, createPublicKey, createVerify, randomBytes } from "node:crypto";
import type { SqlExecutor } from "./pg-migrator.js";
import type { PgSessionRunner } from "./pg-repository.js";
import {
  UNIVERSAL_60_MODULE_DEFINITIONS,
  type AstNode,
  type CompliancePackResponse,
  type ConfigurationEntryResponse,
  type ConsumeQuotaPayload,
  type CreateCustomFieldDefPayload,
  type CreateDeclarativeRulePayload,
  type CustomFieldDefResponse,
  type DeclarativeRuleResponse,
  type DeviceChallengeResponse,
  type EffectiveConfigurationResponse,
  type EnrollDevicePayload,
  type EntityComplianceSubscriptionResponse,
  type EvaluateRuleResult,
  type PutConfigurationEntryPayload,
  type QuotaReservationResponse,
  type QuotaResourceType,
  type QuotaUsageStatusResponse,
  type RegisteredDeviceResponse,
  type ReserveQuotaPayload,
  type SetCustomFieldValuePayload,
  type SubscribeCompliancePackPayload,
  type UniversalCatalogResponse,
  type UniversalModuleRuntimeStatus,
  type UpdateModuleEntitlementPayload,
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

/** W0-A: no trusted platform provisioning channel exists, so tenant writes fail closed. */
function entitlementWriteForbidden(): UniversalFoundationError {
  return new UniversalFoundationError(403, "FORBIDDEN", "Module entitlements are platform-owned.");
}

/** Mirrors public.fn_is_platform_owned_config (Migration 0033). */
function assertTenantWritableConfig(namespace: string, key: string): void {
  const normalized = `${namespace}.${key}`.toLowerCase().replace(/\s/g, "");
  if (/^(modules\.(m\d{2}|e\d+)\.released|quotas\.max_monthly_api_calls)$/.test(normalized)) {
    throw new UniversalFoundationError(403, "FORBIDDEN", "This configuration key is platform-owned.");
  }
}

export interface UniversalAuditContext {
  readonly principalId: string;
  readonly actorName: string;
  readonly actorRole: string;
  readonly requestId: string;
}

export interface ModuleEntitlementUpdateResult {
  readonly accounting_entity_id: string;
  readonly module_code: string;
  readonly status: "ENABLED" | "DISABLED" | "SUSPENDED";
  readonly updated_at_utc: string;
}

export interface UniversalFoundationPort {
  // A: Modules Catalog & Entitlements
  getUniversalCatalog(
    accountingEntityId: string,
    actorRolePermissions: ReadonlySet<string>
  ): Promise<UniversalCatalogResponse>;
  setModuleEntitlement(
    accountingEntityId: string,
    moduleCode: string,
    payload: UpdateModuleEntitlementPayload,
    actorPrincipalId: string,
    auditCtx?: UniversalAuditContext
  ): Promise<ModuleEntitlementUpdateResult>;

  // B: Configuration Studio
  putConfiguration(
    accountingEntityId: string,
    workspaceId: string,
    payload: PutConfigurationEntryPayload,
    actorPrincipalId: string,
    auditCtx?: UniversalAuditContext
  ): Promise<ConfigurationEntryResponse>;
  listConfigurations(
    accountingEntityId: string,
    workspaceId: string
  ): Promise<readonly ConfigurationEntryResponse[]>;
  resolveEffectiveConfig(
    accountingEntityId: string,
    workspaceId: string,
    siteId: string | null,
    namespace: string,
    key: string
  ): Promise<EffectiveConfigurationResponse>;

  // D: Quota
  reserveQuota(
    accountingEntityId: string,
    payload: ReserveQuotaPayload,
    idempotencyKey: string,
    actorPrincipalId: string,
    auditCtx?: UniversalAuditContext
  ): Promise<QuotaReservationResponse>;
  consumeQuota(
    accountingEntityId: string,
    payload: ConsumeQuotaPayload,
    idempotencyKey: string,
    actorPrincipalId: string,
    auditCtx?: UniversalAuditContext
  ): Promise<{ balance_after: string; recorded_at_utc: string }>;
  releaseQuota(
    accountingEntityId: string,
    reservationId: string,
    actorPrincipalId: string,
    auditCtx?: UniversalAuditContext
  ): Promise<{ released: boolean }>;
  getQuotaStatus(accountingEntityId: string): Promise<QuotaUsageStatusResponse>;

  // E: Custom Fields
  createCustomFieldDef(
    accountingEntityId: string,
    payload: CreateCustomFieldDefPayload,
    actorPrincipalId: string,
    auditCtx?: UniversalAuditContext
  ): Promise<CustomFieldDefResponse>;
  listCustomFieldDefs(
    accountingEntityId: string,
    targetEntityType: string
  ): Promise<readonly CustomFieldDefResponse[]>;
  setCustomFieldValue(
    accountingEntityId: string,
    payload: SetCustomFieldValuePayload,
    auditCtx?: UniversalAuditContext
  ): Promise<{ success: boolean }>;
  getCustomFieldValues(
    accountingEntityId: string,
    targetEntityId: string,
    includeRestrictedPii?: boolean
  ): Promise<Record<string, unknown>>;

  // F: Safe Rule Engine
  createDeclarativeRule(
    accountingEntityId: string,
    payload: CreateDeclarativeRulePayload,
    actorPrincipalId: string,
    auditCtx?: UniversalAuditContext
  ): Promise<DeclarativeRuleResponse>;
  listDeclarativeRules(
    accountingEntityId: string,
    targetEvent?: string
  ): Promise<readonly DeclarativeRuleResponse[]>;
  evaluateRules(
    accountingEntityId: string,
    targetEvent: string,
    contextData: Record<string, unknown>
  ): Promise<readonly EvaluateRuleResult[]>;

  // G: Compliance Packs
  listCompliancePacks(): Promise<readonly CompliancePackResponse[]>;
  subscribeCompliancePack(
    accountingEntityId: string,
    payload: SubscribeCompliancePackPayload,
    actorPrincipalId: string,
    auditCtx?: UniversalAuditContext
  ): Promise<EntityComplianceSubscriptionResponse>;
  getEntityComplianceSubscriptions(
    accountingEntityId: string
  ): Promise<readonly EntityComplianceSubscriptionResponse[]>;

  // H: Device Trust
  enrollDevice(
    accountingEntityId: string,
    userUid: string,
    actorPrincipalId: string,
    payload: EnrollDevicePayload,
    auditCtx?: UniversalAuditContext
  ): Promise<RegisteredDeviceResponse>;
  createDeviceChallenge(
    deviceId: string,
    actorUid?: string,
    clientTimestampIso?: string
  ): Promise<DeviceChallengeResponse>;
  verifyDeviceSignature(
    deviceId: string,
    challengeNonce: string,
    signatureBase64: string,
    payloadCanonicalHash: string,
    actorUid?: string
  ): Promise<{ valid: boolean; device_id: string }>;
  listMyDevices(userUid: string): Promise<readonly RegisteredDeviceResponse[]>;
  listEntityDevices(accountingEntityId: string): Promise<readonly RegisteredDeviceResponse[]>;
  updateDeviceStatus(
    accountingEntityId: string,
    deviceId: string,
    status: "ACTIVE" | "SUSPENDED" | "REVOKED",
    reason?: string,
    auditCtx?: UniversalAuditContext
  ): Promise<RegisteredDeviceResponse>;
}

const FEATURE_FLAG_MODULE_GROUPS: Readonly<Record<string, readonly string[]>> = {
  inventory_enabled: ["M18", "M19", "M20", "M21", "M22", "M23", "M24"],
  multi_branch_enabled: ["M47"],
  fixed_assets_enabled: ["M32", "M33", "M39"],
  approval_workflows_enabled: ["M45", "M50"],
  payroll_enabled: ["M37", "M38"],
};

function isModuleEnabledByFlags(
  moduleCode: string,
  featureFlags: Record<string, unknown> | null | undefined,
  moduleConfigOverride?: boolean
): boolean {
  if (typeof moduleConfigOverride === "boolean") {
    return moduleConfigOverride;
  }
  if (!featureFlags) return true;
  for (const [flagKey, codes] of Object.entries(FEATURE_FLAG_MODULE_GROUPS)) {
    if (codes.includes(moduleCode) && featureFlags[flagKey] === false) {
      return false;
    }
  }
  return true;
}

const FINANCIAL_POSTING_MODULES = new Set<string>([
  "M01",
  "M10",
  "M12",
  "M15",
  "M16",
  "M17",
  "M25",
  "M26",
  "M28",
  "M29",
  "M30",
  "M31",
  "M33",
  "M34",
  "M38",
  "M39",
]);

function computeModuleQuotaAvailable(
  moduleCode: string,
  resources: QuotaUsageStatusResponse["resources"] | null
): boolean {
  if (!resources) return true;
  if (BigInt(resources.API_CALL.available) <= 0n) return false;
  if (FINANCIAL_POSTING_MODULES.has(moduleCode)) {
    return BigInt(resources.JOURNAL_ENTRY.available) > 0n;
  }
  if (moduleCode === "M47") {
    return BigInt(resources.SITE_SEAT.available) > 0n;
  }
  if (moduleCode === "M48") {
    return BigInt(resources.USER_SEAT.available) > 0n;
  }
  if (moduleCode === "M49" || moduleCode === "M56") {
    return BigInt(resources.STORAGE_BYTES.available) > 0n;
  }
  return true;
}

export function validateEcdsaP256SpkiBase64(spkiBase64: string): { derBuffer: Buffer; fingerprint: string } {
  const normalized = spkiBase64.replace(/\s+/g, "");
  let derBuf: Buffer;
  try {
    derBuf = Buffer.from(normalized, "base64");
    if (
      derBuf.length < 48 ||
      derBuf.toString("base64").replace(/=+$/, "") !== normalized.replace(/=+$/, "")
    ) {
      throw new Error("Malformed base64");
    }
    const keyObj = createPublicKey({ key: derBuf, format: "der", type: "spki" });
    if (keyObj.asymmetricKeyType !== "ec" || keyObj.asymmetricKeyDetails?.namedCurve !== "prime256v1") {
      throw new Error("Unsupported EC curve; P-256 (prime256v1) required");
    }
  } catch {
    throw new UniversalFoundationError(
      422,
      "VALIDATION_FAILED",
      "public_key_spki_base64 must be a valid base64-encoded ECDSA P-256 (prime256v1) SPKI public key."
    );
  }
  const fingerprint = createHash("sha256").update(derBuf).digest("hex");
  return { derBuffer: derBuf, fingerprint };
}

function toComparableScalar(v: unknown): bigint | number | null {
  if (typeof v === "bigint") return v;
  if (typeof v === "number" && Number.isFinite(v)) {
    return Number.isSafeInteger(v) ? BigInt(v) : v;
  }
  if (typeof v === "string" && /^-?\d+$/.test(v.trim())) {
    return BigInt(v.trim());
  }
  return null;
}

function compareScalars(a: unknown, b: unknown): number | null {
  const ca = toComparableScalar(a);
  const cb = toComparableScalar(b);
  if (ca === null || cb === null) return null;
  if (typeof ca === "bigint" && typeof cb === "number") return compareBigIntToFraction(ca, cb);
  if (typeof ca === "number" && typeof cb === "bigint") return -compareBigIntToFraction(cb, ca);
  return ca < cb ? -1 : ca > cb ? 1 : 0;
}

// toComparableScalar leaves only non-integers as numbers here (unsafe integers are rejected earlier),
// so a BigInt never equals one and Number(bigint) is never needed.
function compareBigIntToFraction(i: bigint, f: number): number {
  return i > BigInt(Math.floor(f)) ? 1 : -1;
}

// An integer outside the safe range has already lost digits while being parsed: reject, never compare.
function assertSafeNumbers(value: unknown, label: string): void {
  if (typeof value === "number") {
    if (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value))) {
      throw new UniversalFoundationError(
        422,
        "VALIDATION_FAILED",
        `${label} contains an integer outside the safe range; send large integers as strings.`
      );
    }
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const item of Object.values(value)) assertSafeNumbers(item, label);
  }
}

// requireLeafOperands is for newly written rules; stored rules keep their previous evaluation.
function validateAstStructure(
  node: AstNode,
  requireLeafOperands = false,
  depth = 0,
  budget: { count: number } = { count: 0 }
): void {
  if (depth > 10) {
    throw new UniversalFoundationError(422, "VALIDATION_FAILED", "Declarative rule AST exceeds max depth (10).");
  }
  budget.count += 1;
  if (budget.count > 64) {
    throw new UniversalFoundationError(422, "VALIDATION_FAILED", "Declarative rule AST exceeds max node count (64).");
  }
  if (node.op === "AND" || node.op === "OR") {
    if (!node.children || node.children.length === 0) {
      throw new UniversalFoundationError(422, "VALIDATION_FAILED", `${node.op} operator requires at least one child node.`);
    }
    for (const child of node.children) {
      validateAstStructure(child, requireLeafOperands, depth + 1, budget);
    }
  } else if (node.op === "NOT") {
    if (!node.children || node.children.length !== 1 || !node.children[0]) {
      throw new UniversalFoundationError(422, "VALIDATION_FAILED", "NOT operator requires exactly one child node.");
    }
    validateAstStructure(node.children[0], requireLeafOperands, depth + 1, budget);
  } else if (
    requireLeafOperands &&
    (typeof node.field !== "string" || node.field.trim().length === 0 || node.value === undefined)
  ) {
    throw new UniversalFoundationError(422, "VALIDATION_FAILED", `${node.op} operator requires a non-empty field and value.`);
  }
}

function validateNewRuleAst(ast: AstNode): void {
  validateAstStructure(ast, true);
  assertSafeNumbers(ast, "ast_expression");
}

// Every input is checked before the first rule runs.
function assertEvaluableRules(
  rules: readonly { readonly rule_code: string; readonly ast_expression: unknown }[],
  contextData: Record<string, unknown>
): void {
  assertSafeNumbers(contextData, "context_data");
  for (const rule of rules) assertSafeNumbers(rule.ast_expression, `Rule ${rule.rule_code}`);
}

export function evalAstNode(
  node: AstNode,
  context: Record<string, unknown>,
  depth = 0
): boolean {
  if (depth === 0) {
    validateAstStructure(node);
    assertSafeNumbers(node, "ast_expression");
    assertSafeNumbers(context, "context_data");
  }
  switch (node.op) {
    case "AND": {
      return (node.children ?? []).every((child) => evalAstNode(child, context, depth + 1));
    }
    case "OR": {
      return (node.children ?? []).some((child) => evalAstNode(child, context, depth + 1));
    }
    case "NOT": {
      const child = node.children?.[0];
      return child ? !evalAstNode(child, context, depth + 1) : false;
    }
    case "EQ": {
      if (!node.field || !Object.hasOwn(context, node.field)) return false;
      const val = context[node.field];
      if (val === node.value) return true;
      return compareScalars(val, node.value) === 0;
    }
    case "NEQ": {
      if (!node.field || !Object.hasOwn(context, node.field)) return false;
      const val = context[node.field];
      const cmp = compareScalars(val, node.value);
      return cmp !== null ? cmp !== 0 : val !== node.value;
    }
    case "GT": {
      if (!node.field || !Object.hasOwn(context, node.field)) return false;
      const cmp = compareScalars(context[node.field], node.value);
      return cmp !== null ? cmp > 0 : false;
    }
    case "GTE": {
      if (!node.field || !Object.hasOwn(context, node.field)) return false;
      const cmp = compareScalars(context[node.field], node.value);
      return cmp !== null ? cmp >= 0 : false;
    }
    case "LT": {
      if (!node.field || !Object.hasOwn(context, node.field)) return false;
      const cmp = compareScalars(context[node.field], node.value);
      return cmp !== null ? cmp < 0 : false;
    }
    case "LTE": {
      if (!node.field || !Object.hasOwn(context, node.field)) return false;
      const cmp = compareScalars(context[node.field], node.value);
      return cmp !== null ? cmp <= 0 : false;
    }
    case "IN":
      return node.field && Object.hasOwn(context, node.field) && Array.isArray(node.value)
        ? (node.value as unknown[]).some(
            (item) => item === context[node.field!] || compareScalars(context[node.field!], item) === 0
          )
        : false;
    case "NOT_IN":
      return node.field && Object.hasOwn(context, node.field) && Array.isArray(node.value)
        ? !(node.value as unknown[]).some(
            (item) => item === context[node.field!] || compareScalars(context[node.field!], item) === 0
          )
        : false;
    default:
      return false;
  }
}

function validateConfigValueType(payload: PutConfigurationEntryPayload): void {
  const v = payload.config_value;
  switch (payload.value_type) {
    case "string":
      if (typeof v !== "string") {
        throw new UniversalFoundationError(422, "VALIDATION_FAILED", "config_value must be a string.");
      }
      break;
    case "integer":
      if (typeof v !== "number" || !Number.isInteger(v)) {
        throw new UniversalFoundationError(422, "VALIDATION_FAILED", "config_value must be an integer.");
      }
      break;
    case "bigint":
      if (typeof v !== "string" || !/^-?\d+$/.test(v)) {
        throw new UniversalFoundationError(422, "VALIDATION_FAILED", "config_value must be a decimal integer string for bigint.");
      }
      break;
    case "boolean":
      if (typeof v !== "boolean") {
        throw new UniversalFoundationError(422, "VALIDATION_FAILED", "config_value must be a boolean.");
      }
      break;
    case "currency_code":
      if (typeof v !== "string" || !/^[A-Z]{3,10}$/.test(v)) {
        throw new UniversalFoundationError(422, "VALIDATION_FAILED", "config_value must be an uppercase ISO-4217 code.");
      }
      break;
    case "json":
      if (v === undefined) {
        throw new UniversalFoundationError(422, "VALIDATION_FAILED", "config_value is required for json type.");
      }
      break;
  }
}

function maskConfigEntry(entry: ConfigurationEntryResponse): ConfigurationEntryResponse {
  if (!entry.is_secret) return entry;
  return { ...entry, config_value: "***MASKED***" };
}

function toIsoString(val: unknown): string {
  if (val instanceof Date) return val.toISOString();
  return typeof val === "string" ? val : new Date().toISOString();
}

function toNullableIsoString(val: unknown): string | null {
  if (val === null || val === undefined) return null;
  if (val instanceof Date) return val.toISOString();
  return typeof val === "string" ? val : null;
}

function mapCustomFieldTypedValues(
  dataType: CustomFieldDefResponse["data_type"],
  enumOptions: readonly string[],
  rawValue: unknown
): {
  textValue: string | null;
  integerValue: number | null;
  bigintValue: string | null;
  booleanValue: boolean | null;
  dateValue: string | null;
  timestampValue: string | null;
} {
  if (rawValue === null) {
    return {
      textValue: null,
      integerValue: null,
      bigintValue: null,
      booleanValue: null,
      dateValue: null,
      timestampValue: null,
    };
  }
  switch (dataType) {
    case "text":
      if (typeof rawValue !== "string") {
        throw new UniversalFoundationError(422, "VALIDATION_FAILED", "Custom field requires a text string value.");
      }
      return { textValue: rawValue, integerValue: null, bigintValue: null, booleanValue: null, dateValue: null, timestampValue: null };
    case "enum": {
      if (typeof rawValue !== "string" || !enumOptions.includes(rawValue)) {
        throw new UniversalFoundationError(422, "VALIDATION_FAILED", `Custom field value must be one of enum_options: ${enumOptions.join(", ")}`);
      }
      return { textValue: rawValue, integerValue: null, bigintValue: null, booleanValue: null, dateValue: null, timestampValue: null };
    }
    case "integer":
      if (typeof rawValue !== "number" || !Number.isInteger(rawValue) || rawValue < -2147483648 || rawValue > 2147483647) {
        throw new UniversalFoundationError(422, "VALIDATION_FAILED", "Custom field requires a 32-bit integer value.");
      }
      return { textValue: null, integerValue: rawValue, bigintValue: null, booleanValue: null, dateValue: null, timestampValue: null };
    case "bigint": {
      const str = typeof rawValue === "number" && Number.isInteger(rawValue) ? String(rawValue) : String(rawValue);
      if (!/^-?\d+$/.test(str)) {
        throw new UniversalFoundationError(422, "VALIDATION_FAILED", "Custom field requires a bigint integer string.");
      }
      return { textValue: null, integerValue: null, bigintValue: str, booleanValue: null, dateValue: null, timestampValue: null };
    }
    case "boolean":
      if (typeof rawValue !== "boolean") {
        throw new UniversalFoundationError(422, "VALIDATION_FAILED", "Custom field requires a boolean value.");
      }
      return { textValue: null, integerValue: null, bigintValue: null, booleanValue: rawValue, dateValue: null, timestampValue: null };
    case "date":
      if (typeof rawValue !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(rawValue)) {
        throw new UniversalFoundationError(422, "VALIDATION_FAILED", "Custom field requires YYYY-MM-DD date string.");
      }
      return { textValue: null, integerValue: null, bigintValue: null, booleanValue: null, dateValue: rawValue, timestampValue: null };
    case "timestamp":
      if (typeof rawValue !== "string" || Number.isNaN(Date.parse(rawValue))) {
        throw new UniversalFoundationError(422, "VALIDATION_FAILED", "Custom field requires valid ISO-8601 timestamp string.");
      }
      return { textValue: null, integerValue: null, bigintValue: null, booleanValue: null, dateValue: null, timestampValue: rawValue };
  }
}

async function appendUniversalAudit(
  tx: SqlExecutor,
  params: {
    readonly accountingEntityId: string;
    readonly siteId?: string | null;
    readonly actorPrincipalId: string;
    readonly auditCtx?: UniversalAuditContext | undefined;
    readonly action: string;
    readonly entityTable: string;
    readonly entityId: string;
    readonly documentNumber?: string | null;
    readonly summary: string;
  }
): Promise<void> {
  const actorName = params.auditCtx?.actorName ?? "System";
  const actorRole = params.auditCtx?.actorRole ?? "owner";
  const requestId = params.auditCtx?.requestId ?? `req_${randomBytes(6).toString("hex")}`;
  await tx.query(
    `SELECT public.fn_append_audit_log($1::uuid,$2::uuid,$3::uuid,$4::text,$5::text,$6::text,$7::text,$8::uuid,$9::text,$10::text,$11::text)`,
    [
      params.accountingEntityId,
      params.siteId ?? null,
      params.actorPrincipalId,
      actorName,
      actorRole,
      params.action,
      params.entityTable,
      params.entityId,
      params.documentNumber ?? null,
      params.summary,
      requestId,
    ]
  );
}

// =============================================================================
// Real PostgreSQL Repository (`SET LOCAL ROLE mizan_app` + `FORCE RLS`)
// =============================================================================

export function createPgUniversalFoundationRepository(runner: PgSessionRunner): UniversalFoundationPort {
  async function withUniversalTx<T>(
    opts: {
      readonly accountingEntityId?: string | null;
      readonly workspaceId?: string | null;
      readonly principalId?: string | null;
      readonly firebaseUid?: string | null;
    },
    fn: (tx: SqlExecutor) => Promise<T>
  ): Promise<T> {
    return runner.withTransaction(async (tx) => {
      await tx.query("SET LOCAL ROLE mizan_app");
      // The 0033 quota policy evaluates date_trunc('month', now()) in the session zone.
      await tx.query("SET LOCAL TimeZone = 'UTC'");
      if (opts.accountingEntityId) {
        await tx.query("SELECT set_config('app.accounting_entity_id', $1, true)", [opts.accountingEntityId]);
      }
      if (opts.workspaceId) {
        await tx.query("SELECT set_config('app.workspace_id', $1, true)", [opts.workspaceId]);
      }
      if (opts.principalId) {
        await tx.query("SELECT set_config('app.principal_id', $1, true)", [opts.principalId]);
      }
      if (opts.firebaseUid) {
        await tx.query("SELECT set_config('app.firebase_uid', $1, true)", [opts.firebaseUid]);
      }
      return fn(tx);
    });
  }

  const RESERVATION_ELAPSED = Symbol("reservation-elapsed");

  /** An inactive membership leaves the signed context without this entity (0034). */
  async function assertActiveDeviceMembership(tx: SqlExecutor, accountingEntityId: string): Promise<void> {
    await tx.query("SELECT set_config('app.accounting_entity_id', $1, true)", [accountingEntityId]);
    const res = await tx.query<{ ae: string | null }>("SELECT public.fn_current_ae_id()::text AS ae");
    if (res.rows[0]?.ae !== accountingEntityId) {
      throw new UniversalFoundationError(403, "FORBIDDEN", "No active membership in the device's accounting entity.");
    }
  }

  async function withQuotaGuard<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (err) {
      if (err instanceof Error && err.message.includes("QUOTA_LIMIT_EXCEEDED")) {
        throw new UniversalFoundationError(503, "QUOTA_EXCEEDED", "Quota limit exceeded.");
      }
      throw err;
    }
  }

  async function ensureAndLockEntityQuotaRow(
    tx: SqlExecutor,
    accountingEntityId: string
  ): Promise<void> {
    await tx.query(
      `INSERT INTO public.entity_quotas (
         accounting_entity_id, plan_code, max_users, max_sites, max_monthly_journal_entries,
         max_storage_bytes, used_storage_bytes, billing_cycle_start, billing_cycle_end
       ) VALUES (
         $1, 'STANDARD', 10, 5, 10000,
         1073741824, 0,
         date_trunc('month', now() AT TIME ZONE 'UTC')::date,
         (date_trunc('month', now() AT TIME ZONE 'UTC') + interval '1 month - 1 day')::date
       )
       ON CONFLICT (accounting_entity_id) DO NOTHING`,
      [accountingEntityId]
    );

    // Serializes reserve/consume per entity.
    await tx.query("SELECT 1 FROM public.entity_quotas WHERE accounting_entity_id = $1 FOR UPDATE", [accountingEntityId]);
  }

  async function computeQuotaStatusInTx(
    tx: SqlExecutor,
    accountingEntityId: string
  ): Promise<QuotaUsageStatusResponse> {
    // Read-only: a missing row reports the STANDARD defaults that the first write will insert.
    const rowRes = await tx.query<{
      plan_code: string;
      max_users: number;
      max_sites: number;
      max_monthly_journal_entries: number;
      max_storage_bytes: string;
      used_storage_bytes: string;
      billing_cycle_start: string;
      billing_cycle_end: string;
    }>(
      `SELECT COALESCE(q.plan_code, 'STANDARD') AS plan_code,
              COALESCE(q.max_users, 10) AS max_users,
              COALESCE(q.max_sites, 5) AS max_sites,
              COALESCE(q.max_monthly_journal_entries, 10000) AS max_monthly_journal_entries,
              COALESCE(q.max_storage_bytes, 1073741824)::text AS max_storage_bytes,
              COALESCE(q.used_storage_bytes, 0)::text AS used_storage_bytes,
              date_trunc('month', now() AT TIME ZONE 'UTC')::date::text AS billing_cycle_start,
              (date_trunc('month', now() AT TIME ZONE 'UTC') + interval '1 month - 1 day')::date::text AS billing_cycle_end
       FROM (SELECT $1::uuid AS ae) e
       LEFT JOIN public.entity_quotas q ON q.accounting_entity_id = e.ae`,
      [accountingEntityId]
    );
    const q = rowRes.rows[0]!;

    // Optional API_CALL override from configuration_entries
    const apiCfgRes = await tx.query<{ config_value: unknown }>(
      `SELECT config_value
       FROM public.configuration_entries
       WHERE accounting_entity_id = $1
         AND scope_type = 'ACCOUNTING_ENTITY'
         AND config_namespace = 'quotas'
         AND config_key = 'max_monthly_api_calls'
         AND effective_from_utc <= now()
       LIMIT 1`,
      [accountingEntityId]
    );
    const rawApiLimit = apiCfgRes.rows[0]?.config_value;
    const defaultApiLimit = q.plan_code.toUpperCase() === "ENTERPRISE" ? "1000000" : "100000";
    const apiLimit =
      typeof rawApiLimit === "string" && /^[1-9]\d*$/.test(rawApiLimit)
        ? rawApiLimit
        : typeof rawApiLimit === "number" && Number.isInteger(rawApiLimit) && rawApiLimit > 0
        ? String(rawApiLimit)
        : defaultApiLimit;

    const ledgerRes = await tx.query<{ resource_type: QuotaResourceType; total_used: string }>(
      `SELECT resource_type, GREATEST(0, COALESCE(SUM(delta_amount), 0))::text AS total_used
       FROM public.quota_usage_ledger
       WHERE accounting_entity_id = $1
         AND (
           resource_type NOT IN ('JOURNAL_ENTRY', 'API_CALL')
           OR recorded_at_utc >= (date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')
         )
       GROUP BY resource_type`,
      [accountingEntityId]
    );
    const usedByType = new Map<QuotaResourceType, bigint>();
    for (const r of ledgerRes.rows) {
      usedByType.set(r.resource_type, BigInt(r.total_used));
    }

    const resvRes = await tx.query<{ resource_type: QuotaResourceType; total_reserved: string }>(
      `SELECT resource_type, COALESCE(SUM(reserved_amount), 0)::text AS total_reserved
       FROM public.quota_reservations
       WHERE accounting_entity_id = $1
         AND status = 'ACTIVE'
         AND expires_at_utc > now()
       GROUP BY resource_type`,
      [accountingEntityId]
    );
    const reservedByType = new Map<QuotaResourceType, bigint>();
    for (const r of resvRes.rows) {
      reservedByType.set(r.resource_type, BigInt(r.total_reserved));
    }

    const limits: Record<QuotaResourceType, bigint> = {
      JOURNAL_ENTRY: BigInt(q.max_monthly_journal_entries),
      STORAGE_BYTES: BigInt(q.max_storage_bytes),
      USER_SEAT: BigInt(q.max_users),
      SITE_SEAT: BigInt(q.max_sites),
      API_CALL: BigInt(apiLimit),
    };

    const storageUsed =
      BigInt(q.used_storage_bytes) > (usedByType.get("STORAGE_BYTES") ?? 0n)
        ? BigInt(q.used_storage_bytes)
        : (usedByType.get("STORAGE_BYTES") ?? 0n);

    const buildEntry = (rt: QuotaResourceType) => {
      const limit = limits[rt];
      const used = rt === "STORAGE_BYTES" ? storageUsed : (usedByType.get(rt) ?? 0n);
      const reserved = reservedByType.get(rt) ?? 0n;
      const available = limit - used - reserved;
      return {
        limit: limit.toString(),
        used: used.toString(),
        reserved: reserved.toString(),
        available: (available > 0n ? available : 0n).toString(),
      };
    };

    return {
      accounting_entity_id: accountingEntityId,
      plan_code: q.plan_code,
      resources: {
        JOURNAL_ENTRY: buildEntry("JOURNAL_ENTRY"),
        STORAGE_BYTES: buildEntry("STORAGE_BYTES"),
        USER_SEAT: buildEntry("USER_SEAT"),
        SITE_SEAT: buildEntry("SITE_SEAT"),
        API_CALL: buildEntry("API_CALL"),
      },
      billing_cycle_start: q.billing_cycle_start.slice(0, 10),
      billing_cycle_end: q.billing_cycle_end.slice(0, 10),
    };
  }

  function mapPgConfigRow(r: {
    id: string;
    scope_type: ConfigurationEntryResponse["scope_type"];
    workspace_id: string | null;
    accounting_entity_id: string | null;
    site_id: string | null;
    config_namespace: string;
    config_key: string;
    config_value: unknown;
    value_type: ConfigurationEntryResponse["value_type"];
    is_secret: boolean;
    effective_from_utc: unknown;
    updated_by_principal_id: string | null;
    created_at_utc: unknown;
    updated_at_utc: unknown;
  }): ConfigurationEntryResponse {
    return maskConfigEntry({
      id: r.id,
      scope_type: r.scope_type,
      workspace_id: r.workspace_id,
      accounting_entity_id: r.accounting_entity_id,
      site_id: r.site_id,
      config_namespace: r.config_namespace,
      config_key: r.config_key,
      config_value: r.config_value,
      value_type: r.value_type,
      is_secret: r.is_secret,
      effective_from_utc: toIsoString(r.effective_from_utc),
      updated_by_principal_id: r.updated_by_principal_id,
      created_at_utc: toIsoString(r.created_at_utc),
      updated_at_utc: toIsoString(r.updated_at_utc),
    });
  }

  return {
    async getUniversalCatalog(accountingEntityId, actorRolePermissions) {
      return withUniversalTx({ accountingEntityId }, async (tx) => {
        const regRes = await tx.query<{
          functional_module_id: number;
          module_code: string;
          name_en: string;
          name_ar: string;
          execution_wave: UniversalModuleRuntimeStatus["execution_wave"];
          release_target: string;
          canonical_path: string;
          required_read_permission: string;
          dependencies: unknown;
          is_implemented: boolean;
        }>(
          `SELECT functional_module_id, module_code, name_en, name_ar, execution_wave,
                  release_target, canonical_path, required_read_permission, dependencies, is_implemented
           FROM public.universal_modules_registry
           ORDER BY functional_module_id ASC`
        );
        if (regRes.rows.length !== 60) {
          throw new UniversalFoundationError(
            500,
            "CATALOG_CORRUPT",
            `Expected 60 rows in universal_modules_registry, got ${regRes.rows.length}.`
          );
        }

        const aeRes = await tx.query<{
          workspace_id: string | null;
          feature_flags: Record<string, unknown> | null;
        }>(
          `SELECT workspace_id, feature_flags FROM public.accounting_entities WHERE id = $1`,
          [accountingEntityId]
        );
        const workspaceId = aeRes.rows[0]?.workspace_id ?? null;
        const featureFlags = aeRes.rows[0]?.feature_flags ?? {};

        const modConfigRes = await tx.query<{
          scope_type: string;
          config_key: string;
          config_value: unknown;
        }>(
          `SELECT scope_type, config_key, config_value
           FROM public.configuration_entries
           WHERE config_namespace = 'modules'
             AND (
               scope_type = 'PLATFORM'
               OR ($1::uuid IS NOT NULL AND scope_type = 'WORKSPACE' AND workspace_id = $1)
               OR (scope_type = 'ACCOUNTING_ENTITY' AND accounting_entity_id = $2)
             )
           ORDER BY CASE scope_type
             WHEN 'PLATFORM' THEN 1
             WHEN 'WORKSPACE' THEN 2
             WHEN 'ACCOUNTING_ENTITY' THEN 3
             ELSE 0
           END ASC`,
          [workspaceId, accountingEntityId]
        );
        const modEnabledOverride = new Map<string, boolean>();
        const modReleasedOverride = new Map<string, boolean>();
        const waveReleasedOverride = new Map<string, boolean>();
        for (const cRow of modConfigRes.rows) {
          if (typeof cRow.config_value !== "boolean") continue;
          const enabledMatch = /^(m\d{2})\.enabled$/i.exec(cRow.config_key);
          if (enabledMatch?.[1]) {
            modEnabledOverride.set(enabledMatch[1].toUpperCase(), cRow.config_value);
            continue;
          }
          const modRelMatch = /^(m\d{2})\.released$/i.exec(cRow.config_key);
          if (modRelMatch?.[1]) {
            modReleasedOverride.set(modRelMatch[1].toUpperCase(), cRow.config_value);
            continue;
          }
          const waveRelMatch = /^(e[1-5])\.released$/i.exec(cRow.config_key);
          if (waveRelMatch?.[1]) {
            waveReleasedOverride.set(waveRelMatch[1].toUpperCase(), cRow.config_value);
          }
        }

        // Read-only quota check (non-mutating; standalone entities without quota rows default true)
        const existingQuotaRow = await tx.query<{ id: string }>(
          `SELECT id FROM public.entity_quotas WHERE accounting_entity_id = $1 LIMIT 1`,
          [accountingEntityId]
        );
        const quotaStatus =
          existingQuotaRow.rows.length > 0
            ? await computeQuotaStatusInTx(tx, accountingEntityId)
            : null;

        const entRes = await tx.query<{
          module_code: string;
          status: string;
          effective_from_utc: unknown;
          effective_until_utc: unknown;
        }>(
          `SELECT module_code, status, effective_from_utc, effective_until_utc
           FROM public.entity_module_entitlements
           WHERE accounting_entity_id = $1`,
          [accountingEntityId]
        );
        const entitlementMap = new Map<string, boolean>();
        const nowMs = Date.now();
        for (const eRow of entRes.rows) {
          const fromMs = Date.parse(toIsoString(eRow.effective_from_utc));
          const untilIso = toNullableIsoString(eRow.effective_until_utc);
          const untilMs = untilIso ? Date.parse(untilIso) : null;
          const isEntitled =
            eRow.status === "ENABLED" &&
            fromMs <= nowMs &&
            (untilMs === null || untilMs > nowMs);
          entitlementMap.set(eRow.module_code, isEntitled);
        }

        const modules: UniversalModuleRuntimeStatus[] = regRes.rows.map((row) => ({
          functional_module_id: row.functional_module_id,
          module_code: row.module_code,
          name_en: row.name_en,
          name_ar: row.name_ar,
          execution_wave: row.execution_wave,
          release_target: row.release_target,
          canonical_path: row.canonical_path,
          required_read_permission: row.required_read_permission,
          dependencies: Array.isArray(row.dependencies) ? row.dependencies.map(String) : [],
          implemented: row.is_implemented,
          enabled: isModuleEnabledByFlags(
            row.module_code,
            featureFlags,
            modEnabledOverride.get(row.module_code)
          ),
          entitled: entitlementMap.has(row.module_code)
            ? Boolean(entitlementMap.get(row.module_code))
            : row.is_implemented,
          authorized: actorRolePermissions.has(row.required_read_permission),
          released:
            modReleasedOverride.get(row.module_code) ??
            waveReleasedOverride.get(row.execution_wave) ??
            row.is_implemented,
          quota_available: computeModuleQuotaAvailable(
            row.module_code,
            quotaStatus ? quotaStatus.resources : null
          ),
        }));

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
      });
    },

    async setModuleEntitlement() {
      throw entitlementWriteForbidden();
    },

    async putConfiguration(accountingEntityId, workspaceId, payload, actorPrincipalId, auditCtx) {
      if (payload.scope_type === "PLATFORM") {
        throw new UniversalFoundationError(
          403,
          "FORBIDDEN",
          "Tenant owners and users cannot modify PLATFORM scope configuration"
        );
      }
      if (payload.scope_type === "SITE" && !payload.site_id) {
        throw new UniversalFoundationError(422, "VALIDATION_FAILED", "site_id is required when scope_type = SITE.");
      }
      assertTenantWritableConfig(payload.config_namespace, payload.config_key);
      validateConfigValueType(payload);

      return withUniversalTx(
        { accountingEntityId, workspaceId, principalId: actorPrincipalId },
        async (tx) => {
          if (payload.scope_type === "SITE" && payload.site_id) {
            const siteRes = await tx.query<{ is_active: boolean }>(
              `SELECT is_active FROM public.sites WHERE id = $1 AND accounting_entity_id = $2 FOR SHARE`,
              [payload.site_id, accountingEntityId]
            );
            if (!siteRes.rows[0]) {
              throw new UniversalFoundationError(
                404,
                "NOT_FOUND",
                "Site does not exist in this accounting entity."
              );
            }
            if (!siteRes.rows[0].is_active) {
              throw new UniversalFoundationError(
                409,
                "SITE_INACTIVE",
                "Referenced site is inactive."
              );
            }
          }

          const effectiveFrom = payload.effective_from_utc ?? new Date().toISOString();
          const serializedValue = JSON.stringify(payload.config_value);
          let querySql: string;
          let paramsArr: unknown[];

          if (payload.scope_type === "WORKSPACE") {
            querySql = `
              INSERT INTO public.configuration_entries (
                scope_type, workspace_id, accounting_entity_id, site_id,
                config_namespace, config_key, config_value, value_type, is_secret,
                effective_from_utc, updated_by_principal_id
              ) VALUES ('WORKSPACE', $1, NULL, NULL, $2, $3, $4::jsonb, $5, $6, $7::timestamptz, $8)
              ON CONFLICT (workspace_id, config_namespace, config_key) WHERE scope_type = 'WORKSPACE'
              DO UPDATE SET
                config_value = EXCLUDED.config_value,
                value_type = EXCLUDED.value_type,
                is_secret = EXCLUDED.is_secret,
                effective_from_utc = EXCLUDED.effective_from_utc,
                updated_by_principal_id = EXCLUDED.updated_by_principal_id,
                updated_at_utc = now()
              RETURNING *`;
            paramsArr = [
              workspaceId,
              payload.config_namespace,
              payload.config_key,
              serializedValue,
              payload.value_type,
              payload.is_secret,
              effectiveFrom,
              actorPrincipalId,
            ];
          } else if (payload.scope_type === "SITE") {
            querySql = `
              INSERT INTO public.configuration_entries (
                scope_type, workspace_id, accounting_entity_id, site_id,
                config_namespace, config_key, config_value, value_type, is_secret,
                effective_from_utc, updated_by_principal_id
              ) VALUES ('SITE', NULL, $1, $2, $3, $4, $5::jsonb, $6, $7, $8::timestamptz, $9)
              ON CONFLICT (site_id, config_namespace, config_key) WHERE scope_type = 'SITE'
              DO UPDATE SET
                config_value = EXCLUDED.config_value,
                value_type = EXCLUDED.value_type,
                is_secret = EXCLUDED.is_secret,
                effective_from_utc = EXCLUDED.effective_from_utc,
                updated_by_principal_id = EXCLUDED.updated_by_principal_id,
                updated_at_utc = now()
              RETURNING *`;
            paramsArr = [
              accountingEntityId,
              payload.site_id,
              payload.config_namespace,
              payload.config_key,
              serializedValue,
              payload.value_type,
              payload.is_secret,
              effectiveFrom,
              actorPrincipalId,
            ];
          } else {
            querySql = `
              INSERT INTO public.configuration_entries (
                scope_type, workspace_id, accounting_entity_id, site_id,
                config_namespace, config_key, config_value, value_type, is_secret,
                effective_from_utc, updated_by_principal_id
              ) VALUES ('ACCOUNTING_ENTITY', NULL, $1, NULL, $2, $3, $4::jsonb, $5, $6, $7::timestamptz, $8)
              ON CONFLICT (accounting_entity_id, config_namespace, config_key) WHERE scope_type = 'ACCOUNTING_ENTITY'
              DO UPDATE SET
                config_value = EXCLUDED.config_value,
                value_type = EXCLUDED.value_type,
                is_secret = EXCLUDED.is_secret,
                effective_from_utc = EXCLUDED.effective_from_utc,
                updated_by_principal_id = EXCLUDED.updated_by_principal_id,
                updated_at_utc = now()
              RETURNING *`;
            paramsArr = [
              accountingEntityId,
              payload.config_namespace,
              payload.config_key,
              serializedValue,
              payload.value_type,
              payload.is_secret,
              effectiveFrom,
              actorPrincipalId,
            ];
          }

          const res = await tx.query<any>(querySql, paramsArr);
          const row = res.rows[0]!;
          await appendUniversalAudit(tx, {
            accountingEntityId,
            siteId: payload.site_id ?? null,
            actorPrincipalId,
            auditCtx,
            action: "configuration.upsert",
            entityTable: "configuration_entries",
            entityId: row.id,
            documentNumber: `${payload.scope_type}:${payload.config_namespace}.${payload.config_key}`,
            summary: `Updated ${payload.scope_type} config ${payload.config_namespace}.${payload.config_key}`,
          });
          return mapPgConfigRow(row);
        }
      );
    },

    async listConfigurations(accountingEntityId, workspaceId) {
      return withUniversalTx({ accountingEntityId, workspaceId }, async (tx) => {
        const res = await tx.query<any>(
          `SELECT * FROM public.configuration_entries
           WHERE scope_type = 'PLATFORM'
              OR (scope_type = 'WORKSPACE' AND workspace_id = $1)
              OR (scope_type IN ('ACCOUNTING_ENTITY', 'SITE') AND accounting_entity_id = $2)
           ORDER BY
             CASE scope_type
               WHEN 'PLATFORM' THEN 1
               WHEN 'WORKSPACE' THEN 2
               WHEN 'ACCOUNTING_ENTITY' THEN 3
               WHEN 'SITE' THEN 4
             END ASC,
             config_namespace ASC, config_key ASC`,
          [workspaceId, accountingEntityId]
        );
        return res.rows.map(mapPgConfigRow);
      });
    },

    async resolveEffectiveConfig(accountingEntityId, workspaceId, siteId, namespace, key) {
      return withUniversalTx({ accountingEntityId, workspaceId }, async (tx) => {
        const res = await tx.query<{
          scope_type: ConfigurationEntryResponse["scope_type"];
          config_value: unknown;
          value_type: ConfigurationEntryResponse["value_type"];
          is_secret: boolean;
          effective_from_utc: unknown;
        }>(
          `SELECT scope_type, config_value, value_type, is_secret, effective_from_utc
           FROM public.configuration_entries
           WHERE config_namespace = $1
             AND config_key = $2
             AND effective_from_utc <= now()
             AND (
               scope_type = 'PLATFORM'
               OR (scope_type = 'WORKSPACE' AND workspace_id = $3)
               OR (scope_type = 'ACCOUNTING_ENTITY' AND accounting_entity_id = $4)
               OR ($5::uuid IS NOT NULL AND scope_type = 'SITE' AND accounting_entity_id = $4 AND site_id = $5::uuid)
             )
           ORDER BY
             CASE scope_type
               WHEN 'SITE' THEN 1
               WHEN 'ACCOUNTING_ENTITY' THEN 2
               WHEN 'WORKSPACE' THEN 3
               WHEN 'PLATFORM' THEN 4
             END ASC
           LIMIT 1`,
          [namespace, key, workspaceId, accountingEntityId, siteId]
        );
        const hit = res.rows[0];
        if (!hit) {
          throw new UniversalFoundationError(
            404,
            "CONFIG_NOT_FOUND",
            `Configuration ${namespace}.${key} not found across all inheritance scopes`
          );
        }
        return {
          accounting_entity_id: accountingEntityId,
          config_namespace: namespace,
          config_key: key,
          effective_value: hit.is_secret ? "***MASKED***" : hit.config_value,
          value_type: hit.value_type,
          resolved_scope: hit.scope_type,
          effective_from_utc: toIsoString(hit.effective_from_utc),
        };
      });
    },

    async reserveQuota(accountingEntityId, payload, idempotencyKey, actorPrincipalId, auditCtx) {
      return withUniversalTx({ accountingEntityId, principalId: actorPrincipalId }, async (tx) => {
        await ensureAndLockEntityQuotaRow(tx, accountingEntityId);
        const existingRes = await tx.query<{
          id: string;
          accounting_entity_id: string;
          resource_type: QuotaResourceType;
          reserved_amount: string;
          status: QuotaReservationResponse["status"];
          idempotency_key: string;
          expires_at_utc: unknown;
          created_at_utc: unknown;
          ttl_seconds: number;
        }>(
          `SELECT id, accounting_entity_id, resource_type, reserved_amount::text, status,
                  idempotency_key, expires_at_utc, created_at_utc,
                  EXTRACT(EPOCH FROM (expires_at_utc - created_at_utc))::int AS ttl_seconds
           FROM public.quota_reservations
           WHERE accounting_entity_id = $1 AND idempotency_key = $2`,
          [accountingEntityId, idempotencyKey]
        );
        const existing = existingRes.rows[0];
        if (existing) {
          if (
            existing.resource_type !== payload.resource_type ||
            existing.reserved_amount !== payload.reserved_amount ||
            existing.ttl_seconds !== payload.ttl_seconds
          ) {
            throw new UniversalFoundationError(
              409,
              "CONFLICT",
              "Idempotency-Key already used with different quota reservation parameters."
            );
          }
          return {
            id: existing.id,
            accounting_entity_id: existing.accounting_entity_id,
            resource_type: existing.resource_type,
            reserved_amount: existing.reserved_amount,
            status: existing.status,
            idempotency_key: existing.idempotency_key,
            expires_at_utc: toIsoString(existing.expires_at_utc),
            created_at_utc: toIsoString(existing.created_at_utc),
          };
        }

        const status = await computeQuotaStatusInTx(tx, accountingEntityId);
        const resStatus = status.resources[payload.resource_type];
        if (!resStatus || BigInt(payload.reserved_amount) > BigInt(resStatus.available)) {
          throw new UniversalFoundationError(
            503,
            "QUOTA_EXCEEDED",
            `Insufficient quota available for ${payload.resource_type}`
          );
        }

        const insRes = await withQuotaGuard(() => tx.query<{
          id: string;
          accounting_entity_id: string;
          resource_type: QuotaResourceType;
          reserved_amount: string;
          status: QuotaReservationResponse["status"];
          idempotency_key: string;
          expires_at_utc: unknown;
          created_at_utc: unknown;
        }>(
          `INSERT INTO public.quota_reservations (
             accounting_entity_id, resource_type, reserved_amount, status,
             idempotency_key, actor_principal_id, expires_at_utc
           ) VALUES ($1, $2, $3::bigint, 'ACTIVE', $4, $5, now() + make_interval(secs => $6::int))
           RETURNING id, accounting_entity_id, resource_type, reserved_amount::text, status,
                     idempotency_key, expires_at_utc, created_at_utc`,
          [
            accountingEntityId,
            payload.resource_type,
            payload.reserved_amount,
            idempotencyKey,
            actorPrincipalId,
            payload.ttl_seconds,
          ]
        ));
        const created = insRes.rows[0]!;
        await appendUniversalAudit(tx, {
          accountingEntityId,
          actorPrincipalId,
          auditCtx,
          action: "quota.reserve",
          entityTable: "quota_reservations",
          entityId: created.id,
          documentNumber: created.resource_type,
          summary: `Reserved ${created.reserved_amount} units of ${created.resource_type}`,
        });
        return {
          id: created.id,
          accounting_entity_id: created.accounting_entity_id,
          resource_type: created.resource_type,
          reserved_amount: created.reserved_amount,
          status: created.status,
          idempotency_key: created.idempotency_key,
          expires_at_utc: toIsoString(created.expires_at_utc),
          created_at_utc: toIsoString(created.created_at_utc),
        };
      });
    },

    async consumeQuota(accountingEntityId, payload, idempotencyKey, actorPrincipalId, auditCtx) {
      const outcome = await withUniversalTx({ accountingEntityId, principalId: actorPrincipalId }, async (tx) => {
        await ensureAndLockEntityQuotaRow(tx, accountingEntityId);
        const existingRes = await tx.query<{
          resource_type: QuotaResourceType;
          delta_amount: string;
          balance_after: string;
          recorded_at_utc: unknown;
          same_request: boolean;
        }>(
          // The ledger has no reservation column: the reservation consumed by this entry
          // carries the same transaction timestamp.
          `SELECT l.resource_type, l.delta_amount::text, l.balance_after::text, l.recorded_at_utc,
                  (l.reference_document_type IS NOT DISTINCT FROM $3::text
                   AND l.reference_document_id IS NOT DISTINCT FROM $4::uuid
                   AND CASE WHEN $5::uuid IS NULL
                         THEN NOT EXISTS (SELECT 1 FROM public.quota_reservations r
                                          WHERE r.accounting_entity_id = $1 AND r.consumed_at_utc = l.recorded_at_utc)
                         ELSE EXISTS (SELECT 1 FROM public.quota_reservations r
                                      WHERE r.accounting_entity_id = $1 AND r.id = $5::uuid
                                        AND r.consumed_at_utc = l.recorded_at_utc)
                       END) AS same_request
           FROM public.quota_usage_ledger l
           WHERE l.accounting_entity_id = $1 AND l.idempotency_key = $2`,
          [
            accountingEntityId,
            idempotencyKey,
            payload.reference_document_type ?? null,
            payload.reference_document_id ?? null,
            payload.reservation_id ?? null,
          ]
        );
        const existing = existingRes.rows[0];
        if (existing) {
          if (
            existing.resource_type !== payload.resource_type ||
            existing.delta_amount !== payload.delta_amount ||
            !existing.same_request
          ) {
            throw new UniversalFoundationError(
              409,
              "CONFLICT",
              "Idempotency-Key already used with different quota consumption payload."
            );
          }
          return {
            balance_after: existing.balance_after,
            recorded_at_utc: toIsoString(existing.recorded_at_utc),
          };
        }

        const status = await computeQuotaStatusInTx(tx, accountingEntityId);
        const resInfo = status.resources[payload.resource_type];
        const deltaBigInt = BigInt(payload.delta_amount);

        if (payload.reservation_id) {
          const rsvRes = await tx.query<{
            id: string;
            resource_type: QuotaResourceType;
            reserved_amount: string;
            status: string;
            elapsed: boolean;
          }>(
            `SELECT id, resource_type, reserved_amount::text, status, expires_at_utc <= clock_timestamp() AS elapsed
             FROM public.quota_reservations
             WHERE id = $1 AND accounting_entity_id = $2
             FOR UPDATE`,
            [payload.reservation_id, accountingEntityId]
          );
          const rsv = rsvRes.rows[0];
          if (!rsv) {
            throw new UniversalFoundationError(404, "NOT_FOUND", "Quota reservation not found.");
          }
          if (rsv.resource_type !== payload.resource_type) {
            throw new UniversalFoundationError(422, "VALIDATION_FAILED", "Reservation resource_type mismatch.");
          }
          if (rsv.status !== "ACTIVE") {
            throw new UniversalFoundationError(409, "CONFLICT", `Quota reservation is already ${rsv.status}.`);
          }
          if (rsv.elapsed) {
            await tx.query(`UPDATE public.quota_reservations SET status = 'EXPIRED' WHERE id = $1`, [rsv.id]);
            return RESERVATION_ELAPSED; // throwing here would roll the EXPIRED update back
          }
          const reservedAmt = BigInt(rsv.reserved_amount);
          if (deltaBigInt > reservedAmt + BigInt(resInfo.available)) {
            throw new UniversalFoundationError(503, "QUOTA_EXCEEDED", `Insufficient quota available for ${payload.resource_type}`);
          }
          await tx.query(
            `UPDATE public.quota_reservations
             SET status = 'CONSUMED', consumed_at_utc = now()
             WHERE id = $1`,
            [rsv.id]
          );
        } else {
          if (!resInfo || deltaBigInt > BigInt(resInfo.available)) {
            throw new UniversalFoundationError(
              503,
              "QUOTA_EXCEEDED",
              `Insufficient quota available for ${payload.resource_type}`
            );
          }
        }

        // The DB ledger guard (fn_w0a_guard_quota_ledger_insert) checks balance_after against the
        // lifetime sum, not the monthly "used" figure.
        const priorRes = await tx.query<{ prior: string }>(
          `SELECT GREATEST(0, COALESCE(SUM(delta_amount), 0))::text AS prior
           FROM public.quota_usage_ledger
           WHERE accounting_entity_id = $1 AND resource_type = $2`,
          [accountingEntityId, payload.resource_type]
        );
        let prior = BigInt(priorRes.rows[0]!.prior);
        if (payload.resource_type === "STORAGE_BYTES" && BigInt(resInfo.used) > prior) {
          prior = BigInt(resInfo.used);
        }
        const balanceAfter = prior + deltaBigInt;

        const insRes = await withQuotaGuard(() => tx.query<{
          id: string;
          balance_after: string;
          recorded_at_utc: unknown;
        }>(
          `INSERT INTO public.quota_usage_ledger (
             accounting_entity_id, resource_type, delta_amount, balance_after,
             operation_type, idempotency_key, actor_principal_id,
             reference_document_type, reference_document_id
           ) VALUES ($1, $2, $3::bigint, $4::bigint, 'CONSUME', $5, $6, $7, $8)
           RETURNING id, balance_after::text, recorded_at_utc`,
          [
            accountingEntityId,
            payload.resource_type,
            payload.delta_amount,
            balanceAfter.toString(),
            idempotencyKey,
            actorPrincipalId,
            payload.reference_document_type ?? null,
            payload.reference_document_id ?? null,
          ]
        ));
        const row = insRes.rows[0]!;

        if (payload.resource_type === "STORAGE_BYTES") {
          await tx.query(
            `UPDATE public.entity_quotas
             SET used_storage_bytes = $2::bigint, updated_at_utc = now()
             WHERE accounting_entity_id = $1`,
            [accountingEntityId, balanceAfter.toString()]
          );
        }

        await appendUniversalAudit(tx, {
          accountingEntityId,
          actorPrincipalId,
          auditCtx,
          action: "quota.consume",
          entityTable: "quota_usage_ledger",
          entityId: row.id,
          documentNumber: payload.resource_type,
          summary: `Consumed ${payload.delta_amount} of ${payload.resource_type} (balance_after=${row.balance_after})`,
        });

        return {
          balance_after: row.balance_after,
          recorded_at_utc: toIsoString(row.recorded_at_utc),
        };
      });
      if (outcome === RESERVATION_ELAPSED) {
        throw new UniversalFoundationError(409, "CONFLICT", "Quota reservation has expired.");
      }
      return outcome;
    },

    async releaseQuota(accountingEntityId, reservationId, actorPrincipalId, auditCtx) {
      const outcome = await withUniversalTx({ accountingEntityId, principalId: actorPrincipalId }, async (tx) => {
        const res = await tx.query<{ id: string; status: string; resource_type: string; reserved_amount: string; elapsed: boolean }>(
          `SELECT id, status, resource_type, reserved_amount::text, expires_at_utc <= clock_timestamp() AS elapsed
           FROM public.quota_reservations
           WHERE id = $1 AND accounting_entity_id = $2
           FOR UPDATE`,
          [reservationId, accountingEntityId]
        );
        const rsv = res.rows[0];
        if (!rsv) {
          throw new UniversalFoundationError(404, "NOT_FOUND", "Reservation not found");
        }
        if (rsv.status === "RELEASED") {
          return { released: true }; // replay: no second write or audit event
        }
        if (rsv.status !== "ACTIVE") {
          throw new UniversalFoundationError(409, "CONFLICT", `Reservation is already ${rsv.status}`);
        }
        if (rsv.elapsed) {
          await tx.query(`UPDATE public.quota_reservations SET status = 'EXPIRED' WHERE id = $1`, [reservationId]);
          return RESERVATION_ELAPSED;
        }
        await tx.query(
          `UPDATE public.quota_reservations
           SET status = 'RELEASED', released_at_utc = now()
           WHERE id = $1`,
          [reservationId]
        );
        await appendUniversalAudit(tx, {
          accountingEntityId,
          actorPrincipalId,
          auditCtx,
          action: "quota.release",
          entityTable: "quota_reservations",
          entityId: reservationId,
          documentNumber: rsv.resource_type,
          summary: `Released ${rsv.reserved_amount} reserved units of ${rsv.resource_type}`,
        });
        return { released: true };
      });
      if (outcome === RESERVATION_ELAPSED) {
        throw new UniversalFoundationError(409, "CONFLICT", "Reservation is already EXPIRED");
      }
      return outcome;
    },

    async getQuotaStatus(accountingEntityId) {
      return withUniversalTx({ accountingEntityId }, async (tx) =>
        computeQuotaStatusInTx(tx, accountingEntityId)
      );
    },

    async createCustomFieldDef(accountingEntityId, payload, actorPrincipalId, auditCtx) {
      if (payload.data_type === "enum" && payload.enum_options.length === 0) {
        throw new UniversalFoundationError(422, "VALIDATION_FAILED", "enum_options must be non-empty when data_type = 'enum'.");
      }
      return withUniversalTx({ accountingEntityId, principalId: actorPrincipalId }, async (tx) => {
        const existing = await tx.query<{ id: string }>(
          `SELECT id FROM public.custom_field_definitions
           WHERE accounting_entity_id = $1 AND target_entity_type = $2 AND field_key = $3`,
          [accountingEntityId, payload.target_entity_type, payload.field_key]
        );
        if (existing.rows[0]) {
          throw new UniversalFoundationError(
            409,
            "CONFLICT",
            `Custom field ${payload.field_key} already exists on ${payload.target_entity_type}`
          );
        }

        const res = await tx.query<any>(
          `INSERT INTO public.custom_field_definitions (
             accounting_entity_id, target_entity_type, field_key,
             field_label_en, field_label_ar, data_type, enum_options,
             is_required, pii_classification, created_by_principal_id
           ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10)
           RETURNING *`,
          [
            accountingEntityId,
            payload.target_entity_type,
            payload.field_key,
            payload.field_label_en,
            payload.field_label_ar,
            payload.data_type,
            JSON.stringify(payload.enum_options),
            payload.is_required,
            payload.pii_classification,
            actorPrincipalId,
          ]
        );
        const row = res.rows[0]!;
        await appendUniversalAudit(tx, {
          accountingEntityId,
          actorPrincipalId,
          auditCtx,
          action: "custom_field.create_def",
          entityTable: "custom_field_definitions",
          entityId: row.id,
          documentNumber: `${row.target_entity_type}.${row.field_key}`,
          summary: `Created custom field '${row.field_key}' (${row.data_type}, PII=${row.pii_classification})`,
        });
        return {
          id: row.id,
          accounting_entity_id: row.accounting_entity_id,
          target_entity_type: row.target_entity_type,
          field_key: row.field_key,
          field_label_en: row.field_label_en,
          field_label_ar: row.field_label_ar,
          data_type: row.data_type,
          enum_options: Array.isArray(row.enum_options) ? row.enum_options : [],
          is_required: row.is_required,
          pii_classification: row.pii_classification,
          version: row.version,
          is_active: row.is_active,
          created_at_utc: toIsoString(row.created_at_utc),
          updated_at_utc: toIsoString(row.updated_at_utc),
        };
      });
    },

    async listCustomFieldDefs(accountingEntityId, targetEntityType) {
      return withUniversalTx({ accountingEntityId }, async (tx) => {
        const res = await tx.query<any>(
          `SELECT * FROM public.custom_field_definitions
           WHERE accounting_entity_id = $1 AND target_entity_type = $2
           ORDER BY created_at_utc ASC`,
          [accountingEntityId, targetEntityType]
        );
        return res.rows.map((row) => ({
          id: row.id,
          accounting_entity_id: row.accounting_entity_id,
          target_entity_type: row.target_entity_type,
          field_key: row.field_key,
          field_label_en: row.field_label_en,
          field_label_ar: row.field_label_ar,
          data_type: row.data_type,
          enum_options: Array.isArray(row.enum_options) ? row.enum_options : [],
          is_required: row.is_required,
          pii_classification: row.pii_classification,
          version: row.version,
          is_active: row.is_active,
          created_at_utc: toIsoString(row.created_at_utc),
          updated_at_utc: toIsoString(row.updated_at_utc),
        }));
      });
    },

    async setCustomFieldValue(accountingEntityId, payload, auditCtx) {
      return withUniversalTx(
        { accountingEntityId, principalId: auditCtx?.principalId ?? null },
        async (tx) => {
          const defRes = await tx.query<any>(
            `SELECT * FROM public.custom_field_definitions
             WHERE accounting_entity_id = $1 AND field_key = $2 AND is_active = true
             ORDER BY created_at_utc ASC
             LIMIT 2`,
            [accountingEntityId, payload.field_key]
          );
          if (defRes.rows.length > 1) {
            throw new UniversalFoundationError(
              409,
              "CONFLICT",
              `Ambiguous custom field key '${payload.field_key}' matches multiple entity types.`
            );
          }
          const def = defRes.rows[0];
          if (!def) {
            throw new UniversalFoundationError(
              404,
              "NOT_FOUND",
              `Custom field definition '${payload.field_key}' not found.`
            );
          }
          if (payload.value === null && def.is_required) {
            throw new UniversalFoundationError(
              422,
              "VALIDATION_FAILED",
              `Custom field '${payload.field_key}' is required and cannot be null.`
            );
          }
          const enumOpts = Array.isArray(def.enum_options) ? def.enum_options.map(String) : [];
          const mapped = mapCustomFieldTypedValues(def.data_type, enumOpts, payload.value);

          const upRes = await tx.query<{ id: string }>(
            `INSERT INTO public.custom_field_values (
               accounting_entity_id, field_definition_id, target_entity_id,
               text_value, integer_value, bigint_value, boolean_value, date_value, timestamp_value
             ) VALUES ($1, $2, $3, $4, $5, $6::bigint, $7, $8::date, $9::timestamptz)
             ON CONFLICT (accounting_entity_id, field_definition_id, target_entity_id)
             DO UPDATE SET
               text_value = EXCLUDED.text_value,
               integer_value = EXCLUDED.integer_value,
               bigint_value = EXCLUDED.bigint_value,
               boolean_value = EXCLUDED.boolean_value,
               date_value = EXCLUDED.date_value,
               timestamp_value = EXCLUDED.timestamp_value,
               updated_at_utc = now()
             RETURNING id`,
            [
              accountingEntityId,
              def.id,
              payload.target_entity_id,
              mapped.textValue,
              mapped.integerValue,
              mapped.bigintValue,
              mapped.booleanValue,
              mapped.dateValue,
              mapped.timestampValue,
            ]
          );

          if (auditCtx && (def.pii_classification === "CONFIDENTIAL" || def.pii_classification === "RESTRICTED_PII")) {
            await appendUniversalAudit(tx, {
              accountingEntityId,
              actorPrincipalId: auditCtx.principalId,
              auditCtx,
              action: "custom_field.set_pii_value",
              entityTable: "custom_field_values",
              entityId: upRes.rows[0]!.id,
              documentNumber: def.field_key,
              summary: `Updated ${def.pii_classification} custom field '${def.field_key}' for target ${payload.target_entity_id}`,
            });
          }

          return { success: true };
        }
      );
    },

    async getCustomFieldValues(accountingEntityId, targetEntityId, includeRestrictedPii = true) {
      return withUniversalTx({ accountingEntityId }, async (tx) => {
        const res = await tx.query<{
          field_key: string;
          data_type: CustomFieldDefResponse["data_type"];
          pii_classification: CustomFieldDefResponse["pii_classification"];
          text_value: string | null;
          integer_value: number | null;
          bigint_value: string | null;
          boolean_value: boolean | null;
          date_value: string | null;
          timestamp_value: unknown;
        }>(
          `SELECT d.field_key, d.data_type, d.pii_classification,
                  v.text_value, v.integer_value, v.bigint_value::text AS bigint_value,
                  v.boolean_value, v.date_value::text AS date_value, v.timestamp_value
           FROM public.custom_field_values v
           JOIN public.custom_field_definitions d
             ON d.id = v.field_definition_id AND d.accounting_entity_id = v.accounting_entity_id
           WHERE v.accounting_entity_id = $1 AND v.target_entity_id = $2`,
          [accountingEntityId, targetEntityId]
        );
        const result: Record<string, unknown> = {};
        for (const r of res.rows) {
          if (
            !includeRestrictedPii &&
            (r.pii_classification === "CONFIDENTIAL" || r.pii_classification === "RESTRICTED_PII")
          ) {
            result[r.field_key] = "***REDACTED***";
            continue;
          }
          switch (r.data_type) {
            case "text":
            case "enum":
              result[r.field_key] = r.text_value;
              break;
            case "integer":
              result[r.field_key] = r.integer_value;
              break;
            case "bigint":
              result[r.field_key] = r.bigint_value;
              break;
            case "boolean":
              result[r.field_key] = r.boolean_value;
              break;
            case "date":
              result[r.field_key] = r.date_value ? r.date_value.slice(0, 10) : null;
              break;
            case "timestamp":
              result[r.field_key] = toNullableIsoString(r.timestamp_value);
              break;
          }
        }
        return result;
      });
    },

    async createDeclarativeRule(accountingEntityId, payload, actorPrincipalId, auditCtx) {
      validateNewRuleAst(payload.ast_expression);
      return withUniversalTx({ accountingEntityId, principalId: actorPrincipalId }, async (tx) => {
        const res = await tx.query<any>(
          `INSERT INTO public.declarative_rules (
             accounting_entity_id, rule_code, rule_name_en, rule_name_ar,
             target_event, ast_expression, action_type, action_payload,
             is_enabled, created_by_principal_id
           ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8::jsonb, $9, $10)
           ON CONFLICT (accounting_entity_id, rule_code) DO UPDATE SET
             rule_name_en = EXCLUDED.rule_name_en,
             rule_name_ar = EXCLUDED.rule_name_ar,
             target_event = EXCLUDED.target_event,
             ast_expression = EXCLUDED.ast_expression,
             action_type = EXCLUDED.action_type,
             action_payload = EXCLUDED.action_payload,
             is_enabled = EXCLUDED.is_enabled,
             version = public.declarative_rules.version + 1,
             updated_at_utc = now()
           RETURNING *`,
          [
            accountingEntityId,
            payload.rule_code,
            payload.rule_name_en,
            payload.rule_name_ar,
            payload.target_event,
            JSON.stringify(payload.ast_expression),
            payload.action_type,
            JSON.stringify(payload.action_payload),
            payload.is_enabled,
            actorPrincipalId,
          ]
        );
        const row = res.rows[0]!;
        await appendUniversalAudit(tx, {
          accountingEntityId,
          actorPrincipalId,
          auditCtx,
          action: "declarative_rule.upsert",
          entityTable: "declarative_rules",
          entityId: row.id,
          documentNumber: row.rule_code,
          summary: `Upserted declarative rule '${row.rule_code}' on ${row.target_event}`,
        });
        return {
          id: row.id,
          accounting_entity_id: row.accounting_entity_id,
          rule_code: row.rule_code,
          rule_name_en: row.rule_name_en,
          rule_name_ar: row.rule_name_ar,
          target_event: row.target_event,
          ast_expression: row.ast_expression,
          action_type: row.action_type,
          action_payload: row.action_payload ?? {},
          is_enabled: row.is_enabled,
          version: row.version,
          created_at_utc: toIsoString(row.created_at_utc),
          updated_at_utc: toIsoString(row.updated_at_utc),
        };
      });
    },

    async listDeclarativeRules(accountingEntityId, targetEvent) {
      return withUniversalTx({ accountingEntityId }, async (tx) => {
        const res = targetEvent
          ? await tx.query<any>(
              `SELECT * FROM public.declarative_rules
               WHERE accounting_entity_id = $1 AND target_event = $2
               ORDER BY created_at_utc ASC`,
              [accountingEntityId, targetEvent]
            )
          : await tx.query<any>(
              `SELECT * FROM public.declarative_rules
               WHERE accounting_entity_id = $1
               ORDER BY created_at_utc ASC`,
              [accountingEntityId]
            );
        return res.rows.map((row) => ({
          id: row.id,
          accounting_entity_id: row.accounting_entity_id,
          rule_code: row.rule_code,
          rule_name_en: row.rule_name_en,
          rule_name_ar: row.rule_name_ar,
          target_event: row.target_event,
          ast_expression: row.ast_expression,
          action_type: row.action_type,
          action_payload: row.action_payload ?? {},
          is_enabled: row.is_enabled,
          version: row.version,
          created_at_utc: toIsoString(row.created_at_utc),
          updated_at_utc: toIsoString(row.updated_at_utc),
        }));
      });
    },

    async evaluateRules(accountingEntityId, targetEvent, contextData) {
      return withUniversalTx({ accountingEntityId }, async (tx) => {
        const res = await tx.query<any>(
          `SELECT rule_code, ast_expression, action_type, action_payload
           FROM public.declarative_rules
           WHERE accounting_entity_id = $1
             AND target_event = $2
             AND is_enabled = true
           ORDER BY created_at_utc ASC`,
          [accountingEntityId, targetEvent]
        );
        assertEvaluableRules(res.rows, contextData);
        return res.rows.map((row) => ({
          rule_code: row.rule_code,
          matched: evalAstNode(row.ast_expression, contextData),
          action_type: row.action_type,
          action_payload: row.action_payload ?? {},
        }));
      });
    },

    async listCompliancePacks() {
      return withUniversalTx({}, async (tx) => {
        const res = await tx.query<any>(
          `SELECT * FROM public.compliance_packs_registry ORDER BY pack_code ASC`
        );
        return res.rows.map((row) => ({
          id: row.id,
          pack_code: row.pack_code,
          name_en: row.name_en,
          name_ar: row.name_ar,
          country_code: row.country_code,
          version: row.version,
          config_schema: row.config_schema ?? {},
          default_enabled: row.default_enabled,
          documentation_url: row.documentation_url ?? null,
          created_at_utc: toIsoString(row.created_at_utc),
        }));
      });
    },

    async subscribeCompliancePack(accountingEntityId, payload, actorPrincipalId, auditCtx) {
      return withUniversalTx({ accountingEntityId, principalId: actorPrincipalId }, async (tx) => {
        const packRes = await tx.query<{ pack_code: string }>(
          `SELECT pack_code FROM public.compliance_packs_registry WHERE pack_code = $1`,
          [payload.pack_code]
        );
        if (!packRes.rows[0]) {
          throw new UniversalFoundationError(404, "NOT_FOUND", `Compliance pack '${payload.pack_code}' does not exist.`);
        }

        const res = await tx.query<any>(
          `INSERT INTO public.entity_compliance_subscriptions (
             accounting_entity_id, pack_code, status, configuration_data,
             activated_at_utc, configured_by_principal_id
           ) VALUES (
             $1, $2, $3, $4::jsonb,
             CASE WHEN $3 = 'ACTIVE' THEN now() ELSE NULL END,
             $5
           )
           ON CONFLICT (accounting_entity_id, pack_code) DO UPDATE SET
             status = EXCLUDED.status,
             configuration_data = EXCLUDED.configuration_data,
             activated_at_utc = CASE WHEN EXCLUDED.status = 'ACTIVE' THEN COALESCE(public.entity_compliance_subscriptions.activated_at_utc, now()) ELSE NULL END,
             configured_by_principal_id = EXCLUDED.configured_by_principal_id,
             updated_at_utc = now()
           RETURNING *`,
          [
            accountingEntityId,
            payload.pack_code,
            payload.status,
            JSON.stringify(payload.configuration_data),
            actorPrincipalId,
          ]
        );
        const row = res.rows[0]!;
        await appendUniversalAudit(tx, {
          accountingEntityId,
          actorPrincipalId,
          auditCtx,
          action: "compliance_pack.subscribe",
          entityTable: "entity_compliance_subscriptions",
          entityId: row.id,
          documentNumber: row.pack_code,
          summary: `Compliance pack '${row.pack_code}' status set to ${row.status}`,
        });
        return {
          id: row.id,
          accounting_entity_id: row.accounting_entity_id,
          pack_code: row.pack_code,
          status: row.status,
          configuration_data: row.configuration_data ?? {},
          activated_at_utc: toNullableIsoString(row.activated_at_utc),
          created_at_utc: toIsoString(row.created_at_utc),
          updated_at_utc: toIsoString(row.updated_at_utc),
        };
      });
    },

    async getEntityComplianceSubscriptions(accountingEntityId) {
      return withUniversalTx({ accountingEntityId }, async (tx) => {
        const res = await tx.query<any>(
          `SELECT * FROM public.entity_compliance_subscriptions
           WHERE accounting_entity_id = $1
           ORDER BY pack_code ASC`,
          [accountingEntityId]
        );
        return res.rows.map((row) => ({
          id: row.id,
          accounting_entity_id: row.accounting_entity_id,
          pack_code: row.pack_code,
          status: row.status,
          configuration_data: row.configuration_data ?? {},
          activated_at_utc: toNullableIsoString(row.activated_at_utc),
          created_at_utc: toIsoString(row.created_at_utc),
          updated_at_utc: toIsoString(row.updated_at_utc),
        }));
      });
    },

    async enrollDevice(accountingEntityId, userUid, actorPrincipalId, payload, auditCtx) {
      const { fingerprint } = validateEcdsaP256SpkiBase64(payload.public_key_spki_base64);
      const normalizedKey = payload.public_key_spki_base64.replace(/\s+/g, "");

      return withUniversalTx(
        { accountingEntityId, principalId: actorPrincipalId, firebaseUid: userUid },
        async (tx) => {
          const dupRes = await tx.query<{ id: string }>(
            `SELECT id FROM public.registered_devices
             WHERE accounting_entity_id = $1 AND public_key_fingerprint = $2`,
            [accountingEntityId, fingerprint]
          );
          if (dupRes.rows[0]) {
            throw new UniversalFoundationError(
              409,
              "CONFLICT",
              "A device with this public key fingerprint is already enrolled in this entity."
            );
          }

          const res = await tx.query<any>(
            `INSERT INTO public.registered_devices (
               accounting_entity_id, user_uid, enrolled_by_principal_id,
               device_name, platform, public_key_spki_base64, public_key_fingerprint,
               status, last_seen_at_utc
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVE', now())
             RETURNING *`,
            [
              accountingEntityId,
              userUid,
              actorPrincipalId,
              payload.device_name,
              payload.platform,
              normalizedKey,
              fingerprint,
            ]
          );
          const row = res.rows[0]!;
          await appendUniversalAudit(tx, {
            accountingEntityId,
            actorPrincipalId,
            auditCtx,
            action: "device.enroll",
            entityTable: "registered_devices",
            entityId: row.id,
            documentNumber: row.public_key_fingerprint.slice(0, 12),
            summary: `Enrolled ${row.platform} device '${row.device_name}' for uid=${userUid}`,
          });
          return {
            id: row.id,
            accounting_entity_id: row.accounting_entity_id,
            user_uid: row.user_uid,
            device_name: row.device_name,
            platform: row.platform,
            public_key_fingerprint: row.public_key_fingerprint,
            status: row.status,
            last_seen_at_utc: toNullableIsoString(row.last_seen_at_utc),
            enrolled_at_utc: toIsoString(row.enrolled_at_utc),
            revoked_at_utc: toNullableIsoString(row.revoked_at_utc),
          };
        }
      );
    },

    async createDeviceChallenge(deviceId, actorUid, clientTimestampIso) {
      if (!actorUid) {
        throw new UniversalFoundationError(401, "UNAUTHENTICATED", "Authenticated user identity is required for device challenge.");
      }
      return withUniversalTx({ firebaseUid: actorUid }, async (tx) => {
        const devRes = await tx.query<{
          id: string;
          accounting_entity_id: string;
          user_uid: string;
          status: string;
        }>(
          `SELECT id, accounting_entity_id, user_uid, status
           FROM public.registered_devices
           WHERE id = $1`,
          [deviceId]
        );
        const device = devRes.rows[0];
        if (!device || device.user_uid !== actorUid || device.status !== "ACTIVE") {
          throw new UniversalFoundationError(403, "DEVICE_NOT_ACTIVE", "Device is not enrolled or active");
        }

        await assertActiveDeviceMembership(tx, device.accounting_entity_id);

        const nonce = randomBytes(32).toString("hex");
        const clientTs = clientTimestampIso ?? new Date().toISOString();
        const insRes = await tx.query<{ expires_at_utc: unknown; created_at_utc: unknown }>(
          `INSERT INTO public.device_auth_challenges (
             device_id, challenge_nonce, client_timestamp, expires_at_utc
           ) VALUES ($1, $2, $3::timestamptz, now() + interval '300 seconds')
           RETURNING expires_at_utc, created_at_utc`,
          [deviceId, nonce, clientTs]
        );
        const row = insRes.rows[0]!;
        return {
          challenge_nonce: nonce,
          device_id: deviceId,
          server_timestamp: toIsoString(row.created_at_utc),
          expires_at_utc: toIsoString(row.expires_at_utc),
        };
      });
    },

    async verifyDeviceSignature(
      deviceId,
      challengeNonce,
      signatureBase64,
      payloadCanonicalHash,
      actorUid
    ) {
      if (!actorUid) {
        throw new UniversalFoundationError(401, "UNAUTHENTICATED", "Authenticated user identity is required for device verification.");
      }
      return withUniversalTx({ firebaseUid: actorUid }, async (tx) => {
        const devRes = await tx.query<{
          id: string;
          accounting_entity_id: string;
          user_uid: string;
          enrolled_by_principal_id: string;
          public_key_spki_base64: string;
          status: string;
        }>(
          `SELECT id, accounting_entity_id, user_uid, enrolled_by_principal_id, public_key_spki_base64, status
           FROM public.registered_devices
           WHERE id = $1`,
          [deviceId]
        );
        const device = devRes.rows[0];
        if (!device || device.user_uid !== actorUid || device.status !== "ACTIVE") {
          throw new UniversalFoundationError(403, "DEVICE_NOT_ACTIVE", "Device is not active");
        }

        await assertActiveDeviceMembership(tx, device.accounting_entity_id);

        const chRes = await tx.query<{
          id: string;
          device_id: string;
          expires_at_utc: unknown;
          consumed_at_utc: unknown;
        }>(
          `SELECT id, device_id, expires_at_utc, consumed_at_utc
           FROM public.device_auth_challenges
           WHERE challenge_nonce = $1
           FOR UPDATE`,
          [challengeNonce]
        );
        const challenge = chRes.rows[0];
        if (!challenge) {
          throw new UniversalFoundationError(401, "INVALID_CHALLENGE", "Challenge nonce not found");
        }
        if (challenge.consumed_at_utc !== null) {
          throw new UniversalFoundationError(401, "CHALLENGE_REPLAYED", "Challenge nonce already consumed");
        }
        if (new Date(toIsoString(challenge.expires_at_utc)) <= new Date()) {
          throw new UniversalFoundationError(401, "CHALLENGE_EXPIRED", "Challenge nonce expired");
        }
        if (challenge.device_id !== deviceId) {
          throw new UniversalFoundationError(403, "DEVICE_MISMATCH", "Challenge does not belong to this device");
        }

        const messageToSign = `${challengeNonce}:${payloadCanonicalHash}`;
        const pubKey = createPublicKey({
          key: Buffer.from(device.public_key_spki_base64, "base64"),
          format: "der",
          type: "spki",
        });

        try {
          const verifier = createVerify("SHA256");
          verifier.update(messageToSign);
          const isVerified = verifier.verify(pubKey, Buffer.from(signatureBase64, "base64"));
          if (!isVerified) {
            throw new UniversalFoundationError(401, "SIGNATURE_INVALID", "Cryptographic signature verification failed");
          }
        } catch (err) {
          if (err instanceof UniversalFoundationError) throw err;
          throw new UniversalFoundationError(401, "SIGNATURE_VERIFICATION_ERROR", "Failed to verify signature");
        }

        const updCh = await tx.query(
          `UPDATE public.device_auth_challenges
           SET consumed_at_utc = now()
           WHERE id = $1 AND consumed_at_utc IS NULL`,
          [challenge.id]
        );
        if ((updCh.rowCount ?? 0) !== 1) {
          throw new UniversalFoundationError(401, "CHALLENGE_REPLAYED", "Challenge nonce already consumed");
        }

        await tx.query(
          `UPDATE public.registered_devices
           SET last_seen_at_utc = now()
           WHERE id = $1`,
          [deviceId]
        );

        await appendUniversalAudit(tx, {
          accountingEntityId: device.accounting_entity_id,
          actorPrincipalId: device.enrolled_by_principal_id,
          auditCtx: {
            principalId: device.enrolled_by_principal_id,
            actorName: actorUid ?? device.user_uid,
            actorRole: "device_holder",
            requestId: `req_${randomBytes(6).toString("hex")}`,
          },
          action: "device.verify_signature",
          entityTable: "registered_devices",
          entityId: deviceId,
          documentNumber: challengeNonce.slice(0, 16),
          summary: `Verified ECDSA P-256 signature for device ${deviceId}`,
        });

        return { valid: true, device_id: deviceId };
      });
    },

    async listMyDevices(userUid) {
      return withUniversalTx({ firebaseUid: userUid }, async (tx) => {
        const res = await tx.query<any>(
          `SELECT * FROM public.registered_devices
           WHERE user_uid = $1
           ORDER BY enrolled_at_utc DESC`,
          [userUid]
        );
        return res.rows.map((d) => ({
          id: d.id,
          accounting_entity_id: d.accounting_entity_id,
          user_uid: d.user_uid,
          device_name: d.device_name,
          platform: d.platform,
          public_key_fingerprint: d.public_key_fingerprint,
          status: d.status,
          last_seen_at_utc: toNullableIsoString(d.last_seen_at_utc),
          enrolled_at_utc: toIsoString(d.enrolled_at_utc),
          revoked_at_utc: toNullableIsoString(d.revoked_at_utc),
        }));
      });
    },

    async listEntityDevices(accountingEntityId) {
      return withUniversalTx({ accountingEntityId }, async (tx) => {
        const res = await tx.query<any>(
          `SELECT * FROM public.registered_devices
           WHERE accounting_entity_id = $1
           ORDER BY enrolled_at_utc DESC`,
          [accountingEntityId]
        );
        return res.rows.map((d) => ({
          id: d.id,
          accounting_entity_id: d.accounting_entity_id,
          user_uid: d.user_uid,
          device_name: d.device_name,
          platform: d.platform,
          public_key_fingerprint: d.public_key_fingerprint,
          status: d.status,
          last_seen_at_utc: toNullableIsoString(d.last_seen_at_utc),
          enrolled_at_utc: toIsoString(d.enrolled_at_utc),
          revoked_at_utc: toNullableIsoString(d.revoked_at_utc),
        }));
      });
    },

    async updateDeviceStatus(accountingEntityId, deviceId, status, reason, auditCtx) {
      return withUniversalTx(
        { accountingEntityId, principalId: auditCtx?.principalId ?? null },
        async (tx) => {
          const current = await tx.query<{ status: string }>(
            `SELECT status FROM public.registered_devices
             WHERE id = $1 AND accounting_entity_id = $2
             FOR UPDATE`,
            [deviceId, accountingEntityId]
          );
          if (!current.rows[0]) {
            throw new UniversalFoundationError(404, "NOT_FOUND", "Device not found");
          }
          if (current.rows[0].status === "REVOKED" && status !== "REVOKED") {
            throw new UniversalFoundationError(409, "CONFLICT", "Cannot reactivate a permanently REVOKED device.");
          }
          const res = await tx.query<any>(
            `UPDATE public.registered_devices
             SET status = $3,
                 revoked_at_utc = CASE WHEN $3 = 'REVOKED' THEN COALESCE(revoked_at_utc, now()) ELSE NULL END,
                 revocation_reason = CASE WHEN $3 IN ('REVOKED', 'SUSPENDED') THEN COALESCE($4, revocation_reason) ELSE NULL END
             WHERE id = $1 AND accounting_entity_id = $2
             RETURNING *`,
            [deviceId, accountingEntityId, status, reason ?? null]
          );
          const d = res.rows[0]!;
          if (auditCtx) {
            await appendUniversalAudit(tx, {
              accountingEntityId,
              actorPrincipalId: auditCtx.principalId,
              auditCtx,
              action: `device.${status.toLowerCase()}`,
              entityTable: "registered_devices",
              entityId: d.id,
              documentNumber: d.public_key_fingerprint.slice(0, 12),
              summary: `Device '${d.device_name}' status changed to ${status}${reason ? `: ${reason}` : ""}`,
            });
          }
          return {
            id: d.id,
            accounting_entity_id: d.accounting_entity_id,
            user_uid: d.user_uid,
            device_name: d.device_name,
            platform: d.platform,
            public_key_fingerprint: d.public_key_fingerprint,
            status: d.status,
            last_seen_at_utc: toNullableIsoString(d.last_seen_at_utc),
            enrolled_at_utc: toIsoString(d.enrolled_at_utc),
            revoked_at_utc: toNullableIsoString(d.revoked_at_utc),
          };
        }
      );
    },
  };
}

// =============================================================================
// In-Memory Implementation (strictly for fast Node unit tests only)
// =============================================================================

/** First and last day of the current UTC month. */
function currentUtcMonthCycle(): { billing_cycle_start: string; billing_cycle_end: string } {
  const now = new Date();
  const day = (month: number, date: number) =>
    new Date(Date.UTC(now.getUTCFullYear(), month, date)).toISOString().slice(0, 10);
  return {
    billing_cycle_start: day(now.getUTCMonth(), 1),
    billing_cycle_end: day(now.getUTCMonth() + 1, 0),
  };
}

export class InMemoryUniversalFoundationPort implements UniversalFoundationPort {
  private readonly configEntries = new Map<string, ConfigurationEntryResponse>();
  private readonly moduleEntitlements = new Map<string, { status: "ENABLED" | "DISABLED" | "SUSPENDED"; updatedAt: string }>();
  private readonly quotaReservations = new Map<string, QuotaReservationResponse>();
  private readonly quotaLedger = new Map<string, { balance_after: string; recorded_at_utc: string }>();
  private readonly quotaUsedByAeResource = new Map<string, bigint>();
  private readonly customFieldDefs = new Map<string, CustomFieldDefResponse>();
  private readonly customFieldVals = new Map<string, Map<string, unknown>>();
  private readonly rules = new Map<string, DeclarativeRuleResponse>();
  private readonly complianceSubs = new Map<string, EntityComplianceSubscriptionResponse>();
  private readonly devices = new Map<string, RegisteredDeviceResponse & { public_key_spki_base64: string }>();
  private readonly challenges = new Map<string, { nonce: string; device_id: string; expires_at: Date; consumed: boolean }>();

  constructor(
    private readonly opts: { readonly isActiveMember?: (accountingEntityId: string, userUid: string) => boolean } = {}
  ) {
    this.configEntries.set("platform:accounting:default_coa_mode", {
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

  async getUniversalCatalog(
    accountingEntityId: string,
    actorRolePermissions: ReadonlySet<string>
  ): Promise<UniversalCatalogResponse> {
    const quotaStatus = await this.getQuotaStatus(accountingEntityId);
    const modules: UniversalModuleRuntimeStatus[] = UNIVERSAL_60_MODULE_DEFINITIONS.map((def) => {
      const ent = this.moduleEntitlements.get(`${accountingEntityId}:${def.module_code}`);
      const modCfg =
        this.configEntries.get(`ae:${accountingEntityId}:modules:${def.module_code.toLowerCase()}.enabled`) ??
        this.configEntries.get(`ae:${accountingEntityId}:modules:${def.module_code}.enabled`);
      const modRelCfg =
        this.configEntries.get(`ae:${accountingEntityId}:modules:${def.module_code.toLowerCase()}.released`) ??
        this.configEntries.get(`ae:${accountingEntityId}:modules:${def.module_code}.released`) ??
        this.configEntries.get(`platform:modules:${def.module_code.toLowerCase()}.released`);
      const waveRelCfg =
        this.configEntries.get(`ae:${accountingEntityId}:modules:${def.execution_wave.toLowerCase()}.released`) ??
        this.configEntries.get(`platform:modules:${def.execution_wave.toLowerCase()}.released`);
      const enabled =
        modCfg && typeof modCfg.config_value === "boolean" ? modCfg.config_value : true;
      const entitled = ent ? ent.status === "ENABLED" : def.is_implemented;
      const authorized = actorRolePermissions.has(def.required_read_permission);
      const released =
        modRelCfg && typeof modRelCfg.config_value === "boolean"
          ? modRelCfg.config_value
          : waveRelCfg && typeof waveRelCfg.config_value === "boolean"
          ? waveRelCfg.config_value
          : def.is_implemented;
      const quota_available = computeModuleQuotaAvailable(def.module_code, quotaStatus.resources);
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
        released,
        quota_available,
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

  async setModuleEntitlement(): Promise<ModuleEntitlementUpdateResult> {
    throw entitlementWriteForbidden();
  }

  async putConfiguration(
    accountingEntityId: string,
    workspaceId: string,
    payload: PutConfigurationEntryPayload,
    actorPrincipalId: string
  ): Promise<ConfigurationEntryResponse> {
    assertTenantWritableConfig(payload.config_namespace, payload.config_key);
    if (payload.scope_type === ("PLATFORM" as any)) {
      throw new UniversalFoundationError(
        403,
        "FORBIDDEN",
        "Tenant owners and users cannot modify PLATFORM scope configuration"
      );
    }
    validateConfigValueType(payload);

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
    return maskConfigEntry(entry);
  }

  async listConfigurations(
    accountingEntityId: string,
    workspaceId: string
  ): Promise<readonly ConfigurationEntryResponse[]> {
    return Array.from(this.configEntries.values())
      .filter(
        (e) =>
          e.scope_type === "PLATFORM" ||
          (e.scope_type === "WORKSPACE" && e.workspace_id === workspaceId) ||
          ((e.scope_type === "ACCOUNTING_ENTITY" || e.scope_type === "SITE") &&
            e.accounting_entity_id === accountingEntityId)
      )
      .map(maskConfigEntry);
  }

  async resolveEffectiveConfig(
    accountingEntityId: string,
    workspaceId: string,
    siteId: string | null,
    namespace: string,
    key: string
  ): Promise<EffectiveConfigurationResponse> {
    if (siteId) {
      const siteEntry = this.configEntries.get(`site:${siteId}:${namespace}:${key}`);
      if (siteEntry && siteEntry.accounting_entity_id === accountingEntityId) {
        return {
          accounting_entity_id: accountingEntityId,
          config_namespace: namespace,
          config_key: key,
          effective_value: siteEntry.is_secret ? "***MASKED***" : siteEntry.config_value,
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
        effective_value: aeEntry.is_secret ? "***MASKED***" : aeEntry.config_value,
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
        effective_value: wsEntry.is_secret ? "***MASKED***" : wsEntry.config_value,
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
        effective_value: platformEntry.is_secret ? "***MASKED***" : platformEntry.config_value,
        value_type: platformEntry.value_type,
        resolved_scope: "PLATFORM",
        effective_from_utc: platformEntry.effective_from_utc,
      };
    }

    throw new UniversalFoundationError(
      404,
      "CONFIG_NOT_FOUND",
      `Configuration ${namespace}.${key} not found across all inheritance scopes`
    );
  }

  async reserveQuota(
    accountingEntityId: string,
    payload: ReserveQuotaPayload,
    idempotencyKey: string
  ): Promise<QuotaReservationResponse> {
    const existingKey = Array.from(this.quotaReservations.values()).find(
      (r) => r.accounting_entity_id === accountingEntityId && r.idempotency_key === idempotencyKey
    );
    if (existingKey) {
      if (
        existingKey.resource_type !== payload.resource_type ||
        existingKey.reserved_amount !== payload.reserved_amount ||
        Date.parse(existingKey.expires_at_utc) - Date.parse(existingKey.created_at_utc) !== payload.ttl_seconds * 1000
      ) {
        throw new UniversalFoundationError(
          409,
          "CONFLICT",
          "Idempotency-Key already used with different quota reservation parameters."
        );
      }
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
      idempotency_key: idempotencyKey,
      expires_at_utc: expiresAt.toISOString(),
      created_at_utc: now.toISOString(),
    };

    this.quotaReservations.set(reservation.id, reservation);
    return reservation;
  }

  private readonly quotaLedgerRequests = new Map<string, string>();

  async consumeQuota(
    accountingEntityId: string,
    payload: ConsumeQuotaPayload,
    idempotencyKey: string
  ): Promise<{ balance_after: string; recorded_at_utc: string }> {
    const ledgerKey = `${accountingEntityId}:${idempotencyKey}`;
    const request = JSON.stringify([
      payload.resource_type,
      payload.delta_amount,
      payload.reservation_id ?? null,
      payload.reference_document_type ?? null,
      payload.reference_document_id ?? null,
    ]);
    const existing = this.quotaLedger.get(ledgerKey);
    if (existing) {
      if (this.quotaLedgerRequests.get(ledgerKey) !== request) {
        throw new UniversalFoundationError(
          409,
          "CONFLICT",
          "Idempotency-Key already used with different quota consumption payload."
        );
      }
      return existing;
    }

    if (payload.reservation_id) {
      const res = this.quotaReservations.get(payload.reservation_id);
      if (!res || res.accounting_entity_id !== accountingEntityId) {
        throw new UniversalFoundationError(404, "NOT_FOUND", "Reservation not found");
      }
      if (res.status !== "ACTIVE") {
        throw new UniversalFoundationError(409, "CONFLICT", `Reservation is already ${res.status}`);
      }
      if (new Date(res.expires_at_utc) <= new Date()) {
        (res as any).status = "EXPIRED";
        throw new UniversalFoundationError(409, "CONFLICT", "Quota reservation has expired.");
      }
      (res as any).status = "CONSUMED";
    }

    const usedKey = `${accountingEntityId}:${payload.resource_type}`;
    const prev = this.quotaUsedByAeResource.get(usedKey) ?? 0n;
    const next = prev + BigInt(payload.delta_amount);
    this.quotaUsedByAeResource.set(usedKey, next);

    const now = new Date().toISOString();
    const result = {
      balance_after: next.toString(),
      recorded_at_utc: now,
    };
    this.quotaLedger.set(ledgerKey, result);
    this.quotaLedgerRequests.set(ledgerKey, request);
    return result;
  }

  async releaseQuota(
    accountingEntityId: string,
    reservationId: string
  ): Promise<{ released: boolean }> {
    const res = this.quotaReservations.get(reservationId);
    if (!res || res.accounting_entity_id !== accountingEntityId) {
      throw new UniversalFoundationError(404, "NOT_FOUND", "Reservation not found");
    }
    if (res.status === "RELEASED") {
      return { released: true };
    }
    if (res.status === "ACTIVE" && new Date(res.expires_at_utc) <= new Date()) {
      (res as any).status = "EXPIRED";
    }
    if (res.status !== "ACTIVE") {
      throw new UniversalFoundationError(409, "CONFLICT", `Reservation is already ${res.status}`);
    }
    (res as any).status = "RELEASED";
    return { released: true };
  }

  async getQuotaStatus(accountingEntityId: string): Promise<QuotaUsageStatusResponse> {
    const limits: Record<QuotaResourceType, bigint> = {
      JOURNAL_ENTRY: 100000n,
      STORAGE_BYTES: 10737418240n,
      USER_SEAT: 50n,
      SITE_SEAT: 20n,
      API_CALL: 1000000n,
    };
    const buildEntry = (rt: QuotaResourceType) => {
      const limit = limits[rt];
      const used = this.quotaUsedByAeResource.get(`${accountingEntityId}:${rt}`) ?? 0n;
      const reserved = Array.from(this.quotaReservations.values())
        .filter(
          (r) =>
            r.accounting_entity_id === accountingEntityId &&
            r.resource_type === rt &&
            r.status === "ACTIVE" &&
            new Date(r.expires_at_utc) > new Date()
        )
        .reduce((acc, r) => acc + BigInt(r.reserved_amount), 0n);
      const avail = limit - used - reserved;
      return {
        limit: limit.toString(),
        used: used.toString(),
        reserved: reserved.toString(),
        available: (avail > 0n ? avail : 0n).toString(),
      };
    };

    return {
      accounting_entity_id: accountingEntityId,
      plan_code: "ENTERPRISE",
      resources: {
        JOURNAL_ENTRY: buildEntry("JOURNAL_ENTRY"),
        STORAGE_BYTES: buildEntry("STORAGE_BYTES"),
        USER_SEAT: buildEntry("USER_SEAT"),
        SITE_SEAT: buildEntry("SITE_SEAT"),
        API_CALL: buildEntry("API_CALL"),
      },
      ...currentUtcMonthCycle(),
    };
  }

  async createCustomFieldDef(
    accountingEntityId: string,
    payload: CreateCustomFieldDefPayload
  ): Promise<CustomFieldDefResponse> {
    const key = `${accountingEntityId}:${payload.target_entity_type}:${payload.field_key}`;
    if (this.customFieldDefs.has(key)) {
      throw new UniversalFoundationError(
        409,
        "CONFLICT",
        `Custom field ${payload.field_key} already exists on ${payload.target_entity_type}`
      );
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

  async listCustomFieldDefs(
    accountingEntityId: string,
    targetEntityType: string
  ): Promise<readonly CustomFieldDefResponse[]> {
    return Array.from(this.customFieldDefs.values()).filter(
      (d) => d.accounting_entity_id === accountingEntityId && d.target_entity_type === targetEntityType
    );
  }

  async setCustomFieldValue(
    accountingEntityId: string,
    payload: SetCustomFieldValuePayload
  ): Promise<{ success: boolean }> {
    const matchingDefs = Array.from(this.customFieldDefs.values()).filter(
      (d) => d.accounting_entity_id === accountingEntityId && d.field_key === payload.field_key && d.is_active
    );
    if (matchingDefs.length > 1) {
      throw new UniversalFoundationError(
        409,
        "CONFLICT",
        `Ambiguous custom field key '${payload.field_key}' matches multiple entity types.`
      );
    }
    const def = matchingDefs[0];
    if (!def) {
      throw new UniversalFoundationError(404, "NOT_FOUND", `Custom field '${payload.field_key}' not found.`);
    }
    mapCustomFieldTypedValues(def.data_type, def.enum_options, payload.value);
    const valBucketKey = `${accountingEntityId}:${payload.target_entity_id}`;
    let entityVals = this.customFieldVals.get(valBucketKey);
    if (!entityVals) {
      entityVals = new Map<string, unknown>();
      this.customFieldVals.set(valBucketKey, entityVals);
    }
    entityVals.set(payload.field_key, payload.value);
    return { success: true };
  }

  async getCustomFieldValues(
    accountingEntityId: string,
    targetEntityId: string,
    includeRestrictedPii = true
  ): Promise<Record<string, unknown>> {
    const entityVals = this.customFieldVals.get(`${accountingEntityId}:${targetEntityId}`);
    if (!entityVals) return {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of entityVals.entries()) {
      const def = Array.from(this.customFieldDefs.values()).find(
        (d) => d.accounting_entity_id === accountingEntityId && d.field_key === k
      );
      if (
        !includeRestrictedPii &&
        def &&
        (def.pii_classification === "CONFIDENTIAL" || def.pii_classification === "RESTRICTED_PII")
      ) {
        out[k] = "***REDACTED***";
      } else {
        out[k] = v;
      }
    }
    return out;
  }

  async createDeclarativeRule(
    accountingEntityId: string,
    payload: CreateDeclarativeRulePayload
  ): Promise<DeclarativeRuleResponse> {
    validateNewRuleAst(payload.ast_expression);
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

  async listDeclarativeRules(
    accountingEntityId: string,
    targetEvent?: string
  ): Promise<readonly DeclarativeRuleResponse[]> {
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
    assertEvaluableRules(applicableRules, contextData);
    return applicableRules.map((rule) => ({
      rule_code: rule.rule_code,
      matched: evalAstNode(rule.ast_expression, contextData),
      action_type: rule.action_type,
      action_payload: rule.action_payload,
    }));
  }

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
    payload: SubscribeCompliancePackPayload
  ): Promise<EntityComplianceSubscriptionResponse> {
    const packs = await this.listCompliancePacks();
    if (!packs.some((p) => p.pack_code === payload.pack_code)) {
      throw new UniversalFoundationError(404, "NOT_FOUND", `Compliance pack ${payload.pack_code} not found`);
    }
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

  async getEntityComplianceSubscriptions(
    accountingEntityId: string
  ): Promise<readonly EntityComplianceSubscriptionResponse[]> {
    return Array.from(this.complianceSubs.values()).filter(
      (s) => s.accounting_entity_id === accountingEntityId
    );
  }

  async enrollDevice(
    accountingEntityId: string,
    userUid: string,
    _actorPrincipalId: string,
    payload: EnrollDevicePayload
  ): Promise<RegisteredDeviceResponse> {
    const { fingerprint } = validateEcdsaP256SpkiBase64(payload.public_key_spki_base64);
    const normalizedKey = payload.public_key_spki_base64.replace(/\s+/g, "");
    for (const d of this.devices.values()) {
      if (d.accounting_entity_id === accountingEntityId && d.public_key_fingerprint === fingerprint) {
        throw new UniversalFoundationError(
          409,
          "CONFLICT",
          "A device with this public key fingerprint is already enrolled in this entity."
        );
      }
    }

    const deviceId = "60000000-0000-4000-8000-" + randomBytes(6).toString("hex");
    const now = new Date().toISOString();

    const deviceRecord = {
      id: deviceId,
      accounting_entity_id: accountingEntityId,
      user_uid: userUid,
      device_name: payload.device_name,
      platform: payload.platform,
      public_key_fingerprint: fingerprint,
      public_key_spki_base64: normalizedKey,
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

  private assertActiveMember(device: { accounting_entity_id: string; user_uid: string }): void {
    if (this.opts.isActiveMember && !this.opts.isActiveMember(device.accounting_entity_id, device.user_uid)) {
      throw new UniversalFoundationError(403, "FORBIDDEN", "No active membership in the device's accounting entity.");
    }
  }

  async createDeviceChallenge(deviceId: string, actorUid?: string): Promise<DeviceChallengeResponse> {
    const device = this.devices.get(deviceId);
    if (!device || device.status !== "ACTIVE" || (actorUid && device.user_uid !== actorUid)) {
      throw new UniversalFoundationError(403, "DEVICE_NOT_ACTIVE", "Device is not enrolled or active");
    }
    this.assertActiveMember(device);

    const nonce = randomBytes(32).toString("hex");
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 300 * 1000);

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
    payloadCanonicalHash: string,
    actorUid?: string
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
    if (!device || device.status !== "ACTIVE" || (actorUid && device.user_uid !== actorUid)) {
      throw new UniversalFoundationError(403, "DEVICE_NOT_ACTIVE", "Device is not active");
    }
    this.assertActiveMember(device);

    const messageToSign = `${challengeNonce}:${payloadCanonicalHash}`;
    const pubKey = createPublicKey({
      key: Buffer.from(device.public_key_spki_base64, "base64"),
      format: "der",
      type: "spki",
    });

    try {
      const verifier = createVerify("SHA256");
      verifier.update(messageToSign);
      const isVerified = verifier.verify(pubKey, Buffer.from(signatureBase64, "base64"));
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
    if (device.status === "REVOKED" && status !== "REVOKED") {
      throw new UniversalFoundationError(409, "CONFLICT", "Cannot reactivate a permanently REVOKED device.");
    }
    (device as any).status = status;
    if (status === "REVOKED") {
      (device as any).revoked_at_utc ??= new Date().toISOString();
      (device as any).revocation_reason = reason ?? "Admin revocation";
    } else if (status === "ACTIVE") {
      (device as any).revoked_at_utc = null;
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
