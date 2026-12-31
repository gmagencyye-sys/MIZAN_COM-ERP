import { ATTACHMENT_TARGET_TABLES } from "./m47-m49-schemas.js";

/** OpenAPI 3.1 paths for M47 Sites and M49 Attachments. */

type Json = Record<string, unknown>;

const uuid = { type: "string", format: "uuid" };
const pathParam = (name: string): Json => ({ name, in: "path", required: true, schema: uuid });
const query = (name: string, schema: Json, required = false): Json => ({ name, in: "query", required, schema });
const writeHeaders: Json[] = [
  { name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 8, maxLength: 128 } },
  { name: "X-Request-Hash", in: "header", required: false, schema: { type: "string", pattern: "^[a-f0-9]{64}$" } },
];

function command(payload: Json, versioned: boolean): Json {
  return {
    required: true,
    content: {
      "application/json": {
        schema: {
          type: "object",
          additionalProperties: false,
          required: ["command_id", "execution_mode", "schema_version", "payload", ...(versioned ? ["expected_version"] : [])],
          properties: {
            command_id: uuid,
            execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] },
            schema_version: { type: "integer", minimum: 1 },
            ...(versioned ? { expected_version: { type: "integer", minimum: 1 } } : {}),
            payload,
          },
        },
      },
    },
  };
}

const object = (properties: Json, required: string[] = []): Json => ({
  type: "object", additionalProperties: false, properties, ...(required.length ? { required } : {}),
});

const siteName = { type: "string", minLength: 1, maxLength: 160 };
const siteCode = { type: "string", minLength: 1, maxLength: 32, pattern: "^[A-Za-z0-9_-]+$" };
const parentSite = { type: ["string", "null"], format: "uuid" };

const responses = (ok: Json): Json => ({
  ...ok,
  "403": { description: "Forbidden" },
  "404": { description: "Not found in this accounting entity" },
  "409": { description: "Version, state, limit or idempotency conflict" },
  "422": { description: "Validation failed" },
});

export function buildSitesAttachmentsPaths(): Json {
  const ae = pathParam("aeId");
  const site = pathParam("siteId");
  const attachment = pathParam("attachmentId");
  const op = (operationId: string, summary: string, parameters: Json[], ok: Json, requestBody?: Json): Json => ({
    operationId,
    summary,
    parameters,
    ...(requestBody ? { requestBody } : {}),
    responses: responses(ok),
  });
  const ok = (description: string): Json => ({ "200": { description } });
  const created = (description: string): Json => ({ "201": { description }, "200": { description: "Idempotent replay" } });
  const binary = { schema: { type: "string", format: "binary" } };

  return {
    "/entities/{aeId}/sites": {
      get: op("listSites", "List sites of the entity (M47)", [ae], ok("Sites")),
      post: op("createSite", "Create a site within max_sites (M47)", [ae, ...writeHeaders], created("Site created"),
        command(object({
          code: { type: "string", minLength: 1, maxLength: 32, pattern: "^[A-Za-z0-9_-]+$" },
          display_name: siteName,
          parent_site_id: parentSite,
          is_main: { type: "boolean" },
        }, ["code", "display_name"]), false)),
    },
    "/entities/{aeId}/sites/{siteId}": {
      patch: op("updateSite", "Update a site or move the main flag to it (M47)", [ae, site, ...writeHeaders], ok("Site updated"),
        command({ ...object({ code: siteCode, display_name: siteName, parent_site_id: parentSite, is_active: { type: "boolean", enum: [true] }, is_main: { type: "boolean", enum: [true] } }), minProperties: 1 }, true)),
    },
    "/entities/{aeId}/sites/{siteId}/deactivate": {
      post: op("deactivateSite", "Deactivate a site without open dependencies (M47)", [ae, site, ...writeHeaders],
        ok("Site deactivated"), command(object({}), true)),
    },
    "/entities/{aeId}/attachments": {
      get: op("listAttachments", "List attachments of readable targets with storage usage (M49)", [
        ae,
        query("target_table", { type: "string", enum: [...ATTACHMENT_TARGET_TABLES] }),
        query("target_id", uuid),
        query("status", { type: "string", enum: ["active", "archived", "purge_pending", "purged"] }),
      ], ok("Attachments and storage usage")),
      post: op("uploadAttachment", "Upload a PDF, JPEG, PNG or WebP of at most 10485760 bytes as a raw body (M49)", [
        ae,
        query("target_table", { type: "string", enum: [...ATTACHMENT_TARGET_TABLES] }, true),
        query("target_id", uuid, true),
        query("file_name", { type: "string", minLength: 1, maxLength: 200 }, true),
        ...writeHeaders,
      ], created("Attachment stored"), {
        required: true,
        content: { "application/pdf": binary, "image/jpeg": binary, "image/png": binary, "image/webp": binary },
      }),
    },
    "/entities/{aeId}/attachments/{attachmentId}/content": {
      get: op("downloadAttachment", "Authenticated download with no-store and nosniff (M49)", [ae, attachment], ok("File bytes")),
    },
    "/entities/{aeId}/attachments/{attachmentId}/archive": {
      post: op("archiveAttachment", "Logically delete an attachment; no storage is reclaimed (M49)", [ae, attachment, ...writeHeaders],
        ok("Attachment archived"), command(object({}), true)),
    },
    "/entities/{aeId}/attachments/{attachmentId}/purge": {
      post: op("purgeAttachment", "Destroy the file of an archived attachment (or resume a purge_pending attachment) and reclaim storage once, owner or admin (M49)",
        [ae, attachment, ...writeHeaders], ok("Attachment purged"),
        command(object({ immediate: { type: "boolean" } }, ["immediate"]), true)),
    },
    "/entities/{aeId}/attachments/{attachmentId}/purge/cancel": {
      post: op("cancelAttachmentPurge", "Cancel a pending attachment purge before physical deletion starts, owner or admin (M49)",
        [ae, attachment, ...writeHeaders], ok("Attachment purge cancelled"),
        command(object({}), true)),
    },
  };
}
