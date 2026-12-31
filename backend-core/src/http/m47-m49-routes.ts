import { randomUUID } from "node:crypto";
import type { Context, Hono } from "hono";
import type { z } from "zod";
import { assertNoSpoofedAttributionFields } from "../contracts/attribution.js";
import { computeCanonicalRequestHash, verifyOptionalClientRequestHash } from "../contracts/canonical-hash.js";
import { createCommandEnvelopeSchema } from "../contracts/command-envelope.js";
import { MizanApiError, type ResponseMeta } from "../contracts/error-catalog.js";
import {
  ArchiveAttachmentPayloadSchema,
  ATTACHMENT_TARGET_READ_PERMISSION,
  ATTACHMENT_TARGET_TABLES,
  CancelAttachmentPurgePayloadSchema,
  CreateSitePayloadSchema,
  DeactivateSitePayloadSchema,
  PurgeAttachmentPayloadSchema,
  UpdateSitePayloadSchema,
  UploadAttachmentQuerySchema,
  type AttachmentTargetTable,
} from "../contracts/m47-m49-schemas.js";
import type { MizanSitesAttachmentsPort } from "../db/m47-m49-port.js";
import type { MizanPersistencePort } from "../db/persistence-port.js";
import {
  buildSafePrivateStorageKey,
  validateAttachmentUpload,
  type PrivateMediaStoragePort,
} from "../security/media-validator.js";
import { assertPermission, hasPermission } from "../security/permissions.js";
import {
  authenticateAndResolveContext,
  type MembershipStore,
  type TokenVerifier,
  type TrustedRequestContext,
} from "../security/trusted-context.js";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function invalid(path: string, message: string): MizanApiError {
  return new MizanApiError("VALIDATION_FAILED", message, { field_errors: [{ path, code: "INVALID", message }] });
}

function uuidParam(c: Context, name: string): string {
  const value = c.req.param(name) ?? "";
  if (!UUID_REGEX.test(value)) throw invalid(`param.${name}`, `Invalid UUID path parameter '${name}'.`);
  return value;
}

export function registerSitesAttachmentsRoutes(deps: {
  readonly app: Hono;
  readonly tokenVerifier: TokenVerifier;
  readonly membershipStore: MembershipStore;
  readonly persistence: MizanPersistencePort;
  readonly mediaStorage: PrivateMediaStoragePort;
  readonly buildMeta: (c: Context) => ResponseMeta;
  readonly requireIdempotencyKeyHeader: (c: Context) => string;
}): void {
  const { app, tokenVerifier, membershipStore, persistence, mediaStorage, buildMeta, requireIdempotencyKeyHeader } = deps;

  async function auth(c: Context, permission: string) {
    const aeId = uuidParam(c, "aeId");
    const ctx = await authenticateAndResolveContext({
      authorizationHeader: c.req.header("Authorization"),
      accountingEntityId: aeId,
      tokenVerifier,
      membershipStore,
    });
    assertPermission(ctx.actor.role_code, permission);
    const port: MizanSitesAttachmentsPort | undefined = persistence.sitesAttachments;
    if (!port) {
      throw new MizanApiError("DEPENDENCY_UNAVAILABLE", "Sites & Attachments persistence port is not configured.");
    }
    return { aeId, ctx, port };
  }

  async function command<TSchema extends z.ZodTypeAny>(
    c: Context,
    schema: TSchema,
    method: "POST" | "PATCH",
    path: string,
    aeId: string,
    requireVersion: boolean
  ) {
    const idempotencyKey = requireIdempotencyKeyHeader(c);
    const rawBody: unknown = await c.req.json().catch(() => null);
    assertNoSpoofedAttributionFields(rawBody);
    const parsed = createCommandEnvelopeSchema(schema).safeParse(rawBody);
    if (!parsed.success) {
      throw new MizanApiError("VALIDATION_FAILED", "Invalid command envelope.", {
        field_errors: parsed.error.issues.map((i) => ({ path: i.path.map(String).join("."), code: i.code, message: i.message })),
      });
    }
    const env = parsed.data as { execution_mode: string; expected_version?: number; payload: z.infer<TSchema> };
    if (env.execution_mode !== "CLOUD_LINKED_ONLINE_CENTRAL") {
      throw new MizanApiError("CONFLICT", "Sites and attachments are online-only.", {
        conflict_reason: "OFFLINE_DRAFT_AUTO_POST_FORBIDDEN",
      });
    }
    if (requireVersion && env.expected_version === undefined) {
      throw invalid("expected_version", "expected_version is mandatory.");
    }
    const { requestHash } = computeCanonicalRequestHash({
      method,
      path,
      accountingEntityId: aeId,
      payload: (rawBody as { payload: unknown }).payload,
      ...(env.expected_version !== undefined ? { expectedVersion: env.expected_version } : {}),
    });
    verifyOptionalClientRequestHash(c.req.header("X-Request-Hash"), requestHash);
    return { idempotencyKey, requestHash, payload: env.payload, expectedVersion: env.expected_version ?? 0 };
  }

  const readableTables = (ctx: TrustedRequestContext): AttachmentTargetTable[] =>
    ATTACHMENT_TARGET_TABLES.filter((t) => hasPermission(ctx.actor.role_code, ATTACHMENT_TARGET_READ_PERMISSION[t]));

  // --- M47 Sites ---
  app.get("/api/v1/entities/:aeId/sites", async (c) => {
    const meta = buildMeta(c);
    const { ctx, port } = await auth(c, "site.read");
    return c.json({ ok: true, data: { sites: await port.listSites(ctx) }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/sites", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await auth(c, "site.create");
    const cmd = await command(c, CreateSitePayloadSchema, "POST", `/api/v1/entities/${aeId}/sites`, aeId, false);
    const r = await port.createSite({ ctx, requestId: meta.request_id, ...cmd });
    return c.json({ ok: true, data: { site: r.site }, meta }, r.created ? 201 : 200);
  });

  app.patch("/api/v1/entities/:aeId/sites/:siteId", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await auth(c, "site.update");
    const siteId = uuidParam(c, "siteId");
    const cmd = await command(c, UpdateSitePayloadSchema, "PATCH", `/api/v1/entities/${aeId}/sites/${siteId}`, aeId, true);
    const site = await port.updateSite({ ctx, requestId: meta.request_id, siteId, ...cmd });
    return c.json({ ok: true, data: { site }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/sites/:siteId/deactivate", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await auth(c, "site.deactivate");
    const siteId = uuidParam(c, "siteId");
    const path = `/api/v1/entities/${aeId}/sites/${siteId}/deactivate`;
    const cmd = await command(c, DeactivateSitePayloadSchema, "POST", path, aeId, true);
    const site = await port.deactivateSite({ ctx, requestId: meta.request_id, siteId, ...cmd });
    return c.json({ ok: true, data: { site }, meta }, 200);
  });

  // --- M49 Attachments ---
  app.get("/api/v1/entities/:aeId/attachments", async (c) => {
    const meta = buildMeta(c);
    const { ctx, port } = await auth(c, "attachment.read");
    const targetTable = c.req.query("target_table");
    const targetId = c.req.query("target_id");
    const status = c.req.query("status");
    let tables = readableTables(ctx);
    if (targetTable) {
      const table = ATTACHMENT_TARGET_TABLES.find((t) => t === targetTable);
      if (!table) throw invalid("query.target_table", "Unsupported target_table.");
      assertPermission(ctx.actor.role_code, ATTACHMENT_TARGET_READ_PERMISSION[table]);
      tables = [table];
    }
    if (targetId && !UUID_REGEX.test(targetId)) throw invalid("query.target_id", "Invalid target_id.");
    if (status && status !== "active" && status !== "archived" && status !== "purge_pending" && status !== "purged") {
      throw invalid("query.status", "Invalid status.");
    }
    const data = await port.listAttachments({
      ctx,
      readableTables: tables,
      ...(targetId ? { targetId } : {}),
      ...(status ? { status: status as "active" | "archived" | "purge_pending" | "purged" } : {}),
    });
    return c.json({ ok: true, data, meta }, 200);
  });

  // Raw binary body: a 10 MiB file does not fit the server ceiling once base64-encoded.
  app.post("/api/v1/entities/:aeId/attachments", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await auth(c, "attachment.upload");
    const idempotencyKey = requireIdempotencyKeyHeader(c);
    const parsed = UploadAttachmentQuerySchema.safeParse(c.req.query());
    if (!parsed.success) throw invalid("query", "Invalid attachment upload parameters.");
    const q = parsed.data;
    assertPermission(ctx.actor.role_code, ATTACHMENT_TARGET_READ_PERMISSION[q.target_table]);

    const buffer = Buffer.from(await c.req.arrayBuffer());
    const file = validateAttachmentUpload({
      declaredMimeType: c.req.header("Content-Type")?.split(";")[0]?.trim() ?? "",
      buffer,
    });
    const { requestHash } = computeCanonicalRequestHash({
      method: "POST",
      path: `/api/v1/entities/${aeId}/attachments`,
      accountingEntityId: aeId,
      payload: { ...q, sha256_hex: file.sha256Hex },
    });
    verifyOptionalClientRequestHash(c.req.header("X-Request-Hash"), requestHash);

    const attachmentId = randomUUID();
    const storageKey = buildSafePrivateStorageKey({
      scopeType: "attachment",
      ownerScopeId: aeId,
      assetId: attachmentId,
      extension: file.extension,
    });
    const r = await port.uploadAttachment({
      ctx,
      requestId: meta.request_id,
      idempotencyKey,
      requestHash,
      targetTable: q.target_table,
      targetId: q.target_id,
      // display name only; never used to build a path
      fileName: q.file_name.replace(/[\u0000-\u001f\u007f"\\/]/g, "_"),
      attachmentId,
      storageKey,
      mimeType: file.detectedMimeType,
      sizeBytes: file.sizeBytes,
      sha256Hex: file.sha256Hex,
      writeFile: () => mediaStorage.putObject(storageKey, buffer, file.detectedMimeType),
      removeFile: () => mediaStorage.deleteObject(storageKey),
    });
    return c.json({ ok: true, data: { attachment: r.attachment }, meta }, r.created ? 201 : 200);
  });

  app.get("/api/v1/entities/:aeId/attachments/:attachmentId/content", async (c) => {
    const { ctx, port } = await auth(c, "attachment.read");
    const attachment = await port.getAttachment(ctx, uuidParam(c, "attachmentId"));
    const notFound = new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Attachment not found.", { resource_type: "attachment" });
    if (!attachment || attachment.status === "purged") throw notFound;
    assertPermission(ctx.actor.role_code, ATTACHMENT_TARGET_READ_PERMISSION[attachment.target_table]);
    const binary = await mediaStorage.getObject(attachment.storage_key);
    if (!binary) throw notFound;
    c.header("Content-Type", attachment.mime_type);
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Cache-Control", "no-store");
    c.header(
      "Content-Disposition",
      `attachment; filename="attachment"; filename*=UTF-8''${encodeURIComponent(attachment.file_name).replace(/['()*]/g, "_")}`
    );
    return c.body(new Uint8Array(binary.bytes), 200);
  });

  app.post("/api/v1/entities/:aeId/attachments/:attachmentId/archive", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await auth(c, "attachment.delete");
    const attachmentId = uuidParam(c, "attachmentId");
    const path = `/api/v1/entities/${aeId}/attachments/${attachmentId}/archive`;
    const cmd = await command(c, ArchiveAttachmentPayloadSchema, "POST", path, aeId, true);
    const current = await port.getAttachment(ctx, attachmentId);
    if (current) assertPermission(ctx.actor.role_code, ATTACHMENT_TARGET_READ_PERMISSION[current.target_table]);
    const attachment = await port.archiveAttachment({ ctx, requestId: meta.request_id, attachmentId, ...cmd });
    return c.json({ ok: true, data: { attachment }, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/attachments/:attachmentId/purge", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await auth(c, "attachment.delete");
    if (ctx.actor.role_code !== "owner" && ctx.actor.role_code !== "admin") {
      throw new MizanApiError("FORBIDDEN", "Only owner or admin can purge attachments.", { required_action: "attachment.delete" });
    }
    const attachmentId = uuidParam(c, "attachmentId");
    const path = `/api/v1/entities/${aeId}/attachments/${attachmentId}/purge`;
    const cmd = await command(c, PurgeAttachmentPayloadSchema, "POST", path, aeId, true);
    const result = await port.purgeAttachment({
      ctx,
      requestId: meta.request_id,
      attachmentId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      expectedVersion: cmd.expectedVersion,
      immediate: cmd.payload.immediate,
      removeFile: (key) => mediaStorage.deleteObject(key),
    });
    return c.json({ ok: true, data: result, meta }, 200);
  });

  app.post("/api/v1/entities/:aeId/attachments/:attachmentId/purge/cancel", async (c) => {
    const meta = buildMeta(c);
    const { aeId, ctx, port } = await auth(c, "attachment.delete");
    if (ctx.actor.role_code !== "owner" && ctx.actor.role_code !== "admin") {
      throw new MizanApiError("FORBIDDEN", "Only owner or admin can cancel attachment purges.", { required_action: "attachment.delete" });
    }
    const attachmentId = uuidParam(c, "attachmentId");
    const path = `/api/v1/entities/${aeId}/attachments/${attachmentId}/purge/cancel`;
    const cmd = await command(c, CancelAttachmentPurgePayloadSchema, "POST", path, aeId, true);
    const attachment = await port.cancelAttachmentPurge({
      ctx,
      requestId: meta.request_id,
      attachmentId,
      idempotencyKey: cmd.idempotencyKey,
      requestHash: cmd.requestHash,
      expectedVersion: cmd.expectedVersion,
    });
    return c.json({ ok: true, data: { attachment }, meta }, 200);
  });
}
