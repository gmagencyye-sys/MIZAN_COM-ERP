import { ERROR_CATALOG } from "./error-catalog.js";

/**
 * MIZAN ERP — Deterministic OpenAPI 3.1.0 Specification Generator
 *
 * Enforces CON-08 canonical paths (forbids ambiguous /receipts, /returns, /audit),
 * documents all 17 canonical error responses, Firebase Bearer authentication,
 * Idempotency-Key header contract, and Owner Decision 3 DocumentAttribution schema.
 */

export const FORBIDDEN_AMBIGUOUS_PATHS = ["/receipts", "/returns", "/audit"] as const;

export function buildMizanOpenApi31Document(): Record<string, unknown> {
  const errorCodes = Object.keys(ERROR_CATALOG);

  const standardErrorResponses = {
    "401": { description: "UNAUTHENTICATED — Missing, invalid, revoked, or anonymous Firebase ID token." },
    "403": { description: "FORBIDDEN / DEVICE_REVOKED — Live DB membership or RBAC permission denied." },
    "404": { description: "NOT_FOUND_OR_FORBIDDEN — Resource does not exist within tenant boundary." },
    "409": {
      description:
        "CONFLICT / STALE_VERSION / IDEMPOTENCY_CONFLICT / PERIOD_CLOSED / STOCK_UNAVAILABLE / APPROVAL_REQUIRED.",
    },
    "422": { description: "VALIDATION_FAILED / CURSOR_INVALID / MATCH_TOLERANCE_EXCEEDED." },
    "429": { description: "RATE_LIMITED — Retry-After header present." },
    "500": { description: "INTERNAL — Sanitized server error with correlation_id." },
    "503": { description: "QUOTA_EXCEEDED / DEPENDENCY_UNAVAILABLE." },
  };

  const idempotencyHeaderParam = {
    name: "Idempotency-Key",
    in: "header",
    required: true,
    schema: { type: "string", minLength: 8, maxLength: 128 },
    description:
      "Sole source of truth for financial idempotency. Duplicating inside payload is rejected with 422 VALIDATION_FAILED.",
  };

  const aeIdParam = {
    name: "ae_id",
    in: "path",
    required: true,
    schema: { type: "string", format: "uuid" },
  };

  const doc: Record<string, unknown> = {
    openapi: "3.1.0",
    info: {
      title: "MIZAN ERP Unified REST API (ADR-023)",
      version: "2.1.0-v1-core",
      description:
        "Authoritative REST contract shared by Android (Cloud-Linked) and Web (React/TS Online-Only) over Node.js/Hono + PostgreSQL. Enforces 187 canonical RBAC permissions (OD-2026-12-13-05), pure financial Debit Notes (AP reduction without item_id), fail-closed Subledger-to-GL reconciliation, signed 64-bit integer minor-unit strings (never floats), and server-derived DocumentAttribution metadata (OD-2026-12-13-03).",
    },
    servers: [{ url: "/api/v1", description: "Unified API v1 Base Path" }],
    security: [{ FirebaseBearerAuth: [] }],
    paths: {
      "/health": {
        get: {
          operationId: "getHealth",
          security: [],
          summary: "Service liveness probe (no secrets exposed)",
          responses: {
            "200": { description: "Healthy" },
          },
        },
      },
      "/openapi.json": {
        get: {
          operationId: "getOpenApiSpec",
          security: [],
          summary: "Authoritative OpenAPI 3.1.0 specification matching live runtime routes 1:1",
          responses: {
            "200": { description: "OpenAPI 3.1.0 JSON document" },
          },
        },
      },
      "/entities/{ae_id}/idempotency/{key}": {
        get: {
          operationId: "getIdempotencyRecord",
          summary: "Online ambiguity recovery lookup for a previously submitted Idempotency-Key",
          parameters: [
            aeIdParam,
            { name: "key", in: "path", required: true, schema: { type: "string", minLength: 8, maxLength: 128 } },
          ],
          responses: {
            "200": { description: "Committed idempotency record returned" },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/exchange-rates": {
        post: {
          operationId: "appendExchangeRateRevision",
          summary: "Append a new immutable exchange rate revision (AUD-04: Append-Only, no PUT/PATCH/DELETE)",
          parameters: [aeIdParam, idempotencyHeaderParam],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/CommandEnvelope" },
              },
            },
          },
          responses: {
            "201": { description: "Exchange rate revision appended with server DocumentAttribution" },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/exchange-rates/{rate_id}": {
        put: {
          operationId: "rejectExchangeRatePut",
          summary: "Explicitly rejects exchange rate overwrite with HTTP 405 (AUD-04 / OD-2026-12-13-01 Append-Only)",
          parameters: [
            aeIdParam,
            { name: "rate_id", in: "path", required: true, schema: { type: "string", format: "uuid" } },
          ],
          responses: {
            "405": { description: "METHOD_NOT_ALLOWED — exchange_rates is strictly Append-Only; POST a new revision instead." },
          },
        },
        patch: {
          operationId: "rejectExchangeRatePatch",
          summary: "Explicitly rejects exchange rate patch with HTTP 405 (AUD-04 / OD-2026-12-13-01 Append-Only)",
          parameters: [
            aeIdParam,
            { name: "rate_id", in: "path", required: true, schema: { type: "string", format: "uuid" } },
          ],
          responses: {
            "405": { description: "METHOD_NOT_ALLOWED — exchange_rates is strictly Append-Only; POST a new revision instead." },
          },
        },
        delete: {
          operationId: "rejectExchangeRateDelete",
          summary: "Explicitly rejects exchange rate deletion with HTTP 405 (AUD-04 / OD-2026-12-13-01 Append-Only)",
          parameters: [
            aeIdParam,
            { name: "rate_id", in: "path", required: true, schema: { type: "string", format: "uuid" } },
          ],
          responses: {
            "405": { description: "METHOD_NOT_ALLOWED — exchange_rates is strictly Append-Only; historical revisions are immutable." },
          },
        },
      },
      "/entities/{ae_id}/journal-entries": {
        post: {
          operationId: "postJournalEntry",
          summary: "Atomically post a balanced double-entry journal entry (Append-Only)",
          parameters: [aeIdParam, idempotencyHeaderParam],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/CommandEnvelope" },
              },
            },
          },
          responses: {
            "201": { description: "Journal entry posted (CLOUD_POSTED)" },
            "200": { description: "Idempotent replay returned" },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/journal-entries/{entry_id}/reverse": {
        post: {
          operationId: "reverseJournalEntry",
          summary: "Create a unique exact sign-inverted reversal entry preserving historical rates",
          parameters: [
            aeIdParam,
            { name: "entry_id", in: "path", required: true, schema: { type: "string", format: "uuid" } },
            idempotencyHeaderParam,
          ],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/CommandEnvelope" },
              },
            },
          },
          responses: {
            "201": { description: "Reversal entry posted (CLOUD_POSTED)" },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/sales-invoices": {
        post: {
          operationId: "createSalesInvoice",
          summary: "Create sales invoice with mandatory server-derived DocumentAttribution (OD-2026-12-13-03)",
          parameters: [aeIdParam, idempotencyHeaderParam],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/CommandEnvelope" },
              },
            },
          },
          responses: {
            "201": { description: "Sales invoice recorded with server DocumentAttribution and projected fields" },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/audit-events": {
        get: {
          operationId: "listAuditEvents",
          summary: "Canonical CON-08 append-only audit log query (backed exclusively by audit_logs)",
          parameters: [aeIdParam],
          responses: { "200": { description: "Audit events page" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/ai/financial-advisor": {
        post: {
          operationId: "aiFinancialAdvisor",
          summary: "Server-only Gemini advisor (CON-07: read-only, behind AiPrivacySanitizer & ai.advisor.read)",
          parameters: [aeIdParam],
          responses: { "200": { description: "Advisory response" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/ai/invoice-draft-extract": {
        post: {
          operationId: "aiInvoiceDraftExtract",
          summary: "Server-only Gemini draft extraction (CON-07: human-review draft only, NEVER auto-posts)",
          parameters: [aeIdParam],
          responses: { "200": { description: "Extracted draft proposal" }, ...standardErrorResponses },
        },
      },
      "/profile/avatar": {
        put: {
          operationId: "uploadProfileAvatar",
          summary: "Upload authenticated user's own profile avatar (OD-2026-12-13-04: JPEG/PNG/WEBP <= 5 MiB, magic-byte verified)",
          responses: {
            "200": { description: "Profile avatar stored privately with verified metadata" },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/logo": {
        put: {
          operationId: "uploadEntityLogo",
          summary: "Upload company/accounting entity/site logo (OD-2026-12-13-04: Owner/Admin entity.logo.write only)",
          parameters: [aeIdParam],
          responses: {
            "200": { description: "Entity logo stored privately under FORCE RLS" },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/media-assets/{asset_id}": {
        get: {
          operationId: "getPrivateMediaAsset",
          summary: "Fetch private media asset metadata/content behind active membership & RLS (never public URLs)",
          parameters: [
            aeIdParam,
            { name: "asset_id", in: "path", required: true, schema: { type: "string", format: "uuid" } },
          ],
          responses: {
            "200": { description: "Authorized private media asset returned" },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/debit-notes": {
        post: {
          operationId: "postDebitNote",
          summary: "Post pure financial Debit Note reducing AP (NO item_id permitted; atomic double-entry GL + AP subledger; enforces canonical M17 permission purchase_return.post within 187-key catalog)",
          parameters: [aeIdParam, idempotencyHeaderParam],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/CommandEnvelope" },
              },
            },
          },
          responses: {
            "201": { description: "Debit note posted (CLOUD_POSTED)" },
            "200": { description: "Idempotent replay returned" },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/reconciliation/subledger-to-gl": {
        get: {
          operationId: "getSubledgerToGlReconciliation",
          summary: "Fail-closed AR/AP/Inventory/Cash Subledger-to-GL reconciliation (never fabricates zero balances when unmapped)",
          parameters: [
            aeIdParam,
            { name: "strict", in: "query", required: false, schema: { type: "boolean" } },
          ],
          responses: {
            "200": { description: "Reconciliation report with explicit RECONCILED or UNRECONCILED_FAIL_CLOSED status" },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/reports/trial-balance": {
        get: {
          operationId: "getTrialBalance",
          summary: "Live Trial Balance from PostgreSQL security_invoker=true v_trial_balance view",
          parameters: [aeIdParam],
          responses: {
            "200": { description: "Trial balance rows" },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/rbac/catalog": {
        get: {
          operationId: "getRbacCatalog",
          summary: "Authoritative 187-permission RBAC catalog (OD-2026-12-13-05) and live role grants",
          parameters: [aeIdParam],
          responses: {
            "200": { description: "187-permission catalog and actor role permissions" },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/modules/v1-manifest": {
        get: {
          operationId: "getV1ModuleManifest",
          summary: "Authoritative 33-module V1.0 registry annotated with live RBAC access for the authenticated actor",
          parameters: [aeIdParam],
          responses: {
            "200": { description: "33-module V1.0 manifest" },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/modules/catalog": {
        get: {
          operationId: "getFull60ModuleCatalog",
          summary: "Full 60-module MIZAN ERP enterprise registry (V1.0 33 + V1.1 8 + V1.2 9 + V2.0 10) annotated with live RBAC access",
          parameters: [
            aeIdParam,
            {
              name: "wave",
              in: "query",
              required: false,
              schema: { type: "string", enum: ["V1.0", "V1.1", "V1.2", "V2.0"] },
            },
          ],
          responses: {
            "200": { description: "60-module enterprise catalog" },
            ...standardErrorResponses,
          },
        },
      },
    },
    components: {
      securitySchemes: {
        FirebaseBearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "Firebase JWT (verified via Firebase Admin SDK checkRevoked=true; anonymous forbidden)",
        },
      },
      schemas: {
        CommandEnvelope: {
          type: "object",
          additionalProperties: false,
          required: ["command_id", "execution_mode", "schema_version", "payload"],
          properties: {
            command_id: { type: "string", format: "uuid" },
            execution_mode: {
              type: "string",
              enum: ["STANDALONE_LOCAL", "CLOUD_LINKED_LOCAL_DRAFT", "CLOUD_LINKED_ONLINE_CENTRAL"],
            },
            local_operation_id: { type: "string", format: "uuid" },
            resource_id: { type: "string", format: "uuid" },
            expected_version: { type: "integer", minimum: 1 },
            base_server_version: { type: "integer", minimum: 1 },
            schema_version: { type: "integer", minimum: 1 },
            payload: { type: "object" },
          },
        },
        DocumentAttribution: {
          type: "object",
          additionalProperties: false,
          required: [
            "document_number",
            "entity",
            "created_by",
            "created_at_utc",
            "updated_by",
            "updated_at_utc",
            "approved_by",
            "approved_at_utc",
          ],
          properties: {
            document_number: { type: "string" },
            entity: {
              type: "object",
              additionalProperties: false,
              required: [
                "accounting_entity_id",
                "accounting_entity_name",
                "legal_entity_id",
                "legal_entity_name",
                "legal_registration_no",
                "tax_registration_no",
                "site_id",
                "site_code",
                "site_name",
                "entity_timezone",
              ],
              properties: {
                accounting_entity_id: { type: "string", format: "uuid" },
                accounting_entity_name: { type: "string" },
                legal_entity_id: { type: ["string", "null"], format: "uuid" },
                legal_entity_name: { type: ["string", "null"] },
                legal_registration_no: { type: ["string", "null"] },
                tax_registration_no: { type: ["string", "null"] },
                site_id: { type: ["string", "null"], format: "uuid" },
                site_code: { type: ["string", "null"] },
                site_name: { type: ["string", "null"] },
                entity_timezone: { type: "string" },
              },
            },
            created_by: { $ref: "#/components/schemas/ActorSnapshot" },
            created_at_utc: { type: "string", format: "date-time" },
            updated_by: { $ref: "#/components/schemas/ActorSnapshot" },
            updated_at_utc: { type: "string", format: "date-time" },
            approved_by: { oneOf: [{ $ref: "#/components/schemas/ActorSnapshot" }, { type: "null" }] },
            approved_at_utc: { type: ["string", "null"], format: "date-time" },
          },
        },
        ActorSnapshot: {
          type: "object",
          additionalProperties: false,
          required: ["user_id", "username", "display_name", "role_code"],
          properties: {
            user_id: { type: "string", format: "uuid" },
            username: { type: "string" },
            display_name: { type: "string" },
            role_code: { type: "string", enum: ["owner", "admin", "accountant", "operator", "viewer"] },
          },
        },
        CanonicalErrorCode: {
          type: "string",
          enum: errorCodes,
        },
      },
    },
  };

  return doc;
}

export function validateOpenApiContractInvariants(doc: Record<string, unknown>): void {
  if (doc["openapi"] !== "3.1.0") {
    throw new Error(`Expected OpenAPI 3.1.0, got ${String(doc["openapi"])}`);
  }
  const paths = doc["paths"] as Record<string, unknown> | undefined;
  if (!paths || Object.keys(paths).length === 0) {
    throw new Error("OpenAPI paths cannot be empty.");
  }
  for (const pathKey of Object.keys(paths)) {
    for (const forbidden of FORBIDDEN_AMBIGUOUS_PATHS) {
      if (pathKey.endsWith(forbidden)) {
        throw new Error(`CON-08 violation: forbidden ambiguous path '${pathKey}' found in OpenAPI spec.`);
      }
    }
  }
}
