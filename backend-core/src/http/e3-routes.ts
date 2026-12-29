import type { Context, Hono } from "hono";
import { z } from "zod";
import { assertNoSpoofedAttributionFields, type ServerClock } from "../contracts/attribution.js";
import { computeCanonicalRequestHash, verifyOptionalClientRequestHash } from "../contracts/canonical-hash.js";
import { createCommandEnvelopeSchema } from "../contracts/command-envelope.js";
import { CreateSalesInvoicePayloadSchema } from "../contracts/domain-schemas.js";
import {
  ClosePosSessionPayloadSchema,
  CreateBackupJobPayloadSchema,
  CreateCrmLeadPayloadSchema,
  CreateCrmOpportunityPayloadSchema,
  UpdateCrmLeadPayloadSchema,
  ConvertCrmLeadPayloadSchema,
  UpdateCrmOpportunityPayloadSchema,
  CloseCrmOpportunityPayloadSchema,
  CreateInstallmentSchedulePayloadSchema,
  CreatePriceTierPayloadSchema,
  CreatePurchaseOrderPayloadSchema,
  CreateQuotationPayloadSchema,
  CreateQuotationRevisionPayloadSchema,
  CreateRecurringTemplatePayloadSchema,
  CreateSalesDeliveryPayloadSchema,
  CreateSalesOrderPayloadSchema,
  IsoDateOnlySchema,
  OpenPosSessionPayloadSchema,
  PosCheckoutPayloadSchema,
  RecordInstallmentPaymentPayloadSchema,
  RunRecurringTemplatesPayloadSchema,
  TransitionPurchaseOrderPayloadSchema,
  TransitionQuotationPayloadSchema,
  TransitionSalesOrderPayloadSchema,
  VerifyBackupRestorePayloadSchema,
} from "../contracts/e3-schemas.js";
import { MizanApiError, type ResponseMeta } from "../contracts/error-catalog.js";
import { CreateSupplierInvoicePayloadSchema } from "../contracts/p2p-schemas.js";
import type { MizanE3PersistencePort } from "../db/e3-port.js";
import type { MizanPersistencePort } from "../db/persistence-port.js";
import { assertPermission, hasPermission } from "../security/permissions.js";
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

function requireE3Port(persistence: MizanPersistencePort): MizanE3PersistencePort {
  const port = (persistence as MizanPersistencePort & { readonly e3?: MizanE3PersistencePort }).e3;
  if (!port) {
    throw new MizanApiError("DEPENDENCY_UNAVAILABLE", "E3 persistence port is not enabled on this runtime.");
  }
  return port;
}

async function parseE3Command<TSchema extends z.ZodTypeAny>(params: {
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
  readonly payload: z.infer<TSchema>;
  readonly requestHash: string;
  readonly expectedVersion?: number;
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
  const rawWirePayload = (rawBody as Record<string, unknown>)["payload"];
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
    payload: env.payload,
    requestHash,
    ...(env.expected_version !== undefined ? { expectedVersion: env.expected_version } : {}),
  };
}

export function registerE3Routes(deps: {
  readonly app: Hono;
  readonly tokenVerifier: TokenVerifier;
  readonly membershipStore: MembershipStore;
  readonly persistence: MizanPersistencePort;
  readonly clock: ServerClock;
  readonly buildMeta: (c: Context) => ResponseMeta;
  readonly requireIdempotencyKeyHeader: (c: Context) => string;
}): void {
  const { app, tokenVerifier, membershipStore, persistence, clock, buildMeta, requireIdempotencyKeyHeader } = deps;

  async function authContext(c: Context) {
    const aeId = assertUuidParam(c.req.param("aeId") ?? "", "aeId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    return { aeId, ctx };
  }

  async function authAndPerm(c: Context, perm: string) {
    const auth = await authContext(c);
    assertPermission(auth.ctx.actor.role_code, perm);
    // Resolve optional module persistence only after authorization, preserving fail-closed 403 semantics.
    return { ...auth, e3: requireE3Port(persistence) };
  }

  // ===========================================================================
  // M07 — Quotations, Price Tiers & CRM
  // ===========================================================================
  app.get("/api/v1/entities/:aeId/quotations", async (c) => {
    const meta = buildMeta(c);
    const { ctx, e3 } = await authAndPerm(c, "sales_invoice.read");
    const items = await e3.listQuotations({ ctx });
    return c.json({ ok: true, data: { items }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/quotations", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, e3 } = await authAndPerm(c, "sales_invoice.create");
    const cmd = await parseE3Command({
      c,
      schema: CreateQuotationPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/quotations`,
      aeId,
      label: "quotation",
      requireIdempotencyKeyHeader,
    });
    const res = await e3.createQuotation({ ctx, ...cmd, nowUtcIso: clock.nowUtcIso(), meta });
    return c.json(res.body, res.statusCode);
  });

  app.post("/api/v1/entities/:aeId/quotations/:quotationId/revisions", async (c) => {
    const meta = buildMeta(c);
    const quotationId = assertUuidParam(c.req.param("quotationId"), "quotationId");
    const { aeId, ctx, e3 } = await authAndPerm(c, "sales_invoice.create");
    const cmd = await parseE3Command({
      c,
      schema: CreateQuotationRevisionPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/quotations/${quotationId}/revisions`,
      aeId,
      label: "quotation revision",
      requireIdempotencyKeyHeader,
    });
    const res = await e3.createQuotationRevision({
      ctx,
      quotationId,
      ...cmd,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(res.body, res.statusCode);
  });

  app.post("/api/v1/entities/:aeId/quotations/:quotationId/transition", async (c) => {
    const meta = buildMeta(c);
    const quotationId = assertUuidParam(c.req.param("quotationId"), "quotationId");
    const { aeId, ctx, e3 } = await authAndPerm(c, "sales_invoice.create");
    const cmd = await parseE3Command({
      c,
      schema: TransitionQuotationPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/quotations/${quotationId}/transition`,
      aeId,
      label: "quotation transition",
      requireIdempotencyKeyHeader,
    });
    const res = await e3.transitionQuotation({ ctx, quotationId, ...cmd, nowUtcIso: clock.nowUtcIso(), meta });
    return c.json(res.body, res.statusCode);
  });

  app.post("/api/v1/entities/:aeId/quotations/:quotationId/convert-to-order", async (c) => {
    const meta = buildMeta(c);
    const quotationId = assertUuidParam(c.req.param("quotationId"), "quotationId");
    const { aeId, ctx, e3 } = await authAndPerm(c, "sales_invoice.create");
    const cmd = await parseE3Command({
      c,
      schema: z.strictObject({ order_date: IsoDateOnlySchema }),
      method: "POST",
      path: `/api/v1/entities/${aeId}/quotations/${quotationId}/convert-to-order`,
      aeId,
      label: "quotation conversion",
      requireIdempotencyKeyHeader,
    });
    const res = await e3.convertQuotationToOrder({
      ctx,
      quotationId,
      orderDate: cmd.payload.order_date,
      commandId: cmd.commandId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(res.body, res.statusCode);
  });

  app.get("/api/v1/entities/:aeId/price-tiers", async (c) => {
    const meta = buildMeta(c);
    const { ctx, e3 } = await authAndPerm(c, "item.read");
    const rawItemId = c.req.query("item_id");
    const itemId = rawItemId ? assertUuidParam(rawItemId, "item_id") : undefined;
    const items = await e3.listPriceTiers({ ctx, itemId });
    return c.json({ ok: true, data: { items }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/price-tiers", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, e3 } = await authAndPerm(c, "item.price.manage");
    const cmd = await parseE3Command({
      c,
      schema: CreatePriceTierPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/price-tiers`,
      aeId,
      label: "price tier",
      requireIdempotencyKeyHeader,
    });
    const res = await e3.createPriceTier({ ctx, ...cmd, nowUtcIso: clock.nowUtcIso(), meta });
    return c.json(res.body, res.statusCode);
  });

  app.get("/api/v1/entities/:aeId/price-tiers/resolve", async (c) => {
    const meta = buildMeta(c);
    const { ctx, e3 } = await authAndPerm(c, "item.read");
    const itemId = assertUuidParam(c.req.query("item_id") ?? "", "item_id");
    const currencyCode = (c.req.query("currency_code") ?? "").trim().toUpperCase();
    const qtyScaled = (c.req.query("qty_scaled") ?? "").trim();
    const tierCode = c.req.query("tier_code")?.trim();
    if (!currencyCode || !/^[1-9][0-9]*$/.test(qtyScaled)) {
      throw new MizanApiError("VALIDATION_FAILED", "currency_code and positive qty_scaled are required.");
    }
    const resolved = await e3.resolvePriceTier({ ctx, itemId, currencyCode, qtyScaled, tierCode });
    return c.json({ ok: true, data: { tier: resolved }, meta }, 200);
  });

  app.get("/api/v1/entities/:aeId/crm/leads", async (c) => {
    const meta = buildMeta(c);
    const { ctx, e3 } = await authAndPerm(c, "crm_lead.read");
    const items = await e3.listCrmLeads({ ctx });
    return c.json({ ok: true, data: { items }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/crm/leads", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, e3 } = await authAndPerm(c, "crm_lead.create");
    const cmd = await parseE3Command({
      c,
      schema: CreateCrmLeadPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/crm/leads`,
      aeId,
      label: "CRM lead",
      requireIdempotencyKeyHeader,
    });
    const res = await e3.createCrmLead({ ctx, ...cmd, nowUtcIso: clock.nowUtcIso(), meta });
    return c.json(res.body, res.statusCode);
  });

  app.get("/api/v1/entities/:aeId/crm/opportunities", async (c) => {
    const meta = buildMeta(c);
    const { ctx, e3 } = await authAndPerm(c, "crm_opportunity.read");
    const items = await e3.listCrmOpportunities({ ctx });
    return c.json({ ok: true, data: { items }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/crm/opportunities", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, e3 } = await authAndPerm(c, "crm_opportunity.create");
    const cmd = await parseE3Command({
      c,
      schema: CreateCrmOpportunityPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/crm/opportunities`,
      aeId,
      label: "CRM opportunity",
      requireIdempotencyKeyHeader,
    });
    const res = await e3.createCrmOpportunity({ ctx, ...cmd, nowUtcIso: clock.nowUtcIso(), meta });
    return c.json(res.body, res.statusCode);
  });


  app.patch("/api/v1/entities/:aeId/crm/leads/:leadId", async (c) => {
    const meta = buildMeta(c); const leadId = assertUuidParam(c.req.param("leadId"), "leadId");
    const { aeId, ctx, e3 } = await authAndPerm(c, "crm_lead.update");
    const cmd = await parseE3Command({ c, schema: UpdateCrmLeadPayloadSchema, method: "PATCH", path: `/api/v1/entities/${aeId}/crm/leads/${leadId}`, aeId, label: "CRM lead update", requireIdempotencyKeyHeader });
    if (cmd.expectedVersion === undefined) throw new MizanApiError("VALIDATION_FAILED", "expected_version is required.");
    const out = await e3.updateCrmLead({ ctx, ...cmd, leadId, expectedVersion: cmd.expectedVersion, nowUtcIso: clock.nowUtcIso(), meta });
    return c.json(out.body, out.statusCode);
  });
  app.post("/api/v1/entities/:aeId/crm/leads/:leadId/convert", async (c) => {
    const meta = buildMeta(c); const leadId = assertUuidParam(c.req.param("leadId"), "leadId");
    const { aeId, ctx, e3 } = await authAndPerm(c, "crm_lead.convert");
    const cmd = await parseE3Command({ c, schema: ConvertCrmLeadPayloadSchema, method: "POST", path: `/api/v1/entities/${aeId}/crm/leads/${leadId}/convert`, aeId, label: "CRM lead conversion", requireIdempotencyKeyHeader });
    if (cmd.expectedVersion === undefined) throw new MizanApiError("VALIDATION_FAILED", "expected_version is required.");
    if (cmd.payload.new_party) assertPermission(ctx.actor.role_code, "party_link.create");
    const out = await e3.convertCrmLead({ ctx, ...cmd, leadId, expectedVersion: cmd.expectedVersion, nowUtcIso: clock.nowUtcIso(), meta });
    return c.json(out.body, out.statusCode);
  });
  app.patch("/api/v1/entities/:aeId/crm/opportunities/:opportunityId", async (c) => {
    const meta = buildMeta(c); const opportunityId = assertUuidParam(c.req.param("opportunityId"), "opportunityId");
    const { aeId, ctx, e3 } = await authAndPerm(c, "crm_opportunity.update");
    const cmd = await parseE3Command({ c, schema: UpdateCrmOpportunityPayloadSchema, method: "PATCH", path: `/api/v1/entities/${aeId}/crm/opportunities/${opportunityId}`, aeId, label: "CRM opportunity update", requireIdempotencyKeyHeader });
    if (cmd.expectedVersion === undefined) throw new MizanApiError("VALIDATION_FAILED", "expected_version is required.");
    const out = await e3.updateCrmOpportunity({ ctx, ...cmd, opportunityId, expectedVersion: cmd.expectedVersion, nowUtcIso: clock.nowUtcIso(), meta });
    return c.json(out.body, out.statusCode);
  });
  app.post("/api/v1/entities/:aeId/crm/opportunities/:opportunityId/close", async (c) => {
    const meta = buildMeta(c); const opportunityId = assertUuidParam(c.req.param("opportunityId"), "opportunityId");
    const { aeId, ctx, e3 } = await authAndPerm(c, "crm_opportunity.close");
    const cmd = await parseE3Command({ c, schema: CloseCrmOpportunityPayloadSchema, method: "POST", path: `/api/v1/entities/${aeId}/crm/opportunities/${opportunityId}/close`, aeId, label: "CRM opportunity close", requireIdempotencyKeyHeader });
    if (cmd.expectedVersion === undefined) throw new MizanApiError("VALIDATION_FAILED", "expected_version is required.");
    const out = await e3.closeCrmOpportunity({ ctx, ...cmd, opportunityId, expectedVersion: cmd.expectedVersion, nowUtcIso: clock.nowUtcIso(), meta });
    return c.json(out.body, out.statusCode);
  });

  // ===========================================================================
  // M08 — Sales Orders
  // ===========================================================================
  app.get("/api/v1/entities/:aeId/sales-orders", async (c) => {
    const meta = buildMeta(c);
    const { ctx, e3 } = await authAndPerm(c, "sales_invoice.read");
    const items = await e3.listSalesOrders({ ctx });
    return c.json({ ok: true, data: { items }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/sales-orders", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, e3 } = await authAndPerm(c, "sales_invoice.create");
    const cmd = await parseE3Command({
      c,
      schema: CreateSalesOrderPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/sales-orders`,
      aeId,
      label: "sales order",
      requireIdempotencyKeyHeader,
    });
    const res = await e3.createSalesOrder({ ctx, ...cmd, nowUtcIso: clock.nowUtcIso(), meta });
    return c.json(res.body, res.statusCode);
  });

  app.post("/api/v1/entities/:aeId/sales-orders/:salesOrderId/transition", async (c) => {
    const meta = buildMeta(c);
    const salesOrderId = assertUuidParam(c.req.param("salesOrderId"), "salesOrderId");
    const { aeId, ctx, e3 } = await authAndPerm(c, "sales_invoice.create");
    const cmd = await parseE3Command({
      c,
      schema: TransitionSalesOrderPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/sales-orders/${salesOrderId}/transition`,
      aeId,
      label: "sales order transition",
      requireIdempotencyKeyHeader,
    });
    const res = await e3.transitionSalesOrder({ ctx, salesOrderId, ...cmd, nowUtcIso: clock.nowUtcIso(), meta });
    return c.json(res.body, res.statusCode);
  });

  // ===========================================================================
  // M09 — POS Sessions & Retail Checkout
  // ===========================================================================
  app.get("/api/v1/entities/:aeId/pos/sessions", async (c) => {
    const meta = buildMeta(c);
    const { ctx, e3 } = await authAndPerm(c, "cash_account.read");
    const items = await e3.listPosSessions({ ctx });
    return c.json({ ok: true, data: { items }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/pos/sessions", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, e3 } = await authAndPerm(c, "cash_receipt.create");
    const cmd = await parseE3Command({
      c,
      schema: OpenPosSessionPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/pos/sessions`,
      aeId,
      label: "POS session",
      requireIdempotencyKeyHeader,
    });
    const res = await e3.openPosSession({ ctx, ...cmd, nowUtcIso: clock.nowUtcIso(), meta });
    return c.json(res.body, res.statusCode);
  });

  app.post("/api/v1/entities/:aeId/pos/sessions/:posSessionId/close", async (c) => {
    const meta = buildMeta(c);
    const posSessionId = assertUuidParam(c.req.param("posSessionId"), "posSessionId");
    const { aeId, ctx, e3 } = await authAndPerm(c, "cash_receipt.create");
    const cmd = await parseE3Command({
      c,
      schema: ClosePosSessionPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/pos/sessions/${posSessionId}/close`,
      aeId,
      label: "POS session close",
      requireIdempotencyKeyHeader,
    });
    const res = await e3.closePosSession({ ctx, posSessionId, ...cmd, nowUtcIso: clock.nowUtcIso(), meta });
    return c.json(res.body, res.statusCode);
  });

  app.get("/api/v1/entities/:aeId/pos/orders", async (c) => {
    const meta = buildMeta(c);
    const { ctx, e3 } = await authAndPerm(c, "sales_invoice.read");
    const rawSessionId = c.req.query("pos_session_id");
    const posSessionId = rawSessionId ? assertUuidParam(rawSessionId, "pos_session_id") : undefined;
    const items = await e3.listPosOrders({ ctx, posSessionId });
    return c.json({ ok: true, data: { items }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/pos/checkout", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, e3 } = await authAndPerm(c, "sales_invoice.create");
    const cmd = await parseE3Command({
      c,
      schema: PosCheckoutPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/pos/checkout`,
      aeId,
      label: "POS checkout",
      requireIdempotencyKeyHeader,
    });
    const res = await e3.checkoutPosOrder({ ctx, ...cmd, nowUtcIso: clock.nowUtcIso(), meta });
    return c.json(res.body, res.statusCode);
  });

  // ===========================================================================
  // M11 — Sales Delivery
  // ===========================================================================
  app.post("/api/v1/entities/:aeId/sales-deliveries", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, e3 } = await authAndPerm(c, "sales_invoice.create");
    const cmd = await parseE3Command({
      c,
      schema: CreateSalesDeliveryPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/sales-deliveries`,
      aeId,
      label: "sales delivery",
      requireIdempotencyKeyHeader,
    });
    const res = await e3.createSalesDelivery({ ctx, ...cmd, nowUtcIso: clock.nowUtcIso(), meta });
    return c.json(res.body, res.statusCode);
  });

  // ===========================================================================
  // M13 — Recurring Templates & Installment Schedules
  // ===========================================================================
  app.get("/api/v1/entities/:aeId/recurring-templates", async (c) => {
    const meta = buildMeta(c);
    const { ctx } = await authContext(c);
    assertPermission(ctx.actor.role_code, "sales_invoice.read");
    assertPermission(ctx.actor.role_code, "supplier_invoice.read");
    const e3 = requireE3Port(persistence);
    const items = await e3.listRecurringTemplates({ ctx });
    return c.json({ ok: true, data: { items }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/recurring-templates", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx } = await authContext(c);
    const cmd = await parseE3Command({
      c,
      schema: CreateRecurringTemplatePayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/recurring-templates`,
      aeId,
      label: "recurring template",
      requireIdempotencyKeyHeader,
    });
    assertPermission(
      ctx.actor.role_code,
      cmd.payload.document_kind === "supplier_invoice" ? "supplier_invoice.create" : "sales_invoice.create"
    );
    const e3 = requireE3Port(persistence);
    const res = await e3.createRecurringTemplate({ ctx, ...cmd, nowUtcIso: clock.nowUtcIso(), meta });
    return c.json(res.body, res.statusCode);
  });

  app.post("/api/v1/entities/:aeId/recurring-templates/run-due", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx } = await authContext(c);
    const cmd = await parseE3Command({
      c,
      schema: RunRecurringTemplatesPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/recurring-templates/run-due`,
      aeId,
      label: "run due recurring templates",
      requireIdempotencyKeyHeader,
    });
    const allowedDocumentKinds: ("sales_invoice" | "supplier_invoice")[] = [];
    if (hasPermission(ctx.actor.role_code, "sales_invoice.create")) {
      allowedDocumentKinds.push("sales_invoice");
    }
    if (hasPermission(ctx.actor.role_code, "supplier_invoice.create")) {
      allowedDocumentKinds.push("supplier_invoice");
    }
    if (allowedDocumentKinds.length === 0) {
      throw new MizanApiError("FORBIDDEN", "Recurring generation requires sales_invoice.create or supplier_invoice.create.", {
        required_action: "sales_invoice.create",
      });
    }

    const e3 = requireE3Port(persistence);
    const runPayload = {
      ...cmd.payload,
      as_of_date: cmd.payload.as_of_date ?? clock.nowUtcIso().slice(0, 10),
    };
    const claimed = await e3.claimDueRecurringTemplateRuns({ ctx, payload: runPayload, allowedDocumentKinds });
    const results: Array<Record<string, unknown>> = [];

    const addDays = (date: string, days: number): string => {
      const value = new Date(`${date}T00:00:00.000Z`);
      value.setUTCDate(value.getUTCDate() + Math.max(0, days));
      return value.toISOString().slice(0, 10);
    };
    const dayOffset = (from: string, to: string): number =>
      Math.max(0, Math.round((Date.parse(`${to}T00:00:00.000Z`) - Date.parse(`${from}T00:00:00.000Z`)) / 86_400_000));

    for (const run of claimed) {
      const runId = String(run["run_id"]);
      const templateId = String(run["template_id"]);
      const scheduledDate = String(run["scheduled_date"]);
      const documentKind = String(run["document_kind"]);
      const idempotencyKey = String(run["idempotency_key"]);
      try {
        const sourcePayload = run["document_payload"];
        if (!sourcePayload || typeof sourcePayload !== "object" || Array.isArray(sourcePayload)) {
          throw new MizanApiError("VALIDATION_FAILED", "Recurring template is missing its canonical document payload.");
        }

        let generated: { statusCode: number; body: Record<string, unknown> };
        let documentTable: "sales_invoices" | "supplier_invoices";
        if (documentKind === "sales_invoice") {
          const parsedSales = CreateSalesInvoicePayloadSchema.safeParse(sourcePayload);
          if (!parsedSales.success) {
            throw new MizanApiError("VALIDATION_FAILED", "Recurring sales_invoice document_payload is invalid.");
          }
          const dueOffset = dayOffset(parsedSales.data.issue_date, parsedSales.data.due_date);
          const invoicePayload: z.infer<typeof CreateSalesInvoicePayloadSchema> = CreateSalesInvoicePayloadSchema.parse({
            ...parsedSales.data,
            issue_date: scheduledDate,
            due_date: addDays(scheduledDate, dueOffset),
          });
          const hash = computeCanonicalRequestHash({
            method: "POST",
            path: `/api/v1/entities/${aeId}/sales-invoices`,
            accountingEntityId: aeId,
            payload: invoicePayload,
          }).requestHash;
          generated = await persistence.createSalesInvoice({
            ctx,
            commandId: runId,
            executionMode: "CLOUD_LINKED_ONLINE_CENTRAL",
            idempotencyKey,
            requestHash: hash,
            payload: invoicePayload,
            nowUtcIso: clock.nowUtcIso(),
            meta,
          });
          documentTable = "sales_invoices";
        } else if (documentKind === "supplier_invoice") {
          if (!persistence.p2p) {
            throw new MizanApiError("DEPENDENCY_UNAVAILABLE", "M28 P2P document service is unavailable.");
          }
          const parsedSupplier = CreateSupplierInvoicePayloadSchema.safeParse(sourcePayload);
          if (!parsedSupplier.success) {
            throw new MizanApiError("VALIDATION_FAILED", "Recurring supplier_invoice document_payload is invalid.");
          }
          const dueOffset = dayOffset(parsedSupplier.data.issue_date, parsedSupplier.data.due_date);
          const invoicePayload: z.infer<typeof CreateSupplierInvoicePayloadSchema> = CreateSupplierInvoicePayloadSchema.parse({
            ...parsedSupplier.data,
            supplier_reference: `${parsedSupplier.data.supplier_reference.slice(0, 100)}-${scheduledDate}`,
            supplier_invoice_date: scheduledDate,
            issue_date: scheduledDate,
            due_date: addDays(scheduledDate, dueOffset),
          });
          const hash = computeCanonicalRequestHash({
            method: "POST",
            path: `/api/v1/entities/${aeId}/supplier-invoices`,
            accountingEntityId: aeId,
            payload: invoicePayload,
          }).requestHash;
          generated = await persistence.p2p.createSupplierInvoice({
            ctx,
            commandId: runId,
            idempotencyKey,
            requestHash: hash,
            payload: invoicePayload,
            nowUtcIso: clock.nowUtcIso(),
            meta,
          });
          documentTable = "supplier_invoices";
        } else {
          throw new MizanApiError("VALIDATION_FAILED", "Recurring journal_entry generation is permanently disabled.");
        }

        if (generated.statusCode < 200 || generated.statusCode >= 300) {
          throw new MizanApiError("CONFLICT", "Existing invoice service did not create a draft document.");
        }
        const generatedBody = generated.body as { resource_id?: string; data?: { id?: string; grand_total_minor?: string } };
        const documentId = generatedBody.resource_id ?? generatedBody.data?.id;
        const generatedAmount = generatedBody.data?.grand_total_minor;
        if (!documentId || !generatedAmount) {
          throw new MizanApiError("VALIDATION_FAILED", "Existing invoice service returned an incomplete draft result.");
        }
        await e3.completeRecurringTemplateRun({
          ctx,
          runId,
          documentTable,
          documentId,
          generatedAmountMinor: generatedAmount,
          meta,
        });
        results.push({ template_id: templateId, run_id: runId, status: "created", document_table: documentTable, document_id: documentId });
      } catch (error) {
        const errorCode = error instanceof MizanApiError ? error.code : "RECURRING_RUN_FAILED";
        await e3.failRecurringTemplateRun({ ctx, runId, errorCode, meta });
        results.push({ template_id: templateId, run_id: runId, status: "failed", error_code: errorCode });
      }
    }

    return c.json({ ok: true, data: { claimed: claimed.length, results }, meta }, 200);
  });

  app.get("/api/v1/entities/:aeId/installment-schedules", async (c) => {
    const meta = buildMeta(c);
    const { ctx } = await authContext(c);
    const sourceTable = c.req.query("source_table")?.trim();
    if (sourceTable && sourceTable !== "sales_invoices" && sourceTable !== "supplier_invoices") {
      throw new MizanApiError("VALIDATION_FAILED", "source_table must be sales_invoices or supplier_invoices.");
    }
    if (sourceTable === "sales_invoices") {
      assertPermission(ctx.actor.role_code, "sales_invoice.read");
    } else if (sourceTable === "supplier_invoices") {
      assertPermission(ctx.actor.role_code, "supplier_invoice.read");
    } else {
      assertPermission(ctx.actor.role_code, "sales_invoice.read");
      assertPermission(ctx.actor.role_code, "supplier_invoice.read");
    }
    const e3 = requireE3Port(persistence);
    const rawSourceId = c.req.query("source_id");
    const sourceId = rawSourceId ? assertUuidParam(rawSourceId, "source_id") : undefined;
    const items = await e3.listInstallmentSchedules({ ctx, sourceTable, sourceId });
    return c.json({ ok: true, data: { items }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/installment-schedules", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx } = await authContext(c);
    const cmd = await parseE3Command({
      c,
      schema: CreateInstallmentSchedulePayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/installment-schedules`,
      aeId,
      label: "installment schedule",
      requireIdempotencyKeyHeader,
    });
    assertPermission(
      ctx.actor.role_code,
      cmd.payload.source_table === "supplier_invoices" ? "supplier_invoice.create" : "sales_invoice.create"
    );
    const e3 = requireE3Port(persistence);
    const res = await e3.createInstallmentSchedule({ ctx, ...cmd, nowUtcIso: clock.nowUtcIso(), meta });
    return c.json(res.body, res.statusCode);
  });

  app.post("/api/v1/entities/:aeId/installment-schedules/:scheduleId/pay", async (c) => {
    const meta = buildMeta(c);
    const scheduleId = assertUuidParam(c.req.param("scheduleId"), "scheduleId");
    const { aeId, ctx } = await authContext(c);
    if (!hasPermission(ctx.actor.role_code, "cash_receipt.create") && !hasPermission(ctx.actor.role_code, "payment.create")) {
      assertPermission(ctx.actor.role_code, "cash_receipt.create");
    }
    const e3 = requireE3Port(persistence);
    const scheduleSource = await e3.getInstallmentScheduleSource({ ctx, scheduleId });
    if (!scheduleSource) {
      throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Installment schedule not found.");
    }
    if (scheduleSource.source_table === "sales_invoices") {
      assertPermission(ctx.actor.role_code, "cash_receipt.create");
    } else if (scheduleSource.source_table === "supplier_invoices") {
      assertPermission(ctx.actor.role_code, "payment.create");
    } else {
      throw new MizanApiError("VALIDATION_FAILED", "Sales-order installment settlement is blocked pending customer-advance policy.", {
        conflict_reason: "INSTALLMENT_SOURCE_UNSUPPORTED",
      });
    }

    const cmd = await parseE3Command({
      c,
      schema: RecordInstallmentPaymentPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/installment-schedules/${scheduleId}/pay`,
      aeId,
      label: "installment payment",
      requireIdempotencyKeyHeader,
    });

    const prep = await e3.recordInstallmentPayment({ ctx, scheduleId, ...cmd, nowUtcIso: clock.nowUtcIso(), meta });
    if (prep.statusCode === 200) {
      return c.json(prep.body, 200);
    }

    const prepData = prep.body["data"] as Record<string, unknown>;
    const linkId = String(prepData["link_id"]);
    const sourceTable = String(prepData["source_table"]);
    const sourceId = String(prepData["source_id"]);
    const partyLinkId = String(prepData["party_link_id"]);
    const currencyCode = String(prepData["currency_code"]);
    const amountPaidMinor = String(prepData["amount_paid_minor"]);
    const nowUtcIso = clock.nowUtcIso();

    try {
      if (sourceTable === "sales_invoices") {
        if (!persistence.o2c) {
          throw new MizanApiError("DEPENDENCY_UNAVAILABLE", "M28 O2C cash receipt service is unavailable.");
        }
        const crPayload = {
          party_id: partyLinkId,
          fiscal_period_id: cmd.payload.fiscal_period_id,
          receipt_date: cmd.payload.payment_date,
          currency_code: currencyCode,
          exchange_rate: cmd.payload.exchange_rate,
          amount_minor: amountPaidMinor,
          cash_account_id: cmd.payload.cash_account_id ?? null,
          bank_account_id: cmd.payload.bank_account_id ?? null,
          reference: cmd.payload.reference ?? `INST-${scheduleId.slice(0, 8)}`,
          notes: cmd.payload.notes ?? null,
        };
        const crRes = await persistence.o2c.createCashReceiptDraft({
          ctx,
          commandId: `${linkId}:cr-create`,
          idempotencyKey: `m13-inst-cr-create-${linkId}`,
          requestHash: computeCanonicalRequestHash({
            method: "POST",
            path: `/api/v1/entities/${aeId}/cash-receipts`,
            accountingEntityId: aeId,
            payload: crPayload,
          }).requestHash,
          payload: crPayload,
          nowUtcIso,
          meta,
        });
        const cashReceiptDraftId = String((crRes.body as { resource_id?: string; data?: { id?: string } }).resource_id ?? (crRes.body as { data?: { id?: string } }).data?.id ?? "");
        if (!cashReceiptDraftId) {
          throw new MizanApiError("CONFLICT", "Failed to create M28 cash receipt draft for installment settlement.");
        }
        const postCrRes = await persistence.o2c.postCashReceipt({
          ctx,
          draftId: cashReceiptDraftId,
          commandId: `${linkId}:cr-post`,
          idempotencyKey: `m13-inst-cr-post-${linkId}`,
          requestHash: computeCanonicalRequestHash({
            method: "POST",
            path: `/api/v1/entities/${aeId}/cash-receipts/${cashReceiptDraftId}/post`,
            accountingEntityId: aeId,
            payload: { confirm_post: true },
          }).requestHash,
          expectedVersion: 1,
          payload: { confirm_post: true },
          nowUtcIso,
          meta,
        });
        const cashReceiptId = String((postCrRes.body as { resource_id?: string; data?: { id?: string } }).resource_id ?? (postCrRes.body as { data?: { id?: string } }).data?.id ?? "");
        if (!cashReceiptId) {
          throw new MizanApiError("CONFLICT", "Failed to post M28 cash receipt for installment settlement.");
        }
        await e3.attachInstallmentM28Document({
          ctx,
          linkId,
          documentTable: "cash_receipts",
          documentId: cashReceiptId,
          awaitingApproval: false,
        });
        const allocPayload = {
          cash_receipt_id: cashReceiptId,
          allocations: [{ sales_invoice_id: sourceId, allocated_minor: amountPaidMinor }],
        };
        await persistence.o2c.applyAllocations({
          ctx,
          commandId: `${linkId}:cr-alloc`,
          idempotencyKey: `m13-inst-cr-alloc-${linkId}`,
          requestHash: computeCanonicalRequestHash({
            method: "POST",
            path: `/api/v1/entities/${aeId}/allocations`,
            accountingEntityId: aeId,
            payload: allocPayload,
          }).requestHash,
          payload: allocPayload,
          nowUtcIso,
          meta,
        });
        const finalBody = {
          ok: true as const,
          command_id: cmd.commandId,
          resource_id: linkId,
          data: {
            link_id: linkId,
            schedule_id: scheduleId,
            source_table: sourceTable,
            source_id: sourceId,
            m28_document_table: "cash_receipts" as const,
            m28_document_id: cashReceiptId,
            amount_paid_minor: amountPaidMinor,
            status: "allocated" as const,
          },
          meta,
        };
        await e3.finalizeInstallmentM28Idempotency({
          ctx,
          linkId,
          idempotencyKey: cmd.idempotencyKey,
          requestHash: cmd.requestHash,
          responseBody: finalBody,
        });
        return c.json(finalBody, 201);
      }

      if (!persistence.p2p) {
        throw new MizanApiError("DEPENDENCY_UNAVAILABLE", "M28 P2P supplier payment service is unavailable.");
      }
      const payPayload = {
        party_link_id: partyLinkId,
        fiscal_period_id: cmd.payload.fiscal_period_id,
        payment_date: cmd.payload.payment_date,
        currency_code: currencyCode,
        exchange_rate: cmd.payload.exchange_rate,
        amount_minor: amountPaidMinor,
        payment_method: cmd.payload.payment_method ?? (cmd.payload.bank_account_id ? ("bank_transfer" as const) : ("cash" as const)),
        cash_account_id: cmd.payload.cash_account_id ?? null,
        bank_account_id: cmd.payload.bank_account_id ?? null,
        external_reference: cmd.payload.reference ?? `INST-${scheduleId.slice(0, 8)}`,
        provider_confirmation_status: cmd.payload.provider_confirmation_status,
        notes: cmd.payload.notes ?? null,
      };
      const payRes = await persistence.p2p.createSupplierPayment({
        ctx,
        commandId: `${linkId}:sp-create`,
        idempotencyKey: `m13-inst-sp-create-${linkId}`,
        requestHash: computeCanonicalRequestHash({
          method: "POST",
          path: `/api/v1/entities/${aeId}/supplier-payments`,
          accountingEntityId: aeId,
          payload: payPayload,
        }).requestHash,
        payload: payPayload,
        nowUtcIso,
        meta,
      });
      const paymentId = String((payRes.body as { resource_id?: string; data?: { id?: string } }).resource_id ?? (payRes.body as { data?: { id?: string } }).data?.id ?? "");
      if (!paymentId) {
        throw new MizanApiError("CONFLICT", "Failed to create M28 supplier payment draft for installment settlement.");
      }
      await e3.attachInstallmentM28Document({
        ctx,
        linkId,
        documentTable: "supplier_payments",
        documentId: paymentId,
        awaitingApproval: false,
      });

      const postPayPayload = {
        provider_confirmation_status: cmd.payload.provider_confirmation_status,
        notes: cmd.payload.notes ?? undefined,
      };
      try {
        await persistence.p2p.postSupplierPayment({
          ctx,
          paymentId,
          commandId: `${linkId}:sp-post`,
          idempotencyKey: `m13-inst-sp-post-${linkId}`,
          requestHash: computeCanonicalRequestHash({
            method: "POST",
            path: `/api/v1/entities/${aeId}/supplier-payments/${paymentId}/post`,
            accountingEntityId: aeId,
            payload: postPayPayload,
          }).requestHash,
          expectedVersion: 1,
          payload: postPayPayload,
          nowUtcIso,
          meta,
        });
      } catch (postErr) {
        if (
          postErr instanceof MizanApiError &&
          (postErr.details as Record<string, unknown> | undefined)?.["conflict_reason"] === "PAYMENT_APPROVAL_REQUIRED"
        ) {
          await e3.attachInstallmentM28Document({
            ctx,
            linkId,
            documentTable: "supplier_payments",
            documentId: paymentId,
            awaitingApproval: true,
          });
          const awaitingBody = {
            ok: true as const,
            command_id: cmd.commandId,
            resource_id: linkId,
            data: {
              link_id: linkId,
              schedule_id: scheduleId,
              source_table: sourceTable,
              source_id: sourceId,
              m28_document_table: "supplier_payments" as const,
              m28_document_id: paymentId,
              amount_paid_minor: amountPaidMinor,
              status: "awaiting_approval" as const,
            },
            meta,
          };
          await e3.finalizeInstallmentM28Idempotency({
            ctx,
            linkId,
            idempotencyKey: cmd.idempotencyKey,
            requestHash: cmd.requestHash,
            responseBody: awaitingBody,
          });
          return c.json(awaitingBody, 201);
        }
        throw postErr;
      }

      const payableAllocPayload = {
        payment_id: paymentId,
        allocations: [{ supplier_invoice_id: sourceId, allocated_minor: amountPaidMinor }],
      };
      await persistence.p2p.applyPayableAllocations({
        ctx,
        commandId: `${linkId}:sp-alloc`,
        idempotencyKey: `m13-inst-sp-alloc-${linkId}`,
        requestHash: computeCanonicalRequestHash({
          method: "POST",
          path: `/api/v1/entities/${aeId}/payable-allocations`,
          accountingEntityId: aeId,
          payload: payableAllocPayload,
        }).requestHash,
        payload: payableAllocPayload,
        nowUtcIso,
        meta,
      });
      const finalBody = {
        ok: true as const,
        command_id: cmd.commandId,
        resource_id: linkId,
        data: {
          link_id: linkId,
          schedule_id: scheduleId,
          source_table: sourceTable,
          source_id: sourceId,
          m28_document_table: "supplier_payments" as const,
          m28_document_id: paymentId,
          amount_paid_minor: amountPaidMinor,
          status: "allocated" as const,
        },
        meta,
      };
      await e3.finalizeInstallmentM28Idempotency({
        ctx,
        linkId,
        idempotencyKey: cmd.idempotencyKey,
        requestHash: cmd.requestHash,
        responseBody: finalBody,
      });
      return c.json(finalBody, 201);
    } catch (error) {
      const errorCode = error instanceof MizanApiError ? error.code : "M28_SETTLEMENT_FAILED";
      await e3.failInstallmentM28Link({ ctx, linkId, errorCode });
      throw error;
    }
  });

  // M14 — Purchase Orders
  // ===========================================================================
  app.get("/api/v1/entities/:aeId/purchase-orders", async (c) => {
    const meta = buildMeta(c);
    const { ctx, e3 } = await authAndPerm(c, "supplier_invoice.read");
    const items = await e3.listPurchaseOrders({ ctx });
    return c.json({ ok: true, data: { items }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/purchase-orders", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, e3 } = await authAndPerm(c, "supplier_invoice.create");
    const cmd = await parseE3Command({
      c,
      schema: CreatePurchaseOrderPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/purchase-orders`,
      aeId,
      label: "purchase order",
      requireIdempotencyKeyHeader,
    });
    const res = await e3.createPurchaseOrder({ ctx, ...cmd, nowUtcIso: clock.nowUtcIso(), meta });
    return c.json(res.body, res.statusCode);
  });

  app.post("/api/v1/entities/:aeId/purchase-orders/:purchaseOrderId/transition", async (c) => {
    const meta = buildMeta(c);
    const purchaseOrderId = assertUuidParam(c.req.param("purchaseOrderId"), "purchaseOrderId");
    const { aeId, ctx, e3 } = await authAndPerm(c, "supplier_invoice.create");
    const cmd = await parseE3Command({
      c,
      schema: TransitionPurchaseOrderPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/purchase-orders/${purchaseOrderId}/transition`,
      aeId,
      label: "purchase order transition",
      requireIdempotencyKeyHeader,
    });
    const res = await e3.transitionPurchaseOrder({ ctx, purchaseOrderId, ...cmd, nowUtcIso: clock.nowUtcIso(), meta });
    return c.json(res.body, res.statusCode);
  });

  // ===========================================================================
  // M56 — Encrypted Backup Jobs & Non-Destructive Restore Verification
  // ===========================================================================
  app.get("/api/v1/entities/:aeId/backup-jobs", async (c) => {
    const meta = buildMeta(c);
    const { ctx, e3 } = await authAndPerm(c, "export.backup.export");
    const items = await e3.listBackupJobs({ ctx });
    return c.json({ ok: true, data: { items }, meta }, 200);
  });

  app.get("/api/v1/entities/:aeId/backup-jobs/:jobId", async (c) => {
    const meta = buildMeta(c);
    const jobId = assertUuidParam(c.req.param("jobId"), "jobId");
    const { ctx, e3 } = await authAndPerm(c, "export.backup.export");
    const item = await e3.getBackupJob({ ctx, jobId });
    if (!item) {
      throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Backup job not found.");
    }
    return c.json({ ok: true, data: item, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/backup-jobs", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, e3 } = await authAndPerm(c, "export.backup.export");
    const cmd = await parseE3Command({
      c,
      schema: CreateBackupJobPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/backup-jobs`,
      aeId,
      label: "backup job",
      requireIdempotencyKeyHeader,
    });
    const res = await e3.createBackupJob({ ctx, ...cmd, nowUtcIso: clock.nowUtcIso(), meta });
    return c.json(res.body, res.statusCode);
  });

  app.post("/api/v1/entities/:aeId/backup-jobs/:jobId/verify-restore", async (c) => {
    const meta = buildMeta(c);
    const jobId = assertUuidParam(c.req.param("jobId"), "jobId");
    const { aeId, ctx, e3 } = await authAndPerm(c, "export.backup.restore");
    const cmd = await parseE3Command({
      c,
      schema: VerifyBackupRestorePayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/backup-jobs/${jobId}/verify-restore`,
      aeId,
      label: "backup verify restore",
      requireIdempotencyKeyHeader,
    });
    const res = await e3.verifyBackupRestore({ ctx, jobId, ...cmd, nowUtcIso: clock.nowUtcIso(), meta });
    return c.json(res.body, res.statusCode);
  });
}
