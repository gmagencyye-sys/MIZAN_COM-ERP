import type { Context, Hono } from "hono";
import type { z } from "zod";
import { computeCanonicalRequestHash } from "../contracts/canonical-hash.js";
import { createCommandEnvelopeSchema } from "../contracts/command-envelope.js";
import { MizanApiError, type ResponseMeta } from "../contracts/error-catalog.js";
import {
  CancelProductionOrderPayloadSchema,
  CreateProductionOrderPayloadSchema,
  EmptyProductionOrderActionPayloadSchema,
  ProductionOrderStatusSchema,
  UpdateProductionOrderPayloadSchema,
} from "../contracts/production-orders-schemas.js";
import type { MizanPersistencePort } from "../db/persistence-port.js";
import type { MizanProductionOrdersPersistencePort, ProductionOrderStatus } from "../db/production-orders-port.js";
import { assertPermission, hasPermission } from "../security/permissions.js";
import { authenticateAndResolveContext, type MembershipStore, type TokenVerifier } from "../security/trusted-context.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function uuid(value: string, name: string): string {
  if (!UUID.test(value)) throw new MizanApiError("VALIDATION_FAILED", `Invalid ${name} UUID.`);
  return value;
}
function productionOrdersPort(persistence: MizanPersistencePort): MizanProductionOrdersPersistencePort {
  if (!persistence.productionOrders) throw new MizanApiError("DEPENDENCY_UNAVAILABLE", "Production Orders PostgreSQL persistence is not configured.");
  return persistence.productionOrders;
}
async function parseCommand<TSchema extends z.ZodType>(params: {
  context: Context; schema: TSchema; method: "POST" | "PATCH"; path: string; accountingEntityId: string;
  requireIdempotencyKeyHeader: (context: Context) => string;
}): Promise<{ idempotencyKey: string; requestHash: string; payload: z.infer<TSchema> }> {
  const idempotencyKey = params.requireIdempotencyKeyHeader(params.context);
  const rawBody: unknown = await params.context.req.json().catch(() => null);
  const parsed = createCommandEnvelopeSchema(params.schema).safeParse(rawBody);
  if (!parsed.success) throw new MizanApiError("VALIDATION_FAILED", "Invalid production order command envelope.", {
    field_errors: parsed.error.issues.map((issue) => ({ path: issue.path.map(String).join("."), code: issue.code, message: issue.message })),
  });
  if (parsed.data.execution_mode !== "CLOUD_LINKED_ONLINE_CENTRAL") {
    throw new MizanApiError("CONFLICT", "M43 Production Orders are Online-Only.", { conflict_reason: "OFFLINE_DRAFT_FORBIDDEN" });
  }
  const { requestHash } = computeCanonicalRequestHash({
    method: params.method, path: params.path, accountingEntityId: params.accountingEntityId, payload,
  });
  const payload = (parsed.data as unknown as { payload: z.infer<TSchema> }).payload;
  const suppliedHash = params.context.req.header("X-Request-Hash");
  if (suppliedHash !== undefined && suppliedHash.trim().toLowerCase() !== requestHash) {
    throw new MizanApiError("IDEMPOTENCY_CONFLICT", "X-Request-Hash does not match the canonical production order request hash.", { conflict_reason: "REQUEST_HASH_MISMATCH" });
  }
  return { idempotencyKey, requestHash, payload };
}

export function registerProductionOrderRoutes(deps: {
  app: Hono; tokenVerifier: TokenVerifier; membershipStore: MembershipStore; persistence: MizanPersistencePort;
  buildMeta: (context: Context) => ResponseMeta; requireIdempotencyKeyHeader: (context: Context) => string;
  nowUtcIso: () => string;
}): void {
  const { app, tokenVerifier, membershipStore, persistence, buildMeta, requireIdempotencyKeyHeader, nowUtcIso } = deps;
  async function authenticate(context: Context) {
    const aeId = uuid(context.req.param("aeId") ?? "", "aeId");
    const ctx = await authenticateAndResolveContext({ authorizationHeader: context.req.header("Authorization"), accountingEntityId: aeId, tokenVerifier, membershipStore });
    return { aeId, ctx, port: productionOrdersPort(persistence), includeCostMargin: hasPermission(ctx.actor.role_code, "report.cost_margin.read") };
  }

  app.get("/api/v1/entities/:aeId/production-orders/lookup-options", async (context) => {
    const meta = buildMeta(context);
    const { aeId, ctx, port } = await authenticate(context);
    if (!hasPermission(ctx.actor.role_code, "production_order.create") && !hasPermission(ctx.actor.role_code, "production_order.update")) {
      throw new MizanApiError("FORBIDDEN", "Production order lookup requires production_order.create or production_order.update.");
    }
    const data = await port.lookupOptions(aeId);
    return context.json({ ok: true, data, meta }, 200);
  });

  app.get("/api/v1/entities/:aeId/production-orders", async (context) => {
    const meta = buildMeta(context);
    const { aeId, ctx, port, includeCostMargin } = await authenticate(context);
    assertPermission(ctx.actor.role_code, "production_order.read");
    const rawStatus = context.req.query("status");
    const parsedStatus = rawStatus === undefined ? undefined : ProductionOrderStatusSchema.safeParse(rawStatus);
    if (parsedStatus && !parsedStatus.success) throw new MizanApiError("VALIDATION_FAILED", "Invalid production order status.");
    const search = context.req.query("search");
    const filters = {
      ...(parsedStatus?.success ? { status: parsedStatus.data as ProductionOrderStatus } : {}),
      ...(search ? { search } : {}),
    };
    const items = await port.list(aeId, filters, includeCostMargin);
    return context.json({ ok: true, data: { items }, meta }, 200);
  });

  app.get("/api/v1/entities/:aeId/production-orders/:orderId", async (context) => {
    const meta = buildMeta(context);
    const { aeId, ctx, port, includeCostMargin } = await authenticate(context);
    assertPermission(ctx.actor.role_code, "production_order.read");
    const orderId = uuid(context.req.param("orderId") ?? "", "orderId");
    const production_order = await port.get(aeId, orderId, includeCostMargin);
    if (!production_order) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Production order not found.");
    return context.json({ ok: true, data: { production_order }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/production-orders", async (context) => {
    const meta = buildMeta(context);
    const { aeId, ctx, port, includeCostMargin } = await authenticate(context);
    assertPermission(ctx.actor.role_code, "production_order.create");
    const command = await parseCommand({ context, schema: CreateProductionOrderPayloadSchema, method: "POST", path: `/api/v1/entities/${aeId}/production-orders`, accountingEntityId: aeId, requireIdempotencyKeyHeader });
    const result = await port.create({ ctx, requestId: meta.request_id, idempotencyKey: command.idempotencyKey, requestHash: command.requestHash, payload: command.payload, includeCostMargin });
    return context.json({ ok: true, data: { production_order: result.production_order }, meta }, result.created ? 201 : 200);
  });

  app.patch("/api/v1/entities/:aeId/production-orders/:orderId", async (context) => {
    const meta = buildMeta(context);
    const { aeId, ctx, port, includeCostMargin } = await authenticate(context);
    assertPermission(ctx.actor.role_code, "production_order.update");
    const orderId = uuid(context.req.param("orderId") ?? "", "orderId");
    const command = await parseCommand({ context, schema: UpdateProductionOrderPayloadSchema, method: "PATCH", path: `/api/v1/entities/${aeId}/production-orders/${orderId}`, accountingEntityId: aeId, requireIdempotencyKeyHeader });
    const production_order = await port.update({ ctx, requestId: meta.request_id, idempotencyKey: command.idempotencyKey, requestHash: command.requestHash, orderId, payload: command.payload, includeCostMargin });
    return context.json({ ok: true, data: { production_order }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/production-orders/:orderId/release", async (context) => {
    const meta = buildMeta(context);
    const { aeId, ctx, port, includeCostMargin } = await authenticate(context);
    assertPermission(ctx.actor.role_code, "production_order.release");
    const orderId = uuid(context.req.param("orderId") ?? "", "orderId");
    const command = await parseCommand({ context, schema: EmptyProductionOrderActionPayloadSchema, method: "POST", path: `/api/v1/entities/${aeId}/production-orders/${orderId}/release`, accountingEntityId: aeId, requireIdempotencyKeyHeader });
    const production_order = await port.release({ ctx, requestId: meta.request_id, idempotencyKey: command.idempotencyKey, requestHash: command.requestHash, orderId, includeCostMargin });
    return context.json({ ok: true, data: { production_order }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/production-orders/:orderId/complete", async (context) => {
    const meta = buildMeta(context);
    const { aeId, ctx, port, includeCostMargin } = await authenticate(context);
    assertPermission(ctx.actor.role_code, "production_order.complete");
    const orderId = uuid(context.req.param("orderId") ?? "", "orderId");
    const command = await parseCommand({ context, schema: EmptyProductionOrderActionPayloadSchema, method: "POST", path: `/api/v1/entities/${aeId}/production-orders/${orderId}/complete`, accountingEntityId: aeId, requireIdempotencyKeyHeader });
    const production_order = await port.complete({ ctx, requestId: meta.request_id, idempotencyKey: command.idempotencyKey, requestHash: command.requestHash, orderId, includeCostMargin, nowUtcIso: nowUtcIso() });
    return context.json({ ok: true, data: { production_order }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/production-orders/:orderId/cancel", async (context) => {
    const meta = buildMeta(context);
    const { aeId, ctx, port, includeCostMargin } = await authenticate(context);
    assertPermission(ctx.actor.role_code, "production_order.cancel");
    const orderId = uuid(context.req.param("orderId") ?? "", "orderId");
    const command = await parseCommand({ context, schema: CancelProductionOrderPayloadSchema, method: "POST", path: `/api/v1/entities/${aeId}/production-orders/${orderId}/cancel`, accountingEntityId: aeId, requireIdempotencyKeyHeader });
    const production_order = await port.cancel({ ctx, requestId: meta.request_id, idempotencyKey: command.idempotencyKey, requestHash: command.requestHash, orderId, reason: command.payload.cancel_reason, includeCostMargin });
    return context.json({ ok: true, data: { production_order }, meta }, 200);
  });
}
