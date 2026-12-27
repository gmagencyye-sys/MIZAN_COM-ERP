import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MAX_INT64 } from "../src/accounting/money-engine.js";
import {
  AssignWorkOrderPayloadSchema,
  CancelWorkOrderPayloadSchema,
  CompleteWorkOrderPayloadSchema,
  computeWorkOrderCostVarianceMinor,
  CreateWorkOrderPayloadSchema,
  UpdateWorkOrderPayloadSchema,
} from "../src/contracts/work-orders-schemas.js";
import { CANONICAL_PERMISSIONS, hasPermission, type RoleCode } from "../src/security/permissions.js";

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

    // UpdateWorkOrderPayloadSchema must reject status, actual_cost_minor, or assigned_employee_id
    assert.throws(() =>
      UpdateWorkOrderPayloadSchema.parse({
        status: "completed",
      })
    );
    assert.throws(() =>
      UpdateWorkOrderPayloadSchema.parse({
        actual_cost_minor: "5000",
      })
    );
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

    // Complete requires non-negative decimal integer string
    assert.doesNotThrow(() =>
      CompleteWorkOrderPayloadSchema.parse({
        actual_cost_minor: "13500",
        completion_notes: "Replaced belt and tested pressure.",
      })
    );

    // Cancel requires non-empty cancellation_reason
    assert.throws(() => CancelWorkOrderPayloadSchema.parse({ cancellation_reason: "   " }));
    assert.doesNotThrow(() =>
      CancelWorkOrderPayloadSchema.parse({ cancellation_reason: "Duplicate work order" })
    );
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
