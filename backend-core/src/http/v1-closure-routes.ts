import { randomUUID } from "node:crypto";
import type { Context, Hono } from "hono";
import type { z } from "zod";
import { assertNoSpoofedAttributionFields, type ServerClock } from "../contracts/attribution.js";
import {
  computeCanonicalRequestHash,
  verifyOptionalClientRequestHash,
} from "../contracts/canonical-hash.js";
import { MizanApiError, type ResponseMeta } from "../contracts/error-catalog.js";
import {
  ApprovalDocumentTypeSchema,
  CreateApprovalWorkflowPayloadSchema,
  UpdateApprovalWorkflowPayloadSchema,
  ApprovalWorkflowVersionPayloadSchema,
  ApprovalStatusSchema,
  CreateAccountPayloadSchema,
  CreateFiscalPeriodPayloadSchema,
  DeactivateAccountPayloadSchema,
  DecideApprovalPayloadSchema,
  ISO_DATE_REGEX,
  JournalRegisterQuerySchema,
  ListAccountsQuerySchema,
  PostingMapKeySchema,
  SubmitApprovalRequestPayloadSchema,
  UpdateAccountPayloadSchema,
  UpsertPostingMapPayloadSchema,
} from "../contracts/v1-closure-schemas.js";
import type { MizanPersistencePort } from "../db/persistence-port.js";
import type { MizanV1ClosurePersistencePort } from "../db/v1-closure-port.js";
import { assertPermission } from "../security/permissions.js";
import {
  authenticateAndResolveContext,
  type MembershipStore,
  type TokenVerifier,
} from "../security/trusted-context.js";

/**
 * MIZAN ERP — Wave 3 V1.0 Operational Closure REST Routes
 *
 * Strictly enforces:
 * - Server-derived Firebase Auth + live DB membership + canonical 187 RBAC permissions
 * - Idempotency-Key + canonical X-Request-Hash v1 on all mutating routes
 * - Strict anti-spoofing of DocumentAttribution fields
 * - Zero new SQL migrations, zero modifications to existing route contracts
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

function requireV1ClosurePort(persistence: MizanPersistencePort): MizanV1ClosurePersistencePort {
  if (!persistence.v1Closure) {
    throw new MizanApiError(
      "DEPENDENCY_UNAVAILABLE",
      "Wave 3 V1.0 operational closure persistence port is not enabled on this runtime."
    );
  }
  return persistence.v1Closure;
}

function parseStrictBody<T>(rawBody: unknown, schema: z.ZodType<T>, label: string): T {
  assertNoSpoofedAttributionFields(rawBody);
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

function parsePagination(c: Context, defaultLimit = 50, maxLimit = 200): { limit: number; offset: number } {
  const rawLimit = c.req.query("limit");
  const rawOffset = c.req.query("offset");
  const limit = rawLimit !== undefined ? Number(rawLimit) : defaultLimit;
  const offset = rawOffset !== undefined ? Number(rawOffset) : 0;
  if (!Number.isInteger(limit) || limit < 1 || limit > maxLimit) {
    throw new MizanApiError("VALIDATION_FAILED", `limit must be an integer between 1 and ${maxLimit}.`);
  }
  if (!Number.isInteger(offset) || offset < 0) {
    throw new MizanApiError("VALIDATION_FAILED", "offset must be a non-negative integer.");
  }
  return { limit, offset };
}

export function registerV1ClosureRoutes(deps: {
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
  // M01 — Journal Register List / Search / Filter / Detail
  // =========================================================================

  app.get("/api/v1/entities/:aeId/journal-entries", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "journal_entry.read");

    const parsed = JournalRegisterQuerySchema.safeParse({
      from_date: c.req.query("from_date"),
      to_date: c.req.query("to_date"),
      fiscal_period_id: c.req.query("fiscal_period_id"),
      document_number: c.req.query("document_number"),
      search: c.req.query("search"),
      status: c.req.query("status"),
      limit: c.req.query("limit"),
      offset: c.req.query("offset"),
    });
    if (!parsed.success) {
      throw new MizanApiError("VALIDATION_FAILED", "Invalid journal register query parameters.", {
        field_errors: parsed.error.issues.map((i) => ({
          path: i.path.map(String).join("."),
          code: i.code,
          message: i.message,
        })),
      });
    }
    const q = parsed.data;
    const data = await requireV1ClosurePort(persistence).listJournalEntries({
      ctx,
      ...(q.from_date ? { fromDate: q.from_date } : {}),
      ...(q.to_date ? { toDate: q.to_date } : {}),
      ...(q.fiscal_period_id ? { fiscalPeriodId: q.fiscal_period_id } : {}),
      ...(q.document_number ? { documentNumber: q.document_number } : {}),
      ...(q.search ? { search: q.search } : {}),
      ...(q.status ? { status: q.status } : {}),
      limit: q.limit,
      offset: q.offset,
    });
    return c.json({ ok: true, data, meta }, 200);
  });

  app.get("/api/v1/entities/:aeId/journal-entries/:entryId", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const entryId = assertUuidParam(c.req.param("entryId"), "entryId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "journal_entry.read");

    const data = await requireV1ClosurePort(persistence).getJournalEntryDetail({ ctx, entryId });
    return c.json({ ok: true, data, meta }, 200);
  });

  // =========================================================================
  // M02 — Chart of Accounts CRUD & Posting Maps
  // =========================================================================

  app.get("/api/v1/entities/:aeId/accounts", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "account.read");

    const parsed = ListAccountsQuerySchema.safeParse({
      include_inactive: c.req.query("include_inactive"),
      is_active: c.req.query("is_active"),
      is_postable: c.req.query("is_postable"),
      account_class: c.req.query("account_class"),
      search: c.req.query("search"),
      limit: c.req.query("limit"),
      offset: c.req.query("offset"),
    });
    if (!parsed.success) {
      throw new MizanApiError("VALIDATION_FAILED", "Invalid chart of accounts query parameters.", {
        field_errors: parsed.error.issues.map((i) => ({
          path: i.path.map(String).join("."),
          code: i.code,
          message: i.message,
        })),
      });
    }
    const q = parsed.data;
    const isActive =
      q.is_active === "true" ? true : q.is_active === "false" ? false : undefined;
    const isPostable =
      q.is_postable === "true" ? true : q.is_postable === "false" ? false : undefined;
    const data = await requireV1ClosurePort(persistence).listAccounts({
      ctx,
      includeInactive: q.include_inactive === "true",
      ...(isActive !== undefined ? { isActive } : {}),
      ...(isPostable !== undefined ? { isPostable } : {}),
      ...(q.account_class ? { accountClass: q.account_class } : {}),
      ...(q.search ? { search: q.search } : {}),
      limit: q.limit,
      offset: q.offset,
    });
    return c.json({ ok: true, data, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/accounts", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const idemKey = requireIdempotencyKeyHeader(c);
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "account.create");

    const rawBody = await c.req.json().catch(() => null);
    const payload = parseStrictBody(rawBody, CreateAccountPayloadSchema, "create account");
    const { requestHash } = computeCanonicalRequestHash({
      method: c.req.method,
      path: c.req.path,
      accountingEntityId: aeId,
      payload: rawBody,
    });
    verifyOptionalClientRequestHash(c.req.header("X-Request-Hash"), requestHash);

    const res = await requireV1ClosurePort(persistence).createAccount({
      ctx,
      commandId: randomUUID(),
      idempotencyKey: idemKey,
      requestHash,
      payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(res.body, res.statusCode);
  });

  app.patch("/api/v1/entities/:aeId/accounts/:accountId", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const accountId = assertUuidParam(c.req.param("accountId"), "accountId");
    const idemKey = requireIdempotencyKeyHeader(c);
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "account.update");

    const rawBody = await c.req.json().catch(() => null);
    const payload = parseStrictBody(rawBody, UpdateAccountPayloadSchema, "update account");
    const { requestHash } = computeCanonicalRequestHash({
      method: c.req.method,
      path: c.req.path,
      accountingEntityId: aeId,
      payload: rawBody,
      expectedVersion: payload.expected_version,
    });
    verifyOptionalClientRequestHash(c.req.header("X-Request-Hash"), requestHash);

    const res = await requireV1ClosurePort(persistence).updateAccount({
      ctx,
      commandId: randomUUID(),
      idempotencyKey: idemKey,
      requestHash,
      accountId,
      payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(res.body, res.statusCode);
  });

  app.post("/api/v1/entities/:aeId/accounts/:accountId/deactivate", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const accountId = assertUuidParam(c.req.param("accountId"), "accountId");
    const idemKey = requireIdempotencyKeyHeader(c);
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "account.deactivate");

    const rawBody = await c.req.json().catch(() => null);
    const payload = parseStrictBody(rawBody, DeactivateAccountPayloadSchema, "deactivate account");
    const { requestHash } = computeCanonicalRequestHash({
      method: c.req.method,
      path: c.req.path,
      accountingEntityId: aeId,
      payload: rawBody,
      expectedVersion: payload.expected_version,
    });
    verifyOptionalClientRequestHash(c.req.header("X-Request-Hash"), requestHash);

    const res = await requireV1ClosurePort(persistence).deactivateAccount({
      ctx,
      commandId: randomUUID(),
      idempotencyKey: idemKey,
      requestHash,
      accountId,
      payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(res.body, res.statusCode);
  });

  app.get("/api/v1/entities/:aeId/posting-maps", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "account.read");

    const items = await requireV1ClosurePort(persistence).listPostingMaps({ ctx });
    return c.json({ ok: true, data: { accounting_entity_id: aeId, items }, meta }, 200);
  });

  app.put("/api/v1/entities/:aeId/posting-maps/:mappingKey", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const rawKey = c.req.param("mappingKey");
    const keyParsed = PostingMapKeySchema.safeParse(rawKey);
    if (!keyParsed.success) {
      throw new MizanApiError("VALIDATION_FAILED", `Invalid posting map key '${rawKey}'.`);
    }
    const idemKey = requireIdempotencyKeyHeader(c);
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "account.posting_map.manage");

    const rawBody = await c.req.json().catch(() => null);
    const payload = parseStrictBody(rawBody, UpsertPostingMapPayloadSchema, "upsert posting map");
    const { requestHash } = computeCanonicalRequestHash({
      method: c.req.method,
      path: c.req.path,
      accountingEntityId: aeId,
      payload: rawBody,
    });
    verifyOptionalClientRequestHash(c.req.header("X-Request-Hash"), requestHash);

    const res = await requireV1ClosurePort(persistence).upsertPostingMap({
      ctx,
      commandId: randomUUID(),
      idempotencyKey: idemKey,
      requestHash,
      mappingKey: keyParsed.data,
      payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(res.body, res.statusCode);
  });

  // =========================================================================
  // M03 — Fiscal Period Creation
  // =========================================================================

  app.post("/api/v1/entities/:aeId/fiscal-periods", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const idemKey = requireIdempotencyKeyHeader(c);
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "fiscal_period.create");

    const rawBody = await c.req.json().catch(() => null);
    const payload = parseStrictBody(rawBody, CreateFiscalPeriodPayloadSchema, "create fiscal period");
    const { requestHash } = computeCanonicalRequestHash({
      method: c.req.method,
      path: c.req.path,
      accountingEntityId: aeId,
      payload: rawBody,
    });
    verifyOptionalClientRequestHash(c.req.header("X-Request-Hash"), requestHash);

    const res = await requireV1ClosurePort(persistence).createFiscalPeriod({
      ctx,
      commandId: randomUUID(),
      idempotencyKey: idemKey,
      requestHash,
      payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(res.body, res.statusCode);
  });

  // =========================================================================
  // Receivables, Customer Statement & Unified Historical AR/AP Aging
  // =========================================================================

  app.get("/api/v1/entities/:aeId/receivables", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "sales_invoice.read");

    const { limit, offset } = parsePagination(c);
    const asOfDate = c.req.query("as_of_date");
    if (asOfDate && !ISO_DATE_REGEX.test(asOfDate)) {
      throw new MizanApiError("VALIDATION_FAILED", "as_of_date must be YYYY-MM-DD.");
    }
    const partyLinkId = c.req.query("party_link_id");
    if (partyLinkId) assertUuidParam(partyLinkId, "party_link_id");

    const data = await requireV1ClosurePort(persistence).listReceivables({
      ctx,
      ...(asOfDate ? { asOfDate } : {}),
      ...(partyLinkId ? { partyLinkId } : {}),
      limit,
      offset,
    });
    return c.json({ ok: true, data, meta }, 200);
  });

  app.get("/api/v1/entities/:aeId/customers/:customerId/statement", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const customerId = assertUuidParam(c.req.param("customerId"), "customerId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "party_link.statement.read");

    const today = clock.nowUtcIso().slice(0, 10);
    const fromDate = c.req.query("from_date") ?? `${today.slice(0, 4)}-01-01`;
    const toDate = c.req.query("to_date") ?? today;
    if (!ISO_DATE_REGEX.test(fromDate) || !ISO_DATE_REGEX.test(toDate) || fromDate > toDate) {
      throw new MizanApiError("VALIDATION_FAILED", "from_date and to_date must be valid YYYY-MM-DD with from_date <= to_date.");
    }

    const data = await requireV1ClosurePort(persistence).getCustomerStatement({
      ctx,
      customerId,
      fromDate,
      toDate,
    });
    return c.json({ ok: true, data, meta }, 200);
  });

  app.get("/api/v1/entities/:aeId/reports/aging", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "report.aging.read");

    const ledgerType = c.req.query("ledger_type");
    if (ledgerType !== "ar" && ledgerType !== "ap") {
      throw new MizanApiError("VALIDATION_FAILED", "ledger_type query parameter must be 'ar' or 'ap'.");
    }
    const asOfDate = c.req.query("as_of_date");
    if (asOfDate && !ISO_DATE_REGEX.test(asOfDate)) {
      throw new MizanApiError("VALIDATION_FAILED", "as_of_date must be YYYY-MM-DD.");
    }
    const partyLinkId = c.req.query("party_link_id");
    if (partyLinkId) assertUuidParam(partyLinkId, "party_link_id");
    const { limit, offset } = parsePagination(c);

    const data = await requireV1ClosurePort(persistence).getUnifiedAgingReport({
      ctx,
      ledgerType,
      ...(asOfDate ? { asOfDate } : {}),
      ...(partyLinkId ? { partyLinkId } : {}),
      limit,
      offset,
    });
    return c.json({ ok: true, data, meta }, 200);
  });

  // =========================================================================
  // M45 — Unified Maker-Checker Approvals Inbox
  // =========================================================================

  app.get("/api/v1/entities/:aeId/approvals", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "approval.read");

    const { limit, offset } = parsePagination(c);
    const rawStatus = c.req.query("status");
    const statusParsed = rawStatus ? ApprovalStatusSchema.safeParse(rawStatus) : null;
    if (statusParsed && !statusParsed.success) {
      throw new MizanApiError("VALIDATION_FAILED", "Invalid approval status filter.");
    }
    const rawDocType = c.req.query("document_type");
    const docTypeParsed = rawDocType ? ApprovalDocumentTypeSchema.safeParse(rawDocType) : null;
    if (docTypeParsed && !docTypeParsed.success) {
      throw new MizanApiError("VALIDATION_FAILED", "Invalid document_type filter.");
    }
    const mine = c.req.query("mine") === "true";

    const data = await requireV1ClosurePort(persistence).listApprovals({
      ctx,
      ...(statusParsed?.success ? { status: statusParsed.data } : {}),
      ...(docTypeParsed?.success ? { documentType: docTypeParsed.data } : {}),
      mine,
      limit,
      offset,
    });
    return c.json({ ok: true, data, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/approvals/submit", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const idemKey = requireIdempotencyKeyHeader(c);
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "approval.submit");

    const rawBody = await c.req.json().catch(() => null);
    const payload = parseStrictBody(rawBody, SubmitApprovalRequestPayloadSchema, "submit approval request");
    const { requestHash } = computeCanonicalRequestHash({
      method: c.req.method,
      path: c.req.path,
      accountingEntityId: aeId,
      payload: rawBody,
    });
    verifyOptionalClientRequestHash(c.req.header("X-Request-Hash"), requestHash);

    const res = await requireV1ClosurePort(persistence).submitApprovalRequest({
      ctx,
      commandId: randomUUID(),
      idempotencyKey: idemKey,
      requestHash,
      payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(res.body, res.statusCode);
  });

  app.get("/api/v1/entities/:aeId/approvals/:approvalId", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const approvalId = assertUuidParam(c.req.param("approvalId"), "approvalId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, "approval.read");

    const data = await requireV1ClosurePort(persistence).getApprovalDetail({ ctx, approvalId });
    return c.json({ ok: true, data, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/approvals/:approvalId/decide", async (c) => {
    const meta = buildMeta(c);
    const aeId = assertUuidParam(c.req.param("aeId"), "aeId");
    const approvalId = assertUuidParam(c.req.param("approvalId"), "approvalId");
    const idemKey = requireIdempotencyKeyHeader(c);
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });

    const rawBody = await c.req.json().catch(() => null);
    const payload = parseStrictBody(rawBody, DecideApprovalPayloadSchema, "decide approval");
    assertPermission(
      ctx.actor.role_code,
      payload.decision === "approve" ? "approval.approve" : "approval.reject"
    );

    const { requestHash } = computeCanonicalRequestHash({
      method: c.req.method,
      path: c.req.path,
      accountingEntityId: aeId,
      payload: rawBody,
      ...(payload.expected_version !== undefined ? { expectedVersion: payload.expected_version } : {}),
    });
    verifyOptionalClientRequestHash(c.req.header("X-Request-Hash"), requestHash);

    const res = await requireV1ClosurePort(persistence).decideApproval({
      ctx,
      commandId: randomUUID(),
      idempotencyKey: idemKey,
      requestHash,
      approvalId,
      payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(res.body, res.statusCode);
  });

  // M50 — multi-stage approval workflow management
  app.get("/api/v1/entities/:aeId/approval-workflows", async (c) => {
    const meta=buildMeta(c); const aeId=assertUuidParam(c.req.param("aeId"),"aeId");
    const ctx=await authenticateAndResolveContext({authorizationHeader:c.req.header("Authorization"),accountingEntityId:aeId,tokenVerifier,membershipStore});
    assertPermission(ctx.actor.role_code,"approval_workflow.read");
    const items=await requireV1ClosurePort(persistence).listApprovalWorkflows({ctx});
    return c.json({ok:true,data:{accounting_entity_id:aeId,items},meta},200);
  });
  app.post("/api/v1/entities/:aeId/approval-workflows", async (c) => {
    const meta=buildMeta(c); const aeId=assertUuidParam(c.req.param("aeId"),"aeId"); const idemKey=requireIdempotencyKeyHeader(c);
    const ctx=await authenticateAndResolveContext({authorizationHeader:c.req.header("Authorization"),accountingEntityId:aeId,tokenVerifier,membershipStore});
    assertPermission(ctx.actor.role_code,"approval_workflow.create");
    const raw=await c.req.json().catch(()=>null); const payload=parseStrictBody(raw,CreateApprovalWorkflowPayloadSchema,"create approval workflow");
    const {requestHash}=computeCanonicalRequestHash({method:c.req.method,path:c.req.path,accountingEntityId:aeId,payload:raw});
    verifyOptionalClientRequestHash(c.req.header("X-Request-Hash"),requestHash);
    const res=await requireV1ClosurePort(persistence).createApprovalWorkflow({ctx,commandId:randomUUID(),idempotencyKey:idemKey,requestHash,payload,nowUtcIso:clock.nowUtcIso(),meta});
    return c.json(res.body,res.statusCode);
  });
  app.patch("/api/v1/entities/:aeId/approval-workflows/:workflowId", async (c) => {
    const meta=buildMeta(c); const aeId=assertUuidParam(c.req.param("aeId"),"aeId"); const workflowId=assertUuidParam(c.req.param("workflowId"),"workflowId"); const idemKey=requireIdempotencyKeyHeader(c);
    const ctx=await authenticateAndResolveContext({authorizationHeader:c.req.header("Authorization"),accountingEntityId:aeId,tokenVerifier,membershipStore});
    assertPermission(ctx.actor.role_code,"approval_workflow.update");
    const raw=await c.req.json().catch(()=>null); const payload=parseStrictBody(raw,UpdateApprovalWorkflowPayloadSchema,"update approval workflow");
    const {requestHash}=computeCanonicalRequestHash({method:c.req.method,path:c.req.path,accountingEntityId:aeId,payload:raw,expectedVersion:payload.expected_version});
    verifyOptionalClientRequestHash(c.req.header("X-Request-Hash"),requestHash);
    const res=await requireV1ClosurePort(persistence).updateApprovalWorkflow({ctx,commandId:randomUUID(),idempotencyKey:idemKey,requestHash,workflowId,payload,nowUtcIso:clock.nowUtcIso(),meta});
    return c.json(res.body,res.statusCode);
  });
  app.post("/api/v1/entities/:aeId/approval-workflows/:workflowId/activate", async (c) => {
    const meta=buildMeta(c); const aeId=assertUuidParam(c.req.param("aeId"),"aeId"); const workflowId=assertUuidParam(c.req.param("workflowId"),"workflowId"); const idemKey=requireIdempotencyKeyHeader(c);
    const ctx=await authenticateAndResolveContext({authorizationHeader:c.req.header("Authorization"),accountingEntityId:aeId,tokenVerifier,membershipStore});
    assertPermission(ctx.actor.role_code,"approval_workflow.activate");
    const raw=await c.req.json().catch(()=>null); const payload=parseStrictBody(raw,ApprovalWorkflowVersionPayloadSchema,"activate approval workflow");
    const {requestHash}=computeCanonicalRequestHash({method:c.req.method,path:c.req.path,accountingEntityId:aeId,payload:raw,expectedVersion:payload.expected_version});
    verifyOptionalClientRequestHash(c.req.header("X-Request-Hash"),requestHash);
    const res=await requireV1ClosurePort(persistence).setApprovalWorkflowActive({ctx,commandId:randomUUID(),idempotencyKey:idemKey,requestHash,workflowId,expectedVersion:payload.expected_version,active:true,nowUtcIso:clock.nowUtcIso(),meta});
    return c.json(res.body,res.statusCode);
  });
  app.post("/api/v1/entities/:aeId/approval-workflows/:workflowId/deactivate", async (c) => {
    const meta=buildMeta(c); const aeId=assertUuidParam(c.req.param("aeId"),"aeId"); const workflowId=assertUuidParam(c.req.param("workflowId"),"workflowId"); const idemKey=requireIdempotencyKeyHeader(c);
    const ctx=await authenticateAndResolveContext({authorizationHeader:c.req.header("Authorization"),accountingEntityId:aeId,tokenVerifier,membershipStore});
    assertPermission(ctx.actor.role_code,"approval_workflow.deactivate");
    const raw=await c.req.json().catch(()=>null); const payload=parseStrictBody(raw,ApprovalWorkflowVersionPayloadSchema,"deactivate approval workflow");
    const {requestHash}=computeCanonicalRequestHash({method:c.req.method,path:c.req.path,accountingEntityId:aeId,payload:raw,expectedVersion:payload.expected_version});
    verifyOptionalClientRequestHash(c.req.header("X-Request-Hash"),requestHash);
    const res=await requireV1ClosurePort(persistence).setApprovalWorkflowActive({ctx,commandId:randomUUID(),idempotencyKey:idemKey,requestHash,workflowId,expectedVersion:payload.expected_version,active:false,nowUtcIso:clock.nowUtcIso(),meta});
    return c.json(res.body,res.statusCode);
  });

}
