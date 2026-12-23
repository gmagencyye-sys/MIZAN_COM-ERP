import type { Context, Hono } from "hono";
import type { z } from "zod";
import type { ServerClock } from "../contracts/attribution.js";
import {
  computeCanonicalRequestHash,
  verifyOptionalClientRequestHash,
} from "../contracts/canonical-hash.js";
import { MizanApiError, type ResponseMeta } from "../contracts/error-catalog.js";
import {
  CreateCustomFieldDefPayloadSchema,
  CreateDeclarativeRulePayloadSchema,
  EnrollDevicePayloadSchema,
  PutConfigurationEntryPayloadSchema,
  ReserveQuotaPayloadSchema,
  ConsumeQuotaPayloadSchema,
  SetCustomFieldValuePayloadSchema,
  SubscribeCompliancePackPayloadSchema,
} from "../contracts/universal-registry-schemas.js";
import type { MizanPersistencePort } from "../db/persistence-port.js";
import {
  UniversalFoundationError,
  type UniversalFoundationPort,
} from "../db/pg-universal-foundation-repo.js";
import { assertPermission, getRolePermissions } from "../security/permissions.js";
import {
  authenticateAndResolveContext,
  authenticateVerifiedFirebaseUser,
  type MembershipStore,
  type TokenVerifier,
} from "../security/trusted-context.js";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuidParam(value: string, paramName: string): string {
  if (!UUID_REGEX.test(value)) {
    throw new MizanApiError("VALIDATION_FAILED", `Invalid UUID path parameter '${paramName}'.`, {
      field_errors: [{ path: `param.${paramName}`, code: "INVALID_UUID", message: "Must be a valid UUID." }],
    });
  }
  return value;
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
    let code: any = "VALIDATION_FAILED";
    if (err.httpStatus === 403) code = "FORBIDDEN";
    else if (err.httpStatus === 404) code = "NOT_FOUND";
    else if (err.httpStatus === 409) code = "CONFLICT";
    else if (err.httpStatus === 503) code = "QUOTA_EXCEEDED";
    else if (err.httpStatus >= 500) code = "INTERNAL";

    throw new MizanApiError(code, err.message, err.details as any);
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

  // -------------------------------------------------------------------------
  // Axis A: Universal 60-Module Catalog & Crosswalk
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

    return c.json({
      ok: true,
      data: catalog,
      meta,
    }, 200);
  });

  // -------------------------------------------------------------------------
  // Axis B: Global Configuration Studio
  // -------------------------------------------------------------------------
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

    const payload = parseStrictBody(rawBody, PutConfigurationEntryPayloadSchema, "configuration");

    // Zero-Country-Lock & Platform Security: Tenant owners CANNOT update PLATFORM scope
    if (payload.scope_type === "PLATFORM") {
      throw new MizanApiError(
        "FORBIDDEN",
        "Platform-scoped configuration is immutable via tenant API. Tenant owner cannot modify Platform scope."
      );
    }

    const port = requireUniversalFoundationPort(persistence);
    try {
      const entry = await port.putConfiguration(
        aeId,
        ctx.workspaceId,
        payload,
        ctx.actor.user_id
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
    const siteId = c.req.query("site_id")?.trim() || null;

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
    const payload = parseStrictBody(rawBody, ReserveQuotaPayloadSchema, "quota reservation");

    const port = requireUniversalFoundationPort(persistence);
    try {
      const res = await port.reserveQuota(aeId, payload, ctx.actor.user_id);
      return c.json({ ok: true, data: res, meta }, 201);
    } catch (err) {
      handleFoundationError(err);
    }
  });

  app.post("/api/v1/entities/:aeId/quotas/consume", async (c) => {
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
    const payload = parseStrictBody(rawBody, ConsumeQuotaPayloadSchema, "quota consume");

    const port = requireUniversalFoundationPort(persistence);
    try {
      const res = await port.consumeQuota(aeId, payload, ctx.actor.user_id);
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

    const port = requireUniversalFoundationPort(persistence);
    try {
      const res = await port.releaseQuota(aeId, reservationId, ctx.actor.user_id);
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
    const payload = parseStrictBody(rawBody, CreateCustomFieldDefPayloadSchema, "custom field definition");

    const port = requireUniversalFoundationPort(persistence);
    try {
      const def = await port.createCustomFieldDef(aeId, payload, ctx.actor.user_id);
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
    assertPermission(ctx.actor.role_code, "entity.read");

    const rawBody = await c.req.json().catch(() => {
      throw new MizanApiError("VALIDATION_FAILED", "Malformed JSON request body.");
    });
    const payload = parseStrictBody(rawBody, SetCustomFieldValuePayloadSchema, "custom field value");

    const port = requireUniversalFoundationPort(persistence);
    try {
      const res = await port.setCustomFieldValue(aeId, payload);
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

    const port = requireUniversalFoundationPort(persistence);
    try {
      const values = await port.getCustomFieldValues(aeId, targetId);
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
    const payload = parseStrictBody(rawBody, CreateDeclarativeRulePayloadSchema, "declarative rule");

    const port = requireUniversalFoundationPort(persistence);
    try {
      const rule = await port.createDeclarativeRule(aeId, payload, ctx.actor.user_id);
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
    if (!rawBody || typeof rawBody !== "object" || typeof (rawBody as any).target_event !== "string") {
      throw new MizanApiError("VALIDATION_FAILED", "Field 'target_event' is required.");
    }
    const contextData = typeof (rawBody as any).context_data === "object" && (rawBody as any).context_data !== null ? (rawBody as any).context_data : {};

    const port = requireUniversalFoundationPort(persistence);
    try {
      const evalResults = await port.evaluateRules(aeId, (rawBody as any).target_event, contextData);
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
    const payload = parseStrictBody(rawBody, SubscribeCompliancePackPayloadSchema, "compliance subscription");

    const port = requireUniversalFoundationPort(persistence);
    try {
      const sub = await port.subscribeCompliancePack(aeId, payload, ctx.actor.user_id);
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
  // 1. Self-Service Device Enrollment
  app.post("/api/v1/profile/devices/enroll", async (c) => {
    const meta = buildMeta(c);
    requireIdempotencyKeyHeader(c);

    const verifiedUser = await authenticateVerifiedFirebaseUser({
      authorizationHeader: c.req.header("Authorization"),
      tokenVerifier,
    });

    const rawBody = await c.req.json().catch(() => {
      throw new MizanApiError("VALIDATION_FAILED", "Malformed JSON request body.");
    });
    const payload = parseStrictBody(rawBody, EnrollDevicePayloadSchema, "device enrollment");

    const aeIdHeader = c.req.header("X-Accounting-Entity-Id");
    const resolvedAeId = aeIdHeader ?? "00000000-0000-4000-8000-000000000001";

    const port = requireUniversalFoundationPort(persistence);
    try {
      const device = await port.enrollDevice(
        resolvedAeId,
        verifiedUser.firebaseUid,
        verifiedUser.firebaseUid,
        payload
      );
      return c.json({ ok: true, data: device, meta }, 201);
    } catch (err) {
      handleFoundationError(err);
    }
  });

  // 2. Self-Service My Devices List
  app.get("/api/v1/profile/devices", async (c) => {
    const meta = buildMeta(c);
    const verifiedUser = await authenticateVerifiedFirebaseUser({
      authorizationHeader: c.req.header("Authorization"),
      tokenVerifier,
    });

    const port = requireUniversalFoundationPort(persistence);
    const devices = await port.listMyDevices(verifiedUser.firebaseUid);
    return c.json({ ok: true, data: devices, meta }, 200);
  });

  // 3. Device Challenge (Challenge-Response handshake)
  app.post("/api/v1/devices/challenge", async (c) => {
    const meta = buildMeta(c);
    const rawBody = await c.req.json().catch(() => {
      throw new MizanApiError("VALIDATION_FAILED", "Malformed JSON request body.");
    });
    if (!rawBody || typeof rawBody !== "object" || typeof (rawBody as any).device_id !== "string") {
      throw new MizanApiError("VALIDATION_FAILED", "Field 'device_id' is required.");
    }

    const port = requireUniversalFoundationPort(persistence);
    try {
      const challenge = await port.createDeviceChallenge((rawBody as any).device_id);
      return c.json({ ok: true, data: challenge, meta }, 200);
    } catch (err) {
      handleFoundationError(err);
    }
  });

  // 4. Verify Device Signature
  app.post("/api/v1/devices/verify-signature", async (c) => {
    const meta = buildMeta(c);
    const rawBody = (await c.req.json().catch(() => {
      throw new MizanApiError("VALIDATION_FAILED", "Malformed JSON request body.");
    })) as Record<string, unknown> | null;
    const { device_id, challenge_nonce, signature_base64, payload_canonical_hash } = rawBody ?? {};
    if (
      typeof device_id !== "string" ||
      typeof challenge_nonce !== "string" ||
      typeof signature_base64 !== "string" ||
      typeof payload_canonical_hash !== "string"
    ) {
      throw new MizanApiError(
        "VALIDATION_FAILED",
        "Fields 'device_id', 'challenge_nonce', 'signature_base64', and 'payload_canonical_hash' are required strings."
      );
    }

    const port = requireUniversalFoundationPort(persistence);
    try {
      const result = await port.verifyDeviceSignature(
        device_id,
        challenge_nonce,
        signature_base64,
        payload_canonical_hash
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

    const rawBody = (await c.req.json().catch(() => {
      throw new MizanApiError("VALIDATION_FAILED", "Malformed JSON request body.");
    })) as Record<string, unknown> | null;
    const status = rawBody?.["status"];
    const reason = typeof rawBody?.["reason"] === "string" ? rawBody["reason"] : undefined;

    if (status === "SUSPENDED") {
      assertPermission(ctx.actor.role_code, "device.suspend");
    } else if (status === "REVOKED") {
      assertPermission(ctx.actor.role_code, "device.revoke");
    } else if (status === "ACTIVE") {
      assertPermission(ctx.actor.role_code, "device.suspend");
    } else {
      throw new MizanApiError(
        "VALIDATION_FAILED",
        "Field 'status' must be one of: 'ACTIVE', 'SUSPENDED', 'REVOKED'."
      );
    }

    const port = requireUniversalFoundationPort(persistence);
    try {
      const updated = await port.updateDeviceStatus(aeId, deviceId, status as any, reason);
      return c.json({ ok: true, data: updated, meta }, 200);
    } catch (err) {
      handleFoundationError(err);
    }
  });
}
