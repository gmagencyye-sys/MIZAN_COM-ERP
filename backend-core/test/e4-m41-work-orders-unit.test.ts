import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MAX_INT64 } from "../src/accounting/money-engine.js";
import {
  AssignWorkOrderPayloadSchema,
  CancelWorkOrderPayloadSchema,
  CompleteWorkOrderPayloadSchema,
  RecordWorkOrderActualCostPayloadSchema,
  computeWorkOrderCostVarianceMinor,
  CreateWorkOrderPayloadSchema,
  UpdateWorkOrderPayloadSchema,
  WorkOrderSummarySchema,
} from "../src/contracts/work-orders-schemas.js";
import { CANONICAL_PERMISSIONS, hasPermission, type RoleCode } from "../src/security/permissions.js";
import { buildMizanOpenApi31Document } from "../src/contracts/openapi-generator.js";

describe("PR #15 — M41 Work Orders & Maintenance Unit & Contract Tests", () => {
  it("computes AUD-09 cost_variance_minor accurately for positive, negative, and zero variance and enforces INT64 bounds", () => {
    // Positive variance (overrun): 13500 - 12000 = +1500
    assert.equal(computeWorkOrderCostVarianceMinor("13500", "12000"), 1500n);
    // Negative variance (savings): 9500 - 12000 = -2500
    assert.equal(computeWorkOrderCostVarianceMinor("9500", "12000"), -2500n);
    // Zero variance: 12000 - 12000 = 0
    assert.equal(computeWorkOrderCostVarianceMinor("12000", "12000"), 0n);

    // INT64 max boundary
    assert.equal(computeWorkOrderCostVarianceMinor(MAX_INT64, 0n), MAX_INT64);
    assert.throws(() => computeWorkOrderCostVarianceMinor(MAX_INT64 + 1n, 0n));
  });

  it("validates Create/Update/Assign/Complete/Cancel Zod schemas and rejects spoofed or forbidden fields", () => {
    const validCreate = CreateWorkOrderPayloadSchema.parse({
      work_order_number: "WO-2026-001",
      title: "HVAC Compressor Preventive Maintenance",
      work_order_type: "preventive",
      priority: "high",
      scheduled_date: "2026-05-01",
      currency_code: "SAR",
      estimated_cost_minor: "12000",
    });
    assert.equal(validCreate.work_order_number, "WO-2026-001");
    assert.equal(validCreate.estimated_cost_minor, "12000");

    // Reject float or negative estimated_cost_minor
    assert.throws(() =>
      CreateWorkOrderPayloadSchema.parse({
        work_order_number: "WO-2026-002",
        title: "Bad Cost",
        scheduled_date: "2026-05-01",
        currency_code: "SAR",
        estimated_cost_minor: "120.50",
      })
    );
    assert.throws(() =>
      CreateWorkOrderPayloadSchema.parse({
        work_order_number: "WO-2026-003",
        title: "Neg Cost",
        scheduled_date: "2026-05-01",
        currency_code: "SAR",
        estimated_cost_minor: "-100",
      })
    );

    // UpdateWorkOrderPayloadSchema rejects status and assignment spoofing; financial fields are parsed and RBAC-gated in REST.
    assert.throws(() =>
      UpdateWorkOrderPayloadSchema.parse({
        status: "completed",
      })
    );
    assert.equal(UpdateWorkOrderPayloadSchema.parse({ actual_cost_minor: "5000" }).actual_cost_minor, "5000");
    assert.throws(() =>
      UpdateWorkOrderPayloadSchema.parse({
        assigned_employee_id: "00000000-0000-4000-8000-000000000001",
      })
    );

    // Assign requires valid UUID
    assert.doesNotThrow(() =>
      AssignWorkOrderPayloadSchema.parse({
        employee_id: "00000000-0000-4000-8000-000000000001",
      })
    );

    // Field completion may omit actual cost; a supplied amount is still signed-64 bounded.
    assert.deepEqual(CompleteWorkOrderPayloadSchema.parse({ completion_notes: "Field work complete." }), { completion_notes: "Field work complete." });
    assert.doesNotThrow(() => CompleteWorkOrderPayloadSchema.parse({
      actual_cost_minor: "13500", completion_notes: "Replaced belt and tested pressure.",
    }));
    assert.doesNotThrow(() => RecordWorkOrderActualCostPayloadSchema.parse({ actual_cost_minor: MAX_INT64.toString() }));
    assert.throws(() => RecordWorkOrderActualCostPayloadSchema.parse({ actual_cost_minor: (MAX_INT64 + 1n).toString() }));

    // Cancel accepts an omitted actual amount (legacy behavior) and optional signed-64 minor units.
    assert.throws(() => CancelWorkOrderPayloadSchema.parse({ cancellation_reason: "   " }));
    assert.doesNotThrow(() =>
      CancelWorkOrderPayloadSchema.parse({ cancellation_reason: "Duplicate work order" })
    );
    assert.deepEqual(
      CancelWorkOrderPayloadSchema.parse({ cancellation_reason: "Partial spend", actual_cost_minor: MAX_INT64.toString() }),
      { cancellation_reason: "Partial spend", actual_cost_minor: MAX_INT64.toString() }
    );
    assert.throws(() => CancelWorkOrderPayloadSchema.parse({ cancellation_reason: "Negative", actual_cost_minor: "-1" }));
    assert.throws(() => CancelWorkOrderPayloadSchema.parse({ cancellation_reason: "Overflow", actual_cost_minor: (MAX_INT64 + 1n).toString() }));
    assert.throws(() => CancelWorkOrderPayloadSchema.parse({ cancellation_reason: "Float", actual_cost_minor: "1.5" }));

    const summaryBase = {
      open_count: 0,
      in_progress_count: 0,
      completed_count: 0,
      cancelled_count: 0,
      completed_pending_pricing_count: 0,
      cost_currency_code: null,
      totals_by_currency: [],
      total_estimated_cost_minor: "0",
      total_actual_cost_minor: "0",
      total_cost_variance_minor: "0",
    };
    assert.throws(() => WorkOrderSummarySchema.parse(summaryBase), "both always-returned summary arrays are required");
    assert.deepEqual(WorkOrderSummarySchema.parse({
      ...summaryBase,
      ongoing_totals_by_currency: [],
      cancelled_actuals_by_currency: [],
    }).ongoing_totals_by_currency, []);
  });

  it("preserves 257 canonical permissions and exact M41 RBAC matrix across all 5 roles", () => {
    assert.equal(CANONICAL_PERMISSIONS.length, 257);

    const matrix: Record<RoleCode, Record<string, boolean>> = {
      owner: {
        "work_order.read": true,
        "work_order.create": true,
        "work_order.update": true,
        "work_order.assign": true,
        "work_order.complete": true,
        "work_order.cancel": true,
        "report.cost_margin.read": true,
      },
      admin: {
        "work_order.read": true,
        "work_order.create": true,
        "work_order.update": true,
        "work_order.assign": true,
        "work_order.complete": true,
        "work_order.cancel": true,
        "report.cost_margin.read": true,
      },
      accountant: {
        "work_order.read": true,
        "work_order.create": false,
        "work_order.update": false,
        "work_order.assign": false,
        "work_order.complete": false,
        "work_order.cancel": false,
        "report.cost_margin.read": true,
      },
      operator: {
        "work_order.read": true,
        "work_order.create": true,
        "work_order.update": true,
        "work_order.assign": true,
        "work_order.complete": true,
        "work_order.cancel": false,
        "report.cost_margin.read": false,
      },
      viewer: {
        "work_order.read": true,
        "work_order.create": false,
        "work_order.update": false,
        "work_order.assign": false,
        "work_order.complete": false,
        "work_order.cancel": false,
        "report.cost_margin.read": false,
      },
    };

    for (const [role, perms] of Object.entries(matrix) as [RoleCode, Record<string, boolean>][]) {
      for (const [perm, expected] of Object.entries(perms)) {
        assert.equal(
          hasPermission(role, perm as (typeof CANONICAL_PERMISSIONS)[number]),
          expected,
          `Role ${role} permission ${perm} expected ${expected}`
        );
      }
    }
  });
});

describe("PR #28 — M41 deferred actual-cost OpenAPI contract", () => {
  it("documents optional bounded actual_cost_minor on cancel and requires both always-returned summary arrays", () => {
    const document = buildMizanOpenApi31Document() as {
      paths: Record<string, { post?: { requestBody?: { content?: { "application/json"?: { schema?: { $ref?: string } } } } } }>;
      components: { schemas: Record<string, any> };
    };
    const cancel = document.paths["/entities/{aeId}/work-orders/{workOrderId}/cancel"]?.post;
    assert.equal(cancel?.requestBody?.content?.["application/json"]?.schema?.$ref, "#/components/schemas/CancelWorkOrderCommand");

    const payload = document.components.schemas.CancelWorkOrderPayload;
    assert.deepEqual(payload.required, ["cancellation_reason"]);
    assert.equal(payload.properties.actual_cost_minor.$ref, "#/components/schemas/WorkOrderNonNegativeInt64MinorString");
    assert.equal(document.components.schemas.WorkOrderNonNegativeInt64MinorString.pattern, "^(0|[1-9]\\d*)$");
    assert.match(document.components.schemas.WorkOrderNonNegativeInt64MinorString.description, /9223372036854775807/);

    const pricing = document.paths["/entities/{aeId}/work-orders/{workOrderId}/actual-cost"]?.post;
    assert.equal(pricing?.operationId, "recordFinalizedWorkOrderActualCost");
    assert.equal(pricing?.requestBody?.content?.["application/json"]?.schema?.$ref, "#/components/schemas/RecordWorkOrderActualCostCommand");
    assert.deepEqual(document.components.schemas.RecordWorkOrderActualCostPayload.required, ["actual_cost_minor"]);

    const responseSchema = (document.paths["/entities/{aeId}/work-orders"] as any).get.responses["200"].content["application/json"].schema;
    const required: string[] = responseSchema.properties.data.properties.summary.required;
    assert.ok(required.includes("ongoing_totals_by_currency"));
    assert.ok(required.includes("cancelled_actuals_by_currency"));
    assert.ok(required.includes("completed_pending_pricing_count"));
  });
});
