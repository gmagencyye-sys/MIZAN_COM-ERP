import type { Context, Hono } from "hono";
import type { z } from "zod";
import { assertNoSpoofedAttributionFields, type ServerClock } from "../contracts/attribution.js";
import { computeCanonicalRequestHash, verifyOptionalClientRequestHash } from "../contracts/canonical-hash.js";
import { createCommandEnvelopeSchema } from "../contracts/command-envelope.js";
import {
  BudgetTransitionPayloadSchema,
  CostCenterStatusActionPayloadSchema,
  CreateBudgetPayloadSchema,
  CreateCostCenterPayloadSchema,
  CreateDimensionPayloadSchema,
  UpdateBudgetPayloadSchema,
  UpdateCostCenterPayloadSchema,
  UpdateDimensionPayloadSchema,
} from "../contracts/e4-m35-m36-schemas.js";
import {
  CreateBookingPayloadSchema, CreateBookingResourcePayloadSchema, CreateBookingDraftInvoicePayloadSchema,
  UpdateBookingPayloadSchema, UpdateBookingResourcePayloadSchema, BookingCancelPayloadSchema,
} from "../contracts/m44-bookings-schemas.js";
import { MizanApiError, type ResponseMeta } from "../contracts/error-catalog.js";
import type { MizanE4PersistencePort } from "../db/e4-port.js";
import type { MizanPersistencePort } from "../db/persistence-port.js";
import { assertPermission } from "../security/permissions.js";
import {
  authenticateAndResolveContext,
  type MembershipStore,
  type TokenVerifier,
} from "../security/trusted-context.js";

/**
 * MIZAN ERP — Wave E4 Slice 1 REST Routes (M35 Cost Centers & Dimensions + M36 Budgets & Variance Control)
 *
 * Canonical RBAC Mapping (from frozen 187-key catalog — least-privilege):
 *  - M35 Read (dimensions, cost-centers):       `account.read`
 *  - M35 Summary Report (cost-centers/summary): `report.financial.read`
 *  - M35 Create (dimensions, cost-centers):     `account.create`
 *  - M35 Update / Activate:                     `account.update`
 *  - M35 Deactivate:                            `account.deactivate`
 *  - M36 Read / Variance:                       `report.financial.read`
 *  - M36 Create Draft Budget:                   `journal_draft.create`
 *  - M36 Update Draft Budget:                   `journal_draft.update`
 *  - M36 Approve Budget:                        `approval.approve`
 *  - M36 Lock Budget:                           `fiscal_period.lock`
 */

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertUuidParam(value: string, paramName: string): string {
  if (!UUID_REGEX.test(value)) {
    throw new MizanApiError("VALIDATION_FAILED", `Invalid UUID path parameter '${paramName}'.`, {
      field_errors: [{ path: `param.${paramName}`, code: "INVALID_UUID", message: "Must be a valid UUID." }],
    });
  }
  return value;
}

function requireE4Port(persistence: MizanPersistencePort): MizanE4PersistencePort {
  if (!persistence.e4) {
    throw new MizanApiError("DEPENDENCY_UNAVAILABLE", "Wave E4 persistence port is not configured on this runtime.");
  }
  return persistence.e4;
}

async function parseE4Command<TSchema extends z.ZodTypeAny>(params: {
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
  readonly expectedVersion?: number;
  readonly payload: z.infer<TSchema>;
  readonly requestHash: string;
}> {
  const idempotencyKey = params.requireIdempotencyKeyHeader(params.c);
  const rawBody: unknown = await params.c.req.json().catch(() => null);
  assertNoSpoofedAttributionFields(rawBody);

  const parsed = createCommandEnvelopeSchema(params.schema).safeParse(rawBody);
  if (!parsed.success) {
    throw new MizanApiError("VALIDATION_FAILED", `Invalid ${params.label} command envelope.`, {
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

export function registerE4Routes(deps: {
  readonly app: Hono;
  readonly tokenVerifier: TokenVerifier;
  readonly membershipStore: MembershipStore;
  readonly persistence: MizanPersistencePort;
  readonly clock: ServerClock;
  readonly buildMeta: (c: Context) => ResponseMeta;
  readonly requireIdempotencyKeyHeader: (c: Context) => string;
}): void {
  const { app, tokenVerifier, membershipStore, persistence, clock, buildMeta, requireIdempotencyKeyHeader } = deps;

  async function authAndPerm(c: Context, permission: string) {
    const aeId = assertUuidParam(c.req.param("aeId") ?? "", "aeId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, permission);
    return { aeId, ctx, e4: requireE4Port(persistence) };
  }

  // ===========================================================================
  // M35 — Analytical Dimensions & Cost Centers
  // ===========================================================================

  app.get("/api/v1/entities/:aeId/dimensions", async (c) => {
    const meta = buildMeta(c);
    const { ctx, e4 } = await authAndPerm(c, "account.read");
    const includeInactive = c.req.query("include_inactive") === "true";
    const items = await e4.listDimensions({ ctx, includeInactive });
    return c.json({ ok: true, data: { items }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/dimensions", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, e4 } = await authAndPerm(c, "account.create");
    const cmd = await parseE4Command({
      c,
      schema: CreateDimensionPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/dimensions`,
      aeId,
      label: "create dimension",
      requireIdempotencyKeyHeader,
    });
    const res = await e4.createDimension({
      ctx,
      commandId: cmd.commandId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(res.body, res.statusCode);
  });

  app.patch("/api/v1/entities/:aeId/dimensions/:dimensionId", async (c) => {
    const meta = buildMeta(c);
    const dimensionId = assertUuidParam(c.req.param("dimensionId") ?? "", "dimensionId");
    const { aeId, ctx, e4 } = await authAndPerm(c, "account.update");
    const cmd = await parseE4Command({
      c,
      schema: UpdateDimensionPayloadSchema,
      method: "PATCH",
      path: `/api/v1/entities/${aeId}/dimensions/${dimensionId}`,
      aeId,
      label: "update dimension",
      requireIdempotencyKeyHeader,
    });
    if (cmd.payload.is_active === false) {
      assertPermission(ctx.actor.role_code, "account.deactivate");
    }
    const res = await e4.updateDimension({
      ctx,
      commandId: cmd.commandId,
      dimensionId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      ...(cmd.expectedVersion !== undefined ? { expectedVersion: cmd.expectedVersion } : {}),
      payload: cmd.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(res.body, res.statusCode);
  });

  app.get("/api/v1/entities/:aeId/cost-centers", async (c) => {
    const meta = buildMeta(c);
    const { ctx, e4 } = await authAndPerm(c, "account.read");
    const includeInactive = c.req.query("include_inactive") === "true";
    const items = await e4.listCostCenters({ ctx, includeInactive });
    return c.json({ ok: true, data: { items }, meta }, 200);
  });

  app.get("/api/v1/entities/:aeId/cost-centers/summary", async (c) => {
    const meta = buildMeta(c);
    const { ctx, e4 } = await authAndPerm(c, "report.financial.read");
    const rawPeriod = c.req.query("fiscal_period_id")?.trim();
    const fiscalPeriodId = rawPeriod ? assertUuidParam(rawPeriod, "fiscal_period_id") : undefined;
    const summary = await e4.getCostCenterSummary({
      ctx,
      ...(fiscalPeriodId !== undefined ? { fiscalPeriodId } : {}),
    });
    return c.json({ ok: true, data: summary, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/cost-centers", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, e4 } = await authAndPerm(c, "account.create");
    const cmd = await parseE4Command({
      c,
      schema: CreateCostCenterPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/cost-centers`,
      aeId,
      label: "create cost center",
      requireIdempotencyKeyHeader,
    });
    const res = await e4.createCostCenter({
      ctx,
      commandId: cmd.commandId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(res.body, res.statusCode);
  });

  app.patch("/api/v1/entities/:aeId/cost-centers/:costCenterId", async (c) => {
    const meta = buildMeta(c);
    const costCenterId = assertUuidParam(c.req.param("costCenterId") ?? "", "costCenterId");
    const { aeId, ctx, e4 } = await authAndPerm(c, "account.update");
    const cmd = await parseE4Command({
      c,
      schema: UpdateCostCenterPayloadSchema,
      method: "PATCH",
      path: `/api/v1/entities/${aeId}/cost-centers/${costCenterId}`,
      aeId,
      label: "update cost center",
      requireIdempotencyKeyHeader,
    });
    if (cmd.payload.is_active === false) {
      assertPermission(ctx.actor.role_code, "account.deactivate");
    }
    const res = await e4.updateCostCenter({
      ctx,
      commandId: cmd.commandId,
      costCenterId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      ...(cmd.expectedVersion !== undefined ? { expectedVersion: cmd.expectedVersion } : {}),
      payload: cmd.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(res.body, res.statusCode);
  });

  app.post("/api/v1/entities/:aeId/cost-centers/:costCenterId/deactivate", async (c) => {
    const meta = buildMeta(c);
    const costCenterId = assertUuidParam(c.req.param("costCenterId") ?? "", "costCenterId");
    const { aeId, ctx, e4 } = await authAndPerm(c, "account.deactivate");
    const cmd = await parseE4Command({
      c,
      schema: CostCenterStatusActionPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/cost-centers/${costCenterId}/deactivate`,
      aeId,
      label: "deactivate cost center",
      requireIdempotencyKeyHeader,
    });
    const res = await e4.deactivateCostCenter({
      ctx,
      commandId: cmd.commandId,
      costCenterId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(res.body, res.statusCode);
  });

  app.post("/api/v1/entities/:aeId/cost-centers/:costCenterId/activate", async (c) => {
    const meta = buildMeta(c);
    const costCenterId = assertUuidParam(c.req.param("costCenterId") ?? "", "costCenterId");
    const { aeId, ctx, e4 } = await authAndPerm(c, "account.update");
    const cmd = await parseE4Command({
      c,
      schema: CostCenterStatusActionPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/cost-centers/${costCenterId}/activate`,
      aeId,
      label: "activate cost center",
      requireIdempotencyKeyHeader,
    });
    const res = await e4.activateCostCenter({
      ctx,
      commandId: cmd.commandId,
      costCenterId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(res.body, res.statusCode);
  });

  // ===========================================================================
  // M36 — Budgets & Variance Control
  // ===========================================================================

  app.get("/api/v1/entities/:aeId/budgets", async (c) => {
    const meta = buildMeta(c);
    const { ctx, e4 } = await authAndPerm(c, "report.financial.read");
    const items = await e4.listBudgets({ ctx });
    return c.json({ ok: true, data: { items }, meta }, 200);
  });

  app.get("/api/v1/entities/:aeId/budgets/:budgetId", async (c) => {
    const meta = buildMeta(c);
    const budgetId = assertUuidParam(c.req.param("budgetId") ?? "", "budgetId");
    const { ctx, e4 } = await authAndPerm(c, "report.financial.read");
    const data = await e4.getBudget({ ctx, budgetId });
    if (!data) {
      throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Budget not found.", { resource_type: "budget" });
    }
    return c.json({ ok: true, data, meta }, 200);
  });

  app.get("/api/v1/entities/:aeId/budgets/:budgetId/variance", async (c) => {
    const meta = buildMeta(c);
    const budgetId = assertUuidParam(c.req.param("budgetId") ?? "", "budgetId");
    const { ctx, e4 } = await authAndPerm(c, "report.financial.read");
    const data = await e4.getBudgetVariance({ ctx, budgetId });
    if (!data) {
      throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Budget not found.", { resource_type: "budget" });
    }
    return c.json({ ok: true, data, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/budgets", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, e4 } = await authAndPerm(c, "journal_draft.create");
    const cmd = await parseE4Command({
      c,
      schema: CreateBudgetPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/budgets`,
      aeId,
      label: "create budget",
      requireIdempotencyKeyHeader,
    });
    const res = await e4.createBudget({
      ctx,
      commandId: cmd.commandId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(res.body, res.statusCode);
  });

  app.patch("/api/v1/entities/:aeId/budgets/:budgetId", async (c) => {
    const meta = buildMeta(c);
    const budgetId = assertUuidParam(c.req.param("budgetId") ?? "", "budgetId");
    const { aeId, ctx, e4 } = await authAndPerm(c, "journal_draft.update");
    const cmd = await parseE4Command({
      c,
      schema: UpdateBudgetPayloadSchema,
      method: "PATCH",
      path: `/api/v1/entities/${aeId}/budgets/${budgetId}`,
      aeId,
      label: "update draft budget",
      requireIdempotencyKeyHeader,
    });
    const res = await e4.updateBudget({
      ctx,
      commandId: cmd.commandId,
      budgetId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      ...(cmd.expectedVersion !== undefined ? { expectedVersion: cmd.expectedVersion } : {}),
      payload: cmd.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(res.body, res.statusCode);
  });

  app.post("/api/v1/entities/:aeId/budgets/:budgetId/approve", async (c) => {
    const meta = buildMeta(c);
    const budgetId = assertUuidParam(c.req.param("budgetId") ?? "", "budgetId");
    const { aeId, ctx, e4 } = await authAndPerm(c, "approval.approve");
    const cmd = await parseE4Command({
      c,
      schema: BudgetTransitionPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/budgets/${budgetId}/approve`,
      aeId,
      label: "approve budget",
      requireIdempotencyKeyHeader,
    });
    const res = await e4.approveBudget({
      ctx,
      commandId: cmd.commandId,
      budgetId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(res.body, res.statusCode);
  });

  app.post("/api/v1/entities/:aeId/budgets/:budgetId/lock", async (c) => {
    const meta = buildMeta(c);
    const budgetId = assertUuidParam(c.req.param("budgetId") ?? "", "budgetId");
    const { aeId, ctx, e4 } = await authAndPerm(c, "fiscal_period.lock");
    const cmd = await parseE4Command({
      c,
      schema: BudgetTransitionPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/budgets/${budgetId}/lock`,
      aeId,
      label: "lock budget",
      requireIdempotencyKeyHeader,
    });
    const res = await e4.lockBudget({
      ctx,
      commandId: cmd.commandId,
      budgetId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(res.body, res.statusCode);
  });
  // M44 Resource Bookings
  app.get("/api/v1/entities/:aeId/booking-resources", async (c) => {
    const meta=buildMeta(c); const {ctx,e4}=await authAndPerm(c,"booking_resource.read");
    if(!e4.listBookingResources)throw new MizanApiError("DEPENDENCY_UNAVAILABLE","M44 booking persistence is not configured.");
    const items=await e4.listBookingResources({ctx,includeInactive:c.req.query("include_inactive")==="true"});
    return c.json({ok:true,data:{items},meta},200);
  });
  app.post("/api/v1/entities/:aeId/booking-resources", async (c) => {
    const meta=buildMeta(c); const {aeId,ctx,e4}=await authAndPerm(c,"booking_resource.create");
    if(!e4.createBookingResource)throw new MizanApiError("DEPENDENCY_UNAVAILABLE","M44 booking persistence is not configured.");
    const cmd=await parseE4Command({c,schema:CreateBookingResourcePayloadSchema,method:"POST",path:`/api/v1/entities/${aeId}/booking-resources`,aeId,label:"create booking resource",requireIdempotencyKeyHeader});
    const out=await e4.createBookingResource({ctx,commandId:cmd.commandId,idempotencyKey:cmd.idempotencyKey,requestHash:cmd.requestHash,payload:cmd.payload,nowUtcIso:clock.nowUtcIso(),meta});
    return c.json(out.body,out.statusCode);
  });
  app.patch("/api/v1/entities/:aeId/booking-resources/:resourceId", async (c) => {
    const meta=buildMeta(c); const resourceId=assertUuidParam(c.req.param("resourceId")??"","resourceId");
    const {aeId,ctx,e4}=await authAndPerm(c,"booking_resource.update");
    if(!e4.updateBookingResource)throw new MizanApiError("DEPENDENCY_UNAVAILABLE","M44 booking persistence is not configured.");
    const cmd=await parseE4Command({c,schema:UpdateBookingResourcePayloadSchema,method:"PATCH",path:`/api/v1/entities/${aeId}/booking-resources/${resourceId}`,aeId,label:"update booking resource",requireIdempotencyKeyHeader});
    if(cmd.expectedVersion===undefined)throw new MizanApiError("VALIDATION_FAILED","expected_version is required.");
    const out=await e4.updateBookingResource({ctx,resourceId,commandId:cmd.commandId,idempotencyKey:cmd.idempotencyKey,requestHash:cmd.requestHash,expectedVersion:cmd.expectedVersion,payload:cmd.payload,nowUtcIso:clock.nowUtcIso(),meta});
    return c.json(out.body,out.statusCode);
  });
  app.post("/api/v1/entities/:aeId/booking-resources/:resourceId/deactivate", async (c) => {
    const meta=buildMeta(c); const resourceId=assertUuidParam(c.req.param("resourceId")??"","resourceId");
    const {aeId,ctx,e4}=await authAndPerm(c,"booking_resource.deactivate");
    if(!e4.deactivateBookingResource)throw new MizanApiError("DEPENDENCY_UNAVAILABLE","M44 booking persistence is not configured.");
    const cmd=await parseE4Command({c,schema:BookingCancelPayloadSchema,method:"POST",path:`/api/v1/entities/${aeId}/booking-resources/${resourceId}/deactivate`,aeId,label:"deactivate booking resource",requireIdempotencyKeyHeader});
    if(cmd.expectedVersion===undefined)throw new MizanApiError("VALIDATION_FAILED","expected_version is required.");
    const out=await e4.deactivateBookingResource({ctx,resourceId,commandId:cmd.commandId,idempotencyKey:cmd.idempotencyKey,requestHash:cmd.requestHash,expectedVersion:cmd.expectedVersion,meta});
    return c.json(out.body,out.statusCode);
  });
  app.get("/api/v1/entities/:aeId/bookings", async (c) => {
    const meta=buildMeta(c); const {ctx,e4}=await authAndPerm(c,"booking.read");
    if(!e4.listBookings)throw new MizanApiError("DEPENDENCY_UNAVAILABLE","M44 booking persistence is not configured.");
    const fromUtc=c.req.query("from_utc"),toUtc=c.req.query("to_utc");
    const items=await e4.listBookings({ctx,...(fromUtc?{fromUtc}:{}),...(toUtc?{toUtc}:{})});
    return c.json({ok:true,data:{items},meta},200);
  });
  app.post("/api/v1/entities/:aeId/bookings", async (c) => {
    const meta=buildMeta(c); const {aeId,ctx,e4}=await authAndPerm(c,"booking.create");
    if(!e4.createBooking)throw new MizanApiError("DEPENDENCY_UNAVAILABLE","M44 booking persistence is not configured.");
    const cmd=await parseE4Command({c,schema:CreateBookingPayloadSchema,method:"POST",path:`/api/v1/entities/${aeId}/bookings`,aeId,label:"create booking",requireIdempotencyKeyHeader});
    const out=await e4.createBooking({ctx,commandId:cmd.commandId,idempotencyKey:cmd.idempotencyKey,requestHash:cmd.requestHash,payload:cmd.payload,nowUtcIso:clock.nowUtcIso(),meta});
    return c.json(out.body,out.statusCode);
  });
  app.patch("/api/v1/entities/:aeId/bookings/:bookingId", async (c) => {
    const meta=buildMeta(c); const bookingId=assertUuidParam(c.req.param("bookingId")??"","bookingId");
    const {aeId,ctx,e4}=await authAndPerm(c,"booking.update");
    if(!e4.updateBooking)throw new MizanApiError("DEPENDENCY_UNAVAILABLE","M44 booking persistence is not configured.");
    const cmd=await parseE4Command({c,schema:UpdateBookingPayloadSchema,method:"PATCH",path:`/api/v1/entities/${aeId}/bookings/${bookingId}`,aeId,label:"update booking",requireIdempotencyKeyHeader});
    if(cmd.expectedVersion===undefined)throw new MizanApiError("VALIDATION_FAILED","expected_version is required.");
    const out=await e4.updateBooking({ctx,bookingId,commandId:cmd.commandId,idempotencyKey:cmd.idempotencyKey,requestHash:cmd.requestHash,expectedVersion:cmd.expectedVersion,payload:cmd.payload,nowUtcIso:clock.nowUtcIso(),meta});
    return c.json(out.body,out.statusCode);
  });
  app.post("/api/v1/bookings/:bookingId/draft-invoice",async(c)=>{
    const meta=buildMeta(c);
    const bookingId=assertUuidParam(c.req.param("bookingId")??"","bookingId");
    const aeId=assertUuidParam(c.req.query("ae_id")??"","ae_id");
    const ctx=await authenticateAndResolveContext({authorizationHeader:c.req.header("Authorization"),accountingEntityId:aeId,tokenVerifier,membershipStore});
    assertPermission(ctx.actor.role_code,"booking.read");
    assertPermission(ctx.actor.role_code,"sales_invoice.create");
    const e4=requireE4Port(persistence);
    if(!e4.createBookingDraftInvoice)throw new MizanApiError("DEPENDENCY_UNAVAILABLE","Atomic booking draft-invoice persistence is not configured.");
    const path=`/api/v1/bookings/${bookingId}/draft-invoice?ae_id=${encodeURIComponent(aeId)}`;
    const cmd=await parseE4Command({c,schema:CreateBookingDraftInvoicePayloadSchema,method:"POST",path,aeId,label:"create booking draft invoice",requireIdempotencyKeyHeader});
    const out=await e4.createBookingDraftInvoice({ctx,bookingId,commandId:cmd.commandId,idempotencyKey:cmd.idempotencyKey,requestHash:cmd.requestHash,payload:cmd.payload,nowUtcIso:clock.nowUtcIso(),meta});
    return c.json(out.body,out.statusCode);
  });
  for(const action of ["check-in","check-out","cancel"] as const){
    const permission=action==="check-in"?"booking.check_in":action==="check-out"?"booking.check_out":"booking.cancel";
    app.post(`/api/v1/entities/:aeId/bookings/:bookingId/${action}`,async(c)=>{
      const meta=buildMeta(c);const bookingId=assertUuidParam(c.req.param("bookingId")??"","bookingId");
      const {aeId,ctx,e4}=await authAndPerm(c,permission);
      if(!e4.transitionBooking)throw new MizanApiError("DEPENDENCY_UNAVAILABLE","M44 booking persistence is not configured.");
      const cmd=await parseE4Command({c,schema:BookingCancelPayloadSchema,method:"POST",path:`/api/v1/entities/${aeId}/bookings/${bookingId}/${action}`,aeId,label:`booking ${action}`,requireIdempotencyKeyHeader});
      if(cmd.expectedVersion===undefined)throw new MizanApiError("VALIDATION_FAILED","expected_version is required.");
      const op=action==="check-in"?"check_in":action==="check-out"?"check_out":"cancel";
      const out=await e4.transitionBooking({ctx,bookingId,action:op,commandId:cmd.commandId,idempotencyKey:cmd.idempotencyKey,requestHash:cmd.requestHash,expectedVersion:cmd.expectedVersion,payload:cmd.payload,nowUtcIso:clock.nowUtcIso(),meta});
      return c.json(out.body,out.statusCode);
    });
  }


}
