import type { Context, Hono } from "hono";
import type { z } from "zod";
import { computeCanonicalRequestHash } from "../contracts/canonical-hash.js";
import { createCommandEnvelopeSchema } from "../contracts/command-envelope.js";
import { MizanApiError, type ResponseMeta } from "../contracts/error-catalog.js";
import {
  CreateBomPayloadSchema,
  DeactivateBomPayloadSchema,
  UpdateBomPayloadSchema,
} from "../contracts/bom-schemas.js";
import type { MizanPersistencePort } from "../db/persistence-port.js";
import type { MizanBomPersistencePort } from "../db/bom-port.js";
import { assertPermission, hasPermission } from "../security/permissions.js";
import {
  authenticateAndResolveContext,
  type MembershipStore,
  type TokenVerifier,
} from "../security/trusted-context.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function uuid(value: string, name: string): string {
  if (!UUID.test(value)) {
    throw new MizanApiError("VALIDATION_FAILED", `Invalid ${name} UUID.`);
  }
  return value;
}

function bomPort(persistence: MizanPersistencePort): MizanBomPersistencePort {
  if (!persistence.bom) {
    throw new MizanApiError(
      "DEPENDENCY_UNAVAILABLE",
      "BOM PostgreSQL persistence is not configured."
    );
  }
  return persistence.bom;
}

async function parseBomCommand<TPayload extends z.ZodType>(params: {
  context: Context;
  schema: TPayload;
  method: "POST" | "PATCH";
  path: string;
  accountingEntityId: string;
  requireIdempotencyKeyHeader: (context: Context) => string;
}): Promise<{
  idempotencyKey: string;
  requestHash: string;
  payload: z.infer<TPayload>;
  commandId: string;
}> {
  const {
    context,
    schema,
    method,
    path,
    accountingEntityId,
    requireIdempotencyKeyHeader,
  } = params;
  const idempotencyKey = requireIdempotencyKeyHeader(context);
  const rawBody: unknown = await context.req.json().catch(() => null);
  const parsed = createCommandEnvelopeSchema(schema).safeParse(rawBody);

  if (!parsed.success) {
    throw new MizanApiError("VALIDATION_FAILED", "Invalid BOM command envelope.", {
      field_errors: parsed.error.issues.map((issue) => ({
        path: issue.path.map(String).join("."),
        code: issue.code,
        message: issue.message,
      })),
    });
  }

  const envelope = parsed.data as {
    readonly command_id: string;
    readonly execution_mode: string;
    readonly payload: z.infer<TPayload>;
  };

  if (envelope.execution_mode !== "CLOUD_LINKED_ONLINE_CENTRAL") {
    throw new MizanApiError("CONFLICT", "M42 BOM is online-only.", {
      conflict_reason: "OFFLINE_DRAFT_FORBIDDEN",
    });
  }

  const { requestHash } = computeCanonicalRequestHash({
    method,
    path,
    accountingEntityId,
    payload: envelope.payload,
  });
  const suppliedHash = context.req.header("X-Request-Hash");
  if (
    suppliedHash !== undefined &&
    suppliedHash.trim().toLowerCase() !== requestHash
  ) {
    throw new MizanApiError(
      "IDEMPOTENCY_CONFLICT",
      "X-Request-Hash does not match the canonical M42 BOM request hash.",
      { conflict_reason: "REQUEST_HASH_MISMATCH" }
    );
  }

  return {
    idempotencyKey,
    requestHash,
    payload: envelope.payload,
    commandId: envelope.command_id,
  };
}

export function registerBomRoutes(deps: {
  app: Hono;
  tokenVerifier: TokenVerifier;
  membershipStore: MembershipStore;
  persistence: MizanPersistencePort;
  buildMeta: (context: Context) => ResponseMeta;
  requireIdempotencyKeyHeader: (context: Context) => string;
}): void {
  const {
    app,
    tokenVerifier,
    membershipStore,
    persistence,
    buildMeta,
    requireIdempotencyKeyHeader,
  } = deps;

  async function authenticate(context: Context) {
    const aeId = uuid(context.req.param("aeId") ?? "", "aeId");
    const requestContext = await authenticateAndResolveContext({
      authorizationHeader: context.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    return {
      aeId,
      requestContext,
      port: bomPort(persistence),
    };
  }

  app.get("/api/v1/entities/:aeId/boms/lookup-options", async (context) => {
    const meta = buildMeta(context);
    const { aeId, requestContext, port } = await authenticate(context);
    const role = requestContext.actor.role_code;
    if (!hasPermission(role, "bom.create") && !hasPermission(role, "bom.update")) {
      throw new MizanApiError(
        "FORBIDDEN",
        "BOM lookup options require bom.create or bom.update."
      );
    }

    const data = await port.lookupOptions(aeId);
    return context.json({ ok: true, data, meta }, 200);
  });

  app.get("/api/v1/entities/:aeId/boms", async (context) => {
    const meta = buildMeta(context);
    const { aeId, requestContext, port } = await authenticate(context);
    assertPermission(requestContext.actor.role_code, "bom.read");

    const activeFilter = context.req.query("is_active");
    if (
      activeFilter !== undefined &&
      activeFilter !== "true" &&
      activeFilter !== "false"
    ) {
      throw new MizanApiError("VALIDATION_FAILED", "is_active must be true or false.");
    }

    const finishedItemId = context.req.query("finished_item_id");
    if (finishedItemId !== undefined) {
      uuid(finishedItemId, "finished_item_id");
    }
    const search = context.req.query("search");
    const filters = {
      ...(activeFilter !== undefined ? { is_active: activeFilter === "true" } : {}),
      ...(finishedItemId !== undefined ? { finished_item_id: finishedItemId } : {}),
      ...(search !== undefined ? { search } : {}),
    };

    const items = await port.list(aeId, filters);
    return context.json({ ok: true, data: { items }, meta }, 200);
  });

  app.get("/api/v1/entities/:aeId/boms/:bomId", async (context) => {
    const meta = buildMeta(context);
    const { aeId, requestContext, port } = await authenticate(context);
    assertPermission(requestContext.actor.role_code, "bom.read");

    const bomId = uuid(context.req.param("bomId") ?? "", "bomId");
    const bom = await port.get(aeId, bomId);
    if (!bom) {
      throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "BOM not found.");
    }
    return context.json({ ok: true, data: { bom }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/boms", async (context) => {
    const meta = buildMeta(context);
    const { aeId, requestContext, port } = await authenticate(context);
    assertPermission(requestContext.actor.role_code, "bom.create");

    const command = await parseBomCommand({
      context,
      schema: CreateBomPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/boms`,
      accountingEntityId: aeId,
      requireIdempotencyKeyHeader,
    });
    const result = await port.create({
      ctx: requestContext,
      requestId: meta.request_id,
      idempotencyKey: command.idempotencyKey,
      requestHash: command.requestHash,
      payload: command.payload,
    });
    return context.json(
      { ok: true, data: { bom: result.bom }, meta },
      result.created ? 201 : 200
    );
  });

  app.patch("/api/v1/entities/:aeId/boms/:bomId", async (context) => {
    const meta = buildMeta(context);
    const { aeId, requestContext, port } = await authenticate(context);
    assertPermission(requestContext.actor.role_code, "bom.update");

    const bomId = uuid(context.req.param("bomId") ?? "", "bomId");
    const command = await parseBomCommand({
      context,
      schema: UpdateBomPayloadSchema,
      method: "PATCH",
      path: `/api/v1/entities/${aeId}/boms/${bomId}`,
      accountingEntityId: aeId,
      requireIdempotencyKeyHeader,
    });
    const bom = await port.update({
      ctx: requestContext,
      requestId: meta.request_id,
      idempotencyKey: command.idempotencyKey,
      requestHash: command.requestHash,
      bomId,
      payload: command.payload,
      expectedUpdatedAtUtc: command.payload.expected_updated_at_utc,
    });
    return context.json({ ok: true, data: { bom }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/boms/:bomId/deactivate", async (context) => {
    const meta = buildMeta(context);
    const { aeId, requestContext, port } = await authenticate(context);
    assertPermission(requestContext.actor.role_code, "bom.deactivate");

    const bomId = uuid(context.req.param("bomId") ?? "", "bomId");
    const command = await parseBomCommand({
      context,
      schema: DeactivateBomPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/boms/${bomId}/deactivate`,
      accountingEntityId: aeId,
      requireIdempotencyKeyHeader,
    });
    const bom = await port.deactivate({
      ctx: requestContext,
      requestId: meta.request_id,
      idempotencyKey: command.idempotencyKey,
      requestHash: command.requestHash,
      bomId,
      reason: command.payload.deactivation_reason,
      expectedUpdatedAtUtc: command.payload.expected_updated_at_utc,
    });
    return context.json({ ok: true, data: { bom }, meta }, 200);
  });
}
