import type { Context, Hono } from "hono";
import type { z } from "zod";
import { assertNoSpoofedAttributionFields, type ServerClock } from "../contracts/attribution.js";
import { computeCanonicalRequestHash, verifyOptionalClientRequestHash } from "../contracts/canonical-hash.js";
import { createCommandEnvelopeSchema } from "../contracts/command-envelope.js";
import { MizanApiError, type ResponseMeta } from "../contracts/error-catalog.js";
import {
  AccrueRentalInstallmentPayloadSchema,
  ActivateRentalContractPayloadSchema,
  ChangeRentalAssetStatusPayloadSchema,
  CloseRentalContractPayloadSchema,
  CollectRentalDepositPayloadSchema,
  CollectRentalInstallmentPayloadSchema,
  CreateRentalAssetPayloadSchema,
  CreateRentalLeaseContractPayloadSchema,
  SettleRentalDepositPayloadSchema,
  TerminateRentalContractPayloadSchema,
  UpdateDraftRentalContractPayloadSchema,
  UpdateRentalAssetPayloadSchema,
  WaiveRentalInstallmentPayloadSchema,
  CreateRentalMaintenanceRecordPayloadSchema,
  UpdateRentalMaintenanceRecordPayloadSchema,
} from "../contracts/rental-leases-schemas.js";
import type { MizanPersistencePort } from "../db/persistence-port.js";
import type { MizanRentalLeasesPersistencePort } from "../db/rental-leases-port.js";
import { assertPermission, hasPermission } from "../security/permissions.js";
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

function requireRentalLeasesPort(persistence: MizanPersistencePort): MizanRentalLeasesPersistencePort {
  if (!persistence.rentalLeases) {
    throw new MizanApiError("DEPENDENCY_UNAVAILABLE", "Rental leases PostgreSQL persistence port is not configured.");
  }
  return persistence.rentalLeases;
}

async function parseRentalCommand<TSchema extends z.ZodTypeAny>(params: {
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
      "Rental lease operations are online-only and require CLOUD_LINKED_ONLINE_CENTRAL.",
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

export function registerRentalLeasesRoutes(deps: {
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
    return { aeId, ctx, rentals: requireRentalLeasesPort(persistence) };
  }

  // --- Rental Assets ---
  app.get("/api/v1/entities/:aeId/rental-assets", async (c) => {
    const meta = buildMeta(c);
    const { ctx, rentals } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "fixed_asset.read");
    const status = c.req.query("status");
    if (status && !["available", "leased", "maintenance", "retired"].includes(status)) {
      throw new MizanApiError("VALIDATION_FAILED", `Invalid rental asset status filter '${status}'.`);
    }
    const items = await rentals.listRentalAssets({ ctx, ...(status ? { status } : {}) });
    return c.json({ ok: true, data: { items }, meta }, 200);
  });

  app.get("/api/v1/entities/:aeId/rental-assets/:assetId", async (c) => {
    const meta = buildMeta(c);
    const assetId = assertUuidParam(c.req.param("assetId") ?? "", "assetId");
    const { ctx, rentals } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "fixed_asset.read");
    const asset = await rentals.getRentalAsset({ ctx, assetId });
    if (!asset) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental asset not found.");
    return c.json({ ok: true, data: asset, meta }, 200);
  });

  app.get("/api/v1/entities/:aeId/rental-assets/:assetId/profitability", async (c) => {
    const meta = buildMeta(c);
    const assetId = assertUuidParam(c.req.param("assetId") ?? "", "assetId");
    const { ctx, rentals } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "fixed_asset.read");
    const summary = await rentals.getRentalAssetProfitability({ ctx, assetId });
    if (!summary) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental asset not found.");
    return c.json({ ok: true, data: summary, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/rental-assets", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, rentals } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "fixed_asset.create");
    const cmd = await parseRentalCommand({
      c,
      schema: CreateRentalAssetPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/rental-assets`,
      aeId,
      label: "create rental asset",
      requireIdempotencyKeyHeader,
    });
    const result = await rentals.createRentalAsset({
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

  app.patch("/api/v1/entities/:aeId/rental-assets/:assetId", async (c) => {
    const meta = buildMeta(c);
    const assetId = assertUuidParam(c.req.param("assetId") ?? "", "assetId");
    const { aeId, ctx, rentals } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "fixed_asset.update");
    const cmd = await parseRentalCommand({
      c,
      schema: UpdateRentalAssetPayloadSchema,
      method: "PATCH",
      path: `/api/v1/entities/${aeId}/rental-assets/${assetId}`,
      aeId,
      label: "update rental asset",
      requireIdempotencyKeyHeader,
    });
    const result = await rentals.updateRentalAsset({
      ctx,
      assetId,
      commandId: cmd.commandId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(result.body, result.statusCode);
  });

  app.post("/api/v1/entities/:aeId/rental-assets/:assetId/status", async (c) => {
    const meta = buildMeta(c);
    const assetId = assertUuidParam(c.req.param("assetId") ?? "", "assetId");
    const { aeId, ctx, rentals } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "fixed_asset.update");
    const cmd = await parseRentalCommand({
      c,
      schema: ChangeRentalAssetStatusPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/rental-assets/${assetId}/status`,
      aeId,
      label: "change rental asset status",
      requireIdempotencyKeyHeader,
    });
    const result = await rentals.changeRentalAssetStatus({
      ctx,
      assetId,
      commandId: cmd.commandId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(result.body, result.statusCode);
  });

  // --- Rental Contracts ---
  app.get("/api/v1/entities/:aeId/rental-contracts", async (c) => {
    const meta = buildMeta(c);
    const { ctx, rentals } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "fixed_asset.read");
    const status = c.req.query("status");
    if (status && !["draft", "active", "closed", "terminated"].includes(status)) {
      throw new MizanApiError("VALIDATION_FAILED", `Invalid rental contract status filter '${status}'.`);
    }
    const rawDays = c.req.query("expiring_within_days");
    let expiringWithinDays: number | undefined;
    if (rawDays !== undefined) {
      if (!/^\d+$/.test(rawDays)) {
        throw new MizanApiError("VALIDATION_FAILED", "expiring_within_days must be a non-negative integer.");
      }
      expiringWithinDays = Number.parseInt(rawDays, 10);
      if (expiringWithinDays > 3650) {
        throw new MizanApiError("VALIDATION_FAILED", "expiring_within_days cannot exceed 3650.");
      }
    }
    const overdueOnly = c.req.query("overdue_only") === "true";
    const items = await rentals.listRentalContracts({
      ctx,
      ...(status ? { status } : {}),
      ...(expiringWithinDays !== undefined ? { expiringWithinDays } : {}),
      overdueOnly,
    });
    return c.json({ ok: true, data: { items }, meta }, 200);
  });


  // --- Contract maintenance log and operational expenses (M39 P2) ---
  app.get("/api/v1/entities/:aeId/rental-contracts/:contractId/maintenance-records", async (c) => {
    const meta = buildMeta(c);
    const contractId = assertUuidParam(c.req.param("contractId") ?? "", "contractId");
    const { ctx, rentals } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "fixed_asset.read");
    const items = await rentals.listRentalMaintenanceRecords({ ctx, contractId });
    return c.json({ ok: true, data: { items }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/rental-contracts/:contractId/maintenance-records", async (c) => {
    const meta = buildMeta(c);
    const contractId = assertUuidParam(c.req.param("contractId") ?? "", "contractId");
    const { aeId, ctx, rentals } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "fixed_asset.update");
    const cmd = await parseRentalCommand({
      c,
      schema: CreateRentalMaintenanceRecordPayloadSchema,
      method: "POST",
      path: \`/api/v1/entities/\${aeId}/rental-contracts/\${contractId}/maintenance-records\`,
      aeId,
      label: "create rental maintenance record",
      requireIdempotencyKeyHeader,
    });
    const result = await rentals.createRentalMaintenanceRecord({
      ctx, contractId, commandId: cmd.commandId, idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash, payload: cmd.payload, nowUtcIso: clock.nowUtcIso(), meta,
    });
    return c.json(result.body, result.statusCode);
  });

  app.patch("/api/v1/entities/:aeId/rental-contracts/:contractId/maintenance-records/:recordId", async (c) => {
    const meta = buildMeta(c);
    const contractId = assertUuidParam(c.req.param("contractId") ?? "", "contractId");
    const recordId = assertUuidParam(c.req.param("recordId") ?? "", "recordId");
    const { aeId, ctx, rentals } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "fixed_asset.update");
    const cmd = await parseRentalCommand({
      c,
      schema: UpdateRentalMaintenanceRecordPayloadSchema,
      method: "PATCH",
      path: \`/api/v1/entities/\${aeId}/rental-contracts/\${contractId}/maintenance-records/\${recordId}\`,
      aeId,
      label: "update rental maintenance record",
      requireIdempotencyKeyHeader,
    });
    const result = await rentals.updateRentalMaintenanceRecord({
      ctx, contractId, recordId, commandId: cmd.commandId, idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash, payload: cmd.payload, nowUtcIso: clock.nowUtcIso(), meta,
    });
    return c.json(result.body, result.statusCode);
  });

  app.get("/api/v1/entities/:aeId/rental-contracts/:contractId", async (c) => {
    const meta = buildMeta(c);
    const contractId = assertUuidParam(c.req.param("contractId") ?? "", "contractId");
    const { ctx, rentals } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "fixed_asset.read");
    const contract = await rentals.getRentalContract({ ctx, contractId });
    if (!contract) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Rental contract not found.");
    return c.json({ ok: true, data: contract, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/rental-contracts", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, rentals } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "journal_draft.create");
    const cmd = await parseRentalCommand({
      c,
      schema: CreateRentalLeaseContractPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/rental-contracts`,
      aeId,
      label: "create rental contract",
      requireIdempotencyKeyHeader,
    });
    const result = await rentals.createRentalContract({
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

  app.patch("/api/v1/entities/:aeId/rental-contracts/:contractId", async (c) => {
    const meta = buildMeta(c);
    const contractId = assertUuidParam(c.req.param("contractId") ?? "", "contractId");
    const { aeId, ctx, rentals } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "journal_draft.update");
    const cmd = await parseRentalCommand({
      c,
      schema: UpdateDraftRentalContractPayloadSchema,
      method: "PATCH",
      path: `/api/v1/entities/${aeId}/rental-contracts/${contractId}`,
      aeId,
      label: "update draft rental contract",
      requireIdempotencyKeyHeader,
    });
    const result = await rentals.updateDraftRentalContract({
      ctx,
      contractId,
      commandId: cmd.commandId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(result.body, result.statusCode);
  });

  app.post("/api/v1/entities/:aeId/rental-contracts/:contractId/activate", async (c) => {
    const meta = buildMeta(c);
    const contractId = assertUuidParam(c.req.param("contractId") ?? "", "contractId");
    const { aeId, ctx, rentals } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "approval.approve");
    const cmd = await parseRentalCommand({
      c,
      schema: ActivateRentalContractPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/rental-contracts/${contractId}/activate`,
      aeId,
      label: "activate rental contract",
      requireIdempotencyKeyHeader,
    });
    const result = await rentals.activateRentalContract({
      ctx,
      contractId,
      commandId: cmd.commandId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(result.body, result.statusCode);
  });

  app.post("/api/v1/entities/:aeId/rental-contracts/:contractId/deposit/collect", async (c) => {
    const meta = buildMeta(c);
    const contractId = assertUuidParam(c.req.param("contractId") ?? "", "contractId");
    const { aeId, ctx, rentals } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "cash_receipt.post");
    const cmd = await parseRentalCommand({
      c,
      schema: CollectRentalDepositPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/rental-contracts/${contractId}/deposit/collect`,
      aeId,
      label: "collect rental security deposit",
      requireIdempotencyKeyHeader,
    });
    const result = await rentals.collectRentalDeposit({
      ctx,
      contractId,
      commandId: cmd.commandId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(result.body, result.statusCode);
  });

  app.post("/api/v1/entities/:aeId/rental-contracts/:contractId/deposit/settle", async (c) => {
    const meta = buildMeta(c);
    const contractId = assertUuidParam(c.req.param("contractId") ?? "", "contractId");
    const { aeId, ctx, rentals } = await authEntity(c);
    if (!hasPermission(ctx.actor.role_code, "payment.post") && !hasPermission(ctx.actor.role_code, "journal_entry.post")) {
      assertPermission(ctx.actor.role_code, "payment.post");
    }
    const cmd = await parseRentalCommand({
      c,
      schema: SettleRentalDepositPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/rental-contracts/${contractId}/deposit/settle`,
      aeId,
      label: "settle rental security deposit",
      requireIdempotencyKeyHeader,
    });
    if (BigInt(cmd.payload.refund_minor ?? "0") > 0n) {
      assertPermission(ctx.actor.role_code, "payment.post");
    }
    if (BigInt(cmd.payload.forfeit_minor ?? "0") > 0n) {
      assertPermission(ctx.actor.role_code, "journal_entry.post");
    }
    const result = await rentals.settleRentalDeposit({
      ctx,
      contractId,
      commandId: cmd.commandId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(result.body, result.statusCode);
  });

  app.post("/api/v1/entities/:aeId/rental-contracts/:contractId/close", async (c) => {
    const meta = buildMeta(c);
    const contractId = assertUuidParam(c.req.param("contractId") ?? "", "contractId");
    const { aeId, ctx, rentals } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "approval.approve");
    const cmd = await parseRentalCommand({
      c,
      schema: CloseRentalContractPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/rental-contracts/${contractId}/close`,
      aeId,
      label: "close rental contract",
      requireIdempotencyKeyHeader,
    });
    const result = await rentals.closeRentalContract({
      ctx,
      contractId,
      commandId: cmd.commandId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(result.body, result.statusCode);
  });

  app.post("/api/v1/entities/:aeId/rental-contracts/:contractId/terminate", async (c) => {
    const meta = buildMeta(c);
    const contractId = assertUuidParam(c.req.param("contractId") ?? "", "contractId");
    const { aeId, ctx, rentals } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "approval.approve");
    const cmd = await parseRentalCommand({
      c,
      schema: TerminateRentalContractPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/rental-contracts/${contractId}/terminate`,
      aeId,
      label: "terminate rental contract",
      requireIdempotencyKeyHeader,
    });
    const result = await rentals.terminateRentalContract({
      ctx,
      contractId,
      commandId: cmd.commandId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(result.body, result.statusCode);
  });

  // --- Rental Installments ---
  app.post("/api/v1/entities/:aeId/rental-contracts/:contractId/installments/:installmentId/accrue", async (c) => {
    const meta = buildMeta(c);
    const contractId = assertUuidParam(c.req.param("contractId") ?? "", "contractId");
    const installmentId = assertUuidParam(c.req.param("installmentId") ?? "", "installmentId");
    const { aeId, ctx, rentals } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "journal_entry.post");
    const cmd = await parseRentalCommand({
      c,
      schema: AccrueRentalInstallmentPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/rental-contracts/${contractId}/installments/${installmentId}/accrue`,
      aeId,
      label: "accrue rental installment",
      requireIdempotencyKeyHeader,
    });
    const result = await rentals.accrueRentalInstallment({
      ctx,
      contractId,
      installmentId,
      commandId: cmd.commandId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(result.body, result.statusCode);
  });

  app.post("/api/v1/entities/:aeId/rental-contracts/:contractId/installments/:installmentId/collect", async (c) => {
    const meta = buildMeta(c);
    const contractId = assertUuidParam(c.req.param("contractId") ?? "", "contractId");
    const installmentId = assertUuidParam(c.req.param("installmentId") ?? "", "installmentId");
    const { aeId, ctx, rentals } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "cash_receipt.post");
    const cmd = await parseRentalCommand({
      c,
      schema: CollectRentalInstallmentPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/rental-contracts/${contractId}/installments/${installmentId}/collect`,
      aeId,
      label: "collect rental installment",
      requireIdempotencyKeyHeader,
    });
    const result = await rentals.collectRentalInstallment({
      ctx,
      contractId,
      installmentId,
      commandId: cmd.commandId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(result.body, result.statusCode);
  });

  app.post("/api/v1/entities/:aeId/rental-contracts/:contractId/installments/:installmentId/waive", async (c) => {
    const meta = buildMeta(c);
    const contractId = assertUuidParam(c.req.param("contractId") ?? "", "contractId");
    const installmentId = assertUuidParam(c.req.param("installmentId") ?? "", "installmentId");
    const { aeId, ctx, rentals } = await authEntity(c);
    assertPermission(ctx.actor.role_code, "approval.approve");
    const cmd = await parseRentalCommand({
      c,
      schema: WaiveRentalInstallmentPayloadSchema,
      method: "POST",
      path: `/api/v1/entities/${aeId}/rental-contracts/${contractId}/installments/${installmentId}/waive`,
      aeId,
      label: "waive rental installment",
      requireIdempotencyKeyHeader,
    });
    const result = await rentals.waiveRentalInstallment({
      ctx,
      contractId,
      installmentId,
      commandId: cmd.commandId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      payload: cmd.payload,
      nowUtcIso: clock.nowUtcIso(),
      meta,
    });
    return c.json(result.body, result.statusCode);
  });
}
