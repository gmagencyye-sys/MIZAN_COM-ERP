import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MAX_INT64, MoneyOverflowError } from "../src/accounting/money-engine.js";
import {
  ChangeProjectStatusPayloadSchema,
  computeTimeEntryAmountMinor,
  CreateProjectPayloadSchema,
  CreateTimeEntryPayloadSchema,
  RejectTimeEntryPayloadSchema,
  UpdateProjectPayloadSchema,
} from "../src/contracts/projects-time-schemas.js";

describe("M40 Projects & Time Tracking — AUD-09 BigInt Math & Zod Contracts", () => {
  it("computes fractional durations with HALF_AWAY_FROM_ZERO BigInt precision", () => {
    // 45 minutes * 10000 minor/hr / 60 = 7500
    assert.equal(computeTimeEntryAmountMinor(45, "10000"), 7500n);
    // 90 minutes * 10000 minor/hr / 60 = 15000
    assert.equal(computeTimeEntryAmountMinor(90, "10000"), 15000n);
    // 20 minutes * 100 minor/hr / 60 = 33.333... -> 33n
    assert.equal(computeTimeEntryAmountMinor(20, "100"), 33n);
    // 40 minutes * 100 minor/hr / 60 = 66.666... -> 67n
    assert.equal(computeTimeEntryAmountMinor(40, "100"), 67n);
    // 30 minutes * 1 minor/hr / 60 = 0.5 -> HALF_AWAY_FROM_ZERO -> 1n
    assert.equal(computeTimeEntryAmountMinor(30, "1"), 1n);
    // 0 hourly rate -> 0n
    assert.equal(computeTimeEntryAmountMinor(120, "0"), 0n);
  });

  it("rejects INT64 overflow in computeTimeEntryAmountMinor and Zod schemas", () => {
    assert.throws(
      () => computeTimeEntryAmountMinor(120, MAX_INT64),
      (err: unknown) => err instanceof MoneyOverflowError
    );

    const badTime = CreateTimeEntryPayloadSchema.safeParse({
      employee_id: "11111111-1111-4111-8111-111111111111",
      work_date: "2026-12-26",
      duration_minutes: 120,
      hourly_rate_minor: MAX_INT64.toString(),
    });
    assert.equal(badTime.success, false);
  });

  it("enforces required project_code, name, currency_code, canonical decimal-integer strings, and date ordering", () => {
    const valid = CreateProjectPayloadSchema.safeParse({
      project_code: "PRJ-001",
      name: "ERP Implementation",
      currency_code: "SAR",
      budget_minor: "500000",
      start_date: "2026-01-01",
      target_end_date: "2026-06-30",
    });
    assert.equal(valid.success, true);
    if (valid.success) {
      assert.equal(valid.data.status, "planned");
      assert.equal(valid.data.billing_type, "time_and_materials");
    }

    const blankCode = CreateProjectPayloadSchema.safeParse({
      project_code: "   ",
      name: "Test",
      currency_code: "SAR",
    });
    assert.equal(blankCode.success, false);

    const floatBudget = CreateProjectPayloadSchema.safeParse({
      project_code: "PRJ-002",
      name: "Test",
      currency_code: "SAR",
      budget_minor: "100.50",
    });
    assert.equal(floatBudget.success, false);

    const badDates = UpdateProjectPayloadSchema.safeParse({
      start_date: "2026-06-01",
      target_end_date: "2026-05-01",
    });
    assert.equal(badDates.success, false);

    const cancelWithoutReason = ChangeProjectStatusPayloadSchema.safeParse({
      target_status: "cancelled",
    });
    assert.equal(cancelWithoutReason.success, false);

    const rejectWithoutReason = RejectTimeEntryPayloadSchema.safeParse({
      rejection_reason: "   ",
    });
    assert.equal(rejectWithoutReason.success, false);
  });
});
