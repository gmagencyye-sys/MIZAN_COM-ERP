import type { Context, Hono } from "hono";
import type { z } from "zod";
import { assertNoSpoofedAttributionFields, type ServerClock } from "../contracts/attribution.js";
import { computeCanonicalRequestHash, verifyOptionalClientRequestHash } from "../contracts/canonical-hash.js";
import { createCommandEnvelopeSchema } from "../contracts/command-envelope.js";
import { MizanApiError, type ResponseMeta } from "../contracts/error-catalog.js";
import {
  ApproveTimeEntryPayloadSchema,
  ChangeProjectStatusPayloadSchema,
  CreateProjectPayloadSchema,
  CreateTimeEntryPayloadSchema,
  ProjectStatusSchema,
  RejectTimeEntryPayloadSchema,
  SubmitTimeEntryPayloadSchema,
  TimeEntryStatusSchema,
  UpdateProjectPayloadSchema,
  UpdateTimeEntryPayloadSchema,
} from "../contracts/projects-time-schemas.js";
import type { MizanPersistencePort } from "../db/persistence-port.js";
import type { MizanProjectsTimeTrackingPersistencePort } from "../db/projects-time-port.js";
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

function requireProjectsTimePort(persistence: MizanPersistencePort): MizanProjectsTimeTrackingPersistencePort {
  if (!persistence.projectsTimeTracking) {
    throw new MizanApiError(
      "DEPENDENCY_UNAVAILABLE",
      "Projects & Time Tracking PostgreSQL persistence port is not configured."
    );
  }
  return persistence.projectsTimeTracking;
}

async function parseProjectsTimeCommand<TSchema extends z.ZodTypeAny>(params: {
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
      "Projects & Time Tracking operations are online-only and require CLOUD_LINKED_ONLINE_CENTRAL.",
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

export function registerProjectsTimeTrackingRoutes(deps: {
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
    const aeId = assertUuidParam(c.req.param("ae_id") ?? "", "ae_id");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    return { aeId, ctx, port: requireProjectsTimePort(persistence) };
  }

  app.get("/api/v1/entities/:ae_id/projects/assignable-employees", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await authEntity(c);
    const allowed =
      hasPermission(ctx.actor.role_code, "project.create") ||
      hasPermission(ctx.actor.role_code, "project.update") ||
      hasPermission(ctx.actor.role_code, "time_entry.create") ||
      hasPermission(ctx.actor.role_code, "time_entry.update");
    if (!allowed) {
      throw new MizanApiError(
        "FORBIDDEN",
        "Actor lacks project.create, project.update, time_entry.create, or time_entry.update permission."
      );
    }
    const items = await port.listAssignableEmployees(aeId);
    return c.json({ ok: true, data: { items }, meta }, 200);
  });

  app.get("/api/v1/entities/:ae_id/projects", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "project.read");

    const statusRaw = c.req.query("status");
    const status = statusRaw ? ProjectStatusSchema.parse(statusRaw) : undefined;
    const cost_center_id = assertOptionalUuidQuery(c.req.query("cost_center_id"), "cost_center_id");
    const party_link_id = assertOptionalUuidQuery(c.req.query("party_link_id"), "party_link_id");
    const manager_employee_id = assertOptionalUuidQuery(c.req.query("manager_employee_id"), "manager_employee_id");

    const items = await port.listProjects(aeId, {
      status,
      cost_center_id,
      party_link_id,
      manager_employee_id,
    });
    return c.json({ ok: true, data: { items }, meta }, 200);
  });

  app.post("/api/v1/entities/:ae_id/projects", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "project.create");

    const cmd = await parseProjectsTimeCommand({
      c,
      schema: CreateProjectPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/projects`,
      aeId,
      label: "create project",
      requireIdempotencyKeyHeader,
    });

    const result = await port.createProject({
      ctx,
      requestId: meta.request_id,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
    });
    return c.json({ ok: true, data: { project: result.project }, meta }, result.created ? 201 : 200);
  });

  app.get("/api/v1/entities/:ae_id/projects/:project_id", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await authEntity(c);
    const projectId = assertUuidParam(c.req.param("project_id") ?? "", "project_id");
    assertPermission(ctx.actor.role_code, "project.read");

    const includeCostMargin = hasPermission(ctx.actor.role_code, "report.cost_margin.read");
    const detail = await port.getProjectDetail(aeId, projectId, { includeCostMargin });
    if (!detail) {
      throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Project not found.");
    }
    return c.json({ ok: true, data: detail, meta }, 200);
  });

  app.patch("/api/v1/entities/:ae_id/projects/:project_id", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await authEntity(c);
    const projectId = assertUuidParam(c.req.param("project_id") ?? "", "project_id");
    assertPermission(ctx.actor.role_code, "project.update");

    const cmd = await parseProjectsTimeCommand({
      c,
      schema: UpdateProjectPayloadSchema,
      method: "PATCH",
      path: `/api/v1/entities/${aeId}/projects/${projectId}`,
      aeId,
      label: "update project",
      requireIdempotencyKeyHeader,
    });

    const result = await port.updateProject({
      ctx,
      requestId: meta.request_id,
      projectId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
    });
    return c.json({ ok: true, data: { project: result.project }, meta }, 200);
  });

  app.post("/api/v1/entities/:ae_id/projects/:project_id/status", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await authEntity(c);
    const projectId = assertUuidParam(c.req.param("project_id") ?? "", "project_id");

    const cmd = await parseProjectsTimeCommand({
      c,
      schema: ChangeProjectStatusPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/projects/${projectId}/status`,
      aeId,
      label: "change project status",
      requireIdempotencyKeyHeader,
    });

    if (cmd.payload.target_status === "completed") {
      assertPermission(ctx.actor.role_code, "project.complete");
    } else if (cmd.payload.target_status === "cancelled") {
      assertPermission(ctx.actor.role_code, "project.cancel");
    } else {
      assertPermission(ctx.actor.role_code, "project.update");
    }

    const result = await port.changeProjectStatus({
      ctx,
      requestId: meta.request_id,
      projectId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
    });
    return c.json({ ok: true, data: { project: result.project }, meta }, 200);
  });

  app.get("/api/v1/entities/:ae_id/projects/:project_id/time-entries", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await authEntity(c);
    const projectId = assertUuidParam(c.req.param("project_id") ?? "", "project_id");
    assertPermission(ctx.actor.role_code, "time_entry.read");

    const statusRaw = c.req.query("status");
    const status = statusRaw ? TimeEntryStatusSchema.parse(statusRaw) : undefined;
    const billableRaw = c.req.query("billable");
    const billable = billableRaw === "true" ? true : billableRaw === "false" ? false : undefined;
    const employee_id = assertOptionalUuidQuery(c.req.query("employee_id"), "employee_id");
    const from_date = assertOptionalDateQuery(c.req.query("from_date"), "from_date");
    const to_date = assertOptionalDateQuery(c.req.query("to_date"), "to_date");

    const includeCostMargin = hasPermission(ctx.actor.role_code, "report.cost_margin.read");
    const items = await port.listTimeEntries(
      aeId,
      { project_id: projectId, employee_id, status, billable, from_date, to_date },
      { includeCostMargin }
    );
    return c.json({ ok: true, data: { items }, meta }, 200);
  });

  app.get("/api/v1/entities/:ae_id/time-entries", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "time_entry.read");

    const project_id = assertOptionalUuidQuery(c.req.query("project_id"), "project_id");
    const employee_id = assertOptionalUuidQuery(c.req.query("employee_id"), "employee_id");
    const statusRaw = c.req.query("status");
    const status = statusRaw ? TimeEntryStatusSchema.parse(statusRaw) : undefined;
    const billableRaw = c.req.query("billable");
    const billable = billableRaw === "true" ? true : billableRaw === "false" ? false : undefined;
    const from_date = assertOptionalDateQuery(c.req.query("from_date"), "from_date");
    const to_date = assertOptionalDateQuery(c.req.query("to_date"), "to_date");

    const includeCostMargin = hasPermission(ctx.actor.role_code, "report.cost_margin.read");
    const items = await port.listTimeEntries(
      aeId,
      { project_id, employee_id, status, billable, from_date, to_date },
      { includeCostMargin }
    );
    return c.json({ ok: true, data: { items }, meta }, 200);
  });

  app.post("/api/v1/entities/:ae_id/projects/:project_id/time-entries", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await authEntity(c);
    const projectId = assertUuidParam(c.req.param("project_id") ?? "", "project_id");
    assertPermission(ctx.actor.role_code, "time_entry.create");

    const cmd = await parseProjectsTimeCommand({
      c,
      schema: CreateTimeEntryPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/projects/${projectId}/time-entries`,
      aeId,
      label: "create time entry",
      requireIdempotencyKeyHeader,
    });

    const includeCostMargin = hasPermission(ctx.actor.role_code, "report.cost_margin.read");
    const result = await port.createTimeEntry({
      ctx,
      requestId: meta.request_id,
      projectId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
      includeCostMargin,
    });
    return c.json({ ok: true, data: { entry: result.entry }, meta }, result.created ? 201 : 200);
  });

  app.patch("/api/v1/entities/:ae_id/projects/:project_id/time-entries/:entry_id", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await authEntity(c);
    const projectId = assertUuidParam(c.req.param("project_id") ?? "", "project_id");
    const entryId = assertUuidParam(c.req.param("entry_id") ?? "", "entry_id");
    assertPermission(ctx.actor.role_code, "time_entry.update");

    const cmd = await parseProjectsTimeCommand({
      c,
      schema: UpdateTimeEntryPayloadSchema,
      method: "PATCH",
      path: `/api/v1/entities/${aeId}/projects/${projectId}/time-entries/${entryId}`,
      aeId,
      label: "update time entry",
      requireIdempotencyKeyHeader,
    });

    const includeCostMargin = hasPermission(ctx.actor.role_code, "report.cost_margin.read");
    const result = await port.updateTimeEntry({
      ctx,
      requestId: meta.request_id,
      projectId,
      entryId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
      includeCostMargin,
    });
    return c.json({ ok: true, data: { entry: result.entry }, meta }, 200);
  });

  app.post("/api/v1/entities/:ae_id/projects/:project_id/time-entries/:entry_id/submit", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await authEntity(c);
    const projectId = assertUuidParam(c.req.param("project_id") ?? "", "project_id");
    const entryId = assertUuidParam(c.req.param("entry_id") ?? "", "entry_id");
    assertPermission(ctx.actor.role_code, "time_entry.submit");

    const cmd = await parseProjectsTimeCommand({
      c,
      schema: SubmitTimeEntryPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/projects/${projectId}/time-entries/${entryId}/submit`,
      aeId,
      label: "submit time entry",
      requireIdempotencyKeyHeader,
    });

    const includeCostMargin = hasPermission(ctx.actor.role_code, "report.cost_margin.read");
    const result = await port.submitTimeEntry({
      ctx,
      requestId: meta.request_id,
      projectId,
      entryId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      includeCostMargin,
    });
    return c.json({ ok: true, data: { entry: result.entry }, meta }, 200);
  });

  app.post("/api/v1/entities/:ae_id/projects/:project_id/time-entries/:entry_id/approve", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await authEntity(c);
    const projectId = assertUuidParam(c.req.param("project_id") ?? "", "project_id");
    const entryId = assertUuidParam(c.req.param("entry_id") ?? "", "entry_id");
    assertPermission(ctx.actor.role_code, "time_entry.approve");

    const cmd = await parseProjectsTimeCommand({
      c,
      schema: ApproveTimeEntryPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/projects/${projectId}/time-entries/${entryId}/approve`,
      aeId,
      label: "approve time entry",
      requireIdempotencyKeyHeader,
    });

    const includeCostMargin = hasPermission(ctx.actor.role_code, "report.cost_margin.read");
    const result = await port.approveTimeEntry({
      ctx,
      requestId: meta.request_id,
      projectId,
      entryId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      includeCostMargin,
    });
    return c.json({ ok: true, data: { entry: result.entry }, meta }, 200);
  });

  app.post("/api/v1/entities/:ae_id/projects/:project_id/time-entries/:entry_id/reject", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await authEntity(c);
    const projectId = assertUuidParam(c.req.param("project_id") ?? "", "project_id");
    const entryId = assertUuidParam(c.req.param("entry_id") ?? "", "entry_id");
    assertPermission(ctx.actor.role_code, "time_entry.reject");

    const cmd = await parseProjectsTimeCommand({
      c,
      schema: RejectTimeEntryPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/projects/${projectId}/time-entries/${entryId}/reject`,
      aeId,
      label: "reject time entry",
      requireIdempotencyKeyHeader,
    });

    const includeCostMargin = hasPermission(ctx.actor.role_code, "report.cost_margin.read");
    const result = await port.rejectTimeEntry({
      ctx,
      requestId: meta.request_id,
      projectId,
      entryId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      rejectionReason: cmd.payload.rejection_reason,
      includeCostMargin,
    });
    return c.json({ ok: true, data: { entry: result.entry }, meta }, 200);
  });
}
