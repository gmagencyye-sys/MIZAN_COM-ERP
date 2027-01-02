import type { Context, Hono } from "hono";
import type { z } from "zod";
import { assertNoSpoofedAttributionFields, type ServerClock } from "../contracts/attribution.js";
import {
  computeCanonicalRequestHash,
  verifyOptionalClientRequestHash,
} from "../contracts/canonical-hash.js";
import { MizanApiError, type MizanErrorCode, type ResponseMeta } from "../contracts/error-catalog.js";
import {
  ConsumeQuotaPayloadSchema,
  CreateCustomFieldDefPayloadSchema,
  CreateDeclarativeRulePayloadSchema,
  CreateDeviceChallengePayloadSchema,
  EnrollDevicePayloadSchema,
  EvaluateRulePayloadSchema,
  PutConfigurationEntryPayloadSchema,
  ReserveQuotaPayloadSchema,
  SetCustomFieldValuePayloadSchema,
  SubscribeCompliancePackPayloadSchema,
  UpdateDeviceStatusPayloadSchema,
  UpdateModuleEntitlementPayloadSchema,
  VerifyDeviceSignaturePayloadSchema,
} from "../contracts/universal-registry-schemas.js";
import type { MizanPersistencePort } from "../db/persistence-port.js";
import {
  UniversalFoundationError,
  type UniversalAuditContext,
  type UniversalFoundationPort,
} from "../db/pg-universal-foundation-repo.js";
import { assertPermission, getRolePermissions, hasPermission } from "../security/permissions.js";
import {
  authenticateActivePrincipal,
  authenticateAndResolveContext,
  authenticateVerifiedFirebaseUser,
  type MembershipStore,
  type TokenVerifier,
} from "../security/trusted-context.js";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODULE_CODE_REGEX = /^M(0[1-9]|[1-5][0-9]|60)$/;

function assertUuidParam(value: string, paramName: string): string {
  if (!UUID_REGEX.test(value)) {
    throw new MizanApiError("VALIDATION_FAILED", `Invalid UUID path parameter '${paramName}'.`, {
      field_errors: [{ path: `param.${paramName}`, code: "INVALID_UUID", message: "Must be a valid UUID." }],
    });
  }
  return value;
}

function assertModuleCodeParam(value: string): string {
  const normalized = value.trim().toUpperCase();
  if (!MODULE_CODE_REGEX.test(normalized)) {
    throw new MizanApiError("VALIDATION_FAILED", `Invalid module_code parameter '${value}'.`, {
      field_errors: [
        {
          path: "param.moduleCode",
          code: "INVALID_MODULE_CODE",
          message: "Must be a canonical module code M01..M60.",
        },
      ],
    });
  }
  return normalized;
}

function parseStrictBody<T>(rawBody: unknown, schema: z.ZodType<T>, label: string): T {
  const parsed = schema.safeParse(rawBody);
  if (!parsed.success) {
    throw new MizanApiError("VALIDATION_FAILED", `Invalid ${label} request payload.`, {
      field_errors: parsed.error.issues.map((i) => ({
        path: i.path.map(String).join("."),
        code: i.code,
        message: i.message,
      })),
    });
  }
  return parsed.data;
}

function verifyAeRequestHash(c: Context, aeId: string, rawBody: unknown): void {
  const clientHash = c.req.header("X-Request-Hash");
  if (clientHash) {
    const { requestHash } = computeCanonicalRequestHash({
      method: c.req.method,
      path: c.req.path,
      accountingEntityId: aeId,
      payload: rawBody,
    });
    verifyOptionalClientRequestHash(clientHash, requestHash);
  }
}

function toAuditCtx(
  ctx: {
    readonly actor: {
      readonly user_id: string;
      readonly display_name: string;
      readonly role_code: string;
    };
  },
  meta: ResponseMeta
): UniversalAuditContext {
  return {
    principalId: ctx.actor.user_id,
    actorName: ctx.actor.display_name,
    actorRole: ctx.actor.role_code,
    requestId: meta.request_id,
  };
}

function requireUniversalFoundationPort(persistence: MizanPersistencePort): UniversalFoundationPort {
  if (!persistence.universalFoundation) {
    throw new MizanApiError(
      "DEPENDENCY_UNAVAILABLE",
      "Wave E1 Universal Foundation persistence port is not enabled on this runtime."
    );
  }
  return persistence.universalFoundation;
}

function handleFoundationError(err: unknown): never {
  if (err instanceof UniversalFoundationError) {
    let code: MizanErrorCode = "VALIDATION_FAILED";
    if (err.httpStatus === 401) code = "UNAUTHENTICATED";
    else if (err.httpStatus === 403) code = "FORBIDDEN";
    else if (err.httpStatus === 404) code = "NOT_FOUND_OR_FORBIDDEN";
    else if (err.httpStatus === 409) code = "CONFLICT";
    else if (err.httpStatus === 503) code = "QUOTA_EXCEEDED";
    else if (err.httpStatus >= 500) code = "INTERNAL";

    const details: Record<string, unknown> =
      err.details !== null && typeof err.details === "object" && !Array.isArray(err.details)
        ? { ...(err.details as Record<string, unknown>), foundation_code: err.errorCode }
        : { foundation_code: err.errorCode };
    throw new MizanApiError(code, err.message, details);
  }
  throw err;
}

export interface RegisterUniversalFoundationRoutesParams {
  readonly app: Hono;
  readonly tokenVerifier: TokenVerifier;
  readonly membershipStore: MembershipStore;
  readonly persistence: MizanPersistencePort;
  readonly clock: ServerClock;
  readonly buildMeta: (c: Context) => ResponseMeta;
  readonly requireIdempotencyKeyHeader: (c: Context) => string;
  readonly workspaceScopePermissionPredicate?: typeof hasPermission;
}

export function registerUniversalFoundationRoutes(params: RegisterUniversalFoundationRoutesParams): void {
  const {
    app,
    tokenVerifier,
    membershipStore,
    persistence,
    buildMeta,
    requireIdempotencyKeyHeader,
  } = params;

  const authenticateDeviceActorUid = async (c: Context): Promise<string> => {
    const authHeader = c.req.header("Authorization");
    if (membershipStore.resolveActivePrincipal) {
      const principal = await authenticateActivePrincipal({
        authorizationHeader: authHeader,
        tokenVerifier,
        membershipStore,
      });
      return principal.firebaseUid;
    }
    const verified = await authenticateVerifiedFirebaseUser({
      authorizationHeader: authHeader,
      tokenVerifier,
    });
    return verified.firebaseUid;
  };

  // -------------------------------------------------------------------------
  // Axis A: Universal 60-Module Catalog, Crosswalk & Entitlements
  // -------------------------------------------------------------------------
  app.get("/api/v1/entities/:aeId/modules/universal-catalog", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "entity.read");

    const port = requireUniversalFoundationPort(persistence);
    const actorPermissions = new Set(getRolePermissions(ctx.actor.role_code));
    const catalog = await port.getUniversalCatalog(aeId, actorPermissions);

    return c.json(
      {
        ok: true,
        data: catalog,
        meta,
      },
      200
    );
  });

  app.put("/api/v1/entities/:aeId/modules/:moduleCode/entitlement", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const moduleCode = assertModuleCodeParam(c.req.param("moduleCode"));
    requireIdempotencyKeyHeader(c);

    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "entity.settings.manage");

    const rawBody = await c.req.json().catch(() => {
      throw new MizanApiError("VALIDATION_FAILED", "Malformed JSON request body.");
    });
    verifyAeRequestHash(c, aeId, rawBody);
    const payload = parseStrictBody(rawBody, UpdateModuleEntitlementPayloadSchema, "module entitlement");

    const port = requireUniversalFoundationPort(persistence);
    try {
      const updated = await port.setModuleEntitlement(
        aeId,
        moduleCode,
        payload,
        ctx.actor.user_id,
        toAuditCtx(ctx, meta)
      );
      return c.json({ ok: true, data: updated, meta }, 200);
    } catch (err) {
      handleFoundationError(err);
    }
  });

  // -------------------------------------------------------------------------
  // Axis B: Global Configuration Studio
  // -------------------------------------------------------------------------
  app.get("/api/v1/entities/:aeId/config", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "entity.read");

    const port = requireUniversalFoundationPort(persistence);
    try {
      const entries = await port.listConfigurations(aeId, ctx.workspaceId);
      return c.json({ ok: true, data: entries, meta }, 200);
    } catch (err) {
      handleFoundationError(err);
    }
  });

  app.put("/api/v1/entities/:aeId/config", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    requireIdempotencyKeyHeader(c);

    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "entity.settings.manage");

    const rawBody = await c.req.json().catch(() => {
      throw new MizanApiError("VALIDATION_FAILED", "Malformed JSON request body.");
    });
    verifyAeRequestHash(c, aeId, rawBody);

    const payload = parseStrictBody(rawBody, PutConfigurationEntryPayloadSchema, "configuration");

    // Zero-Country-Lock & Platform Security: Tenant owners CANNOT update PLATFORM scope
    if (payload.scope_type === "PLATFORM") {
      throw new MizanApiError(
        "FORBIDDEN",
        "Platform-scoped configuration is immutable via tenant API. Tenant owner cannot modify Platform scope."
      );
    }
    if (payload.scope_type === "WORKSPACE") {
      const allowed = params.workspaceScopePermissionPredicate ?? hasPermission;
      if (!allowed(ctx.actor.role_code, "workspace.settings.manage")) {
        throw new MizanApiError("FORBIDDEN", "Missing permission: workspace.settings.manage");
      }
    }

    const port = requireUniversalFoundationPort(persistence);
    try {
      const entry = await port.putConfiguration(
        aeId,
        ctx.workspaceId,
        payload,
        ctx.actor.user_id,
        toAuditCtx(ctx, meta)
      );
      return c.json({ ok: true, data: entry, meta }, 200);
    } catch (err) {
      handleFoundationError(err);
    }
  });

  app.get("/api/v1/entities/:aeId/config/resolve", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "entity.read");

    const namespace = c.req.query("namespace")?.trim();
    const key = c.req.query("key")?.trim();
    const siteIdRaw = c.req.query("site_id")?.trim() || null;
    const siteId = siteIdRaw ? assertUuidParam(siteIdRaw, "site_id") : null;

    if (!namespace || !key) {
      throw new MizanApiError("VALIDATION_FAILED", "Query parameters 'namespace' and 'key' are required.");
    }

    const port = requireUniversalFoundationPort(persistence);
    try {
      const effective = await port.resolveEffectiveConfig(
        aeId,
        ctx.workspaceId,
        siteId,
        namespace,
        key
      );
      return c.json({ ok: true, data: effective, meta }, 200);
    } catch (err) {
      handleFoundationError(err);
    }
  });

  // -------------------------------------------------------------------------
  // Axis D: Quotas Ledger & Atomic Reservations
  // -------------------------------------------------------------------------
  app.post("/api/v1/entities/:aeId/quotas/reserve", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const idempotencyKey = requireIdempotencyKeyHeader(c);

    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "entity.settings.manage");

    const rawBody = await c.req.json().catch(() => {
      throw new MizanApiError("VALIDATION_FAILED", "Malformed JSON request body.");
    });
    verifyAeRequestHash(c, aeId, rawBody);
    const payload = parseStrictBody(rawBody, ReserveQuotaPayloadSchema, "quota reservation");

    const port = requireUniversalFoundationPort(persistence);
    try {
      const res = await port.reserveQuota(aeId, payload, idempotencyKey, ctx.actor.user_id, toAuditCtx(ctx, meta));
      return c.json({ ok: true, data: res, meta }, 201);
    } catch (err) {
      handleFoundationError(err);
    }
  });

  app.post("/api/v1/entities/:aeId/quotas/consume", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const idempotencyKey = requireIdempotencyKeyHeader(c);

    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "entity.settings.manage");

    const rawBody = await c.req.json().catch(() => {
      throw new MizanApiError("VALIDATION_FAILED", "Malformed JSON request body.");
    });
    verifyAeRequestHash(c, aeId, rawBody);
    const payload = parseStrictBody(rawBody, ConsumeQuotaPayloadSchema, "quota consume");

    const port = requireUniversalFoundationPort(persistence);
    try {
      const res = await port.consumeQuota(aeId, payload, idempotencyKey, ctx.actor.user_id, toAuditCtx(ctx, meta));
      return c.json({ ok: true, data: res, meta }, 200);
    } catch (err) {
      handleFoundationError(err);
    }
  });

  app.post("/api/v1/entities/:aeId/quotas/release/:id", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const reservationId = assertUuidParam(c.req.param("id"), "id");
    requireIdempotencyKeyHeader(c);

    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "entity.settings.manage");

    const rawBody = await c.req.json().catch(() => ({}));
    verifyAeRequestHash(c, aeId, rawBody ?? {});

    const port = requireUniversalFoundationPort(persistence);
    try {
      const res = await port.releaseQuota(aeId, reservationId, ctx.actor.user_id, toAuditCtx(ctx, meta));
      return c.json({ ok: true, data: res, meta }, 200);
    } catch (err) {
      handleFoundationError(err);
    }
  });

  app.get("/api/v1/entities/:aeId/quotas/status", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "entity.settings.manage");

    const port = requireUniversalFoundationPort(persistence);
    try {
      const status = await port.getQuotaStatus(aeId);
      return c.json({ ok: true, data: status, meta }, 200);
    } catch (err) {
      handleFoundationError(err);
    }
  });

  // -------------------------------------------------------------------------
  // Axis E: Custom Fields Engine
  // -------------------------------------------------------------------------
  app.post("/api/v1/entities/:aeId/custom-fields/definitions", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    requireIdempotencyKeyHeader(c);

    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "entity.settings.manage");

    const rawBody = await c.req.json().catch(() => {
      throw new MizanApiError("VALIDATION_FAILED", "Malformed JSON request body.");
    });
    verifyAeRequestHash(c, aeId, rawBody);
    const payload = parseStrictBody(rawBody, CreateCustomFieldDefPayloadSchema, "custom field definition");

    const port = requireUniversalFoundationPort(persistence);
    try {
      const def = await port.createCustomFieldDef(aeId, payload, ctx.actor.user_id, toAuditCtx(ctx, meta));
      return c.json({ ok: true, data: def, meta }, 201);
    } catch (err) {
      handleFoundationError(err);
    }
  });

  app.get("/api/v1/entities/:aeId/custom-fields/definitions", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "entity.read");

    const targetEntityType = c.req.query("target_entity_type")?.trim();
    if (!targetEntityType) {
      throw new MizanApiError("VALIDATION_FAILED", "Query parameter 'target_entity_type' is required.");
    }

    const port = requireUniversalFoundationPort(persistence);
    try {
      const defs = await port.listCustomFieldDefs(aeId, targetEntityType);
      return c.json({ ok: true, data: defs, meta }, 200);
    } catch (err) {
      handleFoundationError(err);
    }
  });

  app.post("/api/v1/entities/:aeId/custom-fields/values", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    if (
      !hasPermission(ctx.actor.role_code, "entity.settings.manage") &&
      !hasPermission(ctx.actor.role_code, "sales_invoice.create")
    ) {
      throw new MizanApiError(
        "FORBIDDEN",
        `Role '${ctx.actor.role_code}' is not authorized to mutate custom field values.`,
        { required_action: "entity.settings.manage" }
      );
    }

    const rawBody = await c.req.json().catch(() => {
      throw new MizanApiError("VALIDATION_FAILED", "Malformed JSON request body.");
    });
    verifyAeRequestHash(c, aeId, rawBody);
    assertNoSpoofedAttributionFields(rawBody);
    const payload = parseStrictBody(rawBody, SetCustomFieldValuePayloadSchema, "custom field value");

    const port = requireUniversalFoundationPort(persistence);
    try {
      const res = await port.setCustomFieldValue(aeId, payload, toAuditCtx(ctx, meta));
      return c.json({ ok: true, data: res, meta }, 200);
    } catch (err) {
      handleFoundationError(err);
    }
  });

  app.get("/api/v1/entities/:aeId/custom-fields/values/:targetId", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const targetId = assertUuidParam(c.req.param("targetId"), "targetId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "entity.read");

    const includeRestrictedPii = hasPermission(ctx.actor.role_code, "entity.settings.manage");
    const port = requireUniversalFoundationPort(persistence);
    try {
      const values = await port.getCustomFieldValues(aeId, targetId, includeRestrictedPii);
      return c.json({ ok: true, data: values, meta }, 200);
    } catch (err) {
      handleFoundationError(err);
    }
  });

  // -------------------------------------------------------------------------
  // Axis F: Safe Declarative Rule Engine
  // -------------------------------------------------------------------------
  app.post("/api/v1/entities/:aeId/rules", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    requireIdempotencyKeyHeader(c);

    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "entity.settings.manage");

    const rawBody = await c.req.json().catch(() => {
      throw new MizanApiError("VALIDATION_FAILED", "Malformed JSON request body.");
    });
    verifyAeRequestHash(c, aeId, rawBody);
    const payload = parseStrictBody(rawBody, CreateDeclarativeRulePayloadSchema, "declarative rule");

    const port = requireUniversalFoundationPort(persistence);
    try {
      const rule = await port.createDeclarativeRule(aeId, payload, ctx.actor.user_id, toAuditCtx(ctx, meta));
      return c.json({ ok: true, data: rule, meta }, 201);
    } catch (err) {
      handleFoundationError(err);
    }
  });

  app.get("/api/v1/entities/:aeId/rules", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "entity.settings.manage");

    const targetEvent = c.req.query("target_event")?.trim();
    const port = requireUniversalFoundationPort(persistence);
    try {
      const rules = await port.listDeclarativeRules(aeId, targetEvent);
      return c.json({ ok: true, data: rules, meta }, 200);
    } catch (err) {
      handleFoundationError(err);
    }
  });

  app.post("/api/v1/entities/:aeId/rules/evaluate", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "entity.read");

    const rawBody = await c.req.json().catch(() => {
      throw new MizanApiError("VALIDATION_FAILED", "Malformed JSON request body.");
    });
    verifyAeRequestHash(c, aeId, rawBody);
    const payload = parseStrictBody(rawBody, EvaluateRulePayloadSchema, "rule evaluation");

    const port = requireUniversalFoundationPort(persistence);
    try {
      const evalResults = await port.evaluateRules(aeId, payload.target_event, payload.context_data);
      return c.json({ ok: true, data: evalResults, meta }, 200);
    } catch (err) {
      handleFoundationError(err);
    }
  });

  // -------------------------------------------------------------------------
  // Axis G: Optional Compliance Packs
  // -------------------------------------------------------------------------
  app.get("/api/v1/compliance/packs", async (c) => {
    const meta = buildMeta(c);
    await authenticateVerifiedFirebaseUser({
      authorizationHeader: c.req.header("Authorization"),
      tokenVerifier,
    });

    const port = requireUniversalFoundationPort(persistence);
    const packs = await port.listCompliancePacks();
    return c.json({ ok: true, data: packs, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/compliance/subscriptions", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    requireIdempotencyKeyHeader(c);

    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "entity.settings.manage");

    const rawBody = await c.req.json().catch(() => {
      throw new MizanApiError("VALIDATION_FAILED", "Malformed JSON request body.");
    });
    verifyAeRequestHash(c, aeId, rawBody);
    const payload = parseStrictBody(rawBody, SubscribeCompliancePackPayloadSchema, "compliance subscription");

    const port = requireUniversalFoundationPort(persistence);
    try {
      const sub = await port.subscribeCompliancePack(aeId, payload, ctx.actor.user_id, toAuditCtx(ctx, meta));
      return c.json({ ok: true, data: sub, meta }, 201);
    } catch (err) {
      handleFoundationError(err);
    }
  });

  app.get("/api/v1/entities/:aeId/compliance/subscriptions", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "entity.read");

    const port = requireUniversalFoundationPort(persistence);
    try {
      const subs = await port.getEntityComplianceSubscriptions(aeId);
      return c.json({ ok: true, data: subs, meta }, 200);
    } catch (err) {
      handleFoundationError(err);
    }
  });

  // -------------------------------------------------------------------------
  // Axis H: Device Trust Foundation
  // -------------------------------------------------------------------------
  // 1. Self-Service Device Enrollment (Strict token + live AE membership binding)
  app.post("/api/v1/profile/devices/enroll", async (c) => {
    const meta = buildMeta(c);
    requireIdempotencyKeyHeader(c);

    await authenticateVerifiedFirebaseUser({
      authorizationHeader: c.req.header("Authorization"),
      tokenVerifier,
    });

    const rawBody = await c.req.json().catch(() => {
      throw new MizanApiError("VALIDATION_FAILED", "Malformed JSON request body.");
    });
    if (
      rawBody !== null &&
      typeof rawBody === "object" &&
      ("user_uid" in rawBody || "enrolled_by_principal_id" in rawBody)
    ) {
      throw new MizanApiError(
        "FORBIDDEN",
        "Client cannot supply user_uid or enrolled_by_principal_id; identity is server-derived from verified bearer token."
      );
    }
    assertNoSpoofedAttributionFields(rawBody);
    const payload = parseStrictBody(rawBody, EnrollDevicePayloadSchema, "device enrollment");

    const aeIdHeader = c.req.header("X-Accounting-Entity-Id")?.trim();
    const aeIdBody = payload.accounting_entity_id?.trim();
    if (aeIdHeader && aeIdBody && aeIdHeader !== aeIdBody) {
      throw new MizanApiError(
        "VALIDATION_FAILED",
        "Conflicting accounting_entity_id between X-Accounting-Entity-Id header and request body."
      );
    }
    const rawAeId = aeIdHeader || aeIdBody;
    if (!rawAeId) {
      throw new MizanApiError(
        "VALIDATION_FAILED",
        "Accounting entity identifier ('accounting_entity_id' or 'X-Accounting-Entity-Id') is required for device enrollment.",
        {
          field_errors: [
            {
              path: "accounting_entity_id",
              code: "MISSING_ACCOUNTING_ENTITY_ID",
              message: "Provide accounting_entity_id in the body or X-Accounting-Entity-Id header.",
            },
          ],
        }
      );
    }
    const resolvedAeId = assertUuidParam(rawAeId, "accounting_entity_id");

    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: resolvedAeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "entity.read");
    if (ctx.actor.role_code === "viewer") {
      throw new MizanApiError("FORBIDDEN", "Viewer role cannot enroll operational devices.", {
        required_action: "device.register",
      });
    }
    verifyAeRequestHash(c, resolvedAeId, rawBody);

    const port = requireUniversalFoundationPort(persistence);
    try {
      const device = await port.enrollDevice(
        resolvedAeId,
        ctx.firebaseUid,
        ctx.actor.user_id,
        payload,
        toAuditCtx(ctx, meta)
      );
      return c.json({ ok: true, data: device, meta }, 201);
    } catch (err) {
      handleFoundationError(err);
    }
  });

  // 2. Self-Service My Devices List
  app.get("/api/v1/profile/devices", async (c) => {
    const meta = buildMeta(c);
    const actorUid = await authenticateDeviceActorUid(c);

    const port = requireUniversalFoundationPort(persistence);
    const devices = await port.listMyDevices(actorUid);
    return c.json({ ok: true, data: devices, meta }, 200);
  });

  // 3. Device Challenge (Authenticated proof-of-possession handshake)
  app.post("/api/v1/devices/challenge", async (c) => {
    const meta = buildMeta(c);
    const actorUid = await authenticateDeviceActorUid(c);

    const rawBody = await c.req.json().catch(() => {
      throw new MizanApiError("VALIDATION_FAILED", "Malformed JSON request body.");
    });
    const payload = parseStrictBody(rawBody, CreateDeviceChallengePayloadSchema, "device challenge");

    const port = requireUniversalFoundationPort(persistence);
    try {
      const challenge = await port.createDeviceChallenge(
        payload.device_id,
        actorUid,
        payload.client_timestamp
      );
      return c.json({ ok: true, data: challenge, meta }, 200);
    } catch (err) {
      handleFoundationError(err);
    }
  });

  // 4. Verify Device Signature (Authenticated proof-of-possession verification)
  app.post("/api/v1/devices/verify-signature", async (c) => {
    const meta = buildMeta(c);
    const actorUid = await authenticateDeviceActorUid(c);

    const rawBody = await c.req.json().catch(() => {
      throw new MizanApiError("VALIDATION_FAILED", "Malformed JSON request body.");
    });
    const payload = parseStrictBody(rawBody, VerifyDeviceSignaturePayloadSchema, "device signature verification");

    const port = requireUniversalFoundationPort(persistence);
    try {
      const result = await port.verifyDeviceSignature(
        payload.device_id,
        payload.challenge_nonce,
        payload.signature_base64,
        payload.payload_canonical_hash,
        actorUid
      );
      return c.json({ ok: true, data: result, meta }, 200);
    } catch (err) {
      handleFoundationError(err);
    }
  });

  // 5. Admin Device List (Requires canonical 187 permission: device.read)
  app.get("/api/v1/entities/:aeId/devices", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "device.read");

    const port = requireUniversalFoundationPort(persistence);
    try {
      const devices = await port.listEntityDevices(aeId);
      return c.json({ ok: true, data: devices, meta }, 200);
    } catch (err) {
      handleFoundationError(err);
    }
  });

  // 6. Admin Device Status Update (Requires canonical 187 permission: device.suspend or device.revoke)
  app.post("/api/v1/entities/:aeId/devices/:deviceId/status", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const deviceId = assertUuidParam(c.req.param("deviceId"), "deviceId");
    requireIdempotencyKeyHeader(c);

    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });

    const rawBody = await c.req.json().catch(() => {
      throw new MizanApiError("VALIDATION_FAILED", "Malformed JSON request body.");
    });
    verifyAeRequestHash(c, aeId, rawBody);
    const payload = parseStrictBody(rawBody, UpdateDeviceStatusPayloadSchema, "device status update");

    if (payload.status === "SUSPENDED" || payload.status === "ACTIVE") {
      assertPermission(ctx.actor.role_code, "device.suspend");
    } else if (payload.status === "REVOKED") {
      assertPermission(ctx.actor.role_code, "device.revoke");
    }

    const port = requireUniversalFoundationPort(persistence);
    try {
      const updated = await port.updateDeviceStatus(
        aeId,
        deviceId,
        payload.status,
        payload.revocation_reason,
        toAuditCtx(ctx, meta)
      );
      return c.json({ ok: true, data: updated, meta }, 200);
    } catch (err) {
      handleFoundationError(err);
    }
  });
}

