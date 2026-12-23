import type { Context, Hono } from "hono";
import type { z } from "zod";
import { assertNoSpoofedAttributionFields, type ServerClock } from "../contracts/attribution.js";
import { computeCanonicalRequestHash, verifyOptionalClientRequestHash } from "../contracts/canonical-hash.js";
import { createCommandEnvelopeSchema } from "../contracts/command-envelope.js";
import {
  CreateJournalPayloadSchema,
  CreateUnifiedPartyPayloadSchema,
  PartyLinkRoleSchema,
  UpdateJournalPayloadSchema,
  UpdateUnifiedPartyPayloadSchema,
  type PartyLinkRole,
} from "../contracts/e2-schemas.js";
import { MizanApiError, type ResponseMeta } from "../contracts/error-catalog.js";
import type { MizanE2PersistencePort } from "../db/e2-port.js";
import type { MizanPersistencePort } from "../db/persistence-port.js";
import { assertPermission } from "../security/permissions.js";
import {
  authenticateAndResolveContext,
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

function requireE2Port(persistence: MizanPersistencePort): MizanE2PersistencePort {
  if (!persistence.e2) {
    throw new MizanApiError("DEPENDENCY_UNAVAILABLE", "E2 persistence port is not enabled on this runtime.");
  }
  return persistence.e2;
}

async function parseE2Command<TSchema extends z.ZodTypeAny>(params: {
  readonly c: Context;
  readonly schema: TSchema;
  readonly method: string;
  readonly path: string;
  readonly aeId: string;
  readonly label: string;
  readonly requireIdempotencyKeyHeader: (c: Context) => string;
}): Promise<{
  readonly idempotencyKey: string;
  readonly commandId: string;
  readonly expectedVersion?: number;
  readonly payload: z.infer<TSchema>;
  readonly requestHash: string;
}> {
  const idempotencyKey = params.requireIdempotencyKeyHeader(params.c);
  const rawBody = await params.c.req.json().catch(() => null);
  assertNoSpoofedAttributionFields(rawBody);

  const envelopeSchema = createCommandEnvelopeSchema(params.schema);
  const parsed = envelopeSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new MizanApiError("VALIDATION_FAILED", `Invalid ${params.label} request payload.`, {
      field_errors: parsed.error.issues.map((i) => ({
        path: i.path.map(String).join("."),
        code: i.code,
        message: i.message,
      })),
    });
  }
  const env = parsed.data as {
    readonly command_id: string;
    readonly expected_version?: number;
    readonly payload: z.infer<TSchema>;
  };

  const rawWirePayload =
    rawBody !== null && typeof rawBody === "object" && "payload" in (rawBody as Record<string, unknown>)
      ? (rawBody as Record<string, unknown>)["payload"]
      : env.payload;

  const { requestHash } = computeCanonicalRequestHash({
    method: params.method,
    path: params.path,
    accountingEntityId: params.aeId,
    payload: rawWirePayload,
    ...(env.expected_version !== undefined ? { expectedVersion: env.expected_version } : {}),
  });
  verifyOptionalClientRequestHash(params.c.req.header("X-Request-Hash"), requestHash);

  return {
    idempotencyKey,
    commandId: env.command_id,
    ...(env.expected_version !== undefined ? { expectedVersion: env.expected_version } : {}),
    payload: env.payload,
    requestHash,
  };
}

export function registerE2Routes(deps: {
  readonly app: Hono;
  readonly tokenVerifier: TokenVerifier;
  readonly membershipStore: MembershipStore;
  readonly persistence: MizanPersistencePort;
  readonly clock: ServerClock;
  readonly buildMeta: (c: Context) => ResponseMeta;
  readonly requireIdempotencyKeyHeader: (c: Context) => string;
}): void {
  const { app, tokenVerifier, membershipStore, persistence, clock, buildMeta, requireIdempotencyKeyHeader } = deps;

  // =========================================================================
  // M03 — Named Journals CRUD
  // =========================================================================

  app.get("/api/v1/entities/:aeId/journals", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "journal.read");

    const activeOnly = c.req.query("active_only") === "true";
    const journals = await requireE2Port(persistence).listJournals({ ctx, activeOnly });
    return c.json({ ok: true, data: { accounting_entity_id: aeId, journals }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/journals", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const cmd = await parseE2Command({
      c,
      schema: CreateJournalPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/journals`,
      aeId,
      label: "create journal",
      requireIdempotencyKeyHeader,
    });
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "journal.create");

    const result = await requireE2Port(persistence).createJournal({
      ctx,
      commandId: cmd.commandId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(result.body, result.statusCode);
  });

  app.patch("/api/v1/entities/:aeId/journals/:journalId", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const journalId = assertUuidParam(c.req.param("journalId"), "journalId");
    const cmd = await parseE2Command({
      c,
      schema: UpdateJournalPayloadSchema,
      method: "PATCH",
      path: `/api/v1/entities/${aeId}/journals/${journalId}`,
      aeId,
      label: "update journal",
      requireIdempotencyKeyHeader,
    });
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "journal.update");

    const result = await requireE2Port(persistence).updateJournal({
      ctx,
      journalId,
      commandId: cmd.commandId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      ...(cmd.expectedVersion !== undefined ? { expectedVersion: cmd.expectedVersion } : {}),
      payload: cmd.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(result.body, result.statusCode);
  });

  // =========================================================================
  // M06 — Unified Parties Registry (Workspace Identity + Entity Link)
  // =========================================================================

  app.get("/api/v1/entities/:aeId/parties", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "party_identity.read");

    const rawRole = c.req.query("role");
    let roleFilter: PartyLinkRole | "unlinked" | undefined;
    if (rawRole !== undefined && rawRole !== "") {
      if (rawRole === "unlinked") {
        roleFilter = "unlinked";
      } else {
        const parsedRole = PartyLinkRoleSchema.safeParse(rawRole);
        if (!parsedRole.success) {
          throw new MizanApiError("VALIDATION_FAILED", "role filter must be customer, supplier, both, or unlinked.");
        }
        roleFilter = parsedRole.data;
      }
    }
    const search = c.req.query("q");
    const parties = await requireE2Port(persistence).listUnifiedParties({
      ctx,
      ...(roleFilter !== undefined ? { roleFilter } : {}),
      ...(search ? { search } : {}),
    });
    return c.json({ ok: true, data: { accounting_entity_id: aeId, parties }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/parties", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const cmd = await parseE2Command({
      c,
      schema: CreateUnifiedPartyPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/parties`,
      aeId,
      label: "create unified party",
      requireIdempotencyKeyHeader,
    });
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "party_identity.create");
    if (cmd.payload.link_role !== undefined) {
      assertPermission(ctx.actor.role_code, "party_link.create");
    }

    const result = await requireE2Port(persistence).createUnifiedParty({
      ctx,
      commandId: cmd.commandId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(result.body, result.statusCode);
  });

  app.patch("/api/v1/entities/:aeId/parties/:partyIdentityId", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const partyIdentityId = assertUuidParam(c.req.param("partyIdentityId"), "partyIdentityId");
    const cmd = await parseE2Command({
      c,
      schema: UpdateUnifiedPartyPayloadSchema,
      method: "PATCH",
      path: `/api/v1/entities/${aeId}/parties/${partyIdentityId}`,
      aeId,
      label: "update unified party",
      requireIdempotencyKeyHeader,
    });
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "party_identity.update");
    const touchesLink =
      cmd.payload.link_role !== undefined ||
      cmd.payload.code !== undefined ||
      cmd.payload.credit_limit_minor !== undefined ||
      cmd.payload.payment_terms_days !== undefined ||
      cmd.payload.control_account_id !== undefined ||
      cmd.payload.notes !== undefined ||
      cmd.payload.is_active !== undefined;
    if (touchesLink) {
      assertPermission(ctx.actor.role_code, "party_link.update");
    }

    const result = await requireE2Port(persistence).updateUnifiedParty({
      ctx,
      partyIdentityId,
      commandId: cmd.commandId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      ...(cmd.expectedVersion !== undefined ? { expectedVersion: cmd.expectedVersion } : {}),
      payload: cmd.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(result.body, result.statusCode);
  });
}
