import type { Context, Hono } from "hono";
import type { z } from "zod";
import { assertNoSpoofedAttributionFields, type ServerClock } from "../contracts/attribution.js";
import { computeCanonicalRequestHash, verifyOptionalClientRequestHash } from "../contracts/canonical-hash.js";
import { createCommandEnvelopeSchema } from "../contracts/command-envelope.js";
import { MizanApiError, type ResponseMeta } from "../contracts/error-catalog.js";
import {
  AssignWorkOrderPayloadSchema,
  CancelWorkOrderPayloadSchema,
  CompleteWorkOrderPayloadSchema,
  CreateWorkOrderPayloadSchema,
  StartWorkOrderPayloadSchema,
  UpdateWorkOrderPayloadSchema,
  RecordWorkOrderActualCostPayloadSchema,
  WorkOrderPrioritySchema,
  WorkOrderStatusSchema,
  WorkOrderTypeSchema,
} from "../contracts/work-orders-schemas.js";
import type { MizanPersistencePort } from "../db/persistence-port.js";
import type { MizanWorkOrdersPersistencePort } from "../db/work-orders-port.js";
import { assertPermission, hasPermission } from "../security/permissions.js";
import {
  authenticateAndResolveContext,
  type MembershipStore,
  type TokenVerifier,
} from "../security/trusted-context.js";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function assertUuidParam(value: string, name: string): string {
  if (!UUID_REGEX.test(value)) {
    throw new MizanApiError("VALIDATION_FAILED", `Invalid UUID parameter '${name}'.`, {
      field_errors: [{ path: `param.${name}`, code: "INVALID_UUID", message: "Must be a valid UUID." }],
    });
  }
  return value;
}

function assertOptionalUuidQuery(value: string | undefined, name: string): string | undefined {
  if (!value) return undefined;
  if (!UUID_REGEX.test(value)) {
    throw new MizanApiError("VALIDATION_FAILED", `Invalid UUID query parameter '${name}'.`, {
      field_errors: [{ path: `query.${name}`, code: "INVALID_UUID", message: "Must be a valid UUID." }],
    });
  }
  return value;
}

function assertOptionalDateQuery(value: string | undefined, name: string): string | undefined {
  if (!value) return undefined;
  if (!ISO_DATE_REGEX.test(value)) {
    throw new MizanApiError("VALIDATION_FAILED", `Invalid date query parameter '${name}'.`, {
      field_errors: [{ path: `query.${name}`, code: "INVALID_DATE", message: "Must be YYYY-MM-DD." }],
    });
  }
  return value;
}

function parseOptionalEnumQuery<T extends z.ZodTypeAny>(
  value: string | undefined,
  schema: T,
  name: string
): z.infer<T> | undefined {
  if (!value) return undefined;
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new MizanApiError("VALIDATION_FAILED", `Invalid query parameter '${name}'.`, {
      field_errors: [{ path: `query.${name}`, code: "INVALID_ENUM", message: parsed.error.issues[0]?.message ?? "Invalid value." }],
    });
  }
  return parsed.data;
}

function requireWorkOrdersPort(persistence: MizanPersistencePort): MizanWorkOrdersPersistencePort {
  if (!persistence.workOrders) {
    throw new MizanApiError(
      "DEPENDENCY_UNAVAILABLE",
      "Work Orders & Maintenance PostgreSQL persistence port is not configured."
    );
  }
  return persistence.workOrders;
}

async function parseWorkOrderCommand<TSchema extends z.ZodTypeAny>(params: {
  readonly c: Context;
  readonly schema: TSchema;
  readonly method: "POST" | "PATCH";
  readonly path: string;
  readonly aeId: string;
  readonly label: string;
  readonly requireIdempotencyKeyHeader: (c: Context) => string;
}): Promise<{
  readonly idempotencyKey: string;
  readonly commandId: string;
  readonly payload: z.infer<TSchema>;
  readonly requestHash: string;
}> {
  const idempotencyKey = params.requireIdempotencyKeyHeader(params.c);
  const rawBody: unknown = await params.c.req.json().catch(() => null);
  assertNoSpoofedAttributionFields(rawBody);
  const parsed = createCommandEnvelopeSchema(params.schema).safeParse(rawBody);
  if (!parsed.success) {
    throw new MizanApiError("VALIDATION_FAILED", `Invalid ${params.label} command envelope.`, {
      field_errors: parsed.error.issues.map((issue) => ({
        path: issue.path.map(String).join("."),
        code: issue.code,
        message: issue.message,
      })),
    });
  }
  const env = parsed.data as {
    readonly command_id: string;
    readonly execution_mode: string;
    readonly payload: z.infer<TSchema>;
  };
  if (env.execution_mode !== "CLOUD_LINKED_ONLINE_CENTRAL") {
    throw new MizanApiError(
      "CONFLICT",
      "Work Orders & Maintenance operations are online-only and require CLOUD_LINKED_ONLINE_CENTRAL.",
      { conflict_reason: "OFFLINE_DRAFT_AUTO_POST_FORBIDDEN" }
    );
  }
  const rawPayload =
    rawBody !== null && typeof rawBody === "object" && "payload" in (rawBody as Record<string, unknown>)
      ? (rawBody as Record<string, unknown>)["payload"]
      : env.payload;
  const { requestHash } = computeCanonicalRequestHash({
    method: params.method,
    path: params.path,
    accountingEntityId: params.aeId,
    payload: rawPayload,
  });
  verifyOptionalClientRequestHash(params.c.req.header("X-Request-Hash"), requestHash);
  return { idempotencyKey, commandId: env.command_id, payload: env.payload, requestHash };
}

export function registerWorkOrdersRoutes(deps: {
  readonly app: Hono;
  readonly tokenVerifier: TokenVerifier;
  readonly membershipStore: MembershipStore;
  readonly persistence: MizanPersistencePort;
  readonly clock: ServerClock;
  readonly buildMeta: (c: Context) => ResponseMeta;
  readonly requireIdempotencyKeyHeader: (c: Context) => string;
}): void {
  const { app, tokenVerifier, membershipStore, persistence, buildMeta, requireIdempotencyKeyHeader } = deps;

  async function authEntity(c: Context) {
    const aeId = assertUuidParam(c.req.param("aeId") ?? "", "aeId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    return { aeId, ctx, port: requireWorkOrdersPort(persistence) };
  }

  app.get("/api/v1/entities/:aeId/work-orders/lookup-options", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await authEntity(c);
    const allowed =
      hasPermission(ctx.actor.role_code, "work_order.create") ||
      hasPermission(ctx.actor.role_code, "work_order.update") ||
      hasPermission(ctx.actor.role_code, "work_order.assign");
    if (!allowed) {
      throw new MizanApiError(
        "FORBIDDEN",
        "Actor lacks work_order.create, work_order.update, or work_order.assign permission."
      );
    }
    const options = await port.getLookupOptions(aeId);
    return c.json({ ok: true, data: options, meta }, 200);
  });

  app.get("/api/v1/entities/:aeId/work-orders", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "work_order.read");

    const status = parseOptionalEnumQuery(c.req.query("status"), WorkOrderStatusSchema, "status");
    const priority = parseOptionalEnumQuery(c.req.query("priority"), WorkOrderPrioritySchema, "priority");
    const work_order_type = parseOptionalEnumQuery(
      c.req.query("work_order_type"),
      WorkOrderTypeSchema,
      "work_order_type"
    );
    const fixed_asset_id = assertOptionalUuidQuery(c.req.query("fixed_asset_id"), "fixed_asset_id");
    const assigned_employee_id = assertOptionalUuidQuery(
      c.req.query("assigned_employee_id"),
      "assigned_employee_id"
    );
    const cost_center_id = assertOptionalUuidQuery(c.req.query("cost_center_id"), "cost_center_id");
    const site_id = assertOptionalUuidQuery(c.req.query("site_id"), "site_id");
    const project_id = assertOptionalUuidQuery(c.req.query("project_id"), "project_id");
    const from_date = assertOptionalDateQuery(c.req.query("from_date"), "from_date");
    const to_date = assertOptionalDateQuery(c.req.query("to_date"), "to_date");

    const includeCostMargin = hasPermission(ctx.actor.role_code, "report.cost_margin.read");
    const result = await port.listWorkOrders(
      aeId,
      {
        status,
        priority,
        work_order_type,
        fixed_asset_id,
        assigned_employee_id,
        cost_center_id,
        site_id,
        project_id,
        from_date,
        to_date,
      },
      { includeCostMargin }
    );
    return c.json({ ok: true, data: result, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/work-orders", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "work_order.create");

    const cmd = await parseWorkOrderCommand({
      c,
      schema: CreateWorkOrderPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/work-orders`,
      aeId,
      label: "create work order",
      requireIdempotencyKeyHeader,
    });

    const includeCostMargin = hasPermission(ctx.actor.role_code, "report.cost_margin.read");
    if (!includeCostMargin && cmd.payload.estimated_cost_minor !== undefined && BigInt(cmd.payload.estimated_cost_minor) !== 0n) {
      throw new MizanApiError("FORBIDDEN", "Cost-sensitive fields require report.cost_margin.read.");
    }
    const result = await port.createWorkOrder({
      ctx,
      requestId: meta.request_id,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
      includeCostMargin,
    });
    return c.json({ ok: true, data: { work_order: result.work_order }, meta }, result.created ? 201 : 200);
  });

  app.get("/api/v1/entities/:aeId/work-orders/:workOrderId", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await authEntity(c);
    const workOrderId = assertUuidParam(c.req.param("workOrderId") ?? "", "workOrderId");
    assertPermission(ctx.actor.role_code, "work_order.read");

    const includeCostMargin = hasPermission(ctx.actor.role_code, "report.cost_margin.read");
    const workOrder = await port.getWorkOrderById(aeId, workOrderId, { includeCostMargin });
    if (!workOrder) {
      throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Work order not found.");
    }
    return c.json({ ok: true, data: { work_order: workOrder }, meta }, 200);
  });

  app.patch("/api/v1/entities/:aeId/work-orders/:workOrderId", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await authEntity(c);
    const workOrderId = assertUuidParam(c.req.param("workOrderId") ?? "", "workOrderId");
    assertPermission(ctx.actor.role_code, "work_order.update");

    const cmd = await parseWorkOrderCommand({
      c,
      schema: UpdateWorkOrderPayloadSchema,
      method: "PATCH",
      path: `/api/v1/entities/${aeId}/work-orders/${workOrderId}`,
      aeId,
      label: "update work order",
      requireIdempotencyKeyHeader,
    });

    const includeCostMargin = hasPermission(ctx.actor.role_code, "report.cost_margin.read");
    if (!includeCostMargin && (cmd.payload.estimated_cost_minor !== undefined || cmd.payload.actual_cost_minor !== undefined)) {
      throw new MizanApiError("FORBIDDEN", "Cost-sensitive fields require report.cost_margin.read.");
    }
    const result = await port.updateWorkOrder({
      ctx,
      requestId: meta.request_id,
      workOrderId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
      includeCostMargin,
    });
    return c.json({ ok: true, data: { work_order: result.work_order }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/work-orders/:workOrderId/assign", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await authEntity(c);
    const workOrderId = assertUuidParam(c.req.param("workOrderId") ?? "", "workOrderId");
    assertPermission(ctx.actor.role_code, "work_order.assign");

    const cmd = await parseWorkOrderCommand({
      c,
      schema: AssignWorkOrderPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/work-orders/${workOrderId}/assign`,
      aeId,
      label: "assign work order",
      requireIdempotencyKeyHeader,
    });

    const includeCostMargin = hasPermission(ctx.actor.role_code, "report.cost_margin.read");
    const result = await port.assignWorkOrder({
      ctx,
      requestId: meta.request_id,
      workOrderId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      employeeId: cmd.payload.employee_id,
      includeCostMargin,
    });
    return c.json({ ok: true, data: { work_order: result.work_order }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/work-orders/:workOrderId/start", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await authEntity(c);
    const workOrderId = assertUuidParam(c.req.param("workOrderId") ?? "", "workOrderId");
    assertPermission(ctx.actor.role_code, "work_order.update");

    const cmd = await parseWorkOrderCommand({
      c,
      schema: StartWorkOrderPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/work-orders/${workOrderId}/start`,
      aeId,
      label: "start work order",
      requireIdempotencyKeyHeader,
    });

    const includeCostMargin = hasPermission(ctx.actor.role_code, "report.cost_margin.read");
    const result = await port.startWorkOrder({
      ctx,
      requestId: meta.request_id,
      workOrderId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      includeCostMargin,
    });
    return c.json({ ok: true, data: { work_order: result.work_order }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/work-orders/:workOrderId/complete", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await authEntity(c);
    const workOrderId = assertUuidParam(c.req.param("workOrderId") ?? "", "workOrderId");
    assertPermission(ctx.actor.role_code, "work_order.complete");

    const cmd = await parseWorkOrderCommand({
      c,
      schema: CompleteWorkOrderPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/work-orders/${workOrderId}/complete`,
      aeId,
      label: "complete work order",
      requireIdempotencyKeyHeader,
    });

    const includeCostMargin = hasPermission(ctx.actor.role_code, "report.cost_margin.read");
    if (cmd.payload.actual_cost_minor !== undefined && !includeCostMargin) {
      throw new MizanApiError("FORBIDDEN", "Recording actual cost requires report.cost_margin.read.");
    }
    const result = await port.completeWorkOrder({
      ctx,
      requestId: meta.request_id,
      workOrderId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      ...(cmd.payload.actual_cost_minor !== undefined ? { actualCostMinor: cmd.payload.actual_cost_minor } : {}),
      completionNotes: cmd.payload.completion_notes ?? null,
      includeCostMargin,
    });
    return c.json({ ok: true, data: { work_order: result.work_order }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/work-orders/:workOrderId/actual-cost", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await authEntity(c);
    const workOrderId = assertUuidParam(c.req.param("workOrderId") ?? "", "workOrderId");
    assertPermission(ctx.actor.role_code, "work_order.complete");
    if (!hasPermission(ctx.actor.role_code, "report.cost_margin.read")) {
      throw new MizanApiError("FORBIDDEN", "Deferred actual-cost pricing requires report.cost_margin.read.");
    }
    const cmd = await parseWorkOrderCommand({
      c,
      schema: RecordWorkOrderActualCostPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/work-orders/${workOrderId}/actual-cost`,
      aeId,
      label: "record finalized work-order actual cost",
      requireIdempotencyKeyHeader,
    });
    const result = await port.recordActualCost({
      ctx,
      requestId: meta.request_id,
      workOrderId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      actualCostMinor: cmd.payload.actual_cost_minor,
      includeCostMargin: true,
    });
    return c.json({ ok: true, data: { work_order: result.work_order }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/work-orders/:workOrderId/cancel", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await authEntity(c);
    const workOrderId = assertUuidParam(c.req.param("workOrderId") ?? "", "workOrderId");
    assertPermission(ctx.actor.role_code, "work_order.cancel");

    const cmd = await parseWorkOrderCommand({
      c,
      schema: CancelWorkOrderPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/work-orders/${workOrderId}/cancel`,
      aeId,
      label: "cancel work order",
      requireIdempotencyKeyHeader,
    });

    const includeCostMargin = hasPermission(ctx.actor.role_code, "report.cost_margin.read");
    if (cmd.payload.actual_cost_minor !== undefined && !includeCostMargin) {
      throw new MizanApiError("FORBIDDEN", "Recording actual cost requires report.cost_margin.read.");
    }
    const result = await port.cancelWorkOrder({
      ctx,
      requestId: meta.request_id,
      workOrderId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      cancellationReason: cmd.payload.cancellation_reason,
      ...(cmd.payload.actual_cost_minor === undefined ? {} : { actualCostMinor: cmd.payload.actual_cost_minor }),
      includeCostMargin,
    });
    return c.json({ ok: true, data: { work_order: result.work_order }, meta }, 200);
  });
}
