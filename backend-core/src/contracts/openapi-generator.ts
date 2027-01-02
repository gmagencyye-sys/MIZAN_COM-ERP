import { SUPPORTED_ISO_4217_CODES } from "../accounting/iso-currencies.js";
import { ERROR_CATALOG } from "./error-catalog.js";
import { APPROVED_NOTIFICATION_CATEGORIES } from "./wave2b-schemas.js";
import { buildSitesAttachmentsPaths } from "./openapi-m47-m49.js";

/**
 * MIZANCOM ERP360 — Deterministic OpenAPI 3.1.0 Specification Generator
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
    "429": {
      description: "RATE_LIMITED — Per-instance rate limit exceeded; inspect positive integer Retry-After header.",
      headers: {
        "Retry-After": {
          description: "Cooldown seconds (positive integer >= 1) until the rate limit window resets.",
          required: true,
          schema: { type: "integer", minimum: 1 },
        },
      },
    },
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

  const requestHashHeaderParam = {
    name: "X-Request-Hash",
    in: "header",
    required: false,
    schema: { type: "string", pattern: "^[a-f0-9]{64}$" },
    description:
      "Optional client-computed canonical requestHash v1 (SHA-256 hex). Verified against server canonical hash; mismatch fails closed with 422 VALIDATION_FAILED.",
  };

  // M50 workflow response envelopes (mirror ApprovalWorkflowOutput).
  const approvalWorkflowSchema = {
    type: "object", additionalProperties: false,
    required: ["id","accounting_entity_id","workflow_code","document_type","min_amount_minor","is_active","version","steps"],
    properties: {
      id: { type: "string", format: "uuid" }, accounting_entity_id: { type: "string", format: "uuid" },
      workflow_code: { type: "string" },
      document_type: { type: "string", enum: ["supplier_invoice","supplier_payment","stock_transfer","expense_claim","depreciation_run","fx_revaluation","remittance_change_request","exchange_rate_proposal"] },
      min_amount_minor: { type: "string", pattern: "^(0|[1-9][0-9]*)$" }, is_active: { type: "boolean" }, version: { type: "integer", minimum: 1 },
      steps: { type: "array", items: { type: "object", additionalProperties: false, required: ["id","step_order","required_role_code"], properties: {
        id: { type: "string", format: "uuid" }, step_order: { type: "integer", minimum: 1 }, required_role_code: { type: "string", enum: ["owner","admin"] } } } },
    },
  };
  const approvalWorkflowContent = (timestampKey: "created_at_utc" | "updated_at_utc") => ({ "application/json": { schema: {
    type: "object", required: ["ok","command_id","request_hash_version","data","meta",timestampKey],
    properties: { ok: { type: "boolean" }, command_id: { type: "string", format: "uuid" }, request_hash_version: { type: "string" },
      data: approvalWorkflowSchema, meta: { type: "object" }, [timestampKey]: { type: "string", format: "date-time" } } } } });
  const approvalWorkflowListContent = { "application/json": { schema: {
    type: "object", required: ["ok","data","meta"], properties: { ok: { type: "boolean" }, meta: { type: "object" },
      data: { type: "object", required: ["accounting_entity_id","items"], properties: {
        accounting_entity_id: { type: "string", format: "uuid" }, items: { type: "array", items: approvalWorkflowSchema } } } } } } };

  const aeIdParam = {
    name: "ae_id",
    in: "path",
    required: true,
    schema: { type: "string", format: "uuid" },
  };

  const uuidPathParam = (name: string) => ({
    name,
    in: "path",
    required: true,
    schema: { type: "string", format: "uuid" },
  });

  const stringPathParam = (name: string) => ({
    name,
    in: "path",
    required: true,
    schema: { type: "string" },
  });

  const commandRequestBody = {
    required: true,
    content: {
      "application/json": {
        schema: { $ref: "#/components/schemas/CommandEnvelope" },
      },
    },
  };
  const expectedVersionCommandRequestBody = {
    required: true,
    content: {
      "application/json": {
        schema: { $ref: "#/components/schemas/ExpectedVersionCommandEnvelope" },
      },
    },
  };
  const cancelWorkOrderCommandRequestBody = {
    required: true,
    content: {
      "application/json": {
        schema: { $ref: "#/components/schemas/CancelWorkOrderCommand" },
      },
    },
  };
  const recordActualCostCommandRequestBody = {
    required: true,
    content: {
      "application/json": {
        schema: { $ref: "#/components/schemas/RecordWorkOrderActualCostCommand" },
      },
    },
  };

  const doc: Record<string, unknown> = {
    openapi: "3.1.0",
    info: {
      title: "MIZANCOM ERP360 Unified REST API (ADR-023)",
      version: "2.1.0-v1-core",
      description:
        "Authoritative REST contract shared by Android (Cloud-Linked) and Web (React/TS Online-Only) over Node.js/Hono + PostgreSQL. Enforces the canonical 257-permission RBAC catalog (OD-2026-12-13-05), pure financial Debit Notes (AP reduction without item_id), fail-closed Subledger-to-GL reconciliation, signed 64-bit integer minor-unit strings (never floats), and server-derived DocumentAttribution metadata (OD-2026-12-13-03).",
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
        get: {
          operationId: "listExchangeRates",
          summary: "List immutable Append-Only exchange rate revisions for the accounting entity",
          parameters: [aeIdParam],
          responses: {
            "200": { description: "Exchange rate revisions list" },
            ...standardErrorResponses,
          },
        },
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
        get: {
          operationId: "listJournalEntries",
          summary: "List and search posted journal entries with pagination and reversal links (M01)",
          parameters: [
            aeIdParam,
            { name: "from_date", in: "query", required: false, schema: { type: "string", format: "date" } },
            { name: "to_date", in: "query", required: false, schema: { type: "string", format: "date" } },
            { name: "fiscal_period_id", in: "query", required: false, schema: { type: "string", format: "uuid" } },
            { name: "document_number", in: "query", required: false, schema: { type: "string" } },
            { name: "search", in: "query", required: false, schema: { type: "string" } },
            { name: "status", in: "query", required: false, schema: { type: "string", enum: ["posted", "reversal", "reversed"] } },
            { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 200, default: 50 } },
            { name: "offset", in: "query", required: false, schema: { type: "integer", minimum: 0, default: 0 } },
          ],
          responses: {
            "200": { description: "Paginated journal register" },
            ...standardErrorResponses,
          },
        },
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
        get: {
          operationId: "listSalesInvoices",
          summary: "List sales invoices for the active accounting entity (optional status filter)",
          parameters: [
            aeIdParam,
            { name: "status", in: "query", required: false, schema: { type: "string", enum: ["draft", "posted", "reversed"] } },
          ],
          responses: {
            "200": { description: "Sales invoices list with RBAC cost/margin projection" },
            ...standardErrorResponses,
          },
        },
        post: {
          operationId: "createSalesInvoice",
          summary: "Create draft sales invoice with mandatory server-derived DocumentAttribution (OD-2026-12-13-03)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: {
            "201": { description: "Draft sales invoice recorded with server DocumentAttribution and projected fields" },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/context": {
        get: {
          operationId: "getEntityContext",
          summary: "Load authoritative entity context (base currency, currencies, periods, taxes, COA, cash/bank accounts, UOMs, actor permissions)",
          parameters: [aeIdParam],
          responses: {
            "200": { description: "Authoritative entity context bootstrap payload" },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/customers": {
        get: {
          operationId: "listCustomers",
          summary: "List customers linked to the accounting entity",
          parameters: [
            aeIdParam,
            { name: "include_inactive", in: "query", required: false, schema: { type: "boolean" } },
          ],
          responses: { "200": { description: "Customer list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createCustomer",
          summary: "Create a customer (workspace party identity + accounting entity party link)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Customer created" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/customers/{customer_id}": {
        get: {
          operationId: "getCustomer",
          summary: "Get a single customer by ID within tenant scope",
          parameters: [aeIdParam, uuidPathParam("customer_id")],
          responses: { "200": { description: "Customer detail" }, ...standardErrorResponses },
        },
        patch: {
          operationId: "updateCustomer",
          summary: "Update a customer with optimistic concurrency (expected_version)",
          parameters: [aeIdParam, uuidPathParam("customer_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Customer updated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/customers/{customer_id}/archive": {
        post: {
          operationId: "archiveCustomer",
          summary: "Archive (deactivate) a customer without deleting historical documents",
          parameters: [aeIdParam, uuidPathParam("customer_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Customer archived" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/customers/{customer_id}/activate": {
        post: {
          operationId: "activateCustomer",
          summary: "Reactivate an archived customer",
          parameters: [aeIdParam, uuidPathParam("customer_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Customer activated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/uoms": {
        get: {
          operationId: "listUoms",
          summary: "List units of measure for the accounting entity",
          parameters: [aeIdParam],
          responses: { "200": { description: "UOM list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createUom",
          summary: "Create a unit of measure",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "UOM created" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/items": {
        get: {
          operationId: "listItems",
          summary: "List stock and service items for the accounting entity",
          parameters: [
            aeIdParam,
            { name: "include_inactive", in: "query", required: false, schema: { type: "boolean" } },
          ],
          responses: { "200": { description: "Item list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createItem",
          summary: "Create a stock or service item with GL account mappings",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Item created" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/items/{item_id}": {
        get: {
          operationId: "getItem",
          summary: "Get a single item by ID within tenant scope",
          parameters: [aeIdParam, uuidPathParam("item_id")],
          responses: { "200": { description: "Item detail" }, ...standardErrorResponses },
        },
        patch: {
          operationId: "updateItem",
          summary: "Update item attributes (valuation/UOM/type/GL locked once stock movements exist)",
          parameters: [aeIdParam, uuidPathParam("item_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Item updated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/items/{item_id}/deactivate": {
        post: {
          operationId: "deactivateItem",
          summary: "Deactivate an item so it cannot be added to new sales documents",
          parameters: [aeIdParam, uuidPathParam("item_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Item deactivated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/warehouses": {
        get: {
          operationId: "listWarehouses",
          summary: "List warehouses for the accounting entity",
          parameters: [aeIdParam],
          responses: { "200": { description: "Warehouse list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createWarehouse",
          summary: "Create a warehouse",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Warehouse created" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/warehouses/{warehouse_id}": {
        get: {
          operationId: "getWarehouse",
          summary: "Get warehouse detail by ID",
          parameters: [aeIdParam, uuidPathParam("warehouse_id")],
          responses: { "200": { description: "Warehouse detail" }, ...standardErrorResponses },
        },
        patch: {
          operationId: "updateWarehouse",
          summary: "Update warehouse name/code/site/negative-stock policy",
          parameters: [aeIdParam, uuidPathParam("warehouse_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Warehouse updated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/warehouses/{warehouse_id}/lifecycle": {
        post: {
          operationId: "transitionWarehouseLifecycle",
          summary: "Transition warehouse lifecycle (draft->active, active<->suspended, ->closed with zero stock check)",
          parameters: [aeIdParam, uuidPathParam("warehouse_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Warehouse lifecycle transitioned" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/sales-invoices/{invoice_id}": {
        get: {
          operationId: "getSalesInvoice",
          summary: "Get sales invoice detail including lines, returnable quantities, and allocated/outstanding balances",
          parameters: [aeIdParam, uuidPathParam("invoice_id")],
          responses: { "200": { description: "Sales invoice detail" }, ...standardErrorResponses },
        },
        patch: {
          operationId: "updateSalesInvoiceDraft",
          summary: "Edit a draft sales invoice header and/or lines (posted invoices fail closed with 409)",
          parameters: [aeIdParam, uuidPathParam("invoice_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Sales invoice draft updated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/sales-invoices/{invoice_id}/validate": {
        post: {
          operationId: "validateSalesInvoice",
          summary: "Validate a draft sales invoice before posting (checks customer, period, lines, stock, accounts)",
          parameters: [aeIdParam, uuidPathParam("invoice_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Sales invoice validated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/sales-invoices/{invoice_id}/post": {
        post: {
          operationId: "postSalesInvoice",
          summary: "Atomically post a sales invoice: balanced GL (DR AR / CR Revenue + Tax, DR COGS / CR Inventory) + FIFO stock issue",
          parameters: [aeIdParam, uuidPathParam("invoice_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Sales invoice posted (CLOUD_POSTED)" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/sales-returns": {
        get: {
          operationId: "listSalesReturns",
          summary: "List sales returns for the accounting entity",
          parameters: [aeIdParam],
          responses: { "200": { description: "Sales returns list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createSalesReturnDraft",
          summary: "Create a draft sales return linked to a posted sales invoice (prevents over-return)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Sales return draft created" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/sales-returns/{return_id}": {
        get: {
          operationId: "getSalesReturn",
          summary: "Get sales return detail with lines",
          parameters: [aeIdParam, uuidPathParam("return_id")],
          responses: { "200": { description: "Sales return detail" }, ...standardErrorResponses },
        },
        patch: {
          operationId: "updateSalesReturnDraft",
          summary: "Update a draft sales return (posted returns fail closed with 409)",
          parameters: [aeIdParam, uuidPathParam("return_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Sales return draft updated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/sales-returns/{return_id}/post": {
        post: {
          operationId: "postSalesReturn",
          summary: "Atomically post a sales return: independent reversal GL + return_in stock movement + FIFO layer restoration",
          parameters: [aeIdParam, uuidPathParam("return_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Sales return posted (CLOUD_POSTED)" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/cash-receipts": {
        get: {
          operationId: "listCashReceipts",
          summary: "List cash receipt drafts and posted receipts with allocated/unallocated balances",
          parameters: [aeIdParam],
          responses: { "200": { description: "Cash receipts list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createCashReceiptDraft",
          summary: "Create a draft cash receipt",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Cash receipt draft created" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/cash-receipts/{receipt_id}": {
        get: {
          operationId: "getCashReceipt",
          summary: "Get a cash receipt (draft or posted) by ID",
          parameters: [aeIdParam, uuidPathParam("receipt_id")],
          responses: { "200": { description: "Cash receipt detail" }, ...standardErrorResponses },
        },
        patch: {
          operationId: "updateCashReceiptDraft",
          summary: "Update a draft cash receipt (posted cash receipts are Append-Only and fail closed with 409)",
          parameters: [aeIdParam, uuidPathParam("receipt_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Cash receipt draft updated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/cash-receipts/{receipt_id}/post": {
        post: {
          operationId: "postCashReceipt",
          summary: "Atomically post a draft cash receipt: balanced GL (DR Cash/Bank / CR AR) + immutable cash_receipts record",
          parameters: [aeIdParam, uuidPathParam("receipt_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Cash receipt posted (CLOUD_POSTED)" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/allocations": {
        get: {
          operationId: "listAllocations",
          summary: "List invoice payment allocations (filterable by cash_receipt_id or sales_invoice_id)",
          parameters: [
            aeIdParam,
            { name: "cash_receipt_id", in: "query", required: false, schema: { type: "string", format: "uuid" } },
            { name: "sales_invoice_id", in: "query", required: false, schema: { type: "string", format: "uuid" } },
          ],
          responses: { "200": { description: "Allocations list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "applyAllocations",
          summary: "Atomically allocate a posted cash receipt across one or more posted sales invoices (locks invoices + receipt; prevents over-allocation)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Allocations applied atomically" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/audit-events": {
        get: {
          operationId: "listAuditEvents",
          summary: "Canonical CON-08 append-only audit log query with offset pagination and total_count (backed exclusively by audit_logs)",
          parameters: [
            aeIdParam,
            { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 200, default: 100 } },
            { name: "offset", in: "query", required: false, schema: { type: "integer", minimum: 0, default: 0 } },
            { name: "action", in: "query", required: false, schema: { type: "string", minLength: 1, maxLength: 120 } },
            { name: "entity_table", in: "query", required: false, schema: { type: "string", minLength: 1, maxLength: 120 } },
            { name: "actor", in: "query", required: false, schema: { type: "string", minLength: 1, maxLength: 120 } },
            {
              name: "date_from",
              in: "query",
              required: false,
              description: "ISO-8601 date (whole UTC day) or offset timestamp; date_from must not exceed date_to (422).",
              schema: { anyOf: [{ type: "string", format: "date" }, { type: "string", format: "date-time" }] },
            },
            {
              name: "date_to",
              in: "query",
              required: false,
              description: "ISO-8601 date (whole UTC day) or offset timestamp; date_from must not exceed date_to (422).",
              schema: { anyOf: [{ type: "string", format: "date" }, { type: "string", format: "date-time" }] },
            },
          ],
          responses: { "200": { description: "Audit events page with total_count, limit, offset" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/audit-events/export-csv": {
        post: {
          operationId: "recordAuditCsvExport",
          summary: "Record an authorized M55 audit log CSV export request in append-only audit_logs",
          parameters: [aeIdParam],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    row_count: {
                      type: "integer",
                      minimum: 0,
                      maximum: 9007199254740991,
                      description: "Client-reported row count; not verified by the server.",
                    },
                    filters: {
                      type: "object",
                      additionalProperties: false,
                      properties: {
                        action: { type: "string", maxLength: 120 },
                        entity_table: { type: "string", maxLength: 120 },
                        actor: { type: "string", maxLength: 120 },
                        date_from: { type: "string" },
                        date_to: { type: "string" },
                      },
                    },
                  },
                },
              },
            },
          },
          responses: { "200": { description: "Audit CSV export event recorded" }, ...standardErrorResponses },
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
        get: {
          operationId: "getProfileAvatar",
          summary: "Download authenticated user's own private profile avatar bytes (never accepts uid query params)",
          responses: {
            "200": {
              description: "Private profile avatar binary (image/jpeg, image/png, or image/webp) with X-Content-Type-Options: nosniff and Cache-Control: private, no-store",
              content: {
                "image/jpeg": { schema: { type: "string", format: "binary" } },
                "image/png": { schema: { type: "string", format: "binary" } },
                "image/webp": { schema: { type: "string", format: "binary" } },
              },
            },
            ...standardErrorResponses,
          },
        },
        put: {
          operationId: "uploadProfileAvatar",
          summary: "Upload authenticated user's own profile avatar (OD-2026-12-13-04: JPEG/PNG/WEBP <= 5 MiB, magic-byte verified)",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/UploadMediaImageRequest" },
              },
            },
          },
          responses: {
            "200": {
              description: "Profile avatar stored privately with verified metadata",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/MediaAssetResponseEnvelope" },
                },
              },
            },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/logo": {
        put: {
          operationId: "uploadEntityLogo",
          summary: "Upload company/accounting entity/site logo (OD-2026-12-13-04: Owner/Admin entity.logo.write only)",
          parameters: [aeIdParam],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/UploadEntityLogoRequest" },
              },
            },
          },
          responses: {
            "200": {
              description: "Entity logo stored privately under FORCE RLS",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/MediaAssetResponseEnvelope" },
                },
              },
            },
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
            "200": {
              description: "Authorized private media asset returned",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/MediaAssetWithContentResponseEnvelope" },
                },
              },
            },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/debit-notes": {
        post: {
          operationId: "postDebitNote",
          summary: "Post pure financial Debit Note reducing AP (NO item_id permitted; atomic double-entry GL + AP subledger; enforces canonical M17 permission purchase_return.post within the canonical permission catalog)",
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
          summary: "Authoritative 257-permission RBAC catalog (OD-2026-12-13-05) and live role grants",
          parameters: [aeIdParam],
          responses: {
            "200": { description: "257-permission catalog and actor role permissions" },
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
          summary: "Full 60-module MIZANCOM ERP360 enterprise registry (V1.0 33 + V1.1 8 + V1.2 9 + V2.0 10) annotated with live RBAC access",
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
      // --- Batch 2 V1.0 P2P & Inventory Operational Routes ---
      "/entities/{ae_id}/suppliers": {
        get: {
          operationId: "listSuppliers",
          summary: "List suppliers linked to unified workspace party identities (masked remittance unless authorized)",
          parameters: [
            aeIdParam,
            { name: "search", in: "query", required: false, schema: { type: "string" } },
            { name: "status", in: "query", required: false, schema: { type: "string", enum: ["active", "suspended", "on_hold", "closed"] } },
          ],
          responses: { "200": { description: "Suppliers list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createSupplier",
          summary: "Create or link a supplier to unified Party (supports dual customer+supplier party_kind='both' and duplicate tax ID review flagging)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Supplier created" }, "200": { description: "Idempotent replay" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/suppliers/{supplier_id}": {
        get: {
          operationId: "getSupplier",
          summary: "Get supplier detail including open AP summary and pending remittance change requests",
          parameters: [aeIdParam, uuidPathParam("supplier_id")],
          responses: { "200": { description: "Supplier detail" }, ...standardErrorResponses },
        },
        patch: {
          operationId: "updateSupplier",
          summary: "Update supplier attributes (blocks direct remittance mutation after financial usage; requires Maker-Checker request)",
          parameters: [aeIdParam, uuidPathParam("supplier_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Supplier updated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/suppliers/{supplier_id}/lifecycle": {
        post: {
          operationId: "transitionSupplierLifecycle",
          summary: "Transition supplier lifecycle state (active / suspended / on_hold / closed)",
          parameters: [aeIdParam, uuidPathParam("supplier_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Supplier lifecycle transitioned" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/suppliers/{supplier_id}/remittance-change-requests": {
        post: {
          operationId: "createSupplierRemittanceChangeRequest",
          summary: "Submit a Maker-Checker change request for sensitive supplier remittance/bank details",
          parameters: [aeIdParam, uuidPathParam("supplier_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Remittance change request created" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/suppliers/remittance-change-requests/{request_id}/review": {
        post: {
          operationId: "reviewSupplierRemittanceChangeRequest",
          summary: "Approve or reject a supplier remittance change request (enforces Maker-Checker non-self-approval)",
          parameters: [aeIdParam, uuidPathParam("request_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Remittance change request reviewed" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/suppliers/{supplier_id}/statement": {
        get: {
          operationId: "getSupplierStatement",
          summary: "Get supplier AP statement with running balance across posted invoices, returns, debit notes, and payments",
          parameters: [aeIdParam, uuidPathParam("supplier_id")],
          responses: { "200": { description: "Supplier statement" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/matching-tolerances": {
        get: {
          operationId: "getMatchingTolerances",
          summary: "Get entity-configured P2P matching tolerances (CON-13: zero hardcoded defaults)",
          parameters: [aeIdParam],
          responses: { "200": { description: "Configured matching tolerances or unconfigured state" }, ...standardErrorResponses },
        },
        put: {
          operationId: "upsertMatchingTolerances",
          summary: "Configure P2P receipt-to-invoice quantity/price/tax tolerances and Maker-Checker thresholds",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Matching tolerances updated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/goods-receipts": {
        get: {
          operationId: "listGoodsReceipts",
          summary: "List goods receipts with line accepted/rejected quarantine breakdown",
          parameters: [aeIdParam, { name: "party_link_id", in: "query", required: false, schema: { type: "string", format: "uuid" } }],
          responses: { "200": { description: "Goods receipts list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createGoodsReceipt",
          summary: "Create a draft goods receipt linked to a supplier and warehouse (separating received, accepted, and quarantined rejected quantities)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Goods receipt created" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/goods-receipts/{receipt_id}": {
        get: {
          operationId: "getGoodsReceipt",
          summary: "Get a goods receipt with line acceptance and invoiced tracking",
          parameters: [aeIdParam, uuidPathParam("receipt_id")],
          responses: { "200": { description: "Goods receipt detail" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/goods-receipts/{receipt_id}/inspect": {
        post: {
          operationId: "inspectGoodsReceipt",
          summary: "Record goods receipt inspection results (draft -> inspected)",
          parameters: [aeIdParam, uuidPathParam("receipt_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Goods receipt inspected" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/goods-receipts/{receipt_id}/decide": {
        post: {
          operationId: "decideGoodsReceipt",
          summary: "Accept, partially accept, or reject an inspected goods receipt (enforces segregation of duties on variances)",
          parameters: [aeIdParam, uuidPathParam("receipt_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Goods receipt decision recorded" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/goods-receipts/{receipt_id}/post": {
        post: {
          operationId: "postGoodsReceipt",
          summary: "Atomically post accepted goods receipt quantities: stock movements + FIFO/WAVG cost layers + GRNI GL (Dr Inventory / Cr GRNI)",
          parameters: [aeIdParam, uuidPathParam("receipt_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Goods receipt posted (CLOUD_POSTED)" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/goods-receipts/{receipt_id}/reverse": {
        post: {
          operationId: "reverseGoodsReceipt",
          summary: "Create a linked reversal document for a posted goods receipt (Append-Only; mirrors stock and GRNI GL)",
          parameters: [aeIdParam, uuidPathParam("receipt_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Goods receipt reversal posted" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/supplier-invoices": {
        get: {
          operationId: "listSupplierInvoices",
          summary: "List supplier invoices with dynamic settlement status, match exceptions, and AP remaining balance",
          parameters: [aeIdParam, { name: "party_link_id", in: "query", required: false, schema: { type: "string", format: "uuid" } }],
          responses: { "200": { description: "Supplier invoices list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createSupplierInvoice",
          summary: "Create a draft supplier invoice with normalized duplicate reference prevention and optional goods receipt linking",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Supplier invoice draft created" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/supplier-invoices/{invoice_id}": {
        get: {
          operationId: "getSupplierInvoice",
          summary: "Get supplier invoice detail including lines, match exceptions, and dispute history",
          parameters: [aeIdParam, uuidPathParam("invoice_id")],
          responses: { "200": { description: "Supplier invoice detail" }, ...standardErrorResponses },
        },
        patch: {
          operationId: "updateSupplierInvoiceDraft",
          summary: "Update a draft supplier invoice (posted invoices are Append-Only and fail closed)",
          parameters: [aeIdParam, uuidPathParam("invoice_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Supplier invoice draft updated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/supplier-invoices/{invoice_id}/match": {
        post: {
          operationId: "matchSupplierInvoice",
          summary: "Evaluate Receipt-to-Invoice quantity, price, and tax matching against configured entity tolerances (produces matched or exception state)",
          parameters: [aeIdParam, uuidPathParam("invoice_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Supplier invoice match result" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/supplier-invoices/{invoice_id}/approve": {
        post: {
          operationId: "approveSupplierInvoice",
          summary: "Approve a matched or variance-override supplier invoice (enforces Maker-Checker non-self-approval)",
          parameters: [aeIdParam, uuidPathParam("invoice_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Supplier invoice approved" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/supplier-invoices/{invoice_id}/post": {
        post: {
          operationId: "postSupplierInvoice",
          summary: "Atomically post supplier invoice: clears GRNI / expenses + optional recoverable input tax (CON-13) + Cr AP Control (zero duplicate stock movement)",
          parameters: [aeIdParam, uuidPathParam("invoice_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Supplier invoice posted (CLOUD_POSTED)" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/supplier-invoices/{invoice_id}/status-action": {
        post: {
          operationId: "supplierInvoiceStatusAction",
          summary: "Dispute/resolve a posted supplier invoice or void an unposted draft supplier invoice",
          parameters: [aeIdParam, uuidPathParam("invoice_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Supplier invoice status action recorded" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/purchase-returns": {
        get: {
          operationId: "listPurchaseReturns",
          summary: "List purchase returns with lines and workflow state",
          parameters: [aeIdParam],
          responses: { "200": { description: "Purchase returns list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createPurchaseReturn",
          summary: "Create a draft purchase return linked to a posted goods receipt and optional supplier invoice",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Purchase return draft created" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/purchase-returns/{return_id}": {
        get: {
          operationId: "getPurchaseReturn",
          summary: "Get purchase return detail",
          parameters: [aeIdParam, uuidPathParam("return_id")],
          responses: { "200": { description: "Purchase return detail" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/purchase-returns/{return_id}/transition": {
        post: {
          operationId: "transitionPurchaseReturn",
          summary: "Advance purchase return workflow (request / approve / dispatch / confirm_received / reject / cancel)",
          parameters: [aeIdParam, uuidPathParam("return_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Purchase return transitioned" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/purchase-returns/{return_id}/post": {
        post: {
          operationId: "postPurchaseReturn",
          summary: "Atomically post purchase return: return_out movement + historical FIFO/WAVG layer consumption + AP reduction + proportional recoverable tax reversal",
          parameters: [aeIdParam, uuidPathParam("return_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Purchase return posted (CLOUD_POSTED)" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/supplier-debit-notes": {
        get: {
          operationId: "listSupplierDebitNotes",
          summary: "List supplier debit notes linked to supplier invoices, goods receipts, or purchase returns",
          parameters: [aeIdParam],
          responses: { "200": { description: "Supplier debit notes list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createSupplierDebitNote",
          summary: "Post a supplier debit note with single-application guard (zero stock movement for price/tax variance; blocks double AP reduction on posted returns)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Supplier debit note posted (CLOUD_POSTED)" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/payments": {
        get: {
          operationId: "listSupplierPayments",
          summary: "List supplier payments with allocation breakdown and unallocated remaining amount",
          parameters: [aeIdParam, { name: "party_link_id", in: "query", required: false, schema: { type: "string", format: "uuid" } }],
          responses: { "200": { description: "Supplier payments list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createSupplierPayment",
          summary: "Create a draft supplier payment voucher (blocks on-hold/suspended suppliers and overpayments)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Supplier payment draft created" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/payments/{payment_id}": {
        get: {
          operationId: "getSupplierPayment",
          summary: "Get supplier payment detail",
          parameters: [aeIdParam, uuidPathParam("payment_id")],
          responses: { "200": { description: "Supplier payment detail" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/payments/{payment_id}/approve": {
        post: {
          operationId: "approveSupplierPayment",
          summary: "Approve a supplier payment voucher (Maker-Checker when above entity threshold)",
          parameters: [aeIdParam, uuidPathParam("payment_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Supplier payment approved" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/payments/{payment_id}/post": {
        post: {
          operationId: "postSupplierPayment",
          summary: "Atomically post supplier payment: Dr AP Control / Cr Cash or Bank Account (immutable)",
          parameters: [aeIdParam, uuidPathParam("payment_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Supplier payment posted (CLOUD_POSTED)" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/payables": {
        get: {
          operationId: "getPayablesAging",
          summary: "Get live AP Aging report and open payables summary from PostgreSQL",
          parameters: [
            aeIdParam,
            { name: "as_of_date", in: "query", required: false, schema: { type: "string", format: "date" } },
            { name: "party_link_id", in: "query", required: false, schema: { type: "string", format: "uuid" } },
          ],
          responses: { "200": { description: "AP aging report" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/payable-allocations": {
        get: {
          operationId: "listPayableAllocations",
          summary: "List supplier payable allocations (independent from O2C /allocations)",
          parameters: [
            aeIdParam,
            { name: "payment_id", in: "query", required: false, schema: { type: "string", format: "uuid" } },
            { name: "supplier_invoice_id", in: "query", required: false, schema: { type: "string", format: "uuid" } },
          ],
          responses: { "200": { description: "Payable allocations list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "applyPayableAllocations",
          summary: "Atomically allocate a posted supplier payment across one or more posted supplier invoices without duplicate cash posting",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Payable allocations applied" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/payable-allocations/preview": {
        post: {
          operationId: "previewPayableAllocations",
          summary: "Preview manual or FIFO automatic payable allocation before confirming",
          parameters: [aeIdParam],
          requestBody: {
            required: true,
            content: { "application/json": { schema: { type: "object" } } },
          },
          responses: { "200": { description: "Payable allocation preview" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/transfers": {
        get: {
          operationId: "listStockTransfers",
          summary: "List single-AE multi-warehouse stock transfers",
          parameters: [aeIdParam],
          responses: { "200": { description: "Stock transfers list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createStockTransfer",
          summary: "Create a draft stock transfer between two active warehouses in the same accounting entity",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Stock transfer draft created" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/transfers/{transfer_id}": {
        get: {
          operationId: "getStockTransfer",
          summary: "Get stock transfer detail",
          parameters: [aeIdParam, uuidPathParam("transfer_id")],
          responses: { "200": { description: "Stock transfer detail" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/transfers/{transfer_id}/approve": {
        post: {
          operationId: "approveStockTransfer",
          summary: "Approve and optionally reserve available stock for a draft transfer",
          parameters: [aeIdParam, uuidPathParam("transfer_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Stock transfer approved/reserved" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/transfers/{transfer_id}/dispatch": {
        post: {
          operationId: "dispatchStockTransfer",
          summary: "Dispatch stock transfer from source warehouse (consumes exact FIFO/WAVG layers into in-transit without unwarranted GL)",
          parameters: [aeIdParam, uuidPathParam("transfer_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Stock transfer dispatched" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/transfers/{transfer_id}/receive": {
        post: {
          operationId: "receiveStockTransfer",
          summary: "Receive full or partial in-transit transfer quantities at destination warehouse preserving exact cost layers and blocking duplicate receive",
          parameters: [aeIdParam, uuidPathParam("transfer_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Stock transfer received" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/transfers/{transfer_id}/cancel": {
        post: {
          operationId: "cancelStockTransfer",
          summary: "Cancel an un-dispatched stock transfer and release reservations",
          parameters: [aeIdParam, uuidPathParam("transfer_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Stock transfer cancelled" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/counts": {
        get: {
          operationId: "listStockCounts",
          summary: "List stock count sessions with stale-snapshot detection and variance summaries",
          parameters: [aeIdParam],
          responses: { "200": { description: "Stock count sessions list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createStockCount",
          summary: "Create a stock count session with cutoff timestamp and deterministic system stock snapshot",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Stock count session created" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/counts/{count_id}": {
        get: {
          operationId: "getStockCount",
          summary: "Get stock count session detail and counted variance lines",
          parameters: [aeIdParam, uuidPathParam("count_id")],
          responses: { "200": { description: "Stock count session detail" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/counts/{count_id}/lines": {
        post: {
          operationId: "recordStockCountLines",
          summary: "Record first/second/recount physical quantities (supports snapshot refresh on recount)",
          parameters: [aeIdParam, uuidPathParam("count_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Stock count lines recorded" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/counts/{count_id}/review": {
        post: {
          operationId: "reviewOrApproveStockCount",
          summary: "Review, flag recount_required on stale snapshots, approve (Maker-Checker), or cancel a stock count session",
          parameters: [aeIdParam, uuidPathParam("count_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Stock count review/approval recorded" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/counts/{count_id}/post": {
        post: {
          operationId: "postStockCountVariance",
          summary: "Atomically post approved stock count variances: Append-Only Stock Adjustment + stock movements + balanced GL (Inventory Gain/Loss)",
          parameters: [aeIdParam, uuidPathParam("count_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Stock count variance posted (CLOUD_POSTED)" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/adjustments": {
        get: {
          operationId: "listStockAdjustments",
          summary: "List Append-Only posted stock adjustments",
          parameters: [aeIdParam],
          responses: { "200": { description: "Stock adjustments list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createAndPostStockAdjustment",
          summary: "Create and atomically post an Append-Only stock adjustment with FIFO/WAVG valuation and balanced GL",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Stock adjustment posted (CLOUD_POSTED)" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/stock": {
        get: {
          operationId: "getStockCard",
          summary: "Get warehouse stock balances and Append-Only stock movement card (cost fields masked for unauthorized roles)",
          parameters: [
            aeIdParam,
            { name: "warehouse_id", in: "query", required: false, schema: { type: "string", format: "uuid" } },
            { name: "item_id", in: "query", required: false, schema: { type: "string", format: "uuid" } },
          ],
          responses: { "200": { description: "Stock card and balances" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/valuation": {
        get: {
          operationId: "getInventoryValuation",
          summary: "Get FIFO/WAVG inventory valuation summary and open cost layer breakdown matching GL inventory control",
          parameters: [
            aeIdParam,
            { name: "warehouse_id", in: "query", required: false, schema: { type: "string", format: "uuid" } },
            { name: "item_id", in: "query", required: false, schema: { type: "string", format: "uuid" } },
          ],
          responses: { "200": { description: "Inventory valuation and cost layers" }, ...standardErrorResponses },
        },
      },
      // --- Batch 3 Final V1.0 Treasury, Expenses, Fixed Assets, FX, Period Close & Core Reports ---
      "/entities/{ae_id}/cash-accounts": {
        get: {
          operationId: "listCashAccounts",
          summary: "List cash accounts for the accounting entity",
          parameters: [aeIdParam],
          responses: { "200": { description: "Cash accounts list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createCashAccount",
          summary: "Create a cash account linked to a postable ledger account",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Cash account created" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/bank-accounts": {
        get: {
          operationId: "listBankAccounts",
          summary: "List bank accounts for the accounting entity",
          parameters: [aeIdParam],
          responses: { "200": { description: "Bank accounts list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createBankAccount",
          summary: "Create a bank account linked to a postable ledger account",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Bank account created" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/treasury-transfers": {
        get: {
          operationId: "listTreasuryTransfers",
          summary: "List cash/bank treasury transfers including cross-currency FX clearing leg info",
          parameters: [aeIdParam],
          responses: { "200": { description: "Treasury transfers list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createTreasuryTransfer",
          summary: "Create (and optionally post) an atomic dual-leg cash/bank treasury transfer",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Treasury transfer created or posted" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/treasury-transfers/{transfer_id}/post": {
        post: {
          operationId: "postTreasuryTransfer",
          summary: "Atomically post a draft treasury transfer (supports cross-currency FX clearing and realized FX gain/loss)",
          parameters: [aeIdParam, uuidPathParam("transfer_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Treasury transfer posted" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/treasury-transfers/{transfer_id}/reverse": {
        post: {
          operationId: "reverseTreasuryTransfer",
          summary: "Create an independent reversal journal entry for a posted treasury transfer",
          parameters: [aeIdParam, uuidPathParam("transfer_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Treasury transfer reversed" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/bank-reconciliations/imports": {
        get: {
          operationId: "listBankStatementImports",
          summary: "List imported bank statement batches with SHA-256 deduplication metadata",
          parameters: [aeIdParam, { name: "bank_account_id", in: "query", required: false, schema: { type: "string", format: "uuid" } }],
          responses: { "200": { description: "Bank statement imports list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "importBankStatement",
          summary: "Import a CSV or structured bank statement batch (SHA-256 deduplicated, zero GL posting)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Bank statement imported" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/bank-reconciliations": {
        get: {
          operationId: "listBankReconciliations",
          summary: "List bank reconciliation sessions",
          parameters: [aeIdParam],
          responses: { "200": { description: "Bank reconciliation sessions" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createBankReconciliationSession",
          summary: "Open a bank reconciliation session for a bank account and period",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Bank reconciliation session created" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/bank-reconciliations/{session_id}": {
        get: {
          operationId: "getBankReconciliation",
          summary: "Get bank reconciliation session detail with statement lines, book postings, and matches",
          parameters: [aeIdParam, uuidPathParam("session_id")],
          responses: { "200": { description: "Bank reconciliation detail" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/bank-reconciliations/{session_id}/match": {
        post: {
          operationId: "matchBankStatementLine",
          summary: "Match a bank statement line against 1 or more book postings (1:1, 1:N, partial) without modifying GL",
          parameters: [aeIdParam, uuidPathParam("session_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Statement line matched" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/bank-reconciliations/{session_id}/unmatch": {
        post: {
          operationId: "unmatchBankStatementLine",
          summary: "Unmatch a previously matched bank statement allocation with audit trail",
          parameters: [aeIdParam, uuidPathParam("session_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Statement line unmatched" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/bank-reconciliations/{session_id}/adjustments": {
        post: {
          operationId: "createBankReconciliationAdjustment",
          summary: "Create and post an explicit bank fee or interest income journal entry linked to reconciliation",
          parameters: [aeIdParam, uuidPathParam("session_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Bank adjustment posted" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/bank-reconciliations/{session_id}/transition": {
        post: {
          operationId: "transitionBankReconciliation",
          summary: "Maker-Checker transition for bank reconciliation session (review -> close -> reopen)",
          parameters: [aeIdParam, uuidPathParam("session_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Bank reconciliation transitioned" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/expenses": {
        get: {
          operationId: "listExpenses",
          summary: "List operating expense claims",
          parameters: [aeIdParam, { name: "status", in: "query", required: false, schema: { type: "string" } }],
          responses: { "200": { description: "Expense claims list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createExpenseClaim",
          summary: "Create a multi-line operating expense claim with duplicate detection warning",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Expense claim created" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/expenses/{expense_id}": {
        get: {
          operationId: "getExpense",
          summary: "Get operating expense claim detail with lines",
          parameters: [aeIdParam, uuidPathParam("expense_id")],
          responses: { "200": { description: "Expense claim detail" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/expenses/{expense_id}/transition": {
        post: {
          operationId: "transitionExpenseClaim",
          summary: "Submit, approve/reject (Maker-Checker), or post an operating expense claim",
          parameters: [aeIdParam, uuidPathParam("expense_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Expense claim transitioned" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/expenses/{expense_id}/reimburse": {
        post: {
          operationId: "reimburseExpenseClaim",
          summary: "Settle a posted payable expense claim from cash or bank without duplicating the expense debit",
          parameters: [aeIdParam, uuidPathParam("expense_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Expense claim reimbursed" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/expenses/{expense_id}/reverse": {
        post: {
          operationId: "reverseExpenseClaim",
          summary: "Create an independent reversal journal entry for a posted expense claim",
          parameters: [aeIdParam, uuidPathParam("expense_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Expense claim reversed" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/fixed-assets/categories": {
        get: {
          operationId: "listFixedAssetCategories",
          summary: "List fixed asset categories and GL mappings",
          parameters: [aeIdParam],
          responses: { "200": { description: "Fixed asset categories" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createFixedAssetCategory",
          summary: "Create a fixed asset category with asset, accum depr, expense, and disposal accounts",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Fixed asset category created" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/fixed-assets": {
        get: {
          operationId: "listFixedAssets",
          summary: "List fixed assets with NBV and status",
          parameters: [aeIdParam],
          responses: { "200": { description: "Fixed assets register" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createFixedAsset",
          summary: "Register a fixed asset (enforces capitalization source deduplication)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Fixed asset registered" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/fixed-assets/{asset_id}": {
        get: {
          operationId: "getFixedAsset",
          summary: "Get fixed asset detail including components, depreciation schedule history, and disposal",
          parameters: [aeIdParam, uuidPathParam("asset_id")],
          responses: { "200": { description: "Fixed asset detail" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/fixed-assets/{asset_id}/capitalize": {
        post: {
          operationId: "capitalizeFixedAsset",
          summary: "Capitalize a proposed fixed asset to GL and activate for depreciation",
          parameters: [aeIdParam, uuidPathParam("asset_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Fixed asset capitalized" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/fixed-assets/{asset_id}/status": {
        post: {
          operationId: "transitionFixedAssetStatus",
          summary: "Transition fixed asset status (active / impaired / suspended)",
          parameters: [aeIdParam, uuidPathParam("asset_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Fixed asset status updated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/fixed-assets/{asset_id}/dispose": {
        post: {
          operationId: "disposeFixedAsset",
          summary: "Atomically dispose of a fixed asset once (clears Cost + Accum Depr, recognizes proceeds and Gain/Loss)",
          parameters: [aeIdParam, uuidPathParam("asset_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Fixed asset disposed" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/reports/fixed-assets-reconciliation": {
        get: {
          operationId: "getFixedAssetsReconciliation",
          summary: "Fail-closed Fixed Assets NBV vs GL reconciliation view",
          parameters: [aeIdParam],
          responses: { "200": { description: "Fixed assets reconciliation report" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/depreciation-runs": {
        get: {
          operationId: "listDepreciationRuns",
          summary: "List straight-line monthly depreciation runs",
          parameters: [aeIdParam],
          responses: { "200": { description: "Depreciation runs list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createDepreciationRun",
          summary: "Calculate a period straight-line depreciation preview run (respects in-service date and salvage cap)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Depreciation run calculated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/depreciation-runs/{run_id}": {
        get: {
          operationId: "getDepreciationRun",
          summary: "Get depreciation run detail and asset-level lines",
          parameters: [aeIdParam, uuidPathParam("run_id")],
          responses: { "200": { description: "Depreciation run detail" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/depreciation-runs/{run_id}/transition": {
        post: {
          operationId: "transitionDepreciationRun",
          summary: "Maker-Checker transition for depreciation run (review -> approve -> post -> close)",
          parameters: [aeIdParam, uuidPathParam("run_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Depreciation run transitioned" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/depreciation-runs/{run_id}/reverse": {
        post: {
          operationId: "reverseDepreciationRun",
          summary: "Create an independent reversal journal entry for a posted depreciation run",
          parameters: [aeIdParam, uuidPathParam("run_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Depreciation run reversed" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/exchange-rate-proposals": {
        get: {
          operationId: "listExchangeRateProposals",
          summary: "List Maker-Checker exchange rate proposals",
          parameters: [aeIdParam],
          responses: { "200": { description: "Exchange rate proposals list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "proposeExchangeRate",
          summary: "Submit an exchange rate proposal for Maker-Checker review",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Exchange rate proposal created" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/exchange-rate-proposals/{proposal_id}/review": {
        post: {
          operationId: "reviewExchangeRateProposal",
          summary: "Approve or reject an exchange rate proposal (blocks self-approval; appends to Append-Only exchange_rates on approval)",
          parameters: [aeIdParam, uuidPathParam("proposal_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Exchange rate proposal reviewed" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/fx-revaluations": {
        get: {
          operationId: "listFxRevaluationBatches",
          summary: "List monetary-only FX revaluation batches",
          parameters: [aeIdParam],
          responses: { "200": { description: "FX revaluation batches" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createFxRevaluationBatch",
          summary: "Calculate a monetary-only period-end unrealized FX revaluation batch (strictly excludes non-monetary items)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "FX revaluation batch calculated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/fx-revaluations/{batch_id}": {
        get: {
          operationId: "getFxRevaluationBatch",
          summary: "Get FX revaluation batch detail and monetary account deltas",
          parameters: [aeIdParam, uuidPathParam("batch_id")],
          responses: { "200": { description: "FX revaluation batch detail" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/fx-revaluations/{batch_id}/transition": {
        post: {
          operationId: "transitionFxRevaluationBatch",
          summary: "Maker-Checker transition for FX revaluation batch (review -> approve -> post)",
          parameters: [aeIdParam, uuidPathParam("batch_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "FX revaluation batch transitioned" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/fx-revaluations/{batch_id}/reverse": {
        post: {
          operationId: "reverseFxRevaluationBatch",
          summary: "Create an independent reversal journal entry for a posted FX revaluation batch",
          parameters: [aeIdParam, uuidPathParam("batch_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "FX revaluation batch reversed" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/fiscal-periods": {
        get: {
          operationId: "listFiscalPeriodsDetail",
          summary: "List fiscal periods with closing checklist snapshots and lock metadata",
          parameters: [aeIdParam],
          responses: { "200": { description: "Fiscal periods list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createFiscalPeriod",
          summary: "Create a new non-overlapping fiscal period (M03; btree_gist rejects overlaps with 409)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
          responses: { "201": { description: "Fiscal period created" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/fiscal-periods/{period_id}/close-preview": {
        get: {
          operationId: "previewFiscalPeriodClose",
          summary: "Compute live fail-closed closing checklist snapshot for a fiscal period",
          parameters: [aeIdParam, uuidPathParam("period_id")],
          responses: { "200": { description: "Fiscal period closing checklist preview" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/fiscal-periods/{period_id}/close": {
        post: {
          operationId: "closeFiscalPeriod",
          summary: "Lock row with FOR UPDATE and close fiscal period after validating checklist (or authorized time-bounded exception override)",
          parameters: [aeIdParam, uuidPathParam("period_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Fiscal period closed" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/fiscal-periods/{period_id}/annual-close": {
        post: {
          operationId: "annualCloseFiscalPeriod",
          summary: "Post separate year-end P&L closing entry into Retained Earnings without overwriting historical entries",
          parameters: [aeIdParam, uuidPathParam("period_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Annual closing entry posted" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/fiscal-periods/{period_id}/reopen-requests": {
        post: {
          operationId: "requestReopenFiscalPeriod",
          summary: "Submit a Maker reopen request for a closed fiscal period",
          parameters: [aeIdParam, uuidPathParam("period_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Fiscal period reopen request created" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/fiscal-periods/{period_id}/reopen": {
        post: {
          operationId: "reopenFiscalPeriod",
          summary: "Maker-Checker audited reopen of a closed fiscal period (blocks locked periods; appends fiscal_period_reopen_logs)",
          parameters: [aeIdParam, uuidPathParam("period_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Fiscal period reopened" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/fiscal-periods/{period_id}/lock": {
        post: {
          operationId: "lockFiscalPeriod",
          summary: "Owner-only hard lock of a closed fiscal period",
          parameters: [aeIdParam, uuidPathParam("period_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Fiscal period permanently locked" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/reports/trial-balance/extended": {
        get: {
          operationId: "getExtendedTrialBalance",
          summary: "Server-computed extended trial balance with opening, period debit/credit, and closing base minor totals",
          parameters: [
            aeIdParam,
            { name: "fiscal_period_id", in: "query", required: false, schema: { type: "string", format: "uuid" } },
            { name: "start_date", in: "query", required: false, schema: { type: "string", format: "date" } },
            { name: "end_date", in: "query", required: false, schema: { type: "string", format: "date" } },
            { name: "as_of_date", in: "query", required: false, schema: { type: "string", format: "date" } },
          ],
          responses: { "200": { description: "Extended trial balance" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/reports/income-statement": {
        get: {
          operationId: "getIncomeStatement",
          summary: "Server-computed Income Statement (Revenue - Expenses = Net Income) with explicit unclassified accounts",
          parameters: [
            aeIdParam,
            { name: "fiscal_period_id", in: "query", required: false, schema: { type: "string", format: "uuid" } },
            { name: "start_date", in: "query", required: false, schema: { type: "string", format: "date" } },
            { name: "end_date", in: "query", required: false, schema: { type: "string", format: "date" } },
          ],
          responses: { "200": { description: "Income statement" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/reports/balance-sheet": {
        get: {
          operationId: "getBalanceSheet",
          summary: "Server-computed Balance Sheet (Assets = Liabilities + Equity + Unclosed Current Earnings, zero double counting)",
          parameters: [
            aeIdParam,
            { name: "fiscal_period_id", in: "query", required: false, schema: { type: "string", format: "uuid" } },
            { name: "as_of_date", in: "query", required: false, schema: { type: "string", format: "date" } },
          ],
          responses: { "200": { description: "Balance sheet" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/reports/general-ledger": {
        get: {
          operationId: "getGeneralLedgerStatement",
          summary: "Server-computed General Ledger Statement with chronological running balance and JE drill-down",
          parameters: [
            aeIdParam,
            { name: "account_id", in: "query", required: false, schema: { type: "string", format: "uuid" } },
            { name: "start_date", in: "query", required: false, schema: { type: "string", format: "date" } },
            { name: "end_date", in: "query", required: false, schema: { type: "string", format: "date" } },
          ],
          responses: { "200": { description: "General ledger statement" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/reports/cash-flow": {
        get: {
          operationId: "getCashFlowStatement",
          summary: "Server-computed Cash Flow Statement excluding internal treasury transfers (Opening + Net = Closing === GL Cash)",
          parameters: [
            aeIdParam,
            { name: "fiscal_period_id", in: "query", required: false, schema: { type: "string", format: "uuid" } },
            { name: "start_date", in: "query", required: false, schema: { type: "string", format: "date" } },
            { name: "end_date", in: "query", required: false, schema: { type: "string", format: "date" } },
          ],
          responses: { "200": { description: "Cash flow statement" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/reports/export-csv": {
        post: {
          operationId: "exportFinancialReportCsv",
          summary: "Generate formula-injection-safe UTF-8 BOM CSV export with localized AR/EN headers and Append-Only audit log",
          parameters: [aeIdParam],
          requestBody: {
            required: true,
            content: { "application/json": { schema: { type: "object" } } },
          },
          responses: { "200": { description: "Formula-safe CSV payload" }, ...standardErrorResponses },
        },
      },
      // --- Wave 2A: Self-Registration, 3-Mode Onboarding & Team Invitations ---
      "/me/workspaces": {
        get: {
          operationId: "getMeWorkspaces",
          summary: "Discover caller's active workspaces, accounting entities, and verified-email pending invitations",
          responses: {
            "200": {
              description: "Workspaces, entities, and pending invitations summary",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/MeWorkspacesResponseEnvelope" },
                },
              },
            },
            ...standardErrorResponses,
          },
        },
      },
      "/onboarding/bootstrap": {
        post: {
          operationId: "bootstrapOnboardingWorkspace",
          summary: "Atomically bootstrap a new workspace/accounting entity in PERSONAL, SMALL_BUSINESS, or ENTERPRISE mode",
          parameters: [idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/OnboardingBootstrapRequest" },
              },
            },
          },
          responses: {
            "201": {
              description: "Workspace & accounting entity bootstrapped",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/OnboardingBootstrapResponseEnvelope" },
                },
              },
            },
            "200": {
              description: "Idempotent replay returned",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/OnboardingBootstrapResponseEnvelope" },
                },
              },
            },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/profile-mode": {
        patch: {
          operationId: "updateEntityProfileMode",
          summary: "Switch accounting entity profile mode (PERSONAL / SMALL_BUSINESS / ENTERPRISE) with additive CoA & posting_maps seeding",
          parameters: [aeIdParam],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/UpdateProfileModeRequest" },
              },
            },
          },
          responses: {
            "200": {
              description: "Entity profile mode updated",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/UpdateProfileModeResponseEnvelope" },
                },
              },
            },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/invitations": {
        get: {
          operationId: "listEntityInvitations",
          summary: "List invitations for the accounting entity (token hashes strictly excluded)",
          parameters: [aeIdParam],
          responses: {
            "200": {
              description: "Entity invitations list",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ListEntityInvitationsResponseEnvelope" },
                },
              },
            },
            ...standardErrorResponses,
          },
        },
        post: {
          operationId: "createEntityInvitation",
          summary: "Create a team invitation (SHA-256 token hash persisted; high-entropy plaintext invite_token returned once only on 201)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/CreateInvitationRequest" },
              },
            },
          },
          responses: {
            "201": {
              description: "Invitation created with one-time invite_token",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/CreateInvitationResponseEnvelope" },
                },
              },
            },
            "200": {
              description: "Idempotent replay with token redacted",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/CreateInvitationResponseEnvelope" },
                },
              },
            },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/invitations/{invitation_id}/revoke": {
        post: {
          operationId: "revokeEntityInvitation",
          summary: "Revoke an active PENDING invitation for the accounting entity",
          parameters: [aeIdParam, uuidPathParam("invitation_id")],
          responses: {
            "200": {
              description: "Invitation revoked",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/RevokeInvitationResponseEnvelope" },
                },
              },
            },
            ...standardErrorResponses,
          },
        },
      },
      "/invitations/accept": {
        post: {
          operationId: "acceptInvitation",
          summary: "Accept a team invitation using one-time invite_token and verified matching Firebase email",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/AcceptInvitationRequest" },
              },
            },
          },
          responses: {
            "200": {
              description: "Invitation accepted and membership activated",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/AcceptInvitationResponseEnvelope" },
                },
              },
            },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/members": {
        get: {
          operationId: "listEntityMembers",
          summary: "List active and historical accounting entity members and their roles",
          parameters: [aeIdParam],
          responses: {
            "200": {
              description: "Accounting entity members list",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ListEntityMembersResponseEnvelope" },
                },
              },
            },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/members/{membership_id}": {
        patch: {
          operationId: "updateEntityMember",
          summary: "Update member role or status (enforces Last-Active-Owner 409 guard and anti-privilege-escalation)",
          parameters: [aeIdParam, uuidPathParam("membership_id")],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/UpdateMemberRequest" },
              },
            },
          },
          responses: {
            "200": {
              description: "Entity member updated and workspace membership synchronized",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/UpdateMemberResponseEnvelope" },
                },
              },
            },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/items/by-barcode/{barcode}": {
        get: {
          operationId: "lookupItemByBarcode",
          summary: "Scan barcode and resolve item master data, packaging UOM conversions & pricing",
          parameters: [aeIdParam, stringPathParam("barcode")],
          responses: {
            "200": {
              description: "Item barcode resolved",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/BarcodeLookupResponseEnvelope" },
                },
              },
            },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/items/{item_id}/barcodes": {
        post: {
          operationId: "registerItemBarcode",
          summary: "Register new barcode or packaging multiplier for item",
          parameters: [aeIdParam, uuidPathParam("item_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/CreateItemBarcodeRequest" },
              },
            },
          },
          responses: {
            "201": {
              description: "Item barcode registered",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ItemBarcodeResponseEnvelope" },
                },
              },
            },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/batches": {
        get: {
          operationId: "listItemBatches",
          summary: "List batches/lots filtered by item, warehouse, or status",
          parameters: [
            aeIdParam,
            { name: "item_id", in: "query", required: false, schema: { type: "string", format: "uuid" } },
            { name: "warehouse_id", in: "query", required: false, schema: { type: "string", format: "uuid" } },
            { name: "status", in: "query", required: false, schema: { type: "string", enum: ["ACTIVE", "EXPIRED", "DEPLETED", "QUARANTINED"] } },
          ],
          responses: {
            "200": {
              description: "List of batches/lots",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/BatchListResponseEnvelope" },
                },
              },
            },
            ...standardErrorResponses,
          },
        },
        post: {
          operationId: "createItemBatch",
          summary: "Create new batch/lot with lot_number, received_date, and expiry_date",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/CreateBatchRequest" },
              },
            },
          },
          responses: {
            "201": {
              description: "Batch created",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/BatchResponseEnvelope" },
                },
              },
            },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/batches/{batch_id}": {
        patch: {
          operationId: "updateItemBatch",
          summary: "Update batch status (quarantine/active/expired), expiry date, or quantities",
          parameters: [aeIdParam, uuidPathParam("batch_id")],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/UpdateBatchRequest" },
              },
            },
          },
          responses: {
            "200": {
              description: "Batch updated",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/BatchResponseEnvelope" },
                },
              },
            },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/batches/fefo-allocate-preview": {
        post: {
          operationId: "previewFefoAllocation",
          summary: "Deterministic simulation of First-Expired, First-Out batch allocation without state mutation",
          parameters: [aeIdParam],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/FefoAllocatePreviewRequest" },
              },
            },
          },
          responses: {
            "200": {
              description: "FEFO allocation preview result",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/FefoAllocatePreviewResponseEnvelope" },
                },
              },
            },
            ...standardErrorResponses,
          },
        },
      },
      "/me/notification-preferences": {
        get: {
          operationId: "getMyNotificationPreferences",
          summary: "Get current caller M51 notification preferences (global or per accounting_entity_id)",
          parameters: [
            { name: "accounting_entity_id", in: "query", required: false, schema: { type: "string", format: "uuid" } },
          ],
          responses: {
            "200": {
              description: "Notification preferences",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/NotificationPreferencesResponseEnvelope" },
                },
              },
            },
            ...standardErrorResponses,
          },
        },
        put: {
          operationId: "updateMyNotificationPreferences",
          summary: "Update current caller M51 notification preferences (global or per accounting_entity_id)",
          parameters: [
            { name: "accounting_entity_id", in: "query", required: false, schema: { type: "string", format: "uuid" } },
          ],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/NotificationPreferencesRequest" },
              },
            },
          },
          responses: {
            "200": {
              description: "Updated notification preferences",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/NotificationPreferencesResponseEnvelope" },
                },
              },
            },
            ...standardErrorResponses,
          },
        },
      },
      "/me/notifications": {
        get: {
          operationId: "listMyNotifications",
          summary: "List notifications feed for current user principal",
          parameters: [
            { name: "accounting_entity_id", in: "query", required: false, schema: { type: "string", format: "uuid" } },
            { name: "category", in: "query", required: false, schema: { type: "string", enum: [...APPROVED_NOTIFICATION_CATEGORIES] } },
            { name: "status", in: "query", required: false, schema: { type: "string", enum: ["unread", "read", "dismissed"] } },
            { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 200 } },
          ],
          responses: {
            "200": {
              description: "List of notifications",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/NotificationListResponseEnvelope" },
                },
              },
            },
            ...standardErrorResponses,
          },
        },
      },
      "/me/notifications/{notification_id}/read": {
        post: {
          operationId: "markMyNotificationRead",
          summary: "Mark specific notification as read",
          parameters: [uuidPathParam("notification_id")],
          responses: {
            "200": {
              description: "Notification marked as read",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/NotificationResponseEnvelope" },
                },
              },
            },
            ...standardErrorResponses,
          },
        },
      },
      "/me/notifications/{notification_id}/dismiss": {
        post: {
          operationId: "dismissMyNotification",
          summary: "Dismiss specific notification",
          parameters: [uuidPathParam("notification_id")],
          responses: {
            "200": {
              description: "Notification dismissed",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/NotificationResponseEnvelope" },
                },
              },
            },
            ...standardErrorResponses,
          },
        },
      },
      "/me/notifications/read-all": {
        post: {
          operationId: "markAllMyNotificationsRead",
          summary: "Mark all unread notifications as read for current user principal",
          responses: {
            "200": {
              description: "All notifications marked as read",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/ReadAllNotificationsResponseEnvelope" },
                },
              },
            },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/notifications/evaluate-alerts": {
        post: {
          operationId: "evaluateAlerts",
          summary: "Evaluate expiry/reorder alerts and emit idempotent notifications to entity members",
          parameters: [aeIdParam],
          requestBody: {
            required: false,
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/EvaluateAlertsRequest" },
              },
            },
          },
          responses: {
            "200": {
              description: "Evaluated alerts result",
              content: {
                "application/json": {
                  schema: { $ref: "#/components/schemas/EvaluateAlertsResponseEnvelope" },
                },
              },
            },
            ...standardErrorResponses,
          },
        },
      },
      "/entities/{ae_id}/journal-entries/{entry_id}": {
        get: {
          operationId: "getJournalEntryDetail",
          summary: "Fetch full immutable journal entry detail with postings and reversal links (M01)",
          parameters: [aeIdParam, uuidPathParam("entry_id")],
          responses: { "200": { description: "Journal entry detail" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/accounts": {
        get: {
          operationId: "listAccounts",
          summary: "List paginated chart of accounts for the entity with SQL limit/offset and classification filters (M02)",
          parameters: [
            aeIdParam,
            { name: "include_inactive", in: "query", required: false, schema: { type: "boolean" } },
            { name: "is_active", in: "query", required: false, schema: { type: "boolean" } },
            { name: "is_postable", in: "query", required: false, schema: { type: "boolean" } },
            { name: "account_class", in: "query", required: false, schema: { type: "string" } },
            { name: "search", in: "query", required: false, schema: { type: "string" } },
            { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 200, default: 100 } },
            { name: "offset", in: "query", required: false, schema: { type: "integer", minimum: 0, default: 0 } },
          ],
          responses: { "200": { description: "Paginated chart of accounts list with total_count, limit, offset" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createAccount",
          summary: "Create a new ledger account (M02)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
          responses: { "201": { description: "Ledger account created" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/accounts/{account_id}": {
        patch: {
          operationId: "updateAccount",
          summary: "Update editable attributes of a ledger account with hierarchy cycle protection (M02)",
          parameters: [aeIdParam, uuidPathParam("account_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
          responses: { "200": { description: "Ledger account updated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/accounts/{account_id}/deactivate": {
        post: {
          operationId: "deactivateAccount",
          summary: "Deactivate an unused ledger account (rejects accounts with postings, active posting maps, or active children)",
          parameters: [aeIdParam, uuidPathParam("account_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
          responses: { "200": { description: "Ledger account deactivated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/posting-maps": {
        get: {
          operationId: "listPostingMaps",
          summary: "List configured control/posting maps across the 30 canonical keys (M02)",
          parameters: [aeIdParam],
          responses: { "200": { description: "Posting maps list" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/posting-maps/{mapping_key}": {
        put: {
          operationId: "upsertPostingMap",
          summary: "Create or update a canonical posting map binding enforcing 30-key class, normal_side, base-currency, and non-FX-position policy (M02)",
          parameters: [aeIdParam, stringPathParam("mapping_key"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
          responses: { "200": { description: "Posting map updated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/receivables": {
        get: {
          operationId: "listReceivables",
          summary: "List open and partially paid posted sales invoices as of date",
          parameters: [
            aeIdParam,
            { name: "as_of_date", in: "query", required: false, schema: { type: "string", format: "date" } },
            { name: "party_link_id", in: "query", required: false, schema: { type: "string", format: "uuid" } },
            { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 200, default: 50 } },
            { name: "offset", in: "query", required: false, schema: { type: "integer", minimum: 0, default: 0 } },
          ],
          responses: { "200": { description: "Open receivables page" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/customers/{customer_id}/statement": {
        get: {
          operationId: "getCustomerStatement",
          summary: "Currency-separated customer statement with opening and running balances",
          parameters: [
            aeIdParam,
            uuidPathParam("customer_id"),
            { name: "from_date", in: "query", required: false, schema: { type: "string", format: "date" } },
            { name: "to_date", in: "query", required: false, schema: { type: "string", format: "date" } },
          ],
          responses: { "200": { description: "Customer statement separated by currency" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/reports/aging": {
        get: {
          operationId: "getUnifiedAgingReport",
          summary: "Historically accurate AR/AP aging report with per-currency Subledger-to-GL control account reconciliation",
          parameters: [
            aeIdParam,
            { name: "ledger_type", in: "query", required: true, schema: { type: "string", enum: ["ar", "ap"] } },
            { name: "as_of_date", in: "query", required: false, schema: { type: "string", format: "date" } },
            { name: "party_link_id", in: "query", required: false, schema: { type: "string", format: "uuid" } },
            { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 200, default: 50 } },
            { name: "offset", in: "query", required: false, schema: { type: "integer", minimum: 0, default: 0 } },
          ],
          responses: { "200": { description: "Unified aging report with GL control reconciliation" }, ...standardErrorResponses },
        },
      },

      "/entities/{ae_id}/approval-workflows": {
        get: { operationId: "listApprovalWorkflows", summary: "List M50 multi-stage approval workflow definitions", parameters: [aeIdParam], responses: { "200": { description: "Workflow definitions including version and ordered stages", content: approvalWorkflowListContent }, ...standardErrorResponses } },
        post: {
          operationId: "createApprovalWorkflow", summary: "Create an inactive M50 multi-stage approval workflow",
          parameters: [aeIdParam,idempotencyHeaderParam,requestHashHeaderParam],
          requestBody: { required: true, content: { "application/json": { schema: { type: "object", additionalProperties: false, required: ["workflow_code","document_type","min_amount_minor","steps"], properties: { workflow_code: {type:"string",minLength:2,maxLength:64}, document_type: {type:"string",enum:["supplier_invoice","supplier_payment","stock_transfer","expense_claim","depreciation_run","fx_revaluation","remittance_change_request","exchange_rate_proposal"]}, min_amount_minor: {type:"string",pattern:"^(0|[1-9][0-9]*)$"}, steps: {type:"array",minItems:1,maxItems:20,items:{type:"object",additionalProperties:false,required:["required_role_code"],properties:{required_role_code:{type:"string",enum:["owner","admin"]}}}} } } } } },
          responses: { "201": {description:"Workflow created inactive",content:approvalWorkflowContent("created_at_utc")}, ...standardErrorResponses }
        }
      },
      "/entities/{ae_id}/approval-workflows/{workflow_id}": {
        patch: {
          operationId: "updateApprovalWorkflow", summary: "Update an inactive and unused workflow with optimistic version check",
          parameters: [aeIdParam,uuidPathParam("workflow_id"),idempotencyHeaderParam,requestHashHeaderParam],
          requestBody: {required:true,content:{"application/json":{schema:{type:"object",additionalProperties:false,required:["expected_version","workflow_code","document_type","min_amount_minor","steps"],properties:{expected_version:{type:"integer",minimum:1},workflow_code:{type:"string",minLength:2,maxLength:64},document_type:{type:"string",enum:["supplier_invoice","supplier_payment","stock_transfer","expense_claim","depreciation_run","fx_revaluation","remittance_change_request","exchange_rate_proposal"]},min_amount_minor:{type:"string",pattern:"^(0|[1-9][0-9]*)$"},steps:{type:"array",minItems:1,maxItems:20,items:{type:"object",additionalProperties:false,required:["required_role_code"],properties:{required_role_code:{type:"string",enum:["owner","admin"]}}}}}}}}},
          responses: {"200":{description:"Workflow updated and version incremented",content:approvalWorkflowContent("updated_at_utc")},...standardErrorResponses}
        }
      },
      "/entities/{ae_id}/approval-workflows/{workflow_id}/activate": {
        post: {operationId:"activateApprovalWorkflow",summary:"Activate workflow after eligible approver capacity check",parameters:[aeIdParam,uuidPathParam("workflow_id"),idempotencyHeaderParam,requestHashHeaderParam],requestBody:{required:true,content:{"application/json":{schema:{type:"object",additionalProperties:false,required:["expected_version"],properties:{expected_version:{type:"integer",minimum:1}}}}}},responses:{"200":{description:"Workflow activated",content:approvalWorkflowContent("updated_at_utc")},...standardErrorResponses}}
      },
      "/entities/{ae_id}/approval-workflows/{workflow_id}/deactivate": {
        post: {operationId:"deactivateApprovalWorkflow",summary:"Deactivate workflow for new submissions only; in-flight chains remain pinned",parameters:[aeIdParam,uuidPathParam("workflow_id"),idempotencyHeaderParam,requestHashHeaderParam],requestBody:{required:true,content:{"application/json":{schema:{type:"object",additionalProperties:false,required:["expected_version"],properties:{expected_version:{type:"integer",minimum:1}}}}}},responses:{"200":{description:"Workflow deactivated",content:approvalWorkflowContent("updated_at_utc")},...standardErrorResponses}}
      },
      "/entities/{ae_id}/approvals": {
        get: {
          operationId: "listApprovals",
          summary: "Unified SQL-paginated maker-checker approvals inbox over approval_instances and live pending domain documents (M45)",
          parameters: [
            aeIdParam,
            { name: "status", in: "query", required: false, schema: { type: "string", enum: ["pending", "approved", "rejected", "expired"] } },
            { name: "document_type", in: "query", required: false, schema: { type: "string" } },
            { name: "mine", in: "query", required: false, schema: { type: "boolean" } },
            { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 200, default: 50 } },
            { name: "offset", in: "query", required: false, schema: { type: "integer", minimum: 0, default: 0 } },
          ],
          responses: { "200": { description: "Approvals inbox page with supports_reject and reject_block_reason flags" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/approvals/submit": {
        post: {
          operationId: "submitApprovalRequest",
          summary: "Submit a pending domain document for maker-checker approval with concurrency locking (M45)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
          responses: { "201": { description: "Approval request submitted" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/approvals/{approval_id}": {
        get: {
          operationId: "getApprovalDetail",
          summary: "Fetch maker-checker approval item detail reconciled against live source document state (M45)",
          parameters: [aeIdParam, uuidPathParam("approval_id")],
          responses: { "200": { description: "Approval item detail" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/approvals/{approval_id}/decide": {
        post: {
          operationId: "decideApproval",
          summary: "Approve or reject a pending maker-checker request (enforces checker <> maker, source-doc eligibility, native reject support fail-closed 409, and delegates to real domain service)",
          parameters: [aeIdParam, uuidPathParam("approval_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
          responses: { "200": { description: "Approval decided" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/modules/universal-catalog": {
        get: {
          operationId: "getUniversalModuleCatalog",
          summary: "Universal 60-Module Catalog & Wave Crosswalk with dynamic activation state",
          parameters: [aeIdParam],
          responses: { "200": { description: "Universal 60-module catalog" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/modules/{module_code}/entitlement": {
        put: {
          operationId: "updateModuleEntitlement",
          summary: "Set entity module entitlement status (ENABLED, DISABLED, SUSPENDED) independent of config enablement",
          parameters: [
            aeIdParam,
            { name: "module_code", in: "path", required: true, schema: { type: "string", pattern: "^M(0[1-9]|[1-5][0-9]|60)$" } },
            idempotencyHeaderParam,
            requestHashHeaderParam,
          ],
          requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
          responses: { "200": { description: "Module entitlement updated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/config": {
        get: {
          operationId: "listConfigurationEntries",
          summary: "List visible configuration entries across Platform, Workspace, AccountingEntity, and Site scopes (secret values masked)",
          parameters: [aeIdParam],
          responses: { "200": { description: "Configuration entries list" }, ...standardErrorResponses },
        },
        put: {
          operationId: "putConfigurationEntry",
          summary: "Set hierarchical configuration entry (Site -> AccountingEntity -> Workspace; Platform scope forbidden via tenant API)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
          responses: { "200": { description: "Configuration entry saved" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/config/resolve": {
        get: {
          operationId: "resolveConfigurationEntry",
          summary: "Resolve effective configuration value down the fallback hierarchy with fail-closed semantics",
          parameters: [
            aeIdParam,
            { name: "namespace", in: "query", required: true, schema: { type: "string" } },
            { name: "key", in: "query", required: true, schema: { type: "string" } },
            { name: "site_id", in: "query", required: false, schema: { type: "string", format: "uuid" } },
          ],
          responses: { "200": { description: "Effective configuration resolved" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/quotas/reserve": {
        post: {
          operationId: "reserveQuotaUnits",
          summary: "Atomically reserve quota units against entity quota with TTL expiration",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
          responses: { "201": { description: "Quota reserved" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/quotas/consume": {
        post: {
          operationId: "consumeQuotaUnits",
          summary: "Atomically consume quota units against reservation or direct usage balance",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
          responses: { "200": { description: "Quota consumed" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/quotas/release/{id}": {
        post: {
          operationId: "releaseQuotaReservation",
          summary: "Release an active unconsumed quota reservation",
          parameters: [aeIdParam, uuidPathParam("id"), idempotencyHeaderParam, requestHashHeaderParam],
          responses: { "200": { description: "Quota reservation released" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/quotas/status": {
        get: {
          operationId: "getQuotaUsageStatus",
          summary: "Get current usage, reservations, and remaining balances across all entity quotas",
          parameters: [aeIdParam],
          responses: { "200": { description: "Quota status report" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/custom-fields/definitions": {
        post: {
          operationId: "createCustomFieldDefinition",
          summary: "Define a type-safe custom field for an entity type",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
          responses: { "201": { description: "Custom field defined" }, ...standardErrorResponses },
        },
        get: {
          operationId: "listCustomFieldDefinitions",
          summary: "List custom field definitions for a target entity type",
          parameters: [
            aeIdParam,
            { name: "target_entity_type", in: "query", required: true, schema: { type: "string" } },
          ],
          responses: { "200": { description: "Custom field definitions" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/custom-fields/values": {
        post: {
          operationId: "setCustomFieldValue",
          summary: "Set custom field value with schema validation, role check (viewer blocked), and PII audit",
          parameters: [aeIdParam, requestHashHeaderParam],
          requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
          responses: { "200": { description: "Custom field value saved" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/custom-fields/values/{target_id}": {
        get: {
          operationId: "getCustomFieldValues",
          summary: "Get custom field values for a resource target (confidential/restricted PII redacted without entity.settings.manage)",
          parameters: [aeIdParam, uuidPathParam("target_id")],
          responses: { "200": { description: "Custom field values" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/rules": {
        post: {
          operationId: "createDeclarativeRule",
          summary: "Create a safe AST declarative business rule",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
          responses: { "201": { description: "Declarative rule created" }, ...standardErrorResponses },
        },
        get: {
          operationId: "listDeclarativeRules",
          summary: "List declarative rules with optional target_event filter",
          parameters: [
            aeIdParam,
            { name: "target_event", in: "query", required: false, schema: { type: "string" } },
          ],
          responses: { "200": { description: "Declarative rules list" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/rules/evaluate": {
        post: {
          operationId: "evaluateDeclarativeRules",
          summary: "Evaluate active declarative rules against domain event context using sandboxed AST evaluator",
          parameters: [aeIdParam, requestHashHeaderParam],
          requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
          responses: { "200": { description: "Rule evaluation results" }, ...standardErrorResponses },
        },
      },
      "/compliance/packs": {
        get: {
          operationId: "listCompliancePacks",
          summary: "List global statutory compliance packs (ZATCA, Peppol, Tax-Audit)",
          responses: { "200": { description: "Available compliance packs" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/compliance/subscriptions": {
        post: {
          operationId: "subscribeCompliancePack",
          summary: "Subscribe entity to a regional compliance pack (e.g. ZATCA Phase 2)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
          responses: { "201": { description: "Compliance pack subscribed" }, ...standardErrorResponses },
        },
        get: {
          operationId: "getEntityComplianceSubscriptions",
          summary: "List active compliance pack subscriptions for entity",
          parameters: [aeIdParam],
          responses: { "200": { description: "Active compliance subscriptions" }, ...standardErrorResponses },
        },
      },
      "/profile/devices/enroll": {
        post: {
          operationId: "enrollDeviceSelfService",
          summary: "Self-enroll client device with ECDSA P-256 SPKI public key bound to verified bearer identity and active AE membership",
          parameters: [
            idempotencyHeaderParam,
            { name: "X-Accounting-Entity-Id", in: "header", required: false, schema: { type: "string", format: "uuid" } },
          ],
          requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
          responses: { "201": { description: "Device enrolled" }, ...standardErrorResponses },
        },
      },
      "/profile/devices": {
        get: {
          operationId: "listMyEnrolledDevices",
          summary: "List devices enrolled by the authenticated user",
          responses: { "200": { description: "Enrolled devices" }, ...standardErrorResponses },
        },
      },
      "/devices/challenge": {
        post: {
          operationId: "createDeviceChallenge",
          summary: "Issue an authenticated cryptographic challenge nonce for device proof-of-possession",
          requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
          responses: { "200": { description: "Challenge issued" }, ...standardErrorResponses },
        },
      },
      "/devices/verify-signature": {
        post: {
          operationId: "verifyDeviceSignature",
          summary: "Verify authenticated ECDSA P-256 signature over challenge nonce and payload canonical hash",
          requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
          responses: { "200": { description: "Signature verification result" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/devices": {
        get: {
          operationId: "listEntityDevicesAdmin",
          summary: "Admin device inventory across accounting entity (requires device.read)",
          parameters: [aeIdParam],
          responses: { "200": { description: "Entity devices list" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/devices/{device_id}/status": {
        post: {
          operationId: "updateDeviceStatusAdmin",
          summary: "Suspend, reactivate, or revoke device enrollment (requires device.suspend or device.revoke)",
          parameters: [aeIdParam, uuidPathParam("device_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
          responses: { "200": { description: "Device status updated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/journals": {
        get: {
          operationId: "listJournals",
          summary: "List M03 named accounting journals for the accounting entity",
          parameters: [
            aeIdParam,
            { name: "active_only", in: "query", required: false, schema: { type: "boolean" } },
          ],
          responses: { "200": { description: "Named journals list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createJournal",
          summary: "Create a named accounting journal (M03)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Named journal created" }, "200": { description: "Idempotent replay" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/journals/{journal_id}": {
        patch: {
          operationId: "updateJournal",
          summary: "Update a named accounting journal with optimistic concurrency (M03)",
          parameters: [aeIdParam, uuidPathParam("journal_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Named journal updated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/parties": {
        get: {
          operationId: "listUnifiedParties",
          summary: "List M06 unified workspace party identities and accounting-entity party links (supports role filter customer|supplier|both|unlinked and search query q)",
          parameters: [
            aeIdParam,
            { name: "role", in: "query", required: false, schema: { type: "string", enum: ["customer", "supplier", "both", "unlinked"] } },
            { name: "q", in: "query", required: false, schema: { type: "string" } },
          ],
          responses: { "200": { description: "Unified parties directory" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createUnifiedParty",
          summary: "Create a workspace party identity and optionally link it to the accounting entity (M06)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Unified party created" }, "200": { description: "Idempotent replay" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/parties/{party_identity_id}": {
        patch: {
          operationId: "updateUnifiedParty",
          summary: "Update a workspace party identity and/or create/update its accounting-entity party link (M06)",
          parameters: [aeIdParam, uuidPathParam("party_identity_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Unified party updated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/quotations": {
        get: {
          operationId: "listQuotations",
          summary: "List sales quotations (M07)",
          parameters: [aeIdParam],
          responses: { "200": { description: "Quotations list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createQuotation",
          summary: "Create a sales quotation (M07)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Quotation created" }, "200": { description: "Idempotent replay" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/quotations/{quotation_id}/revisions": {
        post: {
          operationId: "createQuotationRevision",
          summary: "Create a new immutable quotation revision superseding the previously issued revision (M07)",
          parameters: [aeIdParam, uuidPathParam("quotation_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "New quotation revision created" }, "200": { description: "Idempotent replay" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/quotations/{quotation_id}/transition": {
        post: {
          operationId: "transitionQuotation",
          summary: "Transition quotation lifecycle status (M07)",
          parameters: [aeIdParam, uuidPathParam("quotation_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Quotation transitioned" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/quotations/{quotation_id}/convert-to-order": {
        post: {
          operationId: "convertQuotationToOrder",
          summary: "Atomically convert accepted quotation to a Sales Order (M07 -> M08)",
          parameters: [aeIdParam, uuidPathParam("quotation_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Sales Order created from quotation" }, "200": { description: "Idempotent replay" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/price-tiers": {
        get: {
          operationId: "listPriceTiers",
          summary: "List multi-tier pricing rules (M07/M24)",
          parameters: [aeIdParam, { name: "item_id", in: "query", required: false, schema: { type: "string", format: "uuid" } }],
          responses: { "200": { description: "Price tiers list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createPriceTier",
          summary: "Create a multi-tier pricing rule (M07/M24)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Price tier created" }, "200": { description: "Idempotent replay" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/price-tiers/resolve": {
        get: {
          operationId: "resolvePriceTier",
          summary: "Resolve effective unit price for item, currency, and scaled quantity (M07/M24)",
          parameters: [
            aeIdParam,
            { name: "item_id", in: "query", required: true, schema: { type: "string", format: "uuid" } },
            { name: "currency_code", in: "query", required: true, schema: { type: "string" } },
            { name: "qty_scaled", in: "query", required: true, schema: { type: "string" } },
            { name: "tier_code", in: "query", required: false, schema: { type: "string" } },
          ],
          responses: { "200": { description: "Resolved price tier" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/crm/leads": {
        get: {
          operationId: "listCrmLeads",
          summary: "List CRM leads (M07/M46)",
          parameters: [aeIdParam],
          responses: { "200": { description: "CRM leads list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createCrmLead",
          summary: "Create a CRM lead (M07/M46)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "CRM lead created" }, "200": { description: "Idempotent replay" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/crm/opportunities": {
        get: {
          operationId: "listCrmOpportunities",
          summary: "List CRM opportunities (M07/M46)",
          parameters: [aeIdParam],
          responses: { "200": { description: "CRM opportunities list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createCrmOpportunity",
          summary: "Create a CRM opportunity with same-entity lead/party validation (M07/M46)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "CRM opportunity created" }, "200": { description: "Idempotent replay" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/crm/leads/{lead_id}": {
        patch: {
          operationId: "updateCrmLead",
          summary: "Update a CRM lead with optimistic version check (M46)",
          parameters: [aeIdParam, uuidPathParam("lead_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "CRM lead updated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/crm/leads/{lead_id}/convert": {
        post: {
          operationId: "convertCrmLead",
          summary: "Atomically convert a CRM lead to a customer party and optional opportunity (M46)",
          parameters: [aeIdParam, uuidPathParam("lead_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "CRM lead converted" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/crm/opportunities/{opportunity_id}": {
        patch: {
          operationId: "updateCrmOpportunity",
          summary: "Update a CRM opportunity with optimistic version check (M46)",
          parameters: [aeIdParam, uuidPathParam("opportunity_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "CRM opportunity updated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/crm/opportunities/{opportunity_id}/close": {
        post: {
          operationId: "closeCrmOpportunity",
          summary: "Close a CRM opportunity as won or lost without automatic invoicing (M46)",
          parameters: [aeIdParam, uuidPathParam("opportunity_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "CRM opportunity closed" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/booking-resources": {
        get: { operationId: "listBookingResources", summary: "List bookable resources (M44)", parameters: [aeIdParam, { name: "include_inactive", in: "query", required: false, schema: { type: "boolean" } }], responses: { "200": { description: "Booking resources list" }, ...standardErrorResponses } },
        post: { operationId: "createBookingResource", summary: "Create a booking resource with slot and tax policy (M44)", parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam], requestBody: commandRequestBody, responses: { "201": { description: "Booking resource created" }, "200": { description: "Idempotent replay" }, ...standardErrorResponses } },
      },
      "/entities/{ae_id}/booking-resources/{resource_id}": {
        patch: { operationId: "updateBookingResource", summary: "Update booking resource pricing and tax policy; requires expected_version (M44)", parameters: [aeIdParam, uuidPathParam("resource_id"), idempotencyHeaderParam, requestHashHeaderParam], requestBody: expectedVersionCommandRequestBody, responses: { "200": { description: "Booking resource updated" }, ...standardErrorResponses } },
      },
      "/entities/{ae_id}/booking-resources/{resource_id}/deactivate": {
        post: { operationId: "deactivateBookingResource", summary: "Deactivate a booking resource; requires expected_version (M44)", parameters: [aeIdParam, uuidPathParam("resource_id"), idempotencyHeaderParam, requestHashHeaderParam], requestBody: expectedVersionCommandRequestBody, responses: { "200": { description: "Booking resource deactivated" }, ...standardErrorResponses } },
      },
      "/entities/{ae_id}/bookings": {
        get: { operationId: "listBookings", summary: "List bookings with optional time-window filters (M44)", parameters: [aeIdParam, { name: "from_utc", in: "query", required: false, schema: { type: "string", format: "date-time" } }, { name: "to_utc", in: "query", required: false, schema: { type: "string", format: "date-time" } }], responses: { "200": { description: "Bookings list" }, ...standardErrorResponses } },
        post: { operationId: "createBooking", summary: "Create a resource booking with immutable BigInt price and tax snapshots (M44)", parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam], requestBody: commandRequestBody, responses: { "201": { description: "Booking created" }, "200": { description: "Idempotent replay" }, ...standardErrorResponses } },
      },
      "/entities/{ae_id}/bookings/{booking_id}": {
        patch: { operationId: "updateBooking", summary: "Update an unfinished booking; amounts change only with resource or time (M44)", parameters: [aeIdParam, uuidPathParam("booking_id"), idempotencyHeaderParam, requestHashHeaderParam], requestBody: commandRequestBody, responses: { "200": { description: "Booking updated" }, ...standardErrorResponses } },
      },
      "/bookings/{booking_id}/draft-invoice": {
        post: { operationId: "createBookingDraftInvoice", summary: "Create and link a one-time draft sales invoice for a completed booking (M44)", parameters: [uuidPathParam("booking_id"), { name: "ae_id", in: "query", required: true, schema: { type: "string", format: "uuid" } }, idempotencyHeaderParam, requestHashHeaderParam], requestBody: commandRequestBody, responses: { "201": { description: "Draft invoice created and linked to completed booking" }, "200": { description: "Idempotent replay" }, ...standardErrorResponses } },
      },
      "/entities/{ae_id}/bookings/{booking_id}/check-in": {
        post: { operationId: "checkInBooking", summary: "Check in a confirmed booking (M44)", parameters: [aeIdParam, uuidPathParam("booking_id"), idempotencyHeaderParam, requestHashHeaderParam], requestBody: commandRequestBody, responses: { "200": { description: "Booking checked in" }, ...standardErrorResponses } },
      },
      "/entities/{ae_id}/bookings/{booking_id}/check-out": {
        post: { operationId: "checkOutBooking", summary: "Check out a booking and transition it to completed (M44)", parameters: [aeIdParam, uuidPathParam("booking_id"), idempotencyHeaderParam, requestHashHeaderParam], requestBody: commandRequestBody, responses: { "200": { description: "Booking completed" }, ...standardErrorResponses } },
      },
      "/entities/{ae_id}/bookings/{booking_id}/cancel": {
        post: { operationId: "cancelBooking", summary: "Cancel a non-final booking (M44)", parameters: [aeIdParam, uuidPathParam("booking_id"), idempotencyHeaderParam, requestHashHeaderParam], requestBody: commandRequestBody, responses: { "200": { description: "Booking cancelled" }, ...standardErrorResponses } },
      },
      "/entities/{ae_id}/sales-orders": {
        get: {
          operationId: "listSalesOrders",
          summary: "List sales orders (M08)",
          parameters: [aeIdParam],
          responses: { "200": { description: "Sales orders list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createSalesOrder",
          summary: "Create a sales order (M08)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Sales order created" }, "200": { description: "Idempotent replay" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/sales-orders/{sales_order_id}/transition": {
        post: {
          operationId: "transitionSalesOrder",
          summary: "Transition sales order status (M08)",
          parameters: [aeIdParam, uuidPathParam("sales_order_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Sales order transitioned" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/pos/sessions": {
        get: {
          operationId: "listPosSessions",
          summary: "List POS cash drawer sessions (M09)",
          parameters: [aeIdParam],
          responses: { "200": { description: "POS sessions list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "openPosSession",
          summary: "Open a POS cash drawer session (M09)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "POS session opened" }, "200": { description: "Idempotent replay" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/pos/sessions/{pos_session_id}/close": {
        post: {
          operationId: "closePosSession",
          summary: "Close POS session and compute exact BigInt cash variance (M09)",
          parameters: [aeIdParam, uuidPathParam("pos_session_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "POS session closed" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/pos/orders": {
        get: {
          operationId: "listPosOrders",
          summary: "List POS retail orders (M09)",
          parameters: [aeIdParam, { name: "pos_session_id", in: "query", required: false, schema: { type: "string", format: "uuid" } }],
          responses: { "200": { description: "POS orders list" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/pos/checkout": {
        post: {
          operationId: "checkoutPosOrder",
          summary: "Complete idempotent POS retail checkout with atomic stock decrement (M09)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "POS order completed" }, "200": { description: "Idempotent replay" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/sales-deliveries": {
        post: {
          operationId: "createSalesDelivery",
          summary: "Dispatch sales delivery against a sales order with atomic stock movement (M11)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Sales delivery recorded" }, "200": { description: "Idempotent replay" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/recurring-templates": {
        get: {
          operationId: "listRecurringTemplates",
          summary: "List recurring billing templates (M13)",
          parameters: [aeIdParam],
          responses: { "200": { description: "Recurring templates list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createRecurringTemplate",
          summary: "Create a recurring billing template (M13)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Recurring template created" }, "200": { description: "Idempotent replay" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/recurring-templates/run-due": {
        post: {
          operationId: "runDueRecurringTemplates",
          summary: "Claim and execute due recurring billing templates idempotently (M13)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Due recurring template runs processed" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/installment-schedules": {
        get: {
          operationId: "listInstallmentSchedules",
          summary: "List installment schedules (M13)",
          parameters: [
            aeIdParam,
            { name: "source_table", in: "query", required: false, schema: { type: "string" } },
            { name: "source_id", in: "query", required: false, schema: { type: "string", format: "uuid" } },
          ],
          responses: { "200": { description: "Installment schedules list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createInstallmentSchedule",
          summary: "Create an installment schedule with allowlisted source validation (M13)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Installment schedule created" }, "200": { description: "Idempotent replay" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/installment-schedules/{schedule_id}/pay": {
        post: {
          operationId: "recordInstallmentPayment",
          summary: "Record installment payment with overpayment protection (M13)",
          parameters: [aeIdParam, uuidPathParam("schedule_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Installment payment recorded" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/purchase-orders": {
        get: {
          operationId: "listPurchaseOrders",
          summary: "List purchase orders (M14)",
          parameters: [aeIdParam],
          responses: { "200": { description: "Purchase orders list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createPurchaseOrder",
          summary: "Create a purchase order (M14)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Purchase order created" }, "200": { description: "Idempotent replay" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/purchase-orders/{purchase_order_id}/transition": {
        post: {
          operationId: "transitionPurchaseOrder",
          summary: "Transition purchase order lifecycle status (M14)",
          parameters: [aeIdParam, uuidPathParam("purchase_order_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Purchase order transitioned" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/backup-jobs": {
        get: {
          operationId: "listBackupJobs",
          summary: "List encrypted entity backup jobs without exposing raw ciphertext (M56)",
          parameters: [aeIdParam],
          responses: { "200": { description: "Backup jobs list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createBackupJob",
          summary: "Create an AES-256-GCM encrypted entity backup snapshot with SHA-256 & ledger fingerprint (M56)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Encrypted backup job created" }, "200": { description: "Idempotent replay" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/backup-jobs/{job_id}": {
        get: {
          operationId: "getBackupJob",
          summary: "Inspect a single encrypted backup job metadata and verification status (M56)",
          parameters: [aeIdParam, uuidPathParam("job_id")],
          responses: { "200": { description: "Backup job details" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/backup-jobs/{job_id}/verify-restore": {
        post: {
          operationId: "verifyBackupRestore",
          summary: "Non-destructively decrypt and verify backup integrity, checksum, row counts, and ledger balance (M56)",
          parameters: [aeIdParam, uuidPathParam("job_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Backup restore verification succeeded" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/dimensions": {
        get: {
          operationId: "listAnalyticalDimensions",
          summary: "List analytical accounting dimensions for an accounting entity (M35)",
          parameters: [aeIdParam],
          responses: { "200": { description: "Analytical dimensions list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createAnalyticalDimension",
          summary: "Create a new analytical dimension (M35)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Analytical dimension created" }, "200": { description: "Idempotent replay" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/dimensions/{dimension_id}": {
        patch: {
          operationId: "updateAnalyticalDimension",
          summary: "Update an analytical dimension (M35)",
          parameters: [aeIdParam, uuidPathParam("dimension_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Analytical dimension updated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/cost-centers": {
        get: {
          operationId: "listCostCenters",
          summary: "List hierarchical cost centers for an accounting entity (M35)",
          parameters: [aeIdParam],
          responses: { "200": { description: "Cost centers list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createCostCenter",
          summary: "Create a hierarchical cost center optionally linked to an analytical dimension (M35)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Cost center created" }, "200": { description: "Idempotent replay" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/cost-centers/summary": {
        get: {
          operationId: "getCostCenterSummary",
          summary: "Server-computed base-currency financial summary per cost center from postings (M35)",
          parameters: [aeIdParam],
          responses: { "200": { description: "Cost center financial summary" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/cost-centers/{cost_center_id}": {
        patch: {
          operationId: "updateCostCenter",
          summary: "Update cost center details or parent hierarchy with concurrency-safe cycle prevention (M35)",
          parameters: [aeIdParam, uuidPathParam("cost_center_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Cost center updated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/cost-centers/{cost_center_id}/deactivate": {
        post: {
          operationId: "deactivateCostCenter",
          summary: "Deactivate a cost center (M35)",
          parameters: [aeIdParam, uuidPathParam("cost_center_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Cost center deactivated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/cost-centers/{cost_center_id}/activate": {
        post: {
          operationId: "activateCostCenter",
          summary: "Activate a cost center (M35)",
          parameters: [aeIdParam, uuidPathParam("cost_center_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Cost center activated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/budgets": {
        get: {
          operationId: "listBudgets",
          summary: "List budgets for an accounting entity (M36)",
          parameters: [aeIdParam],
          responses: { "200": { description: "Budgets list" }, ...standardErrorResponses },
        },
        post: {
          operationId: "createBudget",
          summary: "Create a draft budget with period/account/cost-center lines (M36)",
          parameters: [aeIdParam, idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "201": { description: "Draft budget created" }, "200": { description: "Idempotent replay" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/budgets/{budget_id}": {
        get: {
          operationId: "getBudget",
          summary: "Get a single budget and its lines (M36)",
          parameters: [aeIdParam, uuidPathParam("budget_id")],
          responses: { "200": { description: "Budget detail" }, ...standardErrorResponses },
        },
        patch: {
          operationId: "updateDraftBudget",
          summary: "Update a draft budget and its lines; rejected with 409 after approval (M36)",
          parameters: [aeIdParam, uuidPathParam("budget_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Draft budget updated" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/budgets/{budget_id}/variance": {
        get: {
          operationId: "getBudgetVariance",
          summary: "Compute budget vs actual and BigInt utilization_bps variance report (M36)",
          parameters: [aeIdParam, uuidPathParam("budget_id")],
          responses: { "200": { description: "Budget variance report" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/budgets/{budget_id}/approve": {
        post: {
          operationId: "approveBudget",
          summary: "Approve a draft budget, freezing its lines and activating enforcement (M36)",
          parameters: [aeIdParam, uuidPathParam("budget_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Budget approved" }, ...standardErrorResponses },
        },
      },
      "/entities/{ae_id}/budgets/{budget_id}/lock": {
        post: {
          operationId: "lockBudget",
          summary: "Lock an approved budget permanently (M36)",
          parameters: [aeIdParam, uuidPathParam("budget_id"), idempotencyHeaderParam, requestHashHeaderParam],
          requestBody: commandRequestBody,
          responses: { "200": { description: "Budget locked" }, ...standardErrorResponses },
        },
      },

      "/entities/{ae_id}/employees": {
        "get": {
          "operationId": "listEmployees",
          "summary": "List tenant employees with sensitive pay fields permission-projected (M37)",
          "parameters": [
            {
              "name": "ae_id",
              "in": "path",
              "required": true,
              "schema": {
                "type": "string",
                "format": "uuid"
              }
            },
            {
              "name": "include_inactive",
              "in": "query",
              "required": false,
              "schema": {
                "type": "boolean"
              }
            }
          ],
          "responses": {
            "200": {
              "description": "Employee directory list"
            },
            "403": {
              "description": "Missing entity.members.read permission"
            },
            "503": {
              "description": "HR persistence unavailable"
            }
          }
        },
        "post": {
          "operationId": "createEmployee",
          "summary": "Create an employee with explicit currency and BIGINT minor-unit salary fields (M37)",
          "parameters": [
            {
              "name": "ae_id",
              "in": "path",
              "required": true,
              "schema": {
                "type": "string",
                "format": "uuid"
              }
            },
            {
              "name": "Idempotency-Key",
              "in": "header",
              "required": true,
              "schema": {
                "type": "string",
                "minLength": 8,
                "maxLength": 128
              }
            },
            {
              "name": "X-Request-Hash",
              "in": "header",
              "required": false,
              "schema": {
                "type": "string",
                "pattern": "^[a-f0-9]{64}$"
              }
            }
          ],
          "requestBody": {
            "required": true,
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/CreateEmployeeCommand"
                }
              }
            }
          },
          "responses": {
            "200": {
              "description": "Idempotent replay"
            },
            "201": {
              "description": "Employee created"
            },
            "403": {
              "description": "Missing entity.members.manage permission"
            },
            "409": {
              "description": "Duplicate employee or cost-center conflict"
            },
            "422": {
              "description": "Employee validation failed"
            }
          }
        }
      },
      "/entities/{ae_id}/employees/{employee_id}": {
        "get": {
          "operationId": "getEmployee",
          "summary": "Get an employee with permission-projected sensitive pay fields (M37)",
          "parameters": [
            {
              "name": "ae_id",
              "in": "path",
              "required": true,
              "schema": {
                "type": "string",
                "format": "uuid"
              }
            },
            {
              "name": "employee_id",
              "in": "path",
              "required": true,
              "schema": {
                "type": "string",
                "format": "uuid"
              }
            }
          ],
          "responses": {
            "200": {
              "description": "Employee detail"
            },
            "403": {
              "description": "Missing entity.members.read permission"
            },
            "404": {
              "description": "Employee not found"
            }
          }
        },
        "patch": {
          "operationId": "updateEmployee",
          "summary": "Update employee profile and compensation fields (M37)",
          "parameters": [
            {
              "name": "ae_id",
              "in": "path",
              "required": true,
              "schema": {
                "type": "string",
                "format": "uuid"
              }
            },
            {
              "name": "employee_id",
              "in": "path",
              "required": true,
              "schema": {
                "type": "string",
                "format": "uuid"
              }
            },
            {
              "name": "Idempotency-Key",
              "in": "header",
              "required": true,
              "schema": {
                "type": "string",
                "minLength": 8,
                "maxLength": 128
              }
            },
            {
              "name": "X-Request-Hash",
              "in": "header",
              "required": false,
              "schema": {
                "type": "string",
                "pattern": "^[a-f0-9]{64}$"
              }
            }
          ],
          "requestBody": {
            "required": true,
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/UpdateEmployeeCommand"
                }
              }
            }
          },
          "responses": {
            "200": {
              "description": "Employee updated"
            },
            "403": {
              "description": "Missing entity.members.manage permission"
            },
            "422": {
              "description": "Employee validation failed"
            }
          }
        }
      },
      "/entities/{ae_id}/employees/{employee_id}/status": {
        "post": {
          "operationId": "changeEmployeeStatus",
          "summary": "Change employee lifecycle status (M37)",
          "parameters": [
            {
              "name": "ae_id",
              "in": "path",
              "required": true,
              "schema": {
                "type": "string",
                "format": "uuid"
              }
            },
            {
              "name": "employee_id",
              "in": "path",
              "required": true,
              "schema": {
                "type": "string",
                "format": "uuid"
              }
            },
            {
              "name": "Idempotency-Key",
              "in": "header",
              "required": true,
              "schema": {
                "type": "string",
                "minLength": 8,
                "maxLength": 128
              }
            },
            {
              "name": "X-Request-Hash",
              "in": "header",
              "required": false,
              "schema": {
                "type": "string",
                "pattern": "^[a-f0-9]{64}$"
              }
            }
          ],
          "requestBody": {
            "required": true,
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/ChangeEmployeeStatusCommand"
                }
              }
            }
          },
          "responses": {
            "200": {
              "description": "Employee status updated"
            },
            "403": {
              "description": "Missing entity.members.manage permission"
            },
            "422": {
              "description": "Invalid employee status"
            }
          }
        }
      },
      "/entities/{ae_id}/payroll-runs": {
        "get": {
          "operationId": "listPayrollRuns",
          "summary": "List payroll accrual runs and derived disbursement summaries (M38)",
          "parameters": [
            {
              "name": "ae_id",
              "in": "path",
              "required": true,
              "schema": {
                "type": "string",
                "format": "uuid"
              }
            }
          ],
          "responses": {
            "200": {
              "description": "Payroll run list"
            },
            "403": {
              "description": "Requires payroll_run.read and report.cost_margin.read"
            }
          }
        },
        "post": {
          "operationId": "createPayrollRun",
          "summary": "Create a draft payroll run and atomically claim employees for its fiscal period (M38)",
          "parameters": [
            {
              "name": "ae_id",
              "in": "path",
              "required": true,
              "schema": {
                "type": "string",
                "format": "uuid"
              }
            },
            {
              "name": "Idempotency-Key",
              "in": "header",
              "required": true,
              "schema": {
                "type": "string",
                "minLength": 8,
                "maxLength": 128
              }
            },
            {
              "name": "X-Request-Hash",
              "in": "header",
              "required": false,
              "schema": {
                "type": "string",
                "pattern": "^[a-f0-9]{64}$"
              }
            }
          ],
          "requestBody": {
            "required": true,
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/CreatePayrollRunCommand"
                }
              }
            }
          },
          "responses": {
            "200": {
              "description": "Idempotent replay"
            },
            "201": {
              "description": "Draft payroll run created"
            },
            "409": {
              "description": "Duplicate period employee claim"
            },
            "422": {
              "description": "Inactive employee, currency mismatch, or payroll validation failed"
            }
          }
        }
      },
      "/entities/{ae_id}/payroll-runs/{run_id}": {
        "get": {
          "operationId": "getPayrollRun",
          "summary": "Get payroll run, payroll lines and server-derived payment allocation totals (M38)",
          "parameters": [
            {
              "name": "ae_id",
              "in": "path",
              "required": true,
              "schema": {
                "type": "string",
                "format": "uuid"
              }
            },
            {
              "name": "run_id",
              "in": "path",
              "required": true,
              "schema": {
                "type": "string",
                "format": "uuid"
              }
            }
          ],
          "responses": {
            "200": {
              "description": "Payroll run and line detail"
            },
            "403": {
              "description": "Requires payroll_run.read and report.cost_margin.read"
            },
            "404": {
              "description": "Payroll run not found"
            }
          }
        },
        "patch": {
          "operationId": "updateDraftPayrollRun",
          "summary": "Update a draft payroll run without deleting payroll line history (M38)",
          "parameters": [
            {
              "name": "ae_id",
              "in": "path",
              "required": true,
              "schema": {
                "type": "string",
                "format": "uuid"
              }
            },
            {
              "name": "run_id",
              "in": "path",
              "required": true,
              "schema": {
                "type": "string",
                "format": "uuid"
              }
            },
            {
              "name": "Idempotency-Key",
              "in": "header",
              "required": true,
              "schema": {
                "type": "string",
                "minLength": 8,
                "maxLength": 128
              }
            },
            {
              "name": "X-Request-Hash",
              "in": "header",
              "required": false,
              "schema": {
                "type": "string",
                "pattern": "^[a-f0-9]{64}$"
              }
            }
          ],
          "requestBody": {
            "required": true,
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/UpdateDraftPayrollRunCommand"
                }
              }
            }
          },
          "responses": {
            "200": {
              "description": "Draft payroll run updated"
            },
            "409": {
              "description": "Payroll run is no longer editable or employee-period claim conflicts"
            },
            "422": {
              "description": "Payroll validation failed"
            }
          }
        }
      },
      "/entities/{ae_id}/payroll-runs/{run_id}/approve": {
        "post": {
          "operationId": "approvePayrollRun",
          "summary": "Approve payroll run after revalidating employees and maker-checker separation (M38)",
          "parameters": [
            {
              "name": "ae_id",
              "in": "path",
              "required": true,
              "schema": {
                "type": "string",
                "format": "uuid"
              }
            },
            {
              "name": "run_id",
              "in": "path",
              "required": true,
              "schema": {
                "type": "string",
                "format": "uuid"
              }
            },
            {
              "name": "Idempotency-Key",
              "in": "header",
              "required": true,
              "schema": {
                "type": "string",
                "minLength": 8,
                "maxLength": 128
              }
            },
            {
              "name": "X-Request-Hash",
              "in": "header",
              "required": false,
              "schema": {
                "type": "string",
                "pattern": "^[a-f0-9]{64}$"
              }
            }
          ],
          "requestBody": {
            "required": true,
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PayrollTransitionCommand"
                }
              }
            }
          },
          "responses": {
            "200": {
              "description": "Payroll run approved"
            },
            "403": {
              "description": "Missing approval.approve permission"
            },
            "409": {
              "description": "Self-approval or invalid payroll lifecycle"
            },
            "422": {
              "description": "Employee no longer active or currency changed"
            }
          }
        }
      },
      "/entities/{ae_id}/payroll-runs/{run_id}/cancel": {
        "post": {
          "operationId": "cancelPayrollRun",
          "summary": "Cancel draft or approved payroll run and release employee-period claims (M38)",
          "parameters": [
            {
              "name": "ae_id",
              "in": "path",
              "required": true,
              "schema": {
                "type": "string",
                "format": "uuid"
              }
            },
            {
              "name": "run_id",
              "in": "path",
              "required": true,
              "schema": {
                "type": "string",
                "format": "uuid"
              }
            },
            {
              "name": "Idempotency-Key",
              "in": "header",
              "required": true,
              "schema": {
                "type": "string",
                "minLength": 8,
                "maxLength": 128
              }
            },
            {
              "name": "X-Request-Hash",
              "in": "header",
              "required": false,
              "schema": {
                "type": "string",
                "pattern": "^[a-f0-9]{64}$"
              }
            }
          ],
          "requestBody": {
            "required": true,
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PayrollTransitionCommand"
                }
              }
            }
          },
          "responses": {
            "200": {
              "description": "Payroll run cancelled"
            },
            "403": {
              "description": "Requires journal_draft.delete for draft or approval.reject for approved"
            },
            "409": {
              "description": "Posted or cancelled payroll run cannot be cancelled"
            }
          }
        }
      },
      "/entities/{ae_id}/payroll-runs/{run_id}/post": {
        "post": {
          "operationId": "postPayrollRun",
          "summary": "Post balanced payroll accrual journal entry and enforce M36 budget guard (M38)",
          "parameters": [
            {
              "name": "ae_id",
              "in": "path",
              "required": true,
              "schema": {
                "type": "string",
                "format": "uuid"
              }
            },
            {
              "name": "run_id",
              "in": "path",
              "required": true,
              "schema": {
                "type": "string",
                "format": "uuid"
              }
            },
            {
              "name": "Idempotency-Key",
              "in": "header",
              "required": true,
              "schema": {
                "type": "string",
                "minLength": 8,
                "maxLength": 128
              }
            },
            {
              "name": "X-Request-Hash",
              "in": "header",
              "required": false,
              "schema": {
                "type": "string",
                "pattern": "^[a-f0-9]{64}$"
              }
            }
          ],
          "requestBody": {
            "required": true,
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/PayrollTransitionCommand"
                }
              }
            }
          },
          "responses": {
            "200": {
              "description": "Payroll accrual posted"
            },
            "403": {
              "description": "Missing journal_entry.post permission"
            },
            "409": {
              "description": "Invalid payroll lifecycle or BUDGET_EXCEEDED"
            },
            "422": {
              "description": "Payroll FX or accounting validation failed"
            }
          }
        }
      },
      "/entities/{ae_id}/payroll-runs/{run_id}/disburse": {
        "post": {
          "operationId": "disbursePayrollRun",
          "summary": "Create and post an M28 payment with append-only payroll line allocations (M38)",
          "parameters": [
            {
              "name": "ae_id",
              "in": "path",
              "required": true,
              "schema": {
                "type": "string",
                "format": "uuid"
              }
            },
            {
              "name": "run_id",
              "in": "path",
              "required": true,
              "schema": {
                "type": "string",
                "format": "uuid"
              }
            },
            {
              "name": "Idempotency-Key",
              "in": "header",
              "required": true,
              "schema": {
                "type": "string",
                "minLength": 8,
                "maxLength": 128
              }
            },
            {
              "name": "X-Request-Hash",
              "in": "header",
              "required": false,
              "schema": {
                "type": "string",
                "pattern": "^[a-f0-9]{64}$"
              }
            }
          ],
          "requestBody": {
            "required": true,
            "content": {
              "application/json": {
                "schema": {
                  "$ref": "#/components/schemas/DisbursePayrollCommand"
                }
              }
            }
          },
          "responses": {
            "201": {
              "description": "M28 payment posted and line allocations appended"
            },
            "403": {
              "description": "Missing payment.post permission"
            },
            "409": {
              "description": "Overpayment, concurrency conflict, or missing FX maps"
            },
            "422": {
              "description": "Invalid cash/bank account or allocation payload"
            }
          }
        }
      },
      "/entities/{ae_id}/rental-assets": {
        "get": {
          "operationId": "listRentalAssets",
          "summary": "List rentable assets for the accounting entity (M39)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "status", "in": "query", "required": false, "schema": { "type": "string", "enum": ["available", "leased", "maintenance", "retired"] } }
          ],
          "responses": {
            "200": { "description": "Rental assets list" },
            "403": { "description": "Missing fixed_asset.read permission" }
          }
        },
        "post": {
          "operationId": "createRentalAsset",
          "summary": "Create a rentable asset (M39)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": {
            "required": true,
            "content": { "application/json": { "schema": { "$ref": "#/components/schemas/CreateRentalAssetCommand" } } }
          },
          "responses": {
            "201": { "description": "Rental asset created" },
            "403": { "description": "Missing fixed_asset.create permission" },
            "409": { "description": "Duplicate asset code or idempotency conflict" },
            "422": { "description": "Validation failed" }
          }
        }
      },
      "/entities/{ae_id}/rental-assets/{asset_id}": {
        "get": {
          "operationId": "getRentalAsset",
          "summary": "Get a rental asset by ID (M39)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "asset_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } }
          ],
          "responses": {
            "200": { "description": "Rental asset details" },
            "404": { "description": "Rental asset not found" }
          }
        },
        "patch": {
          "operationId": "updateRentalAsset",
          "summary": "Update a rental asset (M39)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "asset_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": {
            "required": true,
            "content": { "application/json": { "schema": { "$ref": "#/components/schemas/UpdateRentalAssetCommand" } } }
          },
          "responses": {
            "200": { "description": "Rental asset updated" },
            "403": { "description": "Missing fixed_asset.update permission" },
            "409": { "description": "Asset currently leased or conflict" }
          }
        }
      },
      "/entities/{ae_id}/rental-assets/{asset_id}/profitability": {
        "get": {
          "operationId": "getRentalAssetProfitability",
          "summary": "Get GL-derived profitability and deposit summary for a rental asset (M39)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "asset_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } }
          ],
          "responses": {
            "200": { "description": "Rental asset profitability summary" },
            "404": { "description": "Rental asset not found" }
          }
        }
      },
      "/entities/{ae_id}/rental-assets/{asset_id}/status": {
        "post": {
          "operationId": "changeRentalAssetStatus",
          "summary": "Transition a non-leased rental asset status (M39)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "asset_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": {
            "required": true,
            "content": { "application/json": { "schema": { "$ref": "#/components/schemas/ChangeRentalAssetStatusCommand" } } }
          },
          "responses": {
            "200": { "description": "Rental asset status updated" },
            "409": { "description": "Asset currently leased" }
          }
        }
      },
      "/entities/{ae_id}/rental-contracts": {
        "get": {
          "operationId": "listRentalContracts",
          "summary": "List rental contracts with optional status, expiring_within_days, and overdue_only filters (M39)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "status", "in": "query", "required": false, "schema": { "type": "string", "enum": ["draft", "active", "closed", "terminated"] } },
            { "name": "expiring_within_days", "in": "query", "required": false, "schema": { "type": "integer", "minimum": 0, "maximum": 3650 } },
            { "name": "overdue_only", "in": "query", "required": false, "schema": { "type": "boolean" } }
          ],
          "responses": {
            "200": { "description": "Rental contracts list" },
            "403": { "description": "Missing fixed_asset.read permission" }
          }
        },
        "post": {
          "operationId": "createRentalContract",
          "summary": "Create a draft operating or lease_to_own rental contract (M39)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": {
            "required": true,
            "content": { "application/json": { "schema": { "$ref": "#/components/schemas/CreateRentalLeaseContractCommand" } } }
          },
          "responses": {
            "201": { "description": "Draft rental contract created" },
            "403": { "description": "Missing journal_draft.create permission" },
            "422": { "description": "Validation failed" }
          }
        }
      },
      "/entities/{ae_id}/rental-contracts/{contract_id}": {
        "get": {
          "operationId": "getRentalContract",
          "summary": "Get rental contract with installments, M28 collections, and deposit ledger (M39)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "contract_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } }
          ],
          "responses": {
            "200": { "description": "Rental contract detail" },
            "404": { "description": "Rental contract not found" }
          }
        },
        "patch": {
          "operationId": "updateDraftRentalContract",
          "summary": "Update a draft rental contract (M39)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "contract_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": {
            "required": true,
            "content": { "application/json": { "schema": { "$ref": "#/components/schemas/UpdateDraftRentalContractCommand" } } }
          },
          "responses": {
            "200": { "description": "Draft rental contract updated" },
            "409": { "description": "Contract is no longer draft" }
          }
        }
      },
      "/entities/{ae_id}/rental-contracts/{contract_id}/activate": {
        "post": {
          "operationId": "activateRentalContract",
          "summary": "Atomically activate a rental contract, mark asset leased, and generate installments (M39)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "contract_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": {
            "required": true,
            "content": { "application/json": { "schema": { "$ref": "#/components/schemas/ActivateRentalContractCommand" } } }
          },
          "responses": {
            "200": { "description": "Rental contract activated" },
            "403": { "description": "Missing approval.approve permission" },
            "409": { "description": "Asset already leased or contract not draft" }
          }
        }
      },
      "/entities/{ae_id}/rental-contracts/{contract_id}/deposit/collect": {
        "post": {
          "operationId": "collectRentalDeposit",
          "summary": "Collect refundable security deposit via M28 cash_receipts into deposit liability (M39)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "contract_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": {
            "required": true,
            "content": { "application/json": { "schema": { "$ref": "#/components/schemas/CollectRentalDepositCommand" } } }
          },
          "responses": {
            "201": { "description": "Security deposit collected via M28 cash receipt" },
            "409": { "description": "Over-collection or inactive contract" }
          }
        }
      },
      "/entities/{ae_id}/rental-contracts/{contract_id}/deposit/settle": {
        "post": {
          "operationId": "settleRentalDeposit",
          "summary": "Refund (via M28 payments) and/or forfeit security deposit with FX gain/loss clearing (M39)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "contract_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": {
            "required": true,
            "content": { "application/json": { "schema": { "$ref": "#/components/schemas/SettleRentalDepositCommand" } } }
          },
          "responses": {
            "201": { "description": "Security deposit refunded/forfeited" },
            "409": { "description": "Over-settlement or missing FX maps" }
          }
        }
      },
      "/entities/{ae_id}/rental-contracts/{contract_id}/close": {
        "post": {
          "operationId": "closeRentalContract",
          "summary": "Close a settled active rental contract and release the asset (M39)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "contract_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": {
            "required": true,
            "content": { "application/json": { "schema": { "$ref": "#/components/schemas/CloseRentalContractCommand" } } }
          },
          "responses": {
            "200": { "description": "Rental contract closed" },
            "409": { "description": "Open installments or unsettled security deposit" }
          }
        }
      },
      "/entities/{ae_id}/rental-contracts/{contract_id}/terminate": {
        "post": {
          "operationId": "terminateRentalContract",
          "summary": "Terminate an active rental contract, waive unaccrued future installments, and release the asset (M39)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "contract_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": {
            "required": true,
            "content": { "application/json": { "schema": { "$ref": "#/components/schemas/TerminateRentalContractCommand" } } }
          },
          "responses": {
            "200": { "description": "Rental contract terminated" },
            "409": { "description": "Open deposit or unsettled accrued installments" }
          }
        }
      },
      "/entities/{ae_id}/rental-contracts/{contract_id}/maintenance-records": {
        "get": {
          "operationId": "listRentalMaintenanceRecords",
          "summary": "List tenant-scoped maintenance history and operational expense records for a rental contract (M39)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "contract_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } }
          ],
          "responses": {
            "200": { "description": "Maintenance records and operational expense amounts" },
            "403": { "description": "Missing fixed_asset.read permission" },
            "404": { "description": "Rental contract not found in this accounting entity" }
          }
        },
        "post": {
          "operationId": "createRentalMaintenanceRecord",
          "summary": "Create an operational maintenance record without automatically posting accounting entries (M39)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "contract_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": {
            "required": true,
            "content": { "application/json": { "schema": { "$ref": "#/components/schemas/CreateRentalMaintenanceRecordCommand" } } }
          },
          "responses": {
            "201": { "description": "Operational maintenance record created" },
            "403": { "description": "Missing fixed_asset.update permission" },
            "409": { "description": "Rental contract is not active or idempotency conflict" },
            "422": { "description": "Maintenance record validation failed" }
          }
        }
      },
      "/entities/{ae_id}/rental-contracts/{contract_id}/maintenance-records/{record_id}": {
        "patch": {
          "operationId": "updateRentalMaintenanceRecord",
          "summary": "Update a non-terminal maintenance record or advance its lifecycle (M39)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "contract_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "record_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": {
            "required": true,
            "content": { "application/json": { "schema": { "$ref": "#/components/schemas/UpdateRentalMaintenanceRecordCommand" } } }
          },
          "responses": {
            "200": { "description": "Maintenance record updated" },
            "403": { "description": "Missing fixed_asset.update permission" },
            "404": { "description": "Maintenance record not found in this accounting entity" },
            "409": { "description": "Invalid transition or finalized maintenance record" },
            "422": { "description": "Maintenance record validation failed" }
          }
        }
      },
      "/entities/{ae_id}/rental-contracts/{contract_id}/installments/{installment_id}/accrue": {
        "post": {
          "operationId": "accrueRentalInstallment",
          "summary": "Post rental installment accrual journal entry with M36 budget guard (M39)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "contract_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "installment_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": {
            "required": true,
            "content": { "application/json": { "schema": { "$ref": "#/components/schemas/AccrueRentalInstallmentCommand" } } }
          },
          "responses": {
            "200": { "description": "Installment accrued" },
            "409": { "description": "Already accrued or BUDGET_EXCEEDED" }
          }
        }
      },
      "/entities/{ae_id}/rental-contracts/{contract_id}/installments/{installment_id}/collect": {
        "post": {
          "operationId": "collectRentalInstallment",
          "summary": "Collect partial or full installment via M28 cash_receipts with realized FX handling (M39)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "contract_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "installment_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": {
            "required": true,
            "content": { "application/json": { "schema": { "$ref": "#/components/schemas/CollectRentalInstallmentCommand" } } }
          },
          "responses": {
            "201": { "description": "Installment payment collected via M28 cash receipt" },
            "409": { "description": "Over-collection, unaccrued, or concurrency conflict" }
          }
        }
      },
      "/entities/{ae_id}/rental-contracts/{contract_id}/installments/{installment_id}/waive": {
        "post": {
          "operationId": "waiveRentalInstallment",
          "summary": "Waive an uncollected, unaccrued rental installment (M39)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "contract_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "installment_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": {
            "required": true,
            "content": { "application/json": { "schema": { "$ref": "#/components/schemas/WaiveRentalInstallmentCommand" } } }
          },
          "responses": {
            "200": { "description": "Installment waived" },
            "409": { "description": "Installment already collected, paid, or accrued" }
          }
        }
      },
      "/entities/{ae_id}/projects/assignable-employees": {
        "get": {
          "operationId": "listProjectAssignableEmployees",
          "summary": "List active employees assignable to projects or time entries with minimal fields (M40)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } }
          ],
          "responses": {
            "200": { "description": "Minimal active employee directory (id, employee_code, full_name, status)" },
            "403": { "description": "Forbidden (requires project.create, project.update, time_entry.create, or time_entry.update)" }
          }
        }
      },
      "/entities/{ae_id}/projects": {
        "get": {
          "operationId": "listProjects",
          "summary": "List projects with optional status, cost_center_id, party_link_id, and manager_employee_id filters (M40)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "status", "in": "query", "required": false, "schema": { "type": "string", "enum": ["planned", "active", "on_hold", "completed", "cancelled"] } },
            { "name": "cost_center_id", "in": "query", "required": false, "schema": { "type": "string", "format": "uuid" } },
            { "name": "party_link_id", "in": "query", "required": false, "schema": { "type": "string", "format": "uuid" } },
            { "name": "manager_employee_id", "in": "query", "required": false, "schema": { "type": "string", "format": "uuid" } }
          ],
          "responses": {
            "200": { "description": "List of projects" }
          }
        },
        "post": {
          "operationId": "createProject",
          "summary": "Create a project (default status planned) with BigInt budget_minor (M40)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": {
            "required": true,
            "content": { "application/json": { "schema": { "$ref": "#/components/schemas/CreateProjectCommand" } } }
          },
          "responses": {
            "201": { "description": "Project created" },
            "409": { "description": "Duplicate project_code or invalid reference" }
          }
        }
      },
      "/entities/{ae_id}/projects/{project_id}": {
        "get": {
          "operationId": "getProjectDetail",
          "summary": "Get project details and BigInt hours/budget summary (cost fields redacted without report.cost_margin.read) (M40)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "project_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } }
          ],
          "responses": {
            "200": { "description": "Project and summary" },
            "404": { "description": "Project not found" }
          }
        },
        "patch": {
          "operationId": "updateProject",
          "summary": "Update a non-terminal project (M40)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "project_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": {
            "required": true,
            "content": { "application/json": { "schema": { "$ref": "#/components/schemas/UpdateProjectCommand" } } }
          },
          "responses": {
            "200": { "description": "Project updated" },
            "409": { "description": "Terminal status or currency locked by time entries" }
          }
        }
      },
      "/entities/{ae_id}/projects/{project_id}/status": {
        "post": {
          "operationId": "changeProjectStatus",
          "summary": "Transition project status (requires project.complete or project.cancel for terminal states) (M40)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "project_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": {
            "required": true,
            "content": { "application/json": { "schema": { "$ref": "#/components/schemas/ChangeProjectStatusCommand" } } }
          },
          "responses": {
            "200": { "description": "Project status transitioned" },
            "409": { "description": "Invalid transition or pending draft/submitted time entries" }
          }
        }
      },
      "/entities/{ae_id}/projects/{project_id}/time-entries": {
        "get": {
          "operationId": "listProjectTimeEntries",
          "summary": "List time entries for a project (rate/amount redacted without report.cost_margin.read) (M40)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "project_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "employee_id", "in": "query", "required": false, "schema": { "type": "string", "format": "uuid" } },
            { "name": "status", "in": "query", "required": false, "schema": { "type": "string", "enum": ["draft", "submitted", "approved", "rejected"] } },
            { "name": "billable", "in": "query", "required": false, "schema": { "type": "boolean" } },
            { "name": "from_date", "in": "query", "required": false, "schema": { "type": "string", "format": "date" } },
            { "name": "to_date", "in": "query", "required": false, "schema": { "type": "string", "format": "date" } }
          ],
          "responses": {
            "200": { "description": "List of project time entries" }
          }
        },
        "post": {
          "operationId": "createTimeEntry",
          "summary": "Create a draft time entry on an active project with AUD-09 BigInt amount calculation (M40)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "project_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": {
            "required": true,
            "content": { "application/json": { "schema": { "$ref": "#/components/schemas/CreateTimeEntryCommand" } } }
          },
          "responses": {
            "201": { "description": "Draft time entry created" },
            "409": { "description": "Project not active or employee inactive" }
          }
        }
      },
      "/entities/{ae_id}/time-entries": {
        "get": {
          "operationId": "listEntityTimeEntries",
          "summary": "List time entries across an accounting entity with filters (M40)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "project_id", "in": "query", "required": false, "schema": { "type": "string", "format": "uuid" } },
            { "name": "employee_id", "in": "query", "required": false, "schema": { "type": "string", "format": "uuid" } },
            { "name": "status", "in": "query", "required": false, "schema": { "type": "string", "enum": ["draft", "submitted", "approved", "rejected"] } },
            { "name": "billable", "in": "query", "required": false, "schema": { "type": "boolean" } },
            { "name": "from_date", "in": "query", "required": false, "schema": { "type": "string", "format": "date" } },
            { "name": "to_date", "in": "query", "required": false, "schema": { "type": "string", "format": "date" } }
          ],
          "responses": {
            "200": { "description": "List of time entries" }
          }
        }
      },
      "/entities/{ae_id}/projects/{project_id}/time-entries/{entry_id}": {
        "patch": {
          "operationId": "updateTimeEntry",
          "summary": "Update a draft or rejected time entry and recompute AUD-09 BigInt amount (M40)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "project_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "entry_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": {
            "required": true,
            "content": { "application/json": { "schema": { "$ref": "#/components/schemas/UpdateTimeEntryCommand" } } }
          },
          "responses": {
            "200": { "description": "Time entry updated" },
            "409": { "description": "Entry is submitted or approved" }
          }
        }
      },
      "/entities/{ae_id}/projects/{project_id}/time-entries/{entry_id}/submit": {
        "post": {
          "operationId": "submitTimeEntry",
          "summary": "Submit a draft or rejected time entry for Maker/Checker approval (M40)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "project_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "entry_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": {
            "required": true,
            "content": { "application/json": { "schema": { "$ref": "#/components/schemas/SubmitTimeEntryCommand" } } }
          },
          "responses": {
            "200": { "description": "Time entry submitted" },
            "409": { "description": "Invalid time entry status" }
          }
        }
      },
      "/entities/{ae_id}/projects/{project_id}/time-entries/{entry_id}/approve": {
        "post": {
          "operationId": "approveTimeEntry",
          "summary": "Approve a submitted time entry with strict Maker/Checker enforcement and DB freeze (M40)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "project_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "entry_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": {
            "required": true,
            "content": { "application/json": { "schema": { "$ref": "#/components/schemas/ApproveTimeEntryCommand" } } }
          },
          "responses": {
            "200": { "description": "Time entry approved and frozen" },
            "403": { "description": "Forbidden or Maker/Checker self-approval rejected" },
            "409": { "description": "Time entry is not submitted" }
          }
        }
      },
      "/entities/{ae_id}/projects/{project_id}/time-entries/{entry_id}/reject": {
        "post": {
          "operationId": "rejectTimeEntry",
          "summary": "Reject a submitted time entry with mandatory rejection_reason and Maker/Checker check (M40)",
          "parameters": [
            { "name": "ae_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "project_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "entry_id", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": {
            "required": true,
            "content": { "application/json": { "schema": { "$ref": "#/components/schemas/RejectTimeEntryCommand" } } }
          },
          "responses": {
            "200": { "description": "Time entry rejected" },
            "403": { "description": "Forbidden or Maker/Checker self-rejection rejected" },
            "409": { "description": "Time entry is not submitted" }
          }
        }
      },
      "/entities/{aeId}/work-orders/lookup-options": {
        "get": {
          "operationId": "getWorkOrderLookupOptions",
          "summary": "List active employees, active fixed assets, and active cost centers for M41 work orders (M41)",
          "parameters": [
            { "name": "aeId", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } }
          ],
          "responses": {
            "200": { "description": "Minimal safe lookup options (zero salaries or asset book values)" },
            "403": { "description": "Forbidden (viewer and accountant denied)" }
          }
        }
      },
      "/entities/{aeId}/work-orders": {
        "get": {
          "operationId": "listWorkOrders",
          "summary": "List work orders with filters, status counts, and AUD-09 cost summary (M41)",
          "parameters": [
            { "name": "aeId", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "status", "in": "query", "required": false, "schema": { "type": "string", "enum": ["open", "in_progress", "completed", "cancelled"] } },
            { "name": "priority", "in": "query", "required": false, "schema": { "type": "string", "enum": ["low", "medium", "high", "critical"] } },
            { "name": "work_order_type", "in": "query", "required": false, "schema": { "type": "string", "enum": ["preventive", "corrective", "inspection", "calibration", "general"] } },
            { "name": "fixed_asset_id", "in": "query", "required": false, "schema": { "type": "string", "format": "uuid" } },
            { "name": "assigned_employee_id", "in": "query", "required": false, "schema": { "type": "string", "format": "uuid" } },
            { "name": "cost_center_id", "in": "query", "required": false, "schema": { "type": "string", "format": "uuid" } },
            { "name": "site_id", "in": "query", "required": false, "schema": { "type": "string", "format": "uuid" } },
            { "name": "project_id", "in": "query", "required": false, "schema": { "type": "string", "format": "uuid" } },
            { "name": "from_date", "in": "query", "required": false, "schema": { "type": "string", "format": "date" } },
            { "name": "to_date", "in": "query", "required": false, "schema": { "type": "string", "format": "date" } }
          ],
          "responses": {
            "200": {
              "description": "Work orders list and summary (cost fields redacted to null without report.cost_margin.read; minor units are never summed across currencies)",
              "content": {"application/json": {"schema": {"type": "object", "properties": {"ok": {"type": "boolean"}, "data": {"type": "object", "required": ["items", "summary"], "properties": {"items": {"type": "array", "items": {"type": "object"}}, "summary": {"type": "object", "additionalProperties": false, "required": ["open_count", "in_progress_count", "completed_count", "cancelled_count", "completed_pending_pricing_count", "cost_currency_code", "totals_by_currency", "ongoing_totals_by_currency", "cancelled_actuals_by_currency", "total_estimated_cost_minor", "total_actual_cost_minor", "total_cost_variance_minor"], "properties": {"open_count": {"type": "integer", "minimum": 0}, "in_progress_count": {"type": "integer", "minimum": 0}, "completed_count": {"type": "integer", "minimum": 0}, "cancelled_count": {"type": "integer", "minimum": 0}, "completed_pending_pricing_count": {"type": "integer", "minimum": 0}, "cost_currency_code": {"type": ["string", "null"], "pattern": "^[A-Z]{3,10}$"}, "totals_by_currency": {"type": "array", "items": {"type": "object", "additionalProperties": false, "required": ["currency_code", "total_estimated_cost_minor", "total_actual_cost_minor", "total_cost_variance_minor"], "properties": {"currency_code": {"type": "string", "pattern": "^[A-Z]{3,10}$"}, "total_estimated_cost_minor": {"type": ["string", "null"], "pattern": "^-?(0|[1-9]\\d*)$"}, "total_actual_cost_minor": {"type": ["string", "null"], "pattern": "^-?(0|[1-9]\\d*)$"}, "total_cost_variance_minor": {"type": ["string", "null"], "pattern": "^-?(0|[1-9]\\d*)$"}}}}, "ongoing_totals_by_currency": {"type": "array", "items": {"type": "object", "additionalProperties": false, "required": ["currency_code", "open_count", "in_progress_count", "total_estimated_cost_minor", "total_actual_cost_minor", "indicative_cost_variance_minor"], "properties": {"currency_code": {"type": "string", "pattern": "^[A-Z]{3,10}$"}, "open_count": {"type": "integer", "minimum": 0}, "in_progress_count": {"type": "integer", "minimum": 0}, "total_estimated_cost_minor": {"type": ["string", "null"], "pattern": "^-?(0|[1-9]\\d*)$"}, "total_actual_cost_minor": {"type": ["string", "null"], "pattern": "^-?(0|[1-9]\\d*)$"}, "indicative_cost_variance_minor": {"type": ["string", "null"], "pattern": "^-?(0|[1-9]\\d*)$"}}}}, "cancelled_actuals_by_currency": {"type": "array", "items": {"type": "object", "additionalProperties": false, "required": ["currency_code", "cancelled_count", "actual_spent_minor"], "properties": {"currency_code": {"type": "string", "pattern": "^[A-Z]{3,10}$"}, "cancelled_count": {"type": "integer", "minimum": 0}, "actual_spent_minor": {"type": ["string", "null"], "pattern": "^-?(0|[1-9]\\d*)$"}}}}, "total_estimated_cost_minor": {"type": ["string", "null"], "pattern": "^-?(0|[1-9]\\d*)$"}, "total_actual_cost_minor": {"type": ["string", "null"], "pattern": "^-?(0|[1-9]\\d*)$"}, "total_cost_variance_minor": {"type": ["string", "null"], "pattern": "^-?(0|[1-9]\\d*)$"}}}}}}}}}
            },
            "403": { "description": "Forbidden" }
          }
        },
        "post": {
          "operationId": "createWorkOrder",
          "summary": "Create an open work order with tenant-scoped links and AUD-09 estimated_cost_minor (M41)",
          "parameters": [
            { "name": "aeId", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": commandRequestBody,
          "responses": {
            "201": { "description": "Work order created in open status" },
            "200": { "description": "Idempotent replay" },
            "409": { "description": "Duplicate work_order_number or ineligible linked entity" }
          }
        }
      },
      "/entities/{aeId}/work-orders/{workOrderId}": {
        "get": {
          "operationId": "getWorkOrderById",
          "summary": "Get work order detail with AUD-09 cost_variance_minor (M41)",
          "parameters": [
            { "name": "aeId", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "workOrderId", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } }
          ],
          "responses": {
            "200": { "description": "Work order detail (cost fields null if report.cost_margin.read absent)" },
            "404": { "description": "Work order not found" }
          }
        },
        "patch": {
          "operationId": "updateWorkOrder",
          "summary": "Update editable fields of an open or in_progress work order (M41)",
          "parameters": [
            { "name": "aeId", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "workOrderId", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": commandRequestBody,
          "responses": {
            "200": { "description": "Work order updated" },
            "409": { "description": "Work order is finalized (completed or cancelled)" }
          }
        }
      },
      "/entities/{aeId}/work-orders/{workOrderId}/assign": {
        "post": {
          "operationId": "assignWorkOrder",
          "summary": "Assign an active employee to an open or in_progress work order without changing status (M41)",
          "parameters": [
            { "name": "aeId", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "workOrderId", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": commandRequestBody,
          "responses": {
            "200": { "description": "Work order assigned" },
            "409": { "description": "Employee inactive or work order finalized" }
          }
        }
      },
      "/entities/{aeId}/work-orders/{workOrderId}/start": {
        "post": {
          "operationId": "startWorkOrder",
          "summary": "Transition an open work order to in_progress (M41)",
          "parameters": [
            { "name": "aeId", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "workOrderId", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": commandRequestBody,
          "responses": {
            "200": { "description": "Work order started" },
            "409": { "description": "Invalid transition (not open)" }
          }
        }
      },
      "/entities/{aeId}/work-orders/{workOrderId}/complete": {
        "post": {
          "operationId": "completeWorkOrder",
          "summary": "Complete an open or in_progress work order with actual_cost_minor and freeze row (M41)",
          "parameters": [
            { "name": "aeId", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "workOrderId", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": commandRequestBody,
          "responses": {
            "200": { "description": "Work order completed and frozen" },
            "409": { "description": "Work order already finalized" }
          }
        }
      },
      "/entities/{aeId}/work-orders/{workOrderId}/cancel": {
        "post": {
          "operationId": "cancelWorkOrder",
          "summary": "Cancel an open or in_progress work order and optionally record actual_cost_minor before freezing the row (M41)",
          "parameters": [
            { "name": "aeId", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "workOrderId", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
            { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
            { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
          ],
          "requestBody": cancelWorkOrderCommandRequestBody,
          "responses": {
            "200": { "description": "Work order cancelled and frozen; omitted actual_cost_minor preserves the stored value" },
            "403": { "description": "Forbidden (work_order.cancel permission required)" },
            "409": { "description": "Work order already finalized" },
            "422": { "description": "Invalid non-negative signed-64-bit actual_cost_minor" }
          }
        }
      },
        "/entities/{aeId}/work-orders/{workOrderId}/actual-cost": {
          "post": {
            "operationId": "recordFinalizedWorkOrderActualCost",
            "summary": "Record actual cost exactly once for a completed or cancelled work order that has no actual cost (M41)",
            "parameters": [
              { "name": "aeId", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
              { "name": "workOrderId", "in": "path", "required": true, "schema": { "type": "string", "format": "uuid" } },
              { "name": "Idempotency-Key", "in": "header", "required": true, "schema": { "type": "string", "minLength": 8, "maxLength": 128 } },
              { "name": "X-Request-Hash", "in": "header", "required": false, "schema": { "type": "string", "pattern": "^[a-f0-9]{64}$" } }
            ],
            "requestBody": recordActualCostCommandRequestBody,
            "responses": {
              "200": { "description": "Actual cost recorded and audited; finalized work order remains frozen" },
              "403": { "description": "Requires both work_order.complete and report.cost_margin.read" },
              "409": { "description": "Work order is not finalized or actual cost has already been recorded" },
              "422": { "description": "Invalid non-negative signed-64-bit actual_cost_minor" }
            }
          }
        },

        "/entities/{aeId}/production-orders/lookup-options": {
          get: {
            operationId: "getProductionOrderLookupOptions",
            summary: "List active BOMs and warehouses for M43 order entry",
            parameters: [{ name: "aeId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
            responses: { ...standardErrorResponses, "200": { description: "BOM and warehouse lookup options", content: { "application/json": { schema: { $ref: "#/components/schemas/ProductionOrderLookupOptionsResponse" } } } }, "403": { description: "Requires production_order.create or production_order.update" } },
          },
        },
        "/entities/{aeId}/production-orders": {
          get: {
            operationId: "listProductionOrders",
            summary: "List tenant-scoped M43 production orders; cost fields are null without report.cost_margin.read",
            parameters: [
              { name: "aeId", in: "path", required: true, schema: { type: "string", format: "uuid" } },
              { name: "status", in: "query", required: false, schema: { $ref: "#/components/schemas/ProductionOrderStatus" } },
              { name: "search", in: "query", required: false, schema: { type: "string" } },
            ],
            responses: { ...standardErrorResponses, "200": { description: "Production order list; sensitive cost fields are redacted without report.cost_margin.read", content: { "application/json": { schema: { $ref: "#/components/schemas/ProductionOrderListResponse" } } } }, "403": { description: "Requires production_order.read" } },
          },
          post: {
            operationId: "createProductionOrder",
            summary: "Create a planned M43 production order; no stock reservation or accounting effect",
            parameters: [{ name: "aeId", in: "path", required: true, schema: { type: "string", format: "uuid" } }, idempotencyHeaderParam, requestHashHeaderParam],
            requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/CreateProductionOrderCommand" } } } },
            responses: { ...standardErrorResponses, "201": { description: "Production order created", content: { "application/json": { schema: { $ref: "#/components/schemas/ProductionOrderResponse" } } } }, "200": { description: "Idempotent replay", content: { "application/json": { schema: { $ref: "#/components/schemas/ProductionOrderResponse" } } } }, "403": { description: "Requires production_order.create" }, "409": { description: "BOM quantity precision, unit_scale or batch tracking conflict" }, "422": { description: "Invalid production order payload" } },
          },
        },
        "/entities/{aeId}/production-orders/{orderId}": {
          get: {
            operationId: "getProductionOrder",
            summary: "Get M43 production order; cost fields are redacted without report.cost_margin.read",
            parameters: [{ name: "aeId", in: "path", required: true, schema: { type: "string", format: "uuid" } }, { name: "orderId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
            responses: { ...standardErrorResponses, "200": { description: "Production order detail with permission-based cost redaction", content: { "application/json": { schema: { $ref: "#/components/schemas/ProductionOrderResponse" } } } }, "403": { description: "Requires production_order.read" } },
          },
          patch: {
            operationId: "updateProductionOrder",
            summary: "Update a planned M43 production order",
            parameters: [{ name: "aeId", in: "path", required: true, schema: { type: "string", format: "uuid" } }, { name: "orderId", in: "path", required: true, schema: { type: "string", format: "uuid" } }, idempotencyHeaderParam, requestHashHeaderParam],
            requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/UpdateProductionOrderCommand" } } } },
            responses: { ...standardErrorResponses, "200": { description: "Updated production order", content: { "application/json": { schema: { $ref: "#/components/schemas/ProductionOrderResponse" } } } }, "403": { description: "Requires production_order.update" }, "409": { description: "Order is not planned" } },
          },
        },
        "/entities/{aeId}/production-orders/{orderId}/release": {
          post: {
            operationId: "releaseProductionOrder",
            summary: "Release a planned M43 order without reserving or consuming inventory",
            parameters: [{ name: "aeId", in: "path", required: true, schema: { type: "string", format: "uuid" } }, { name: "orderId", in: "path", required: true, schema: { type: "string", format: "uuid" } }, idempotencyHeaderParam, requestHashHeaderParam],
            requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/ReleaseProductionOrderCommand" } } } },
            responses: { ...standardErrorResponses, "200": { description: "Order released", content: { "application/json": { schema: { $ref: "#/components/schemas/ProductionOrderResponse" } } } }, "403": { description: "Requires production_order.release" }, "409": { description: "Invalid lifecycle transition" } },
          },
        },
        "/entities/{aeId}/production-orders/{orderId}/complete": {
          post: {
            operationId: "completeProductionOrder",
            summary: "Atomically issue BOM components, receive finished FIFO layers, post balanced inventory_control GL, and complete the order",
            parameters: [{ name: "aeId", in: "path", required: true, schema: { type: "string", format: "uuid" } }, { name: "orderId", in: "path", required: true, schema: { type: "string", format: "uuid" } }, idempotencyHeaderParam, requestHashHeaderParam],
            requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/CompleteProductionOrderCommand" } } } },
            responses: { ...standardErrorResponses, "200": { description: "Order completed; zero-cost orders have null journal_entry_id", content: { "application/json": { schema: { $ref: "#/components/schemas/ProductionOrderResponse" } } } }, "403": { description: "Requires production_order.complete" }, "409": { description: "Insufficient stock, inexact quantity/cost split, unit_scale mismatch, batch tracking or invalid transition" } },
          },
        },
        "/entities/{aeId}/production-orders/{orderId}/cancel": {
          post: {
            operationId: "cancelProductionOrder",
            summary: "Cancel a planned or released M43 order; completed orders cannot be reversed",
            parameters: [{ name: "aeId", in: "path", required: true, schema: { type: "string", format: "uuid" } }, { name: "orderId", in: "path", required: true, schema: { type: "string", format: "uuid" } }, idempotencyHeaderParam, requestHashHeaderParam],
            requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/CancelProductionOrderCommand" } } } },
            responses: { ...standardErrorResponses, "200": { description: "Order cancelled", content: { "application/json": { schema: { $ref: "#/components/schemas/ProductionOrderResponse" } } } }, "403": { description: "Requires production_order.cancel (owner/admin)" }, "409": { description: "Only planned/released orders may be cancelled" } },
          },
        },
        "/entities/{aeId}/boms/lookup-options": {
          get: {
            operationId: "getBomLookupOptions",
            summary: "List active M18 items and existing BOM versions without cost or price fields (M42)",
            parameters: [{ name: "aeId", in: "path", required: true, schema: { type: "string", format: "uuid" } }],
            responses: { "200": { description: "Minimal safe lookup options" }, "403": { description: "Owner/Admin only" } },
          },
        },
        "/entities/{aeId}/boms": {
          get: {
            operationId: "listBoms",
            summary: "List BOM headers and component lines (M42)",
            parameters: [
              { name: "aeId", in: "path", required: true, schema: { type: "string", format: "uuid" } },
              { name: "is_active", in: "query", required: false, schema: { type: "boolean" } },
              { name: "finished_item_id", in: "query", required: false, schema: { type: "string", format: "uuid" } },
              { name: "search", in: "query", required: false, schema: { type: "string" } },
            ],
            responses: { "200": { description: "BOM list; quantities are canonical BIGINT decimal strings" }, "403": { description: "Forbidden" } },
          },
          post: {
            operationId: "createBom",
            summary: "Create BOM structure and optional superseding version (M42; no stock or accounting effects)",
            parameters: [
              { name: "aeId", in: "path", required: true, schema: { type: "string", format: "uuid" } },
              { name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 8, maxLength: 128 } },
              { name: "X-Request-Hash", in: "header", required: false, schema: { type: "string", pattern: "^[a-f0-9]{64}$" } },
            ],
            requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/CreateBomCommand" } } } },
            responses: { "201": { description: "BOM created" }, "200": { description: "Idempotent replay" }, "403": { description: "Forbidden" }, "409": { description: "Idempotency or frozen BOM conflict" }, "422": { description: "Invalid quantities, self-reference, or BOM cycle" } },
          },
        },
        "/entities/{aeId}/boms/{bomId}": {
          get: {
            operationId: "getBom",
            summary: "Get BOM header and component lines (M42)",
            parameters: [
              { name: "aeId", in: "path", required: true, schema: { type: "string", format: "uuid" } },
              { name: "bomId", in: "path", required: true, schema: { type: "string", format: "uuid" } },
            ],
            responses: { "200": { description: "BOM detail" }, "404": { description: "Not found" } },
          },
          patch: {
            operationId: "updateBom",
            summary: "Update active, unused BOM; SQL freezes inactive or production-referenced versions (M42)",
            parameters: [
              { name: "aeId", in: "path", required: true, schema: { type: "string", format: "uuid" } },
              { name: "bomId", in: "path", required: true, schema: { type: "string", format: "uuid" } },
              { name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 8, maxLength: 128 } },
              { name: "X-Request-Hash", in: "header", required: false, schema: { type: "string", pattern: "^[a-f0-9]{64}$" } },
            ],
            requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/UpdateBomCommand" } } } },
            responses: { "200": { description: "BOM updated" }, "403": { description: "Forbidden" }, "409": { description: "Frozen or in-use BOM" }, "422": { description: "Invalid BOM structure" } },
          },
        },
        "/entities/{aeId}/boms/{bomId}/deactivate": {
          post: {
            operationId: "deactivateBom",
            summary: "Deactivate and freeze a BOM version with a mandatory reason (M42)",
            parameters: [
              { name: "aeId", in: "path", required: true, schema: { type: "string", format: "uuid" } },
              { name: "bomId", in: "path", required: true, schema: { type: "string", format: "uuid" } },
              { name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", minLength: 8, maxLength: 128 } },
              { name: "X-Request-Hash", in: "header", required: false, schema: { type: "string", pattern: "^[a-f0-9]{64}$" } },
            ],
            requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/DeactivateBomCommand" } } } },
            responses: { "200": { description: "BOM deactivated" }, "403": { description: "Forbidden" }, "409": { description: "Already inactive or referenced by production" } },
          },
        },
      ...buildSitesAttachmentsPaths()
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

        ProductionOrderQuantity: { type: "string", pattern: "^[1-9]\\d*$", description: "Positive signed BIGINT decimal string; no JSON floating-point quantities." },
        ProductionOrderStatus: { type: "string", enum: ["planned", "released", "completed", "cancelled"] },
        CreateProductionOrderPayload: { type: "object", additionalProperties: false, required: ["order_number", "bom_header_id", "warehouse_id", "planned_qty_scaled", "unit_scale"], properties: { order_number: { type: "string", minLength: 1, maxLength: 64 }, bom_header_id: { type: "string", format: "uuid" }, warehouse_id: { type: "string", format: "uuid" }, planned_qty_scaled: { $ref: "#/components/schemas/ProductionOrderQuantity" }, unit_scale: { type: "integer", minimum: 0, maximum: 6 } } },
        UpdateProductionOrderPayload: { type: "object", additionalProperties: false, minProperties: 1, properties: { order_number: { type: "string", minLength: 1, maxLength: 64 }, warehouse_id: { type: "string", format: "uuid" }, planned_qty_scaled: { $ref: "#/components/schemas/ProductionOrderQuantity" } } },
        CancelProductionOrderPayload: { type: "object", additionalProperties: false, required: ["cancel_reason"], properties: { cancel_reason: { type: "string", minLength: 3, maxLength: 500 } } },
        CreateProductionOrderCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/CreateProductionOrderPayload" } } }] },
        UpdateProductionOrderCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/UpdateProductionOrderPayload" } } }] },
        CancelProductionOrderCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/CancelProductionOrderPayload" } } }] },
        ProductionOrderRecord: { type: "object", required: ["id","accounting_entity_id","order_number","bom_header_id","finished_item_id","finished_item_name","warehouse_id","warehouse_code","planned_qty_scaled","completed_qty_scaled","unit_scale","status","created_at_utc"], properties: { id: { type: "string", format: "uuid" }, accounting_entity_id: { type: "string", format: "uuid" }, order_number: { type: "string" }, bom_header_id: { type: "string", format: "uuid" }, finished_item_id: { type: "string", format: "uuid" }, finished_item_name: { type: "string" }, warehouse_id: { type: "string", format: "uuid" }, warehouse_code: { type: "string" }, planned_qty_scaled: { $ref: "#/components/schemas/ProductionOrderQuantity" }, completed_qty_scaled: { type: "string", pattern: "^(0|[1-9]\\d*)$" }, unit_scale: { type: "integer", minimum: 0, maximum: 6 }, status: { $ref: "#/components/schemas/ProductionOrderStatus" }, released_at_utc: { type: ["string","null"], format: "date-time" }, released_by_user_id: { type: ["string","null"], format: "uuid" }, completed_at_utc: { type: ["string","null"], format: "date-time" }, completed_by_user_id: { type: ["string","null"], format: "uuid" }, cancelled_at_utc: { type: ["string","null"], format: "date-time" }, cancelled_by_user_id: { type: ["string","null"], format: "uuid" }, cancel_reason: { type: ["string","null"], maxLength: 500 }, total_material_cost_minor: { type: ["string","null"], description: "BigInt minor units; null when report.cost_margin.read is absent." }, currency_code: { type: ["string","null"], description: "Redacted when report.cost_margin.read is absent." }, journal_entry_id: { type: ["string","null"], format: "uuid", description: "Redacted when report.cost_margin.read is absent; null for zero material cost." }, created_at_utc: { type: "string", format: "date-time" }, updated_at_utc: { type: ["string","null"], format: "date-time" } } },
        ProductionOrderResponse: { type: "object", required: ["ok","data"], properties: { ok: { type: "boolean" }, data: { type: "object", required: ["production_order"], properties: { production_order: { $ref: "#/components/schemas/ProductionOrderRecord" } } } } },
        ProductionOrderListResponse: { type: "object", required: ["ok","data"], properties: { ok: { type: "boolean" }, data: { type: "object", required: ["items"], properties: { items: { type: "array", items: { $ref: "#/components/schemas/ProductionOrderRecord" } } } } } },
        ProductionOrderLookupOptionsResponse: { type: "object", required: ["ok","data"], properties: { ok: { type: "boolean" }, data: { type: "object", required: ["boms","warehouses"], properties: { boms: { type: "array", items: { type: "object", required: ["id","bom_code","finished_item_id","finished_item_name","output_qty_scaled","unit_scale"], properties: { id: { type: "string", format: "uuid" }, bom_code: { type: "string" }, finished_item_id: { type: "string", format: "uuid" }, finished_item_name: { type: "string" }, output_qty_scaled: { type: "string" }, unit_scale: { type: "integer" } } } }, warehouses: { type: "array", items: { type: "object", required: ["id","code","name"], properties: { id: { type: "string", format: "uuid" }, code: { type: "string" }, name: { type: "string" } } } } } } } },
        ProductionOrderActionPayload: { type: "object", additionalProperties: false },
        ReleaseProductionOrderCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/ProductionOrderActionPayload" } } }] },
        CompleteProductionOrderCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/ProductionOrderActionPayload" } } }] },
        BomQuantity: { type: "string", pattern: "^(0|[1-9]\\d*)$", description: "Positive signed BIGINT decimal string; never JSON number." },
        BomLinePayload: { type: "object", additionalProperties: false, required: ["component_item_id", "line_no", "required_qty_scaled", "unit_scale"], properties: { component_item_id: { type: "string", format: "uuid" }, line_no: { type: "integer", minimum: 1 }, required_qty_scaled: { $ref: "#/components/schemas/BomQuantity" }, unit_scale: { type: "integer", minimum: 0, maximum: 6 } } },
        CreateBomPayload: { type: "object", additionalProperties: false, required: ["bom_code", "finished_item_id", "output_qty_scaled", "unit_scale", "lines"], properties: { bom_code: { type: "string", minLength: 1, maxLength: 64 }, finished_item_id: { type: "string", format: "uuid" }, output_qty_scaled: { $ref: "#/components/schemas/BomQuantity" }, unit_scale: { type: "integer", minimum: 0, maximum: 6 }, supersedes_bom_header_id: { type: ["string", "null"], format: "uuid" }, effective_from: { type: ["string", "null"], format: "date" }, effective_to: { type: ["string", "null"], format: "date" }, notes: { type: ["string", "null"], maxLength: 2000 }, lines: { type: "array", minItems: 1, items: { $ref: "#/components/schemas/BomLinePayload" } } } },
        UpdateBomPayload: { type: "object", additionalProperties: false, required: ["expected_updated_at_utc"], minProperties: 2, properties: { bom_code: { type: "string", minLength: 1, maxLength: 64 }, output_qty_scaled: { $ref: "#/components/schemas/BomQuantity" }, unit_scale: { type: "integer", minimum: 0, maximum: 6 }, effective_from: { type: ["string", "null"], format: "date" }, effective_to: { type: ["string", "null"], format: "date" }, notes: { type: ["string", "null"], maxLength: 2000 }, lines: { type: "array", minItems: 1, items: { $ref: "#/components/schemas/BomLinePayload" } }, expected_updated_at_utc: { type: "string", minLength: 10, maxLength: 64 } } },
        DeactivateBomPayload: { type: "object", additionalProperties: false, required: ["deactivation_reason", "expected_updated_at_utc"], properties: { deactivation_reason: { type: "string", minLength: 3, maxLength: 500 }, expected_updated_at_utc: { type: "string", minLength: 10, maxLength: 64 } } },
        CreateBomCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/CreateBomPayload" } } }] },
        UpdateBomCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/UpdateBomPayload" } } }] },
        DeactivateBomCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/DeactivateBomPayload" } } }] },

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
        ExpectedVersionCommandEnvelope: {
          allOf: [
            { $ref: "#/components/schemas/CommandEnvelope" },
            {
              type: "object",
              required: ["expected_version"],
              properties: { expected_version: { type: "integer", minimum: 1 } },
            },
          ],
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
        ResponseMeta: {
          type: "object",
          additionalProperties: false,
          required: ["correlation_id", "trace_id", "request_id"],
          properties: {
            correlation_id: { type: "string", minLength: 4, maxLength: 128 },
            trace_id: { type: "string", minLength: 4, maxLength: 128 },
            request_id: { type: "string", minLength: 4, maxLength: 128 },
          },
        },
        EntityProfileMode: {
          type: "string",
          enum: ["PERSONAL", "SMALL_BUSINESS", "ENTERPRISE"],
        },
        RoleCode: {
          type: "string",
          enum: ["owner", "admin", "accountant", "operator", "viewer"],
        },
        MemberStatus: {
          type: "string",
          enum: ["active", "suspended", "revoked"],
        },
        SupportedCurrencyCode: {
          type: "string",
          description:
            "Currently supported ISO-4217 currency subset with verified 0/2/3 minor unit scales (not a full global ISO-4217 registry).",
          enum: [...SUPPORTED_ISO_4217_CODES],
        },
        OnboardingBootstrapRequest: {
          type: "object",
          additionalProperties: false,
          required: ["entity_name", "entity_profile_mode", "base_currency_code"],
          properties: {
            workspace_id: { type: "string", format: "uuid" },
            workspace_name: {
              type: "string",
              minLength: 2,
              maxLength: 120,
              description: "Workspace name when creating a new workspace (defaults to entity_name if omitted).",
            },
            entity_name: {
              type: "string",
              minLength: 2,
              maxLength: 120,
              description: "Accounting entity / ledger display name (persisted on accounting_entities.display_name).",
            },
            entity_profile_mode: { $ref: "#/components/schemas/EntityProfileMode" },
            base_currency_code: { $ref: "#/components/schemas/SupportedCurrencyCode" },
            entity_timezone: { type: "string", minLength: 2, maxLength: 64, default: "UTC" },
            legal_name: {
              type: "string",
              minLength: 2,
              maxLength: 160,
              description: "Official legal entity name; required whenever country_code or tax_number is supplied.",
            },
            tax_number: {
              type: "string",
              minLength: 2,
              maxLength: 64,
              description: "Tax/VAT registration number persisted to legal_entities.tax_registration_number.",
            },
            country_code: { type: "string", pattern: "^[A-Z]{2}$" },
            fiscal_year_code: { type: "string", pattern: "^[A-Za-z0-9_-]{2,24}$" },
            fiscal_period_start_date: { type: "string", format: "date" },
            fiscal_period_end_date: { type: "string", format: "date" },
            display_name: {
              type: "string",
              minLength: 1,
              maxLength: 120,
              description: "Caller user profile display name (principals.display_name), distinct from entity_name.",
            },
          },
        },
        OnboardingBootstrapResponseEnvelope: {
          type: "object",
          additionalProperties: false,
          required: ["ok", "data", "meta"],
          properties: {
            ok: { type: "boolean", const: true },
            data: {
              type: "object",
              additionalProperties: false,
              required: [
                "principal_id",
                "workspace",
                "accounting_entity",
                "legal_entity_id",
                "tax_number",
                "main_site_id",
                "coa_accounts_created",
                "posting_maps_created",
                "fiscal_periods_created",
                "role_code",
                "replayed",
              ],
              properties: {
                principal_id: { type: "string", format: "uuid" },
                workspace: {
                  type: "object",
                  additionalProperties: false,
                  required: ["id", "display_name", "workspace_type", "created_new"],
                  properties: {
                    id: { type: "string", format: "uuid" },
                    display_name: { type: "string" },
                    workspace_type: { type: "string" },
                    created_new: { type: "boolean" },
                  },
                },
                accounting_entity: {
                  type: "object",
                  additionalProperties: false,
                  required: [
                    "id",
                    "workspace_id",
                    "entity_name",
                    "display_name",
                    "entity_type",
                    "entity_profile_mode",
                    "feature_flags",
                    "setup_state",
                    "base_currency_code",
                    "base_currency_minor_unit_scale",
                    "entity_timezone",
                  ],
                  properties: {
                    id: { type: "string", format: "uuid" },
                    workspace_id: { type: "string", format: "uuid" },
                    entity_name: { type: "string" },
                    display_name: { type: "string" },
                    entity_type: { type: "string", enum: ["personal", "business"] },
                    entity_profile_mode: { $ref: "#/components/schemas/EntityProfileMode" },
                    feature_flags: { type: "object", additionalProperties: { type: "boolean" } },
                    setup_state: { type: "string" },
                    base_currency_code: { $ref: "#/components/schemas/SupportedCurrencyCode" },
                    base_currency_minor_unit_scale: { type: "integer", enum: [0, 2, 3] },
                    entity_timezone: { type: "string" },
                  },
                },
                legal_entity_id: { type: ["string", "null"], format: "uuid" },
                tax_number: { type: ["string", "null"] },
                main_site_id: { type: "string", format: "uuid" },
                coa_accounts_created: { type: "integer", minimum: 0 },
                posting_maps_created: { type: "integer", minimum: 0 },
                fiscal_periods_created: { type: "integer", minimum: 0 },
                role_code: { $ref: "#/components/schemas/RoleCode" },
                replayed: { type: "boolean" },
              },
            },
            meta: { $ref: "#/components/schemas/ResponseMeta" },
          },
        },
        MeWorkspacesResponseEnvelope: {
          type: "object",
          additionalProperties: false,
          required: ["ok", "data", "meta"],
          properties: {
            ok: { type: "boolean", const: true },
            data: {
              type: "object",
              additionalProperties: false,
              required: ["requires_onboarding", "principal", "workspaces", "pending_invitations"],
              properties: {
                requires_onboarding: { type: "boolean" },
                principal: {
                  oneOf: [
                    { type: "null" },
                    {
                      type: "object",
                      additionalProperties: false,
                      required: ["id", "firebase_uid", "username", "display_name", "email", "preferred_timezone"],
                      properties: {
                        id: { type: "string", format: "uuid" },
                        firebase_uid: { type: "string" },
                        username: { type: "string" },
                        display_name: { type: "string" },
                        email: { type: "string" },
                        preferred_timezone: { type: "string" },
                      },
                    },
                  ],
                },
                workspaces: { type: "array", items: { type: "object" } },
                pending_invitations: { type: "array", items: { type: "object" } },
              },
            },
            meta: { $ref: "#/components/schemas/ResponseMeta" },
          },
        },
        UpdateProfileModeRequest: {
          type: "object",
          additionalProperties: false,
          required: ["entity_profile_mode"],
          properties: {
            entity_profile_mode: { $ref: "#/components/schemas/EntityProfileMode" },
          },
        },
        UpdateProfileModeResponseEnvelope: {
          type: "object",
          additionalProperties: false,
          required: ["ok", "data", "meta"],
          properties: {
            ok: { type: "boolean", const: true },
            data: {
              type: "object",
              additionalProperties: false,
              required: [
                "accounting_entity_id",
                "previous_profile_mode",
                "entity_profile_mode",
                "entity_type",
                "feature_flags",
                "version",
                "coa_accounts_added",
                "posting_maps_added",
              ],
              properties: {
                accounting_entity_id: { type: "string", format: "uuid" },
                previous_profile_mode: { $ref: "#/components/schemas/EntityProfileMode" },
                entity_profile_mode: { $ref: "#/components/schemas/EntityProfileMode" },
                entity_type: { type: "string", enum: ["personal", "business"] },
                feature_flags: { type: "object", additionalProperties: { type: "boolean" } },
                version: { type: "integer", minimum: 1 },
                coa_accounts_added: { type: "integer", minimum: 0 },
                posting_maps_added: { type: "integer", minimum: 0 },
              },
            },
            meta: { $ref: "#/components/schemas/ResponseMeta" },
          },
        },
        CreateInvitationRequest: {
          type: "object",
          additionalProperties: false,
          required: ["invited_email", "role_code"],
          properties: {
            invited_email: { type: "string", format: "email", minLength: 3, maxLength: 320 },
            role_code: { $ref: "#/components/schemas/RoleCode" },
            expires_in_hours: { type: "integer", minimum: 1, maximum: 720, default: 72 },
          },
        },
        CreateInvitationResponseEnvelope: {
          type: "object",
          additionalProperties: false,
          required: ["ok", "resource_id", "data", "effects", "meta"],
          properties: {
            ok: { type: "boolean", const: true },
            resource_id: { type: "string", format: "uuid" },
            data: {
              type: "object",
              additionalProperties: false,
              required: [
                "id",
                "workspace_id",
                "accounting_entity_id",
                "invited_email",
                "role_code",
                "status",
                "expires_at",
                "created_at",
                "invite_token",
                "token_redacted_on_replay",
                "replayed",
              ],
              properties: {
                id: { type: "string", format: "uuid" },
                workspace_id: { type: "string", format: "uuid" },
                accounting_entity_id: { type: "string", format: "uuid" },
                invited_email: { type: "string", format: "email" },
                role_code: { $ref: "#/components/schemas/RoleCode" },
                status: { type: "string", enum: ["PENDING", "ACCEPTED", "REVOKED", "EXPIRED"] },
                expires_at: { type: "string", format: "date-time" },
                created_at: { type: "string", format: "date-time" },
                invite_token: { type: ["string", "null"] },
                token_redacted_on_replay: { type: "boolean" },
                replayed: { type: "boolean" },
              },
            },
            effects: { type: "array", items: { type: "object" } },
            meta: { $ref: "#/components/schemas/ResponseMeta" },
          },
        },
        ListEntityInvitationsResponseEnvelope: {
          type: "object",
          additionalProperties: false,
          required: ["ok", "data", "meta"],
          properties: {
            ok: { type: "boolean", const: true },
            data: {
              type: "object",
              additionalProperties: false,
              required: ["accounting_entity_id", "invitations"],
              properties: {
                accounting_entity_id: { type: "string", format: "uuid" },
                invitations: {
                  type: "array",
                  items: {
                    type: "object",
                    additionalProperties: false,
                    required: [
                      "id",
                      "workspace_id",
                      "accounting_entity_id",
                      "invited_email",
                      "role_code",
                      "status",
                      "invited_by_principal_id",
                      "accepted_by_principal_id",
                      "accepted_at",
                      "revoked_at",
                      "expires_at",
                      "created_at",
                    ],
                    properties: {
                      id: { type: "string", format: "uuid" },
                      workspace_id: { type: "string", format: "uuid" },
                      accounting_entity_id: { type: "string", format: "uuid" },
                      invited_email: { type: "string", format: "email" },
                      role_code: { $ref: "#/components/schemas/RoleCode" },
                      status: { type: "string", enum: ["PENDING", "ACCEPTED", "REVOKED", "EXPIRED"] },
                      invited_by_principal_id: { type: "string", format: "uuid" },
                      accepted_by_principal_id: { type: ["string", "null"], format: "uuid" },
                      accepted_at: { type: ["string", "null"], format: "date-time" },
                      revoked_at: { type: ["string", "null"], format: "date-time" },
                      expires_at: { type: "string", format: "date-time" },
                      created_at: { type: "string", format: "date-time" },
                    },
                  },
                },
              },
            },
            meta: { $ref: "#/components/schemas/ResponseMeta" },
          },
        },
        RevokeInvitationResponseEnvelope: {
          type: "object",
          additionalProperties: false,
          required: ["ok", "data", "meta"],
          properties: {
            ok: { type: "boolean", const: true },
            data: {
              type: "object",
              additionalProperties: false,
              required: [
                "id",
                "workspace_id",
                "accounting_entity_id",
                "invited_email",
                "role_code",
                "status",
                "revoked_at",
                "expires_at",
                "created_at",
              ],
              properties: {
                id: { type: "string", format: "uuid" },
                workspace_id: { type: "string", format: "uuid" },
                accounting_entity_id: { type: "string", format: "uuid" },
                invited_email: { type: "string", format: "email" },
                role_code: { $ref: "#/components/schemas/RoleCode" },
                status: { type: "string", enum: ["REVOKED"] },
                revoked_at: { type: "string", format: "date-time" },
                expires_at: { type: "string", format: "date-time" },
                created_at: { type: "string", format: "date-time" },
              },
            },
            meta: { $ref: "#/components/schemas/ResponseMeta" },
          },
        },
        AcceptInvitationRequest: {
          type: "object",
          additionalProperties: false,
          required: ["invite_token"],
          properties: {
            invite_token: { type: "string", minLength: 16, maxLength: 256 },
            display_name: { type: "string", minLength: 1, maxLength: 120 },
          },
        },
        AcceptInvitationResponseEnvelope: {
          type: "object",
          additionalProperties: false,
          required: ["ok", "data", "meta"],
          properties: {
            ok: { type: "boolean", const: true },
            data: {
              type: "object",
              additionalProperties: false,
              required: [
                "invitation_id",
                "workspace_id",
                "accounting_entity_id",
                "accounting_entity_name",
                "entity_profile_mode",
                "base_currency_code",
                "role_code",
                "membership_id",
                "principal_id",
                "status",
              ],
              properties: {
                invitation_id: { type: "string", format: "uuid" },
                workspace_id: { type: "string", format: "uuid" },
                accounting_entity_id: { type: "string", format: "uuid" },
                accounting_entity_name: { type: "string" },
                entity_profile_mode: { $ref: "#/components/schemas/EntityProfileMode" },
                base_currency_code: { $ref: "#/components/schemas/SupportedCurrencyCode" },
                role_code: { $ref: "#/components/schemas/RoleCode" },
                membership_id: { type: "string", format: "uuid" },
                principal_id: { type: "string", format: "uuid" },
                status: { type: "string", enum: ["ACCEPTED"] },
              },
            },
            meta: { $ref: "#/components/schemas/ResponseMeta" },
          },
        },
        ListEntityMembersResponseEnvelope: {
          type: "object",
          additionalProperties: false,
          required: ["ok", "data", "meta"],
          properties: {
            ok: { type: "boolean", const: true },
            data: {
              type: "object",
              additionalProperties: false,
              required: ["accounting_entity_id", "members"],
              properties: {
                accounting_entity_id: { type: "string", format: "uuid" },
                members: {
                  type: "array",
                  items: {
                    type: "object",
                    additionalProperties: false,
                    required: [
                      "membership_id",
                      "accounting_entity_id",
                      "principal_id",
                      "username",
                      "display_name",
                      "email",
                      "role_code",
                      "status",
                      "created_at_utc",
                      "updated_at_utc",
                    ],
                    properties: {
                      membership_id: { type: "string", format: "uuid" },
                      accounting_entity_id: { type: "string", format: "uuid" },
                      principal_id: { type: "string", format: "uuid" },
                      username: { type: "string" },
                      display_name: { type: "string" },
                      email: { type: "string", format: "email" },
                      role_code: { $ref: "#/components/schemas/RoleCode" },
                      status: { $ref: "#/components/schemas/MemberStatus" },
                      created_at_utc: { type: "string", format: "date-time" },
                      updated_at_utc: { type: "string", format: "date-time" },
                    },
                  },
                },
              },
            },
            meta: { $ref: "#/components/schemas/ResponseMeta" },
          },
        },
        UpdateMemberRequest: {
          type: "object",
          additionalProperties: false,
          minProperties: 1,
          properties: {
            role_code: { $ref: "#/components/schemas/RoleCode" },
            status: { $ref: "#/components/schemas/MemberStatus" },
          },
        },
        UpdateMemberResponseEnvelope: {
          type: "object",
          additionalProperties: false,
          required: ["ok", "data", "meta"],
          properties: {
            ok: { type: "boolean", const: true },
            data: {
              type: "object",
              additionalProperties: false,
              required: [
                "membership_id",
                "accounting_entity_id",
                "principal_id",
                "role_code",
                "status",
                "workspace_membership",
                "updated_at_utc",
              ],
              properties: {
                membership_id: { type: "string", format: "uuid" },
                accounting_entity_id: { type: "string", format: "uuid" },
                principal_id: { type: "string", format: "uuid" },
                role_code: { $ref: "#/components/schemas/RoleCode" },
                status: { $ref: "#/components/schemas/MemberStatus" },
                workspace_membership: { type: ["object", "null"] },
                updated_at_utc: { type: "string", format: "date-time" },
              },
            },
            meta: { $ref: "#/components/schemas/ResponseMeta" },
          },
        },
        CreateItemBarcodeRequest: {
          type: "object",
          additionalProperties: false,
          required: ["barcode"],
          properties: {
            barcode: { type: "string", minLength: 1, maxLength: 64 },
            barcode_format: { type: "string", minLength: 1, maxLength: 32, default: "EAN13" },
            is_primary: { type: "boolean", default: false },
            package_name: { type: ["string", "null"] },
            uom_id: { type: ["string", "null"], format: "uuid" },
            conversion_numerator: { type: "string", pattern: "^[1-9][0-9]{0,18}$", default: "1" },
            conversion_denominator: { type: "string", pattern: "^[1-9][0-9]{0,18}$", default: "1" },
            unit_price_minor: { type: ["string", "null"], pattern: "^[0-9]{1,18}$" },
            unit_cost_minor: { type: ["string", "null"], pattern: "^[0-9]{1,18}$" },
            is_active: { type: "boolean", default: true },
          },
        },
        ItemBarcodeOutput: {
          type: "object",
          additionalProperties: false,
          required: [
            "id", "accounting_entity_id", "item_id", "barcode", "barcode_format",
            "is_primary", "package_name", "uom_id", "conversion_numerator",
            "conversion_denominator", "unit_price_minor", "is_active", "created_at_utc"
          ],
          properties: {
            id: { type: "string", format: "uuid" },
            accounting_entity_id: { type: "string", format: "uuid" },
            item_id: { type: "string", format: "uuid" },
            barcode: { type: "string" },
            barcode_format: { type: "string" },
            is_primary: { type: "boolean" },
            package_name: { type: ["string", "null"] },
            uom_id: { type: ["string", "null"], format: "uuid" },
            conversion_numerator: { type: "string" },
            conversion_denominator: { type: "string" },
            unit_price_minor: { type: ["string", "null"] },
            unit_cost_minor: { type: ["string", "null"] },
            is_active: { type: "boolean" },
            created_at_utc: { type: "string", format: "date-time" },
          },
        },
        ItemBarcodeResponseEnvelope: {
          type: "object",
          additionalProperties: false,
          required: ["ok", "data", "meta"],
          properties: {
            ok: { type: "boolean", const: true },
            data: { $ref: "#/components/schemas/ItemBarcodeOutput" },
            meta: { $ref: "#/components/schemas/ResponseMeta" },
          },
        },
        BarcodeLookupResponseEnvelope: {
          type: "object",
          additionalProperties: false,
          required: ["ok", "data", "meta"],
          properties: {
            ok: { type: "boolean", const: true },
            data: {
              type: "object",
              additionalProperties: false,
              required: ["barcode", "item"],
              properties: {
                barcode: { $ref: "#/components/schemas/ItemBarcodeOutput" },
                item: { type: "object" },
              },
            },
            meta: { $ref: "#/components/schemas/ResponseMeta" },
          },
        },
        CreateBatchRequest: {
          type: "object",
          additionalProperties: false,
          required: ["item_id", "warehouse_id", "lot_number", "quantity_on_hand_scaled", "unit_scale", "received_date"],
          properties: {
            item_id: { type: "string", format: "uuid" },
            warehouse_id: { type: "string", format: "uuid" },
            lot_number: { type: "string", minLength: 1, maxLength: 128 },
            status: { type: "string", enum: ["ACTIVE", "EXPIRED", "DEPLETED", "QUARANTINED"], default: "ACTIVE" },
            quantity_on_hand_scaled: { type: "string", pattern: "^[0-9]{1,18}$" },
            reserved_quantity_scaled: { type: "string", pattern: "^[0-9]{1,18}$", default: "0" },
            unit_scale: { type: "integer", minimum: 0, maximum: 6 },
            production_date: { type: ["string", "null"], format: "date" },
            received_date: { type: "string", format: "date" },
            expiry_date: { type: ["string", "null"], format: "date" },
            supplier_party_id: { type: ["string", "null"], format: "uuid" },
            source_document_type: { type: ["string", "null"], minLength: 1, maxLength: 64 },
            source_document_id: { type: ["string", "null"], format: "uuid" },
          },
        },
        UpdateBatchRequest: {
          type: "object",
          additionalProperties: false,
          properties: {
            status: { type: "string", enum: ["ACTIVE", "EXPIRED", "DEPLETED", "QUARANTINED"] },
            production_date: { type: ["string", "null"], format: "date" },
            expiry_date: { type: ["string", "null"], format: "date" },
            quantity_on_hand_scaled: { type: "string", pattern: "^[0-9]{1,18}$" },
            reserved_quantity_scaled: { type: "string", pattern: "^[0-9]{1,18}$" },
            supplier_party_id: { type: ["string", "null"], format: "uuid" },
            source_document_type: { type: ["string", "null"], minLength: 1, maxLength: 64 },
            source_document_id: { type: ["string", "null"], format: "uuid" },
          },
        },
        ItemBatchOutput: {
          type: "object",
          additionalProperties: false,
          required: [
            "id", "accounting_entity_id", "item_id", "warehouse_id", "lot_number",
            "status", "quantity_on_hand_scaled", "reserved_quantity_scaled",
            "unit_scale", "production_date", "received_date", "expiry_date",
            "supplier_party_id", "source_document_type", "source_document_id",
            "created_at_utc", "updated_at_utc"
          ],
          properties: {
            id: { type: "string", format: "uuid" },
            accounting_entity_id: { type: "string", format: "uuid" },
            item_id: { type: "string", format: "uuid" },
            warehouse_id: { type: "string", format: "uuid" },
            lot_number: { type: "string" },
            status: { type: "string", enum: ["ACTIVE", "EXPIRED", "DEPLETED", "QUARANTINED"] },
            quantity_on_hand_scaled: { type: "string" },
            reserved_quantity_scaled: { type: "string" },
            unit_scale: { type: "integer" },
            production_date: { type: ["string", "null"], format: "date" },
            received_date: { type: "string", format: "date" },
            expiry_date: { type: ["string", "null"], format: "date" },
            supplier_party_id: { type: ["string", "null"], format: "uuid" },
            source_document_type: { type: ["string", "null"] },
            source_document_id: { type: ["string", "null"], format: "uuid" },
            created_at_utc: { type: "string", format: "date-time" },
            updated_at_utc: { type: "string", format: "date-time" },
          },
        },
        BatchResponseEnvelope: {
          type: "object",
          additionalProperties: false,
          required: ["ok", "data", "meta"],
          properties: {
            ok: { type: "boolean", const: true },
            data: { $ref: "#/components/schemas/ItemBatchOutput" },
            meta: { $ref: "#/components/schemas/ResponseMeta" },
          },
        },
        BatchListResponseEnvelope: {
          type: "object",
          additionalProperties: false,
          required: ["ok", "data", "meta"],
          properties: {
            ok: { type: "boolean", const: true },
            data: {
              type: "array",
              items: { $ref: "#/components/schemas/ItemBatchOutput" },
            },
            meta: { $ref: "#/components/schemas/ResponseMeta" },
          },
        },
        FefoAllocatePreviewRequest: {
          type: "object",
          additionalProperties: false,
          required: ["item_id", "requested_quantity_scaled"],
          properties: {
            item_id: { type: "string", format: "uuid" },
            warehouse_id: { type: "string", format: "uuid" },
            requested_quantity_scaled: { type: "string", pattern: "^[1-9][0-9]{0,18}$" },
            as_of_date: { type: "string", format: "date" },
          },
        },
        FefoAllocatePreviewResponseEnvelope: {
          type: "object",
          additionalProperties: false,
          required: ["ok", "data", "meta"],
          properties: {
            ok: { type: "boolean", const: true },
            data: {
              type: "object",
              additionalProperties: false,
              required: [
                "item_id", "requested_quantity_scaled", "allocated_quantity_scaled",
                "remaining_unallocated_scaled", "allocations", "expiry_policy",
                "has_expired_batches", "blocked", "message"
              ],
              properties: {
                item_id: { type: "string", format: "uuid" },
                requested_quantity_scaled: { type: "string" },
                allocated_quantity_scaled: { type: "string" },
                remaining_unallocated_scaled: { type: "string" },
                allocations: {
                  type: "array",
                  items: {
                    type: "object",
                    additionalProperties: false,
                    required: [
                      "batch_id", "lot_number", "warehouse_id", "expiry_date",
                      "status", "available_quantity_scaled", "allocated_quantity_scaled",
                      "is_expired", "warning"
                    ],
                    properties: {
                      batch_id: { type: "string", format: "uuid" },
                      lot_number: { type: "string" },
                      warehouse_id: { type: "string", format: "uuid" },
                      expiry_date: { type: ["string", "null"], format: "date" },
                      status: { type: "string" },
                      available_quantity_scaled: { type: "string" },
                      allocated_quantity_scaled: { type: "string" },
                      is_expired: { type: "boolean" },
                      warning: { type: ["string", "null"] },
                    },
                  },
                },
                expiry_policy: { type: "string", enum: ["ALLOW", "WARN", "BLOCK"] },
                has_expired_batches: { type: "boolean" },
                blocked: { type: "boolean" },
                message: { type: "string" },
              },
            },
            meta: { $ref: "#/components/schemas/ResponseMeta" },
          },
        },
        NotificationPreferencesRequest: {
          type: "object",
          additionalProperties: false,
          properties: {
            accounting_entity_id: { type: ["string", "null"], format: "uuid" },
            global_enabled: { type: "boolean" },
            expiry_alerts_enabled: { type: "boolean" },
            expiry_lead_days: { type: "array", minItems: 1, maxItems: 12, items: { type: "integer", minimum: 0, maximum: 365 } },
            reminder_time_local: { type: "string", pattern: "^[0-2][0-9]:[0-5][0-9]$" },
            timezone: { type: "string" },
            quiet_hours_start: { type: ["string", "null"] },
            quiet_hours_end: { type: ["string", "null"] },
            categories: { type: "object", additionalProperties: { type: "boolean" } },
            channels: { type: "object", additionalProperties: { type: "boolean" } },
          },
        },
        NotificationPreferencesResponseEnvelope: {
          type: "object",
          additionalProperties: false,
          required: ["ok", "data", "meta"],
          properties: {
            ok: { type: "boolean", const: true },
            data: {
              type: "object",
              additionalProperties: false,
              required: [
                "principal_id", "accounting_entity_id", "global_enabled", "expiry_alerts_enabled",
                "expiry_lead_days", "reminder_time_local", "timezone", "quiet_hours_start",
                "quiet_hours_end", "categories", "channels", "updated_at_utc"
              ],
              properties: {
                principal_id: { type: "string", format: "uuid" },
                accounting_entity_id: { type: ["string", "null"], format: "uuid" },
                global_enabled: { type: "boolean" },
                expiry_alerts_enabled: { type: "boolean" },
                expiry_lead_days: { type: "array", items: { type: "integer" } },
                reminder_time_local: { type: "string" },
                timezone: { type: "string" },
                quiet_hours_start: { type: ["string", "null"] },
                quiet_hours_end: { type: ["string", "null"] },
                categories: { type: "object" },
                channels: { type: "object" },
                updated_at_utc: { type: "string", format: "date-time" },
              },
            },
            meta: { $ref: "#/components/schemas/ResponseMeta" },
          },
        },
        NotificationOutput: {
          type: "object",
          additionalProperties: false,
          required: [
            "id", "principal_id", "accounting_entity_id", "category", "severity",
            "title", "body", "dedupe_key", "status", "read_at_utc", "dismissed_at_utc",
            "metadata", "created_at_utc"
          ],
          properties: {
            id: { type: "string", format: "uuid" },
            principal_id: { type: "string", format: "uuid" },
            accounting_entity_id: { type: ["string", "null"], format: "uuid" },
            category: { type: "string", enum: [...APPROVED_NOTIFICATION_CATEGORIES] },
            severity: { type: "string", enum: ["INFO", "WARNING", "CRITICAL"] },
            title: { type: "string" },
            body: { type: "string" },
            dedupe_key: { type: "string" },
            status: { type: "string", enum: ["unread", "read", "dismissed"] },
            read_at_utc: { type: ["string", "null"], format: "date-time" },
            dismissed_at_utc: { type: ["string", "null"], format: "date-time" },
            metadata: { type: "object" },
            created_at_utc: { type: "string", format: "date-time" },
          },
        },
        NotificationResponseEnvelope: {
          type: "object",
          additionalProperties: false,
          required: ["ok", "data", "meta"],
          properties: {
            ok: { type: "boolean", const: true },
            data: { $ref: "#/components/schemas/NotificationOutput" },
            meta: { $ref: "#/components/schemas/ResponseMeta" },
          },
        },
        NotificationListResponseEnvelope: {
          type: "object",
          additionalProperties: false,
          required: ["ok", "data", "meta"],
          properties: {
            ok: { type: "boolean", const: true },
            data: {
              type: "array",
              items: { $ref: "#/components/schemas/NotificationOutput" },
            },
            meta: { $ref: "#/components/schemas/ResponseMeta" },
          },
        },
        ReadAllNotificationsResponseEnvelope: {
          type: "object",
          additionalProperties: false,
          required: ["ok", "data", "meta"],
          properties: {
            ok: { type: "boolean", const: true },
            data: {
              type: "object",
              additionalProperties: false,
              required: ["updated_count"],
              properties: {
                updated_count: { type: "integer" },
              },
            },
            meta: { $ref: "#/components/schemas/ResponseMeta" },
          },
        },
        EvaluateAlertsRequest: {
          type: "object",
          additionalProperties: false,
          properties: {
            as_of_date: { type: "string", format: "date" },
            channel_dispatch: { type: "string", enum: ["in_app_only", "all_configured"], default: "in_app_only" },
          },
        },
        EvaluateAlertsResponseEnvelope: {
          type: "object",
          additionalProperties: false,
          required: ["ok", "data", "meta"],
          properties: {
            ok: { type: "boolean", const: true },
            data: {
              type: "object",
              additionalProperties: false,
              required: ["accounting_entity_id", "evaluated_at_utc", "alerts_generated_count", "alerts", "channel_results"],
              properties: {
                accounting_entity_id: { type: "string", format: "uuid" },
                evaluated_at_utc: { type: "string", format: "date-time" },
                alerts_generated_count: { type: "integer" },
                alerts: {
                  type: "array",
                  items: { $ref: "#/components/schemas/NotificationOutput" },
                },
                channel_results: { type: "object" },
              },
            },
            meta: { $ref: "#/components/schemas/ResponseMeta" },
          },
        },
        UploadMediaImageRequest: {
          type: "object",
          additionalProperties: false,
          required: ["mime_type", "content_base64"],
          properties: {
            mime_type: { type: "string", enum: ["image/jpeg", "image/png", "image/webp"] },
            content_base64: { type: "string", minLength: 16, maxLength: 7000000 },
            sha256_hex: { type: "string", pattern: "^[a-fA-F0-9]{64}$" },
            width_px: { type: "integer", minimum: 1, maximum: 8192 },
            height_px: { type: "integer", minimum: 1, maximum: 8192 },
          },
        },
        UploadEntityLogoRequest: {
          type: "object",
          additionalProperties: false,
          required: ["mime_type", "content_base64"],
          properties: {
            target_scope: {
              type: "string",
              enum: ["entity_logo", "legal_entity_logo", "site_logo"],
              default: "entity_logo",
            },
            site_id: { type: "string", format: "uuid" },
            mime_type: { type: "string", enum: ["image/jpeg", "image/png", "image/webp"] },
            content_base64: { type: "string", minLength: 16, maxLength: 7000000 },
            sha256_hex: { type: "string", pattern: "^[a-fA-F0-9]{64}$" },
            width_px: { type: "integer", minimum: 1, maximum: 8192 },
            height_px: { type: "integer", minimum: 1, maximum: 8192 },
          },
        },
        MediaAssetOutput: {
          type: "object",
          additionalProperties: false,
          required: [
            "id",
            "scope_type",
            "accounting_entity_id",
            "owner_principal_id",
            "mime_type",
            "size_bytes",
            "sha256_hex",
            "width_px",
            "height_px",
            "private_download_path",
            "created_at_utc",
          ],
          properties: {
            id: { type: "string", format: "uuid" },
            scope_type: {
              type: "string",
              enum: ["user_avatar", "entity_logo", "legal_entity_logo", "site_logo"],
            },
            accounting_entity_id: { type: ["string", "null"], format: "uuid" },
            owner_principal_id: { type: "string", format: "uuid" },
            mime_type: { type: "string", enum: ["image/jpeg", "image/png", "image/webp"] },
            size_bytes: { type: "integer", minimum: 1, maximum: 5242880 },
            sha256_hex: { type: "string", pattern: "^[a-f0-9]{64}$" },
            width_px: { type: ["integer", "null"] },
            height_px: { type: ["integer", "null"] },
            private_download_path: { type: "string", pattern: "^/api/v1/" },
            created_at_utc: { type: "string", format: "date-time" },
          },
        },
        MediaAssetResponseEnvelope: {
          type: "object",
          additionalProperties: false,
          required: ["ok", "data", "meta"],
          properties: {
            ok: { type: "boolean", const: true },
            data: { $ref: "#/components/schemas/MediaAssetOutput" },
            meta: { $ref: "#/components/schemas/ResponseMeta" },
          },
        },
        MediaAssetWithContentResponseEnvelope: {
          type: "object",
          additionalProperties: false,
          required: ["ok", "data", "content_base64", "meta"],
          properties: {
            ok: { type: "boolean", const: true },
            data: { $ref: "#/components/schemas/MediaAssetOutput" },
            content_base64: { type: ["string", "null"] },
            meta: { $ref: "#/components/schemas/ResponseMeta" },
          },
        },
        PayrollMinorString: {"type":"string","pattern":"^\\d+$","description":"Non-negative signed 64-bit BIGINT minor-unit amount, serialized as a decimal string."},
        PayrollPositiveMinorString: {"type":"string","pattern":"^[1-9]\\d*$","description":"Positive BIGINT minor-unit amount, serialized as a decimal string."},
        PayrollFxRate: {"type":"string","pattern":"^\\d{1,12}(\\.\\d{1,6})?$","description":"Positive NUMERIC(18,6) direct quote."},
        EmployeeStatus: {"type":"string","enum":["active","on_leave","suspended","terminated"]},
        CreateEmployeePayload: {"type":"object","additionalProperties":false,"required":["employee_code","full_name","currency_code","base_salary_minor","hire_date"],"properties":{"employee_code":{"type":"string","minLength":1,"maxLength":64},"full_name":{"type":"string","minLength":1,"maxLength":160},"job_title":{"type":["string","null"],"maxLength":160},"department":{"type":["string","null"],"maxLength":160},"cost_center_id":{"type":["string","null"],"format":"uuid"},"currency_code":{"type":"string","pattern":"^[A-Z]{3,10}$"},"base_salary_minor":{"$ref":"#/components/schemas/PayrollMinorString"},"allowances_minor":{"$ref":"#/components/schemas/PayrollMinorString"},"deductions_minor":{"$ref":"#/components/schemas/PayrollMinorString"},"hire_date":{"type":"string","format":"date"},"status":{"$ref":"#/components/schemas/EmployeeStatus"}}},
        UpdateEmployeePayload: {"type":"object","additionalProperties":false,"minProperties":1,"properties":{"full_name":{"type":"string","minLength":1,"maxLength":160},"job_title":{"type":["string","null"]},"department":{"type":["string","null"]},"cost_center_id":{"type":["string","null"],"format":"uuid"},"currency_code":{"type":"string","pattern":"^[A-Z]{3,10}$"},"base_salary_minor":{"$ref":"#/components/schemas/PayrollMinorString"},"allowances_minor":{"$ref":"#/components/schemas/PayrollMinorString"},"deductions_minor":{"$ref":"#/components/schemas/PayrollMinorString"},"hire_date":{"type":"string","format":"date"}}},
        ChangeEmployeeStatusPayload: {"type":"object","additionalProperties":false,"required":["status"],"properties":{"status":{"$ref":"#/components/schemas/EmployeeStatus"},"reason":{"type":"string","minLength":2,"maxLength":300}}},
        CreatePayrollRunPayload: {"type":"object","additionalProperties":false,"required":["run_code","fiscal_period_id","currency_code","exchange_rate","salary_expense_account_id","payroll_payable_account_id","deductions_payable_account_id","employee_ids"],"properties":{"run_code":{"type":"string","minLength":1,"maxLength":64},"fiscal_period_id":{"type":"string","format":"uuid"},"currency_code":{"type":"string","pattern":"^[A-Z]{3,10}$"},"exchange_rate":{"$ref":"#/components/schemas/PayrollFxRate"},"salary_expense_account_id":{"type":"string","format":"uuid"},"payroll_payable_account_id":{"type":"string","format":"uuid"},"deductions_payable_account_id":{"type":"string","format":"uuid"},"employee_ids":{"type":"array","minItems":1,"items":{"type":"string","format":"uuid"},"uniqueItems":true}}},
        UpdateDraftPayrollRunPayload: {"type":"object","additionalProperties":false,"minProperties":1,"properties":{"currency_code":{"type":"string","pattern":"^[A-Z]{3,10}$"},"exchange_rate":{"$ref":"#/components/schemas/PayrollFxRate"},"salary_expense_account_id":{"type":"string","format":"uuid"},"payroll_payable_account_id":{"type":"string","format":"uuid"},"deductions_payable_account_id":{"type":"string","format":"uuid"},"employee_ids":{"type":"array","minItems":1,"items":{"type":"string","format":"uuid"},"uniqueItems":true}}},
        PayrollTransitionPayload: {"type":"object","additionalProperties":false,"properties":{"reason":{"type":"string","minLength":2,"maxLength":500}}},
        PayrollDisbursementAllocation: {"type":"object","additionalProperties":false,"required":["payroll_line_id","amount_minor"],"properties":{"payroll_line_id":{"type":"string","format":"uuid"},"amount_minor":{"$ref":"#/components/schemas/PayrollPositiveMinorString"}}},
        DisbursePayrollPayload: {"type":"object","additionalProperties":false,"required":["payment_date","exchange_rate","payment_source_type","payment_method","allocations"],"properties":{"payment_date":{"type":"string","format":"date"},"exchange_rate":{"$ref":"#/components/schemas/PayrollFxRate"},"payment_source_type":{"type":"string","enum":["cash","bank"]},"cash_account_id":{"type":["string","null"],"format":"uuid"},"bank_account_id":{"type":["string","null"],"format":"uuid"},"payment_method":{"type":"string","enum":["cash","bank_transfer","cheque","card","other"]},"external_reference":{"type":["string","null"],"maxLength":160},"allocations":{"type":"array","minItems":1,"items":{"$ref":"#/components/schemas/PayrollDisbursementAllocation"}}}},
        CreateEmployeeCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/CreateEmployeePayload" } } }] },
        UpdateEmployeeCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/UpdateEmployeePayload" } } }] },
        ChangeEmployeeStatusCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/ChangeEmployeeStatusPayload" } } }] },
        CreatePayrollRunCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/CreatePayrollRunPayload" } } }] },
        UpdateDraftPayrollRunCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/UpdateDraftPayrollRunPayload" } } }] },
        PayrollTransitionCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/PayrollTransitionPayload" } } }] },
        DisbursePayrollCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/DisbursePayrollPayload" } } }] },
        RentalMinorString: { type: "string", pattern: "^\\d+$", description: "Non-negative BIGINT minor-unit string." },
        RentalPositiveMinorString: { type: "string", pattern: "^[1-9]\\d*$", description: "Positive BIGINT minor-unit string." },
        RentalFxRate: { type: "string", pattern: "^\\d{1,12}(\\.\\d{1,6})?$", description: "Positive NUMERIC(18,6) direct quote." },
        RentalMaintenanceRecordItem: {
          type: "object",
          additionalProperties: false,
          required: ["id","accounting_entity_id","rental_contract_id","record_code","maintenance_type","status","title","maintenance_date","expense_amount_minor","currency_code","created_at_utc","updated_at_utc"],
          properties: {
            id: { type: "string", format: "uuid" },
            accounting_entity_id: { type: "string", format: "uuid" },
            rental_contract_id: { type: "string", format: "uuid" },
            record_code: { type: "string" },
            maintenance_type: { type: "string", enum: ["preventive","corrective","inspection","repair","other"] },
            status: { type: "string", enum: ["planned","in_progress","completed","cancelled"] },
            title: { type: "string" },
            maintenance_date: { type: "string", format: "date" },
            description: { type: ["string","null"] },
            vendor_name: { type: ["string","null"] },
            expense_amount_minor: { $ref: "#/components/schemas/RentalMinorString" },
            currency_code: { type: "string" },
            completion_notes: { type: ["string","null"] },
            created_by_user_id: { type: "string", format: "uuid" },
            updated_by_user_id: { type: "string", format: "uuid" },
            completed_by_user_id: { type: ["string","null"], format: "uuid" },
            completed_at_utc: { type: ["string","null"], format: "date-time" },
            cancelled_by_user_id: { type: ["string","null"], format: "uuid" },
            cancelled_at_utc: { type: ["string","null"], format: "date-time" },
            created_at_utc: { type: "string", format: "date-time" },
            updated_at_utc: { type: "string", format: "date-time" }
          }
        },
        CreateRentalMaintenanceRecordPayload: {
          type: "object",
          additionalProperties: false,
          required: ["record_code","maintenance_type","title","maintenance_date"],
          properties: {
            record_code: { type: "string", minLength: 1, maxLength: 80 },
            maintenance_type: { type: "string", enum: ["preventive","corrective","inspection","repair","other"] },
            title: { type: "string", minLength: 2, maxLength: 180 },
            maintenance_date: { type: "string", format: "date" },
            description: { type: ["string","null"], maxLength: 2000 },
            vendor_name: { type: ["string","null"], maxLength: 180 },
            expense_amount_minor: { $ref: "#/components/schemas/RentalMinorString" }
          }
        },
        UpdateRentalMaintenanceRecordPayload: {
          type: "object",
          additionalProperties: false,
          minProperties: 1,
          properties: {
            maintenance_type: { type: "string", enum: ["preventive","corrective","inspection","repair","other"] },
            title: { type: "string", minLength: 2, maxLength: 180 },
            maintenance_date: { type: "string", format: "date" },
            description: { type: ["string","null"], maxLength: 2000 },
            vendor_name: { type: ["string","null"], maxLength: 180 },
            expense_amount_minor: { $ref: "#/components/schemas/RentalMinorString" },
            completion_notes: { type: ["string","null"], maxLength: 2000 },
            status: { type: "string", enum: ["planned","in_progress","completed","cancelled"] }
          }
        },
        CreateRentalAssetPayload: { type: "object", additionalProperties: false, required: ["asset_code", "name", "asset_category", "currency_code", "standard_rate_minor"], properties: { asset_code: { type: "string", minLength: 1, maxLength: 64 }, name: { type: "string", minLength: 1, maxLength: 160 }, asset_category: { type: "string", minLength: 1, maxLength: 80 }, currency_code: { type: "string", pattern: "^[A-Z]{3,10}$" }, standard_rate_minor: { $ref: "#/components/schemas/RentalMinorString" }, description: { type: ["string", "null"] }, location: { type: ["string", "null"] }, cost_center_id: { type: ["string", "null"], format: "uuid" }, fixed_asset_id: { type: ["string", "null"], format: "uuid" } } },
        UpdateRentalAssetPayload: { type: "object", additionalProperties: false, minProperties: 1, properties: { name: { type: "string" }, asset_category: { type: "string" }, currency_code: { type: "string", pattern: "^[A-Z]{3,10}$" }, standard_rate_minor: { $ref: "#/components/schemas/RentalMinorString" }, description: { type: ["string", "null"] }, location: { type: ["string", "null"] }, cost_center_id: { type: ["string", "null"], format: "uuid" }, fixed_asset_id: { type: ["string", "null"], format: "uuid" } } },
        ChangeRentalAssetStatusPayload: { type: "object", additionalProperties: false, required: ["status"], properties: { status: { type: "string", enum: ["available", "maintenance", "retired"] }, reason: { type: "string" } } },
        CustomInstallmentScheduleItem: { type: "object", additionalProperties: false, required: ["due_date", "amount_due_minor"], properties: { due_date: { type: "string", format: "date" }, amount_due_minor: { $ref: "#/components/schemas/RentalPositiveMinorString" } } },
        CreateRentalLeaseContractPayload: { type: "object", additionalProperties: false, required: ["rental_asset_id", "party_link_id", "contract_number", "start_date", "end_date", "installment_count", "currency_code", "exchange_rate", "periodic_rent_minor", "rental_receivable_account_id", "rental_revenue_account_id", "security_deposit_liability_account_id"], properties: { rental_asset_id: { type: "string", format: "uuid" }, party_link_id: { type: "string", format: "uuid" }, contract_number: { type: "string" }, lease_type: { type: "string", enum: ["operating", "lease_to_own"] }, billing_frequency: { type: "string", enum: ["monthly", "quarterly", "semiannual", "annual", "custom"] }, start_date: { type: "string", format: "date" }, end_date: { type: "string", format: "date" }, first_due_date: { type: "string", format: "date" }, installment_count: { type: "integer", minimum: 1, maximum: 360 }, currency_code: { type: "string", pattern: "^[A-Z]{3,10}$" }, exchange_rate: { $ref: "#/components/schemas/RentalFxRate" }, periodic_rent_minor: { $ref: "#/components/schemas/RentalPositiveMinorString" }, security_deposit_minor: { $ref: "#/components/schemas/RentalMinorString" }, down_payment_minor: { $ref: "#/components/schemas/RentalMinorString" }, balloon_payment_minor: { $ref: "#/components/schemas/RentalMinorString" }, guarantor_name: { type: ["string", "null"] }, guarantor_phone: { type: ["string", "null"] }, cost_center_id: { type: ["string", "null"], format: "uuid" }, rental_receivable_account_id: { type: "string", format: "uuid" }, rental_revenue_account_id: { type: "string", format: "uuid" }, security_deposit_liability_account_id: { type: "string", format: "uuid" }, deposit_forfeiture_income_account_id: { type: ["string", "null"], format: "uuid" }, notes: { type: ["string", "null"] }, custom_schedule: { type: "array", items: { $ref: "#/components/schemas/CustomInstallmentScheduleItem" } } } },
        UpdateDraftRentalContractPayload: { type: "object", additionalProperties: false, minProperties: 1, properties: { rental_asset_id: { type: "string", format: "uuid" }, party_link_id: { type: "string", format: "uuid" }, contract_number: { type: "string" }, lease_type: { type: "string", enum: ["operating", "lease_to_own"] }, billing_frequency: { type: "string", enum: ["monthly", "quarterly", "semiannual", "annual", "custom"] }, start_date: { type: "string", format: "date" }, end_date: { type: "string", format: "date" }, first_due_date: { type: "string", format: "date" }, installment_count: { type: "integer", minimum: 1, maximum: 360 }, currency_code: { type: "string", pattern: "^[A-Z]{3,10}$" }, exchange_rate: { $ref: "#/components/schemas/RentalFxRate" }, periodic_rent_minor: { $ref: "#/components/schemas/RentalPositiveMinorString" }, security_deposit_minor: { $ref: "#/components/schemas/RentalMinorString" }, down_payment_minor: { $ref: "#/components/schemas/RentalMinorString" }, balloon_payment_minor: { $ref: "#/components/schemas/RentalMinorString" }, guarantor_name: { type: ["string", "null"] }, guarantor_phone: { type: ["string", "null"] }, cost_center_id: { type: ["string", "null"], format: "uuid" }, rental_receivable_account_id: { type: "string", format: "uuid" }, rental_revenue_account_id: { type: "string", format: "uuid" }, security_deposit_liability_account_id: { type: "string", format: "uuid" }, deposit_forfeiture_income_account_id: { type: ["string", "null"], format: "uuid" }, notes: { type: ["string", "null"] }, custom_schedule: { type: ["array", "null"], items: { $ref: "#/components/schemas/CustomInstallmentScheduleItem" } } } },
        ActivateRentalContractPayload: { type: "object", additionalProperties: false, properties: { notes: { type: "string" } } },
        CollectRentalDepositPayload: { type: "object", additionalProperties: false, required: ["fiscal_period_id", "receipt_date", "amount_minor", "exchange_rate", "payment_source_type"], properties: { fiscal_period_id: { type: "string", format: "uuid" }, receipt_date: { type: "string", format: "date" }, amount_minor: { $ref: "#/components/schemas/RentalPositiveMinorString" }, exchange_rate: { $ref: "#/components/schemas/RentalFxRate" }, payment_source_type: { type: "string", enum: ["cash", "bank"] }, cash_account_id: { type: ["string", "null"], format: "uuid" }, bank_account_id: { type: ["string", "null"], format: "uuid" }, reference: { type: ["string", "null"] }, notes: { type: ["string", "null"] } } },
        SettleRentalDepositPayload: { type: "object", additionalProperties: false, required: ["fiscal_period_id", "settlement_date", "exchange_rate"], properties: { fiscal_period_id: { type: "string", format: "uuid" }, settlement_date: { type: "string", format: "date" }, exchange_rate: { $ref: "#/components/schemas/RentalFxRate" }, refund_minor: { $ref: "#/components/schemas/RentalMinorString" }, forfeit_minor: { $ref: "#/components/schemas/RentalMinorString" }, payment_source_type: { type: ["string", "null"], enum: ["cash", "bank", null] }, cash_account_id: { type: ["string", "null"], format: "uuid" }, bank_account_id: { type: ["string", "null"], format: "uuid" }, payment_method: { type: "string", enum: ["cash", "bank_transfer", "cheque", "card", "other"] }, external_reference: { type: ["string", "null"] }, notes: { type: ["string", "null"] } } },
        CloseRentalContractPayload: { type: "object", additionalProperties: false, properties: { next_asset_status: { type: "string", enum: ["available", "maintenance", "retired"] }, notes: { type: "string" } } },
        TerminateRentalContractPayload: { type: "object", additionalProperties: false, required: ["termination_reason"], properties: { termination_reason: { type: "string" }, next_asset_status: { type: "string", enum: ["available", "maintenance", "retired"] } } },
        AccrueRentalInstallmentPayload: { type: "object", additionalProperties: false, required: ["fiscal_period_id", "accrual_date", "exchange_rate"], properties: { fiscal_period_id: { type: "string", format: "uuid" }, accrual_date: { type: "string", format: "date" }, exchange_rate: { $ref: "#/components/schemas/RentalFxRate" }, notes: { type: ["string", "null"] } } },
        CollectRentalInstallmentPayload: { type: "object", additionalProperties: false, required: ["fiscal_period_id", "receipt_date", "amount_minor", "exchange_rate", "payment_source_type"], properties: { fiscal_period_id: { type: "string", format: "uuid" }, receipt_date: { type: "string", format: "date" }, amount_minor: { $ref: "#/components/schemas/RentalPositiveMinorString" }, exchange_rate: { $ref: "#/components/schemas/RentalFxRate" }, payment_source_type: { type: "string", enum: ["cash", "bank"] }, cash_account_id: { type: ["string", "null"], format: "uuid" }, bank_account_id: { type: ["string", "null"], format: "uuid" }, reference: { type: ["string", "null"] }, notes: { type: ["string", "null"] } } },
        WaiveRentalInstallmentPayload: { type: "object", additionalProperties: false, required: ["reason"], properties: { reason: { type: "string" } } },
        CreateRentalMaintenanceRecordCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/CreateRentalMaintenanceRecordPayload" } } }] },
        UpdateRentalMaintenanceRecordCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/UpdateRentalMaintenanceRecordPayload" } } }] },
        CreateRentalAssetCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/CreateRentalAssetPayload" } } }] },
        UpdateRentalAssetCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/UpdateRentalAssetPayload" } } }] },
        ChangeRentalAssetStatusCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/ChangeRentalAssetStatusPayload" } } }] },
        CreateRentalLeaseContractCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/CreateRentalLeaseContractPayload" } } }] },
        UpdateDraftRentalContractCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/UpdateDraftRentalContractPayload" } } }] },
        ActivateRentalContractCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/ActivateRentalContractPayload" } } }] },
        CollectRentalDepositCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/CollectRentalDepositPayload" } } }] },
        SettleRentalDepositCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/SettleRentalDepositPayload" } } }] },
        CloseRentalContractCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/CloseRentalContractPayload" } } }] },
        TerminateRentalContractCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/TerminateRentalContractPayload" } } }] },
        AccrueRentalInstallmentCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/AccrueRentalInstallmentPayload" } } }] },
        CollectRentalInstallmentCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/CollectRentalInstallmentPayload" } } }] },
        WaiveRentalInstallmentCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/WaiveRentalInstallmentPayload" } } }] },
        ProjectMinorString: { type: "string", pattern: "^(0|[1-9]\\d*)$" },
        CreateProjectPayload: { type: "object", additionalProperties: false, required: ["project_code", "name", "currency_code"], properties: { project_code: { type: "string", minLength: 1, maxLength: 64 }, name: { type: "string", minLength: 1, maxLength: 200 }, currency_code: { type: "string", pattern: "^[A-Z]{3,10}$" }, budget_minor: { $ref: "#/components/schemas/ProjectMinorString" }, status: { type: "string", enum: ["planned", "active"] }, billing_type: { type: "string", enum: ["time_and_materials", "fixed_fee", "internal"] }, party_link_id: { type: ["string", "null"], format: "uuid" }, cost_center_id: { type: ["string", "null"], format: "uuid" }, manager_employee_id: { type: ["string", "null"], format: "uuid" }, description: { type: ["string", "null"] }, start_date: { type: ["string", "null"], format: "date" }, target_end_date: { type: ["string", "null"], format: "date" } } },
        UpdateProjectPayload: { type: "object", additionalProperties: false, minProperties: 1, properties: { project_code: { type: "string", minLength: 1, maxLength: 64 }, name: { type: "string", minLength: 1, maxLength: 200 }, currency_code: { type: "string", pattern: "^[A-Z]{3,10}$" }, budget_minor: { $ref: "#/components/schemas/ProjectMinorString" }, billing_type: { type: "string", enum: ["time_and_materials", "fixed_fee", "internal"] }, party_link_id: { type: ["string", "null"], format: "uuid" }, cost_center_id: { type: ["string", "null"], format: "uuid" }, manager_employee_id: { type: ["string", "null"], format: "uuid" }, description: { type: ["string", "null"] }, start_date: { type: ["string", "null"], format: "date" }, target_end_date: { type: ["string", "null"], format: "date" } } },
        ChangeProjectStatusPayload: { type: "object", additionalProperties: false, required: ["target_status"], properties: { target_status: { type: "string", enum: ["active", "on_hold", "completed", "cancelled"] }, actual_end_date: { type: ["string", "null"], format: "date" }, cancellation_reason: { type: ["string", "null"] } } },
        CreateTimeEntryPayload: { type: "object", additionalProperties: false, required: ["employee_id", "work_date", "duration_minutes"], properties: { employee_id: { type: "string", format: "uuid" }, work_date: { type: "string", format: "date" }, duration_minutes: { type: "integer", minimum: 1, maximum: 44640 }, billable: { type: "boolean" }, hourly_rate_minor: { $ref: "#/components/schemas/ProjectMinorString" }, task_name: { type: ["string", "null"] }, description: { type: ["string", "null"] } } },
        UpdateTimeEntryPayload: { type: "object", additionalProperties: false, minProperties: 1, properties: { employee_id: { type: "string", format: "uuid" }, work_date: { type: "string", format: "date" }, duration_minutes: { type: "integer", minimum: 1, maximum: 44640 }, billable: { type: "boolean" }, hourly_rate_minor: { $ref: "#/components/schemas/ProjectMinorString" }, task_name: { type: ["string", "null"] }, description: { type: ["string", "null"] } } },
        EmptyTimeEntryActionPayload: { type: "object", additionalProperties: false, properties: {} },
        RejectTimeEntryPayload: { type: "object", additionalProperties: false, required: ["rejection_reason"], properties: { rejection_reason: { type: "string", minLength: 1, maxLength: 500 } } },
        CreateProjectCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/CreateProjectPayload" } } }] },
        UpdateProjectCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/UpdateProjectPayload" } } }] },
        ChangeProjectStatusCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/ChangeProjectStatusPayload" } } }] },
        CreateTimeEntryCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/CreateTimeEntryPayload" } } }] },
        UpdateTimeEntryCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/UpdateTimeEntryPayload" } } }] },
        SubmitTimeEntryCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/EmptyTimeEntryActionPayload" } } }] },
        ApproveTimeEntryCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/EmptyTimeEntryActionPayload" } } }] },
        RejectTimeEntryCommand: { allOf: [{ $ref: "#/components/schemas/CommandEnvelope" }, { type: "object", properties: { execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] }, payload: { $ref: "#/components/schemas/RejectTimeEntryPayload" } } }] },
        WorkOrderNonNegativeInt64MinorString: {
          type: "string",
          pattern: "^(0|[1-9]\\d*)$",
          maxLength: 19,
          description: "Canonical non-negative decimal BIGINT minor-unit string from 0 through 9223372036854775807, inclusive; signed-64 range is enforced by the API.",
        },
        CancelWorkOrderPayload: {
          type: "object",
          additionalProperties: false,
          required: ["cancellation_reason"],
          properties: {
            cancellation_reason: { type: "string", minLength: 1, maxLength: 500 },
            actual_cost_minor: { $ref: "#/components/schemas/WorkOrderNonNegativeInt64MinorString" },
          },
        },
        CancelWorkOrderCommand: {
          allOf: [
            { $ref: "#/components/schemas/CommandEnvelope" },
            {
              type: "object",
              properties: {
                execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] },
                payload: { $ref: "#/components/schemas/CancelWorkOrderPayload" },
              },
            },
          ],
        },
        RecordWorkOrderActualCostPayload: {
          type: "object",
          additionalProperties: false,
          required: ["actual_cost_minor"],
          properties: {
            actual_cost_minor: { $ref: "#/components/schemas/WorkOrderNonNegativeInt64MinorString" },
          },
        },
        RecordWorkOrderActualCostCommand: {
          allOf: [
            { $ref: "#/components/schemas/CommandEnvelope" },
            {
              type: "object",
              properties: {
                execution_mode: { type: "string", enum: ["CLOUD_LINKED_ONLINE_CENTRAL"] },
                payload: { $ref: "#/components/schemas/RecordWorkOrderActualCostPayload" },
              },
            },
          ],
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
