import type { Context, Hono } from "hono";
import type { z } from "zod";
import { assertNoSpoofedAttributionFields, type ServerClock } from "../contracts/attribution.js";
import { computeCanonicalRequestHash, verifyOptionalClientRequestHash } from "../contracts/canonical-hash.js";
import { createCommandEnvelopeSchema } from "../contracts/command-envelope.js";
import {
  ChangeEmployeeStatusPayloadSchema,
  CreateEmployeePayloadSchema,
  CreatePayrollRunPayloadSchema,
  DisbursePayrollPayloadSchema,
  PayrollTransitionPayloadSchema,
  UpdateDraftPayrollRunPayloadSchema,
  UpdateEmployeePayloadSchema,
} from "../contracts/hr-payroll-schemas.js";
import { MizanApiError, type ResponseMeta } from "../contracts/error-catalog.js";
import type { MizanHrPayrollPersistencePort } from "../db/hr-payroll-port.js";
import type { MizanPersistencePort } from "../db/persistence-port.js";
import { assertPermission } from "../security/permissions.js";
import {
  authenticateAndResolveContext,
  type MembershipStore,
  type TokenVerifier,
} from "../security/trusted-context.js";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuidParam(value: string, name: string): string {
  if (!UUID_REGEX.test(value)) {
    throw new MizanApiError("VALIDATION_FAILED", `Invalid UUID path parameter '${name}'.`, {
      field_errors: [{ path: `param.${name}`, code: "INVALID_UUID", message: "Must be a valid UUID." }],
    });
  }
  return value;
}

function requireHrPayrollPort(persistence: MizanPersistencePort): MizanHrPayrollPersistencePort {
  if (!persistence.hrPayroll) {
    throw new MizanApiError("DEPENDENCY_UNAVAILABLE", "HR/payroll PostgreSQL persistence port is not configured.");
  }
  return persistence.hrPayroll;
}

async function parseHrCommand<TSchema extends z.ZodTypeAny>(params: {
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
    throw new MizanApiError("CONFLICT", "Payroll operations are online-only and require CLOUD_LINKED_ONLINE_CENTRAL.", {
      conflict_reason: "OFFLINE_DRAFT_AUTO_POST_FORBIDDEN",
    });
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

export function registerHrPayrollRoutes(deps: {
  readonly app: Hono;
  readonly tokenVerifier: TokenVerifier;
  readonly membershipStore: MembershipStore;
  readonly persistence: MizanPersistencePort;
  readonly clock: ServerClock;
  readonly buildMeta: (c: Context) => ResponseMeta;
  readonly requireIdempotencyKeyHeader: (c: Context) => string;
}): void {
  const { app, tokenVerifier, membershipStore, persistence, clock, buildMeta, requireIdempotencyKeyHeader } = deps;

  async function authEntity(c: Context) {
    const aeId = assertUuidParam(c.req.param("aeId") ?? "", "aeId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    return { aeId, ctx, hr: requireHrPayrollPort(persistence) };
  }

  // M37 — Employee directory
  app.get("/api/v1/entities/:aeId/employees", async (c) => {
    const meta = buildMeta(c);
    const { ctx, hr } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "entity.members.read");
    const includeInactive = c.req.query("include_inactive") === "true";
    const employees = await hr.listEmployees({ ctx, includeInactive });
    return c.json({ ok: true, data: { items: employees }, meta }, 200);
  });

  app.get("/api/v1/entities/:aeId/employees/:employeeId", async (c) => {
    const meta = buildMeta(c);
    const employeeId = assertUuidParam(c.req.param("employeeId") ?? "", "employeeId");
    const { ctx, hr } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "entity.members.read");
    const employee = await hr.getEmployee({ ctx, employeeId });
    if (!employee) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Employee not found.");
    return c.json({ ok: true, data: employee, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/employees", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, hr } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "entity.members.manage");
    const cmd = await parseHrCommand({
      c, schema: CreateEmployeePayloadSchema, method: "POST",
      path: `/api/v1/entities/${aeId}/employees`, aeId, label: "create employee", requireIdempotencyKeyHeader,
    });
    const result = await hr.createEmployee({
      ctx, commandId: cmd.commandId, idempotencyKey: cmd.idempotencyKey, requestHash: cmd.requestHash,
      payload: cmd.payload, nowUtcIso: clock.nowUtcIso(), meta,
    });
    return c.json(result.body, result.statusCode);
  });

  app.patch("/api/v1/entities/:aeId/employees/:employeeId", async (c) => {
    const meta = buildMeta(c);
    const employeeId = assertUuidParam(c.req.param("employeeId") ?? "", "employeeId");
    const { aeId, ctx, hr } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "entity.members.manage");
    const cmd = await parseHrCommand({
      c, schema: UpdateEmployeePayloadSchema, method: "PATCH",
      path: `/api/v1/entities/${aeId}/employees/${employeeId}`, aeId, label: "update employee", requireIdempotencyKeyHeader,
    });
    const result = await hr.updateEmployee({
      ctx, employeeId, commandId: cmd.commandId, idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash, payload: cmd.payload, nowUtcIso: clock.nowUtcIso(), meta,
    });
    return c.json(result.body, result.statusCode);
  });

  app.post("/api/v1/entities/:aeId/employees/:employeeId/status", async (c) => {
    const meta = buildMeta(c);
    const employeeId = assertUuidParam(c.req.param("employeeId") ?? "", "employeeId");
    const { aeId, ctx, hr } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "entity.members.manage");
    const cmd = await parseHrCommand({
      c, schema: ChangeEmployeeStatusPayloadSchema, method: "POST",
      path: `/api/v1/entities/${aeId}/employees/${employeeId}/status`, aeId,
      label: "change employee status", requireIdempotencyKeyHeader,
    });
    const result = await hr.changeEmployeeStatus({
      ctx, employeeId, commandId: cmd.commandId, idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash, payload: cmd.payload, nowUtcIso: clock.nowUtcIso(), meta,
    });
    return c.json(result.body, result.statusCode);
  });

  // M38 — Payroll accrual and M28 disbursement
  app.get("/api/v1/entities/:aeId/payroll-runs", async (c) => {
    const meta = buildMeta(c);
    const { ctx, hr } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "journal_entry.read");
    assertPermission(ctx.actor.role_code, "report.cost_margin.read");
    const items = await hr.listPayrollRuns({ ctx });
    return c.json({ ok: true, data: { items }, meta }, 200);
  });

  app.get("/api/v1/entities/:aeId/payroll-runs/:runId", async (c) => {
    const meta = buildMeta(c);
    const runId = assertUuidParam(c.req.param("runId") ?? "", "runId");
    const { ctx, hr } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "journal_entry.read");
    assertPermission(ctx.actor.role_code, "report.cost_margin.read");
    const run = await hr.getPayrollRun({ ctx, runId });
    if (!run) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Payroll run not found.");
    return c.json({ ok: true, data: run, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/payroll-runs", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, hr } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "journal_draft.create");
    const cmd = await parseHrCommand({
      c, schema: CreatePayrollRunPayloadSchema, method: "POST",
      path: `/api/v1/entities/${aeId}/payroll-runs`, aeId, label: "create payroll run", requireIdempotencyKeyHeader,
    });
    const result = await hr.createPayrollRun({
      ctx, commandId: cmd.commandId, idempotencyKey: cmd.idempotencyKey, requestHash: cmd.requestHash,
      payload: cmd.payload, nowUtcIso: clock.nowUtcIso(), meta,
    });
    return c.json(result.body, result.statusCode);
  });

  app.patch("/api/v1/entities/:aeId/payroll-runs/:runId", async (c) => {
    const meta = buildMeta(c);
    const runId = assertUuidParam(c.req.param("runId") ?? "", "runId");
    const { aeId, ctx, hr } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "journal_draft.update");
    const cmd = await parseHrCommand({
      c, schema: UpdateDraftPayrollRunPayloadSchema, method: "PATCH",
      path: `/api/v1/entities/${aeId}/payroll-runs/${runId}`, aeId, label: "update draft payroll run", requireIdempotencyKeyHeader,
    });
    const result = await hr.updateDraftPayrollRun({
      ctx, runId, commandId: cmd.commandId, idempotencyKey: cmd.idempotencyKey, requestHash: cmd.requestHash,
      payload: cmd.payload, nowUtcIso: clock.nowUtcIso(), meta,
    });
    return c.json(result.body, result.statusCode);
  });

  app.post("/api/v1/entities/:aeId/payroll-runs/:runId/approve", async (c) => {
    const meta = buildMeta(c);
    const runId = assertUuidParam(c.req.param("runId") ?? "", "runId");
    const { aeId, ctx, hr } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "approval.approve");
    const cmd = await parseHrCommand({
      c, schema: PayrollTransitionPayloadSchema, method: "POST",
      path: `/api/v1/entities/${aeId}/payroll-runs/${runId}/approve`, aeId, label: "approve payroll run", requireIdempotencyKeyHeader,
    });
    const result = await hr.transitionPayrollRun({
      ctx, runId, action: "approve", commandId: cmd.commandId, idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash, payload: cmd.payload, nowUtcIso: clock.nowUtcIso(), meta,
    });
    return c.json(result.body, result.statusCode);
  });

  app.post("/api/v1/entities/:aeId/payroll-runs/:runId/cancel", async (c) => {
    const meta = buildMeta(c);
    const runId = assertUuidParam(c.req.param("runId") ?? "", "runId");
    const { aeId, ctx, hr } = await authEntity(c);
    const run = await hr.getPayrollRun({ ctx, runId });
    if (!run) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Payroll run not found.");
    const status = String(run["status"]);
    if (status === "draft") assertPermission(ctx.actor.role_code, "journal_draft.delete");
    else if (status === "approved") assertPermission(ctx.actor.role_code, "approval.reject");
    else throw new MizanApiError("CONFLICT", "Only draft or approved payroll runs may be cancelled.", {
      conflict_reason: "PAYROLL_RUN_NOT_CANCELLABLE",
    });
    const cmd = await parseHrCommand({
      c, schema: PayrollTransitionPayloadSchema, method: "POST",
      path: `/api/v1/entities/${aeId}/payroll-runs/${runId}/cancel`, aeId, label: "cancel payroll run", requireIdempotencyKeyHeader,
    });
    const result = await hr.transitionPayrollRun({
      ctx, runId, action: "cancel", commandId: cmd.commandId, idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash, payload: cmd.payload, nowUtcIso: clock.nowUtcIso(), meta,
    });
    return c.json(result.body, result.statusCode);
  });

  app.post("/api/v1/entities/:aeId/payroll-runs/:runId/post", async (c) => {
    const meta = buildMeta(c);
    const runId = assertUuidParam(c.req.param("runId") ?? "", "runId");
    const { aeId, ctx, hr } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "journal_entry.post");
    const cmd = await parseHrCommand({
      c, schema: PayrollTransitionPayloadSchema, method: "POST",
      path: `/api/v1/entities/${aeId}/payroll-runs/${runId}/post`, aeId, label: "post payroll run", requireIdempotencyKeyHeader,
    });
    const result = await hr.transitionPayrollRun({
      ctx, runId, action: "post", commandId: cmd.commandId, idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash, payload: cmd.payload, nowUtcIso: clock.nowUtcIso(), meta,
    });
    return c.json(result.body, result.statusCode);
  });

  app.post("/api/v1/entities/:aeId/payroll-runs/:runId/disburse", async (c) => {
    const meta = buildMeta(c);
    const runId = assertUuidParam(c.req.param("runId") ?? "", "runId");
    const { aeId, ctx, hr } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "payment.post");
    const cmd = await parseHrCommand({
      c, schema: DisbursePayrollPayloadSchema, method: "POST",
      path: `/api/v1/entities/${aeId}/payroll-runs/${runId}/disburse`, aeId, label: "disburse payroll run", requireIdempotencyKeyHeader,
    });
    const result = await hr.disbursePayrollRun({
      ctx, runId, commandId: cmd.commandId, idempotencyKey: cmd.idempotencyKey, requestHash: cmd.requestHash,
      payload: cmd.payload, nowUtcIso: clock.nowUtcIso(), meta,
    });
    return c.json(result.body, result.statusCode);
  });
}
