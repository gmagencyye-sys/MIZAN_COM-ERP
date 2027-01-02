import { runWithIdentity } from "../security/identity-context.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { z } from "zod";
import type { Context } from "hono";
import { AccountingConstraintError, MoneyOverflowError } from "../accounting/money-engine.js";
import {
  assertNoSpoofedAttributionFields,
  SystemUtcClock,
  type ServerClock,
} from "../contracts/attribution.js";
import {
  computeCanonicalRequestHash,
  verifyOptionalClientRequestHash,
} from "../contracts/canonical-hash.js";
import { createCommandEnvelopeSchema } from "../contracts/command-envelope.js";
import { registerO2cRoutes } from "./o2c-routes.js";
import { registerOnboardingRoutes } from "./onboarding-routes.js";
import { registerP2pRoutes } from "./p2p-routes.js";
import { registerBatch3Routes } from "./batch3-routes.js";
import { registerWave2bRoutes } from "./wave2b-routes.js";
import { registerV1ClosureRoutes } from "./v1-closure-routes.js";
import { registerE2Routes } from "./e2-routes.js";
import { registerE3Routes } from "./e3-routes.js";
import { registerE4Routes } from "./e4-routes.js";
import { registerSitesAttachmentsRoutes } from "./m47-m49-routes.js";
import { registerHrPayrollRoutes } from "./hr-payroll-routes.js";
import { registerRentalLeasesRoutes } from "./rental-leases-routes.js";
import { registerProjectsTimeTrackingRoutes } from "./projects-time-routes.js";
import { registerWorkOrdersRoutes } from "./work-orders-routes.js";
import { registerBomRoutes } from "./bom-routes.js";
import { registerProductionOrderRoutes } from "./production-orders-routes.js";
import { registerUniversalFoundationRoutes } from "./universal-foundation-routes.js";
import { createInMemoryRateLimitMiddleware, type RateLimiterConfig } from "./rate-limiter.js";
import {
  AiFinancialAdvisorPayloadSchema,
  AiInvoiceDraftExtractPayloadSchema,
  AppendExchangeRatePayloadSchema,
  CreateSalesInvoicePayloadSchema,
  MediaAssetOutputSchema,
  PostJournalEntryPayloadSchema,
  ReverseJournalEntryPayloadSchema,
  UploadEntityLogoPayloadSchema,
  UploadMediaImagePayloadSchema,
} from "../contracts/domain-schemas.js";
import {
  buildErrorResponseEnvelope,
  extractSanitizedInternalDiagnostic,
  MizanApiError,
  type MizanErrorCode,
  type ResponseMeta,
} from "../contracts/error-catalog.js";
import { buildMizanOpenApi31Document } from "../contracts/openapi-generator.js";
import {
  assertIdempotencyActorMatches,
  createInMemoryCoreRepository,
  createInMemoryPersistencePort,
  extractActorPrincipalIdFromBody,
  type BackendCoreRepository,
  type MizanPersistencePort,
  type StoredAccount,
  type StoredExchangeRate,
  type StoredFiscalPeriod,
  type StoredIdempotencyRecord,
  type StoredJournalEntry,
} from "../db/persistence-port.js";
import {
  buildSafePrivateStorageKey,
  createInMemoryPrivateMediaStorage,
  validateBase64ImageUpload,
  type PrivateMediaStoragePort,
} from "../security/media-validator.js";
import {
  CreateDebitNotePayloadSchema,
  V1_0_THIRTY_THREE_MODULES,
} from "../contracts/v1-module-schemas.js";
import { FULL_60_MODULE_CATALOG } from "../contracts/v2-enterprise-schemas.js";
import {
  assertPermission,
  CANONICAL_PERMISSIONS,
  getRolePermissions,
  hasPermission,
  PERMISSION_CATALOG_METADATA,
  projectSensitiveFields,
} from "../security/permissions.js";
import { createServerAiGateway, type ServerAiGateway } from "../security/server-ai-gateway.js";
import {
  authenticateActivePrincipal,
  authenticateAndResolveContext,
  type MembershipStore,
  type TokenVerifier,
} from "../security/trusted-context.js";

export {
  createInMemoryCoreRepository,
  type BackendCoreRepository,
  type MizanPersistencePort,
  type StoredAccount,
  type StoredExchangeRate,
  type StoredFiscalPeriod,
  type StoredIdempotencyRecord,
  type StoredJournalEntry,
};

/**
 * MIZAN ERP — Runtime-Agnostic Unified Hono Backend Core (ADR-023)
 *
 * Wired cleanly via Hexagonal Persistence Port (`MizanPersistencePort`):
 *  - InMemoryPersistencePort for fast unit/contract tests
 *  - PgPersistencePort for live PostgreSQL 16/17/18 (`SET LOCAL ROLE mizan_app` + `FORCE RLS`)
 */

import { assertRecoveryReadable, redactRecoveryData, type PermissionPredicate } from "./idempotency-recovery.js";

export interface InternalErrorDiagnosticLog {
  readonly event: "mizan.http.error";
  readonly timestamp_utc: string;
  readonly request_id: string;
  readonly correlation_id: string;
  readonly trace_id: string;
  readonly method: string;
  readonly route_path: string;
  readonly http_status: number;
  readonly error_code: MizanErrorCode;
  readonly error_class: string;
  readonly sqlstate?: string;
  readonly constraint_name?: string;
  readonly conflict_reason?: string;
}

export interface MizanBackendDeps {
  readonly tokenVerifier: TokenVerifier;
  readonly membershipStore: MembershipStore;
  readonly repo?: BackendCoreRepository;
  readonly persistence?: MizanPersistencePort;
  readonly mediaStorage?: PrivateMediaStoragePort;
  readonly aiGateway?: ServerAiGateway;
  readonly clock?: ServerClock;
  readonly allowedOrigins?: readonly string[];
  readonly strictProductionMode?: boolean;
  readonly rateLimitConfig?: RateLimiterConfig;
  readonly onInternalErrorDiagnostic?: (entry: InternalErrorDiagnosticLog) => void;
  /** Read gate used by idempotency recovery; defaults to hasPermission. Injected by tests only. */
  readonly recoveryPermissionPredicate?: PermissionPredicate;
  /** Gate for WORKSPACE-scoped configuration writes; defaults to hasPermission. Injected by tests only. */
  readonly workspaceScopePermissionPredicate?: PermissionPredicate;
}

const REQUEST_META_CACHE = new WeakMap<Context, ResponseMeta>();

function buildMeta(c: Context): ResponseMeta {
  const existing = REQUEST_META_CACHE.get(c);
  if (existing) return existing;
  const reqId = c.req.header("X-Request-Id")?.trim() || `req_${randomUUID()}`;
  const corrId = c.req.header("X-Correlation-Id")?.trim() || `corr_${randomUUID()}`;
  const meta: ResponseMeta = {
    correlation_id: corrId,
    trace_id: `trace_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
    request_id: reqId,
  };
  REQUEST_META_CACHE.set(c, meta);
  return meta;
}

function requireIdempotencyKeyHeader(c: Context): string {
  const key = c.req.header("Idempotency-Key")?.trim() ?? "";
  if (key.length < 8 || key.length > 128) {
    throw new MizanApiError(
      "VALIDATION_FAILED",
      "Header 'Idempotency-Key' is required and must be 8..128 characters.",
      {
        field_errors: [
          {
            path: "header.Idempotency-Key",
            code: "INVALID_IDEMPOTENCY_KEY",
            message: "Provide a unique Idempotency-Key header (8..128 chars).",
          },
        ],
      }
    );
  }
  return key;
}

// Date.parse stops at milliseconds; PostgreSQL keeps microseconds, so compare the fraction too.
function isoInstantNanos(value: string): bigint {
  const fraction = /\.(\d+)/.exec(value)?.[1] ?? "";
  const wholeSecondMs = Date.parse(value.replace(/\.\d+/, ""));
  return BigInt(wholeSecondMs) * 1_000_000n + BigInt(fraction.padEnd(9, "0").slice(0, 9));
}

// Strict ISO only: a calendar date or an offset timestamp. A date-only bound covers the whole UTC day.
const auditDateBound = (field: string, dayTime: string) =>
  z
    .union([z.iso.date(), z.iso.datetime({ offset: true })], {
      error: `${field} must be a valid ISO date or timestamp.`,
    })
    .transform((v) => (v.length === 10 ? `${v}T${dayTime}Z` : v))
    .optional();

const auditFiltersSchema = z
  .strictObject({
    action: z.string().trim().min(1).max(120).optional(),
    entity_table: z.string().trim().min(1).max(120).optional(),
    actor: z.string().trim().min(1).max(120).optional(),
    date_from: auditDateBound("date_from", "00:00:00.000000"),
    date_to: auditDateBound("date_to", "23:59:59.999999"),
  })
  .refine(
    (q) => !q.date_from || !q.date_to || isoInstantNanos(q.date_from) <= isoInstantNanos(q.date_to),
    { message: "date_from must be less than or equal to date_to." }
  );

export function createMizanBackendApp(deps: MizanBackendDeps): Hono {
  const isStrictProduction =
    deps.strictProductionMode === true ||
    process.env["MIZAN_APP_ENV"] === "production" ||
    process.env["NODE_ENV"] === "production";

  if (isStrictProduction) {
    if (!deps.persistence) {
      throw new Error(
        "PROHIBITED_PRODUCTION_FALLBACK: In-Memory persistence is forbidden in production mode. Inject PostgreSQL PgPersistencePort."
      );
    }
    if (!deps.mediaStorage) {
      throw new Error(
        "PROHIBITED_PRODUCTION_FALLBACK: In-Memory media storage is forbidden in production mode. Inject a persistent PrivateMediaStoragePort."
      );
    }
  }

  if (deps.allowedOrigins?.some((o) => o === "*" || o.includes("*"))) {
    throw new Error("PROHIBITED_CORS_WILDCARD: Wildcard '*' origin is strictly forbidden.");
  }

  const app = new Hono();
  const clock = deps.clock ?? SystemUtcClock;
  const persistence: MizanPersistencePort =
    deps.persistence ??
    (deps.repo ? createInMemoryPersistencePort(deps.repo) : createInMemoryPersistencePort(createInMemoryCoreRepository()));
  const mediaStorage: PrivateMediaStoragePort = deps.mediaStorage ?? createInMemoryPrivateMediaStorage();
  const aiGateway: ServerAiGateway = deps.aiGateway ?? createServerAiGateway({ enabled: false });

  // Strict origin handling & security headers — NEVER wildcard CORS on authenticated endpoints
  app.use("/api/v1/*", async (c, next) => {
    const origin = c.req.header("Origin");
    const isAllowedOrigin = Boolean(origin && deps.allowedOrigins && deps.allowedOrigins.includes(origin));

    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "no-referrer");
    c.header("Cache-Control", "no-store");
    c.header("Vary", "Origin");

    if (isAllowedOrigin && origin) {
      c.header("Access-Control-Allow-Origin", origin);
      c.header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
      c.header(
        "Access-Control-Allow-Headers",
        "Authorization, Content-Type, Idempotency-Key, X-Request-Id, X-Correlation-Id, X-Request-Hash, X-Mizan-Client-Platform, X-Mizan-Ledger-Mode"
      );
      c.header("Access-Control-Max-Age", "600");
    }

    if (c.req.method === "OPTIONS") {
      if (origin && !isAllowedOrigin) {
        const meta = buildMeta(c);
        const err = new MizanApiError("FORBIDDEN", "Origin is not permitted by CORS allowlist.");
        return c.json(buildErrorResponseEnvelope({ error: err, meta }), 403);
      }
      return c.body(null, 204);
    }

    await next();
  });

  const rateLimiter = createInMemoryRateLimitMiddleware({
    ...(deps.rateLimitConfig ? { config: deps.rateLimitConfig } : {}),
    buildMeta,
  });
  app.use("/api/v1/*", (_c, next) => runWithIdentity(next));
  app.use("/api/v1/*", rateLimiter.middleware);

  const emitDiagnostic = (params: {
    readonly c: Context;
    readonly meta: ResponseMeta;
    readonly responseError: MizanApiError;
    readonly rawError: unknown;
  }): void => {
    const diag = extractSanitizedInternalDiagnostic(params.rawError);
    const conflictReason =
      typeof params.responseError.details["conflict_reason"] === "string"
        ? params.responseError.details["conflict_reason"]
        : undefined;
    const entry: InternalErrorDiagnosticLog = {
      event: "mizan.http.error",
      timestamp_utc: clock.nowUtcIso(),
      request_id: params.meta.request_id,
      correlation_id: params.meta.correlation_id,
      trace_id: params.meta.trace_id,
      method: params.c.req.method,
      route_path: params.c.req.path,
      http_status: params.responseError.httpStatus,
      error_code: params.responseError.code,
      error_class: diag.errorClass,
      ...(diag.sqlState ? { sqlstate: diag.sqlState } : {}),
      ...(diag.constraintName ? { constraint_name: diag.constraintName } : {}),
      ...(conflictReason ? { conflict_reason: conflictReason } : {}),
    };
    if (deps.onInternalErrorDiagnostic) {
      deps.onInternalErrorDiagnostic(entry);
    } else {
      console.error(JSON.stringify(entry));
    }
  };

  app.onError((err, c) => {
    const meta = buildMeta(c);
    if (err instanceof MizanApiError) {
      const safeErr =
        err.code === "INTERNAL"
          ? new MizanApiError("INTERNAL", "An unexpected internal error occurred.", {
              request_id: meta.request_id,
              correlation_id: meta.correlation_id,
            })
          : err;
      emitDiagnostic({ c, meta, responseError: safeErr, rawError: err });
      return c.json(buildErrorResponseEnvelope({ error: safeErr, meta }), safeErr.httpStatus);
    }
    if (err instanceof SyntaxError) {
      const mapped = new MizanApiError("VALIDATION_FAILED", "Malformed JSON request body.");
      emitDiagnostic({ c, meta, responseError: mapped, rawError: err });
      return c.json(buildErrorResponseEnvelope({ error: mapped, meta }), mapped.httpStatus);
    }
    if (err instanceof AccountingConstraintError) {
      const mapped = new MizanApiError(err.apiCode, err.message, { constraint_code: "ACCOUNTING_CONSTRAINT" });
      emitDiagnostic({ c, meta, responseError: mapped, rawError: err });
      return c.json(buildErrorResponseEnvelope({ error: mapped, meta }), mapped.httpStatus);
    }
    if (err instanceof MoneyOverflowError) {
      const mapped = new MizanApiError("VALIDATION_FAILED", err.message, { code: err.code });
      emitDiagnostic({ c, meta, responseError: mapped, rawError: err });
      return c.json(buildErrorResponseEnvelope({ error: mapped, meta }), mapped.httpStatus);
    }
    const internal = new MizanApiError(
      "INTERNAL",
      "An unexpected internal error occurred.",
      { request_id: meta.request_id, correlation_id: meta.correlation_id }
    );
    emitDiagnostic({ c, meta, responseError: internal, rawError: err });
    return c.json(buildErrorResponseEnvelope({ error: internal, meta }), 500);
  });

  // Liveness & OpenAPI 3.1
  app.get("/api/v1/health", (c) =>
    c.json({ ok: true, service: "mizan-backend-core", architecture: "ADR-023", utc: clock.nowUtcIso() }, 200)
  );

  app.get("/api/v1/openapi.json", (c) => c.json(buildMizanOpenApi31Document(), 200));

  // Idempotency recovery endpoint (SEC-04: RBAC + original-actor verification + field projection)
  app.get("/api/v1/entities/:aeId/idempotency/:key", async (c) => {
    const aeId = c.req.param("aeId");
    const key = c.req.param("key");
    const meta = buildMeta(c);

    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier: deps.tokenVerifier,
      membershipStore: deps.membershipStore,
    });
    assertPermission(ctx.actor.role_code, "entity.read");

    const record = await persistence.getIdempotencyRecord(aeId, key);
    if (!record) {
      throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Idempotency record not found.", {
        resource_type: "idempotency_record",
      });
    }

    assertIdempotencyActorMatches(
      record.actorPrincipalId ?? extractActorPrincipalIdFromBody(record.responseBody),
      ctx.actor.user_id
    );

    const effects = record.responseBody["effects"];
    if (Array.isArray(effects)) {
      const effectReadPerms: ReadonlyArray<readonly [string, string]> = [
        ["exchange_rate.", "exchange_rate.read"],
        ["journal_entry.", "journal_entry.read"],
        ["sales_invoice.", "sales_invoice.read"],
        ["sales_return.", "sales_return.read"],
        ["cash_receipt.", "cash_receipt.read"],
        ["debit_note.", "purchase_return.read"],
        ["invitation.", "entity.members.read"],
      ];
      for (const eff of effects) {
        if (eff && typeof eff === "object" && !Array.isArray(eff)) {
          const effType = (eff as Record<string, unknown>)["type"];
          if (typeof effType === "string") {
            for (const [prefix, perm] of effectReadPerms) {
              if (effType.startsWith(prefix)) {
                assertPermission(ctx.actor.role_code, perm);
              }
            }
          }
        }
      }
    }

    const kind = record.resourceId
      ? await persistence.getRecoveryResourceKind(aeId, record.resourceId)
      : null;
    if (kind) {
      assertRecoveryReadable(kind, ctx.actor.role_code, deps.recoveryPermissionPredicate ?? hasPermission);
    }

    const rawData = record.responseBody["data"];
    const safeRecordBody =
      rawData && typeof rawData === "object" && !Array.isArray(rawData)
        ? {
            ...record.responseBody,
            data: redactRecoveryData(
              projectSensitiveFields(ctx.actor.role_code, rawData as Record<string, unknown>),
              ctx.actor.role_code
            ),
          }
        : record.responseBody;

    return c.json({ ok: true, idempotency_key: key, record: safeRecordBody, meta }, 200);
  });

  // --- Exchange Rates (AUD-04: STRICT APPEND-ONLY) ---
  app.post("/api/v1/entities/:aeId/exchange-rates", async (c) => {
    const aeId = c.req.param("aeId");
    const meta = buildMeta(c);
    const idempotencyKey = requireIdempotencyKeyHeader(c);
    const rawBody: unknown = await c.req.json();
    assertNoSpoofedAttributionFields(rawBody);

    const parsed = createCommandEnvelopeSchema(AppendExchangeRatePayloadSchema).safeParse(rawBody);
    if (!parsed.success) {
      throw new MizanApiError("VALIDATION_FAILED", "Invalid exchange rate command envelope.", {
        field_errors: parsed.error.issues.map((i) => ({
          path: i.path.join("."),
          code: i.code,
          message: i.message,
        })),
      });
    }
    const env = parsed.data;

    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier: deps.tokenVerifier,
      membershipStore: deps.membershipStore,
    });
    assertPermission(ctx.actor.role_code, "exchange_rate.append");

    const rawWirePayload = (rawBody as Record<string, unknown>)["payload"];
    const { requestHash } = computeCanonicalRequestHash({
      method: "POST",
      path: `/api/v1/entities/${aeId}/exchange-rates`,
      accountingEntityId: aeId,
      payload: rawWirePayload,
      ...(env.expected_version !== undefined ? { expectedVersion: env.expected_version } : {}),
    });
    verifyOptionalClientRequestHash(c.req.header("X-Request-Hash"), requestHash);

    const result = await persistence.appendExchangeRate({
      ctx,
      commandId: env.command_id,
      idempotencyKey,
      requestHash,
      payload: env.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(result.body, result.statusCode);
  });

  // Explicit fail-closed rejection for any attempt to mutate/delete exchange_rates (AUD-04)
  const rejectExchangeRateMutation = () => {
    throw new MizanApiError(
      "CONFLICT",
      "APPEND_ONLY_VIOLATION: exchange_rates cannot be updated or deleted; append a new revision instead.",
      { conflict_reason: "APPEND_ONLY_VIOLATION" }
    );
  };
  app.put("/api/v1/entities/:aeId/exchange-rates/:rateId", rejectExchangeRateMutation);
  app.patch("/api/v1/entities/:aeId/exchange-rates/:rateId", rejectExchangeRateMutation);
  app.delete("/api/v1/entities/:aeId/exchange-rates/:rateId", rejectExchangeRateMutation);

  // --- Journal Entries (Double-Entry Append-Only + TD-06 Draft Boundary + Owner Decision 3 Attribution) ---
  app.post("/api/v1/entities/:aeId/journal-entries", async (c) => {
    const aeId = c.req.param("aeId");
    const meta = buildMeta(c);
    const idempotencyKey = requireIdempotencyKeyHeader(c);
    const rawBody: unknown = await c.req.json();
    assertNoSpoofedAttributionFields(rawBody);

    const parsed = createCommandEnvelopeSchema(PostJournalEntryPayloadSchema).safeParse(rawBody);
    if (!parsed.success) {
      throw new MizanApiError("VALIDATION_FAILED", "Invalid journal entry command envelope.", {
        field_errors: parsed.error.issues.map((i) => ({
          path: i.path.join("."),
          code: i.code,
          message: i.message,
        })),
      });
    }
    const env = parsed.data;

    // Owner Decision 2 (TD-06): Offline local drafts CANNOT post directly as CLOUD_POSTED
    if (env.execution_mode === "CLOUD_LINKED_LOCAL_DRAFT") {
      throw new MizanApiError(
        "CONFLICT",
        "TD-06 Policy: Offline local drafts cannot be auto-posted as committed journal entries before ratified sync verification.",
        { conflict_reason: "OFFLINE_DRAFT_AUTO_POST_FORBIDDEN" }
      );
    }

    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      ...(env.payload.site_id !== undefined ? { siteId: env.payload.site_id } : {}),
      tokenVerifier: deps.tokenVerifier,
      membershipStore: deps.membershipStore,
    });
    assertPermission(ctx.actor.role_code, "journal_entry.post");

    const rawWirePayload = (rawBody as Record<string, unknown>)["payload"];
    const { requestHash } = computeCanonicalRequestHash({
      method: "POST",
      path: `/api/v1/entities/${aeId}/journal-entries`,
      accountingEntityId: aeId,
      payload: rawWirePayload,
      ...(env.expected_version !== undefined ? { expectedVersion: env.expected_version } : {}),
    });
    verifyOptionalClientRequestHash(c.req.header("X-Request-Hash"), requestHash);

    const result = await persistence.postJournalEntry({
      ctx,
      commandId: env.command_id,
      idempotencyKey,
      requestHash,
      payload: env.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(result.body, result.statusCode);
  });

  // --- Journal Entry Reversal (Unique, Exact Mirror, Date >= Original) ---
  app.post("/api/v1/entities/:aeId/journal-entries/:entryId/reverse", async (c) => {
    const aeId = c.req.param("aeId");
    const entryId = c.req.param("entryId");
    const meta = buildMeta(c);
    const idempotencyKey = requireIdempotencyKeyHeader(c);
    const rawBody: unknown = await c.req.json();
    assertNoSpoofedAttributionFields(rawBody);

    const parsed = createCommandEnvelopeSchema(ReverseJournalEntryPayloadSchema).safeParse(rawBody);
    if (!parsed.success) {
      throw new MizanApiError("VALIDATION_FAILED", "Invalid reversal command envelope.", {
        field_errors: parsed.error.issues.map((i) => ({
          path: i.path.join("."),
          code: i.code,
          message: i.message,
        })),
      });
    }
    const env = parsed.data;

    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier: deps.tokenVerifier,
      membershipStore: deps.membershipStore,
    });
    assertPermission(ctx.actor.role_code, "journal_entry.reverse");

    const rawWirePayload = (rawBody as Record<string, unknown>)["payload"];
    const { requestHash } = computeCanonicalRequestHash({
      method: "POST",
      path: `/api/v1/entities/${aeId}/journal-entries/${entryId}/reverse`,
      accountingEntityId: aeId,
      payload: rawWirePayload,
      ...(env.expected_version !== undefined ? { expectedVersion: env.expected_version } : {}),
    });
    verifyOptionalClientRequestHash(c.req.header("X-Request-Hash"), requestHash);

    const result = await persistence.reverseJournalEntry({
      ctx,
      commandId: env.command_id,
      entryId,
      idempotencyKey,
      requestHash,
      payload: env.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(result.body, result.statusCode);
  });

  // --- Sales Invoices (CON-08 Canonical + Owner Decision 3 Attribution + Sensitive Field Projection) ---
  app.post("/api/v1/entities/:aeId/sales-invoices", async (c) => {
    const aeId = c.req.param("aeId");
    const meta = buildMeta(c);
    const idempotencyKey = requireIdempotencyKeyHeader(c);
    const rawBody: unknown = await c.req.json();
    assertNoSpoofedAttributionFields(rawBody);

    const parsed = createCommandEnvelopeSchema(CreateSalesInvoicePayloadSchema).safeParse(rawBody);
    if (!parsed.success) {
      throw new MizanApiError("VALIDATION_FAILED", "Invalid sales invoice command envelope.", {
        field_errors: parsed.error.issues.map((i) => ({
          path: i.path.join("."),
          code: i.code,
          message: i.message,
        })),
      });
    }
    const env = parsed.data;

    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      ...(env.payload.site_id !== undefined ? { siteId: env.payload.site_id } : {}),
      tokenVerifier: deps.tokenVerifier,
      membershipStore: deps.membershipStore,
    });
    assertPermission(ctx.actor.role_code, "sales_invoice.create");

    const rawWirePayload = (rawBody as Record<string, unknown>)["payload"];
    const { requestHash } = computeCanonicalRequestHash({
      method: "POST",
      path: `/api/v1/entities/${aeId}/sales-invoices`,
      accountingEntityId: aeId,
      payload: rawWirePayload,
      ...(env.expected_version !== undefined ? { expectedVersion: env.expected_version } : {}),
    });
    verifyOptionalClientRequestHash(c.req.header("X-Request-Hash"), requestHash);

    const result = await persistence.createSalesInvoice({
      ctx,
      commandId: env.command_id,
      executionMode: env.execution_mode,
      idempotencyKey,
      requestHash,
      payload: env.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(result.body, result.statusCode);
  });

  // --- Server-Only AI Gateway (CON-07: Fail-Closed when unconfigured, zero mock AI responses) ---
  app.post("/api/v1/entities/:aeId/ai/financial-advisor", async (c) => {
    const aeId = c.req.param("aeId");
    const meta = buildMeta(c);
    const rawBody: unknown = await c.req.json();
    assertNoSpoofedAttributionFields(rawBody);
    const parsed = AiFinancialAdvisorPayloadSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new MizanApiError("VALIDATION_FAILED", "Invalid AI advisor request.");
    }
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier: deps.tokenVerifier,
      membershipStore: deps.membershipStore,
    });
    assertPermission(ctx.actor.role_code, "ai.advisor.read");
    const advice = await aiGateway.adviseFinancialQuestion({
      question: parsed.data.question,
    });
    return c.json({ ok: true, data: advice, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/ai/invoice-draft-extract", async (c) => {
    const aeId = c.req.param("aeId");
    const meta = buildMeta(c);
    const rawBody: unknown = await c.req.json();
    assertNoSpoofedAttributionFields(rawBody);
    const rawRecord = rawBody && typeof rawBody === "object" ? (rawBody as Record<string, unknown>) : {};
    const parsed = AiInvoiceDraftExtractPayloadSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new MizanApiError("VALIDATION_FAILED", "Invalid AI invoice draft extraction request.");
    }
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier: deps.tokenVerifier,
      membershipStore: deps.membershipStore,
    });
    assertPermission(ctx.actor.role_code, "ai.scanner.extract");
    const extracted = await aiGateway.extractInvoiceDraft({
      rawInput: rawRecord,
      documentText: parsed.data.document_text,
    });
    return c.json({ ok: true, data: extracted, meta }, 200);
  });

  // --- User Profile Avatar & Entity Logo Media Services (OD-2026-12-13-04) ---
  app.put("/api/v1/profile/avatar", async (c) => {
    const meta = buildMeta(c);
    const rawBody: unknown = await c.req.json();
    assertNoSpoofedAttributionFields(rawBody);

    const parsed = UploadMediaImagePayloadSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new MizanApiError("VALIDATION_FAILED", "Invalid profile avatar upload payload.", {
        field_errors: parsed.error.issues.map((i) => ({
          path: i.path.join("."),
          code: i.code,
          message: i.message,
        })),
      });
    }

    const principal = await authenticateActivePrincipal({
      authorizationHeader: c.req.header("Authorization"),
      tokenVerifier: deps.tokenVerifier,
      membershipStore: deps.membershipStore,
    });

    const validated = validateBase64ImageUpload({
      declaredMimeType: parsed.data.mime_type,
      contentBase64: parsed.data.content_base64,
      ...(parsed.data.sha256_hex !== undefined ? { expectedSha256Hex: parsed.data.sha256_hex } : {}),
    });

    if (!persistence.upsertProfileAvatar) {
      throw new MizanApiError("DEPENDENCY_UNAVAILABLE", "Media persistence port is not enabled.");
    }

    const assetId = randomUUID();
    const storageKey = buildSafePrivateStorageKey({
      scopeType: "user_avatar",
      ownerScopeId: principal.principalId,
      assetId,
      extension: validated.extension,
    });

    await mediaStorage.putObject(storageKey, validated.buffer, validated.detectedMimeType);
    const stored = await persistence.upsertProfileAvatar({
      principal,
      assetId,
      storageKey,
      mimeType: validated.detectedMimeType,
      sizeBytes: validated.sizeBytes,
      sha256Hex: validated.sha256Hex,
      widthPx: parsed.data.width_px ?? null,
      heightPx: parsed.data.height_px ?? null,
      nowUtcIso: clock.nowUtcIso(),
    });

    const data = MediaAssetOutputSchema.parse({
      id: stored.id,
      scope_type: stored.scopeType,
      accounting_entity_id: stored.accountingEntityId,
      owner_principal_id: stored.ownerPrincipalId,
      mime_type: stored.mimeType,
      size_bytes: stored.sizeBytes,
      sha256_hex: stored.sha256Hex,
      width_px: stored.widthPx,
      height_px: stored.heightPx,
      private_download_path: `/api/v1/profile/avatar`,
      created_at_utc: stored.createdAtUtc,
    });

    return c.json({ ok: true, data, meta }, 200);
  });

  // API-01: Authenticated binary download of caller's own profile avatar
  app.get("/api/v1/profile/avatar", async (c) => {
    const principal = await authenticateActivePrincipal({
      authorizationHeader: c.req.header("Authorization"),
      tokenVerifier: deps.tokenVerifier,
      membershipStore: deps.membershipStore,
    });

    if (!persistence.getProfileAvatar) {
      throw new MizanApiError("DEPENDENCY_UNAVAILABLE", "Media persistence port is not enabled.");
    }

    const stored = await persistence.getProfileAvatar(principal.principalId);
    if (!stored) {
      throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Profile avatar not found.", {
        resource_type: "user_avatar",
      });
    }

    const binary = await mediaStorage.getObject(stored.storageKey);
    if (!binary) {
      throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Profile avatar binary not found.", {
        resource_type: "user_avatar",
      });
    }

    c.header("Content-Type", binary.mimeType);
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Cache-Control", "private, no-store");
    return c.body(new Uint8Array(binary.bytes), 200);
  });

  app.put("/api/v1/entities/:aeId/logo", async (c) => {
    const aeId = c.req.param("aeId");
    const meta = buildMeta(c);
    const rawBody: unknown = await c.req.json();
    assertNoSpoofedAttributionFields(rawBody);

    const parsed = UploadEntityLogoPayloadSchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new MizanApiError("VALIDATION_FAILED", "Invalid entity logo upload payload.", {
        field_errors: parsed.error.issues.map((i) => ({
          path: i.path.join("."),
          code: i.code,
          message: i.message,
        })),
      });
    }

    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      ...(parsed.data.site_id !== undefined ? { siteId: parsed.data.site_id } : {}),
      tokenVerifier: deps.tokenVerifier,
      membershipStore: deps.membershipStore,
    });
    // Dedicated RBAC check: Owner & Admin ONLY (separate from generic document attachments)
    assertPermission(ctx.actor.role_code, "entity.logo.write");

    const validated = validateBase64ImageUpload({
      declaredMimeType: parsed.data.mime_type,
      contentBase64: parsed.data.content_base64,
      ...(parsed.data.sha256_hex !== undefined ? { expectedSha256Hex: parsed.data.sha256_hex } : {}),
    });

    if (!persistence.upsertEntityLogo) {
      throw new MizanApiError("DEPENDENCY_UNAVAILABLE", "Media persistence port is not enabled.");
    }

    const assetId = randomUUID();
    const storageKey = buildSafePrivateStorageKey({
      scopeType: parsed.data.target_scope,
      ownerScopeId: aeId,
      assetId,
      extension: validated.extension,
    });

    await mediaStorage.putObject(storageKey, validated.buffer, validated.detectedMimeType);
    const stored = await persistence.upsertEntityLogo({
      ctx,
      assetId,
      scopeType: parsed.data.target_scope,
      siteId: ctx.entity.site_id,
      storageKey,
      mimeType: validated.detectedMimeType,
      sizeBytes: validated.sizeBytes,
      sha256Hex: validated.sha256Hex,
      widthPx: parsed.data.width_px ?? null,
      heightPx: parsed.data.height_px ?? null,
      nowUtcIso: clock.nowUtcIso(),
      requestId: meta.request_id,
    });

    const data = MediaAssetOutputSchema.parse({
      id: stored.id,
      scope_type: stored.scopeType,
      accounting_entity_id: stored.accountingEntityId,
      owner_principal_id: stored.ownerPrincipalId,
      mime_type: stored.mimeType,
      size_bytes: stored.sizeBytes,
      sha256_hex: stored.sha256Hex,
      width_px: stored.widthPx,
      height_px: stored.heightPx,
      private_download_path: `/api/v1/entities/${aeId}/media-assets/${stored.id}`,
      created_at_utc: stored.createdAtUtc,
    });

    return c.json({ ok: true, data, meta }, 200);
  });

  app.get("/api/v1/entities/:aeId/media-assets/:assetId", async (c) => {
    const aeId = c.req.param("aeId");
    const assetId = c.req.param("assetId");
    const meta = buildMeta(c);

    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier: deps.tokenVerifier,
      membershipStore: deps.membershipStore,
    });
    assertPermission(ctx.actor.role_code, "media_asset.read");

    if (!persistence.getPrivateMediaAsset) {
      throw new MizanApiError("DEPENDENCY_UNAVAILABLE", "Media persistence port is not enabled.");
    }

    const stored = await persistence.getPrivateMediaAsset({
      accountingEntityId: aeId,
      principalId: ctx.actor.user_id,
      assetId,
    });
    if (!stored) {
      throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Private media asset not found within authorized scope.", {
        resource_type: "media_asset",
      });
    }

    const binary = await mediaStorage.getObject(stored.storageKey);
    const data = MediaAssetOutputSchema.parse({
      id: stored.id,
      scope_type: stored.scopeType,
      accounting_entity_id: stored.accountingEntityId,
      owner_principal_id: stored.ownerPrincipalId,
      mime_type: stored.mimeType,
      size_bytes: stored.sizeBytes,
      sha256_hex: stored.sha256Hex,
      width_px: stored.widthPx,
      height_px: stored.heightPx,
      private_download_path: `/api/v1/entities/${aeId}/media-assets/${stored.id}`,
      created_at_utc: stored.createdAtUtc,
    });

    return c.json(
      {
        ok: true,
        data,
        content_base64: binary ? binary.bytes.toString("base64") : null,
        meta,
      },
      200
    );
  });

  // --- Phase 2-D: Pure Financial Debit Note (AP Reduction, NO item_id allowed) ---
  app.post("/api/v1/entities/:aeId/debit-notes", async (c) => {
    const aeId = c.req.param("aeId");
    const meta = buildMeta(c);
    const idempotencyKey = requireIdempotencyKeyHeader(c);
    const rawBody: unknown = await c.req.json();
    assertNoSpoofedAttributionFields(rawBody);

    const parsed = createCommandEnvelopeSchema(CreateDebitNotePayloadSchema).safeParse(rawBody);
    if (!parsed.success) {
      throw new MizanApiError("VALIDATION_FAILED", "Invalid debit note command envelope (pure financial document — item_id is prohibited).", {
        field_errors: parsed.error.issues.map((i) => ({
          path: i.path.join("."),
          code: i.code,
          message: i.message,
        })),
      });
    }
    const env = parsed.data;

    if (env.execution_mode === "CLOUD_LINKED_LOCAL_DRAFT") {
      throw new MizanApiError(
        "CONFLICT",
        "TD-06 Policy: Offline local drafts cannot be auto-posted as committed debit notes.",
        { conflict_reason: "OFFLINE_DRAFT_AUTO_POST_FORBIDDEN" }
      );
    }

    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      ...(env.payload.site_id !== undefined ? { siteId: env.payload.site_id } : {}),
      tokenVerifier: deps.tokenVerifier,
      membershipStore: deps.membershipStore,
    });
    assertPermission(ctx.actor.role_code, "purchase_return.post");

    if (!persistence.postDebitNote) {
      throw new MizanApiError("DEPENDENCY_UNAVAILABLE", "Debit note persistence port is not enabled.");
    }

    const rawWirePayload = (rawBody as Record<string, unknown>)["payload"];
    const { requestHash } = computeCanonicalRequestHash({
      method: "POST",
      path: `/api/v1/entities/${aeId}/debit-notes`,
      accountingEntityId: aeId,
      payload: rawWirePayload,
      ...(env.expected_version !== undefined ? { expectedVersion: env.expected_version } : {}),
    });
    verifyOptionalClientRequestHash(c.req.header("X-Request-Hash"), requestHash);

    const result = await persistence.postDebitNote({
      ctx,
      commandId: env.command_id,
      idempotencyKey,
      requestHash,
      payload: env.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(result.body, result.statusCode);
  });

  // --- Phase 2-D: Fail-Closed Subledger-to-GL Reconciliation ---
  app.get("/api/v1/entities/:aeId/reconciliation/subledger-to-gl", async (c) => {
    const aeId = c.req.param("aeId");
    const meta = buildMeta(c);
    const strictFail = c.req.query("strict") === "true";

    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier: deps.tokenVerifier,
      membershipStore: deps.membershipStore,
    });
    assertPermission(ctx.actor.role_code, "report.financial.read");

    if (!persistence.getSubledgerReconciliation) {
      throw new MizanApiError("DEPENDENCY_UNAVAILABLE", "Reconciliation port is not enabled.");
    }

    const report = await persistence.getSubledgerReconciliation({
      accountingEntityId: aeId,
      nowUtcIso: clock.nowUtcIso(),
    });

    if (strictFail && report.overall_status !== "RECONCILED") {
      throw new MizanApiError(
        "CONFLICT",
        "SUBLEDGER_GL_RECONCILIATION_FAILED: One or more subledgers failed fail-closed GL reconciliation.",
        {
          conflict_reason: "RECONCILIATION_MISMATCH",
          report,
        }
      );
    }

    return c.json({ ok: true, data: report, meta }, 200);
  });

  // --- Phase 2-D: Trial Balance (security_invoker = true v_trial_balance) ---
  app.get("/api/v1/entities/:aeId/reports/trial-balance", async (c) => {
    const aeId = c.req.param("aeId");
    const meta = buildMeta(c);

    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier: deps.tokenVerifier,
      membershipStore: deps.membershipStore,
    });
    assertPermission(ctx.actor.role_code, "ledger.trial_balance.read");

    if (!persistence.getTrialBalance) {
      throw new MizanApiError("DEPENDENCY_UNAVAILABLE", "Trial balance port is not enabled.");
    }
    const rows = await persistence.getTrialBalance({ accountingEntityId: aeId });
    return c.json({ ok: true, data: { accounting_entity_id: aeId, rows }, meta }, 200);
  });

  // --- Phase 2-D: Canonical CON-08 Audit Events (/audit-events backed by audit_logs) ---
  app.get("/api/v1/entities/:aeId/audit-events", async (c) => {
    const aeId = c.req.param("aeId");
    const meta = buildMeta(c);
    const rawLimit = c.req.query("limit");
    const rawOffset = c.req.query("offset");
    const limitParam = rawLimit !== undefined ? Number(rawLimit) : 100;
    const offsetParam = rawOffset !== undefined ? Number(rawOffset) : 0;
    const safeLimit = Number.isFinite(limitParam) ? Math.max(1, Math.min(200, Math.floor(limitParam))) : 100;
    const safeOffset = Number.isFinite(offsetParam) ? Math.max(0, Math.floor(offsetParam)) : 0;

    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier: deps.tokenVerifier,
      membershipStore: deps.membershipStore,
    });
    assertPermission(ctx.actor.role_code, "audit_event.read");

    const rawQuery: Record<string, string | undefined> = {
      action: c.req.query("action") || undefined,
      entity_table: c.req.query("entity_table") || undefined,
      actor: c.req.query("actor") || undefined,
      date_from: c.req.query("date_from") || undefined,
      date_to: c.req.query("date_to") || undefined,
    };
    const parsedQuery = auditFiltersSchema.safeParse(rawQuery);
    if (!parsedQuery.success) {
      throw new MizanApiError("VALIDATION_FAILED", "Invalid audit-events query parameters.", {
        issues: parsedQuery.error.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      });
    }
    const q = parsedQuery.data;

    if (!persistence.listAuditEvents) {
      throw new MizanApiError("DEPENDENCY_UNAVAILABLE", "Audit events port is not enabled.");
    }
    const filterParams = {
      accountingEntityId: aeId,
      ...(q.action !== undefined ? { action: q.action } : {}),
      ...(q.entity_table !== undefined ? { entityTable: q.entity_table } : {}),
      ...(q.actor !== undefined ? { actor: q.actor } : {}),
      ...(q.date_from !== undefined ? { dateFrom: q.date_from } : {}),
      ...(q.date_to !== undefined ? { dateTo: q.date_to } : {}),
    };
    const [events, totalCount] = await Promise.all([
      persistence.listAuditEvents({
        ...filterParams,
        limit: safeLimit,
        offset: safeOffset,
      }),
      persistence.countAuditEvents
        ? persistence.countAuditEvents(filterParams)
        : Promise.resolve(0),
    ]);
    return c.json(
      {
        ok: true,
        data: {
          accounting_entity_id: aeId,
          events,
          total_count: persistence.countAuditEvents ? totalCount : events.length,
          limit: safeLimit,
          offset: safeOffset,
        },
        meta,
      },
      200
    );
  });

  app.post("/api/v1/entities/:aeId/audit-events/export-csv", async (c) => {
    const aeId = c.req.param("aeId");
    const meta = buildMeta(c);
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier: deps.tokenVerifier,
      membershipStore: deps.membershipStore,
    });
    assertPermission(ctx.actor.role_code, "audit_event.read");
    assertPermission(ctx.actor.role_code, "audit_event.export");
    assertPermission(ctx.actor.role_code, "export.csv");

    // The event records an authorized export request; row_count is reported by the client.
    const rawBody: unknown = await c.req.json().catch(() => null);
    if (typeof rawBody !== "object" || rawBody === null || Array.isArray(rawBody)) {
      throw new MizanApiError("VALIDATION_FAILED", "Audit export body must be a JSON object.");
    }
    const bodyObj = rawBody as Record<string, unknown>;
    const rawRowCount = bodyObj["row_count"] === undefined ? 0 : bodyObj["row_count"];
    if (typeof rawRowCount !== "number" || !Number.isSafeInteger(rawRowCount) || rawRowCount < 0) {
      throw new MizanApiError("VALIDATION_FAILED", "Invalid audit export row_count.", {
        issues: [{ path: "row_count", message: "row_count must be a non-negative safe integer" }],
      });
    }
    const rowCount = rawRowCount;
    const parsedFilters = auditFiltersSchema.safeParse(bodyObj["filters"] ?? {});
    if (!parsedFilters.success) {
      throw new MizanApiError("VALIDATION_FAILED", "Invalid audit export filters.", {
        issues: parsedFilters.error.issues.map((i) => ({
          path: ["filters", ...i.path].join("."),
          message: i.message,
        })),
      });
    }

    if (!persistence.recordAuditCsvExport) {
      throw new MizanApiError(
        "DEPENDENCY_UNAVAILABLE",
        "Durable audit export recording is not configured."
      );
    }
    await persistence.recordAuditCsvExport({
      accountingEntityId: aeId,
      actorUserId: ctx.actor.user_id,
      actorName: ctx.actor.display_name || ctx.actor.username || ctx.actor.user_id,
      actorRole: ctx.actor.role_code,
      rowCount,
      filters: parsedFilters.data,
      requestId: meta.request_id,
    });
    return c.json({ ok: true, data: { recorded: true }, meta }, 200);
  });

  // --- Phase 2-B/D: Canonical 187-Permission RBAC Catalog & Actor Grants ---
  app.get("/api/v1/entities/:aeId/rbac/catalog", async (c) => {
    const aeId = c.req.param("aeId");
    const meta = buildMeta(c);

    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier: deps.tokenVerifier,
      membershipStore: deps.membershipStore,
    });
    assertPermission(ctx.actor.role_code, "role.read");

    return c.json(
      {
        ok: true,
        data: {
          canonical_count: CANONICAL_PERMISSIONS.length,
          actor_role: ctx.actor.role_code,
          actor_permissions: getRolePermissions(ctx.actor.role_code),
          catalog: PERMISSION_CATALOG_METADATA,
        },
        meta,
      },
      200
    );
  });

  // --- Phase 2-D: Authoritative 33-Module V1.0 Manifest (filtered by live RBAC) ---
  app.get("/api/v1/entities/:aeId/modules/v1-manifest", async (c) => {
    const aeId = c.req.param("aeId");
    const meta = buildMeta(c);

    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier: deps.tokenVerifier,
      membershipStore: deps.membershipStore,
    });
    assertPermission(ctx.actor.role_code, "entity.read");

    const modules = V1_0_THIRTY_THREE_MODULES.map((m) => ({
      ...m,
      accessible: hasPermission(ctx.actor.role_code, m.requiredReadPermission),
    }));

    return c.json(
      {
        ok: true,
        data: {
          accounting_entity_id: aeId,
          actor_role: ctx.actor.role_code,
          module_count: modules.length,
          modules,
        },
        meta,
      },
      200
    );
  });

  // --- Phase 2-I & 2-J: Full 60-Module Enterprise Catalog (V1.0 + V1.1 + V1.2 + V2.0) ---
  app.get("/api/v1/entities/:aeId/modules/catalog", async (c) => {
    const aeId = c.req.param("aeId");
    const meta = buildMeta(c);
    const waveFilter = c.req.query("wave");

    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier: deps.tokenVerifier,
      membershipStore: deps.membershipStore,
    });
    assertPermission(ctx.actor.role_code, "entity.read");

    const filtered = waveFilter
      ? FULL_60_MODULE_CATALOG.filter((m) => m.releaseWave === waveFilter || m.executionWave === waveFilter)
      : FULL_60_MODULE_CATALOG;

    const modules = filtered.map((m) => ({
      ...m,
      accessible: hasPermission(ctx.actor.role_code, m.requiredReadPermission),
    }));

    return c.json(
      {
        ok: true,
        data: {
          accounting_entity_id: aeId,
          actor_role: ctx.actor.role_code,
          total_catalog_count: FULL_60_MODULE_CATALOG.length,
          module_count: modules.length,
          wave_breakdown: {
            "V1.0": FULL_60_MODULE_CATALOG.filter((m) => m.releaseWave === "V1.0").length,
            "V1.1": FULL_60_MODULE_CATALOG.filter((m) => m.releaseWave === "V1.1").length,
            "V1.2": FULL_60_MODULE_CATALOG.filter((m) => m.releaseWave === "V1.2").length,
            "V2.0": FULL_60_MODULE_CATALOG.filter((m) => m.releaseWave === "V2.0").length,
          },
          execution_wave_breakdown: {
            E1: FULL_60_MODULE_CATALOG.filter((m) => m.executionWave === "E1").length,
            E2: FULL_60_MODULE_CATALOG.filter((m) => m.executionWave === "E2").length,
            E3: FULL_60_MODULE_CATALOG.filter((m) => m.executionWave === "E3").length,
            E4: FULL_60_MODULE_CATALOG.filter((m) => m.executionWave === "E4").length,
            E5: FULL_60_MODULE_CATALOG.filter((m) => m.executionWave === "E5").length,
          },
          modules,
        },
        meta,
      },
      200
    );
  });

  // --- P1 V1.0 O2C Operational Routes (Context, Master Data, Invoices, Returns, Receipts, Allocations) ---
  registerO2cRoutes({
    app,
    tokenVerifier: deps.tokenVerifier,
    membershipStore: deps.membershipStore,
    persistence,
    clock,
    buildMeta,
    requireIdempotencyKeyHeader,
  });

  // --- Batch 2 V1.0 P2P & Inventory Operational Routes ---
  registerP2pRoutes({
    app,
    tokenVerifier: deps.tokenVerifier,
    membershipStore: deps.membershipStore,
    persistence,
    clock,
    buildMeta,
    requireIdempotencyKeyHeader,
  });

  // --- Batch 3 Final V1.0 Treasury, Assets, Expenses, FX, Period Close & Reports ---
  registerBatch3Routes({
    app,
    tokenVerifier: deps.tokenVerifier,
    membershipStore: deps.membershipStore,
    persistence,
    clock,
    buildMeta,
    requireIdempotencyKeyHeader,
  });

  // --- Wave 2A: Self-Registration, 3-Mode Onboarding, Invitations & Member Management ---
  registerOnboardingRoutes({
    app,
    tokenVerifier: deps.tokenVerifier,
    membershipStore: deps.membershipStore,
    persistence,
    clock,
    buildMeta,
    requireIdempotencyKeyHeader,
  });

  // --- Wave 2B: Barcodes, Batches, Expiry & Notifications Center ---
  registerWave2bRoutes({
    app,
    tokenVerifier: deps.tokenVerifier,
    membershipStore: deps.membershipStore,
    persistence,
    clock,
    buildMeta,
    requireIdempotencyKeyHeader,
  });

  // --- Wave 3: V1.0 Operational Closure (M01, M02, M03, AR/AP Aging, Statements, M45 Approvals) ---
  registerV1ClosureRoutes({
    app,
    tokenVerifier: deps.tokenVerifier,
    membershipStore: deps.membershipStore,
    persistence,
    clock,
    buildMeta,
    requireIdempotencyKeyHeader,
  });

  // --- Wave E1: Universal Foundation (Global Config, Registry, Quotas, Custom Fields, Rules, Compliance, Devices) ---
  registerUniversalFoundationRoutes({
    app,
    tokenVerifier: deps.tokenVerifier,
    membershipStore: deps.membershipStore,
    persistence,
    clock,
    buildMeta,
    requireIdempotencyKeyHeader,
    ...(deps.workspaceScopePermissionPredicate
      ? { workspaceScopePermissionPredicate: deps.workspaceScopePermissionPredicate }
      : {}),
  });

  // --- Wave E2 Completion: M03 Named Journals & M06 Unified Parties ---
  registerE2Routes({
    app,
    tokenVerifier: deps.tokenVerifier,
    membershipStore: deps.membershipStore,
    persistence,
    clock,
    buildMeta,
    requireIdempotencyKeyHeader,
  });

  // --- Wave E3: M07 Quotations/PriceTiers/CRM, M08 Sales Orders, M09 POS, M11 Delivery, M13 Recurring/Installments, M14 PO ---
  registerE3Routes({
    app,
    tokenVerifier: deps.tokenVerifier,
    membershipStore: deps.membershipStore,
    persistence,
    clock,
    buildMeta,
    requireIdempotencyKeyHeader,
  });

  // --- Wave E4 Slice 1: M35 Cost Centers & Dimensions + M36 Budgets & Variance Control ---
  registerE4Routes({
    app,
    tokenVerifier: deps.tokenVerifier,
    membershipStore: deps.membershipStore,
    persistence,
    clock,
    buildMeta,
    requireIdempotencyKeyHeader,
  });

  // --- Wave E4 Slice 2: M37 Employees + M38 Payroll Runs / M28 Disbursement ---
  registerHrPayrollRoutes({
    app,
    tokenVerifier: deps.tokenVerifier,
    membershipStore: deps.membershipStore,
    persistence,
    clock,
    buildMeta,
    requireIdempotencyKeyHeader,
  });

  // --- Wave E4 Slice 3: M39 Asset & Property Rental Leases, Deposits & M28 Collections ---
  registerRentalLeasesRoutes({
    app,
    tokenVerifier: deps.tokenVerifier,
    membershipStore: deps.membershipStore,
    persistence,
    clock,
    buildMeta,
    requireIdempotencyKeyHeader,
  });

  // --- Wave E4 Slice 4: M40 Projects & Time Tracking ---
  registerProjectsTimeTrackingRoutes({
    app,
    tokenVerifier: deps.tokenVerifier,
    membershipStore: deps.membershipStore,
    persistence,
    clock,
    buildMeta,
    requireIdempotencyKeyHeader,
  });

  // --- Wave E4 Slice 5: M41 Work Orders & Maintenance ---
  registerWorkOrdersRoutes({
    app,
    tokenVerifier: deps.tokenVerifier,
    membershipStore: deps.membershipStore,
    persistence,
    clock,
    buildMeta,
    requireIdempotencyKeyHeader,
  });

  // --- M47 Sites + M49 Attachments ---
  registerSitesAttachmentsRoutes({
    app,
    tokenVerifier: deps.tokenVerifier,
    membershipStore: deps.membershipStore,
    persistence,
    mediaStorage,
    buildMeta,
    requireIdempotencyKeyHeader,
  });

  // --- Wave E4 Slice 6: M42 Bill of Materials ---
  registerBomRoutes({
    app,
    tokenVerifier: deps.tokenVerifier,
    membershipStore: deps.membershipStore,
    persistence,
    buildMeta,
    requireIdempotencyKeyHeader,
  });

  // --- Wave E4 Slice 7: M43 Production & Manufacturing Orders ---
  registerProductionOrderRoutes({
    app,
    tokenVerifier: deps.tokenVerifier,
    membershipStore: deps.membershipStore,
    persistence,
    buildMeta,
    requireIdempotencyKeyHeader,
    nowUtcIso: () => clock.nowUtcIso(),
  });

  return app;
}
