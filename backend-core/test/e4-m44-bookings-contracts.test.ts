import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BookingCancelPayloadSchema,
  calculateBookingBillableSlots,
  CreateBookingDraftInvoicePayloadSchema,
  CreateBookingPayloadSchema,
  CreateBookingResourcePayloadSchema,
  UpdateBookingResourcePayloadSchema,
} from "../src/contracts/m44-bookings-schemas.js";

describe("M44 booking contracts and BigInt slot billing", () => {
  it("uses deterministic BigInt ceiling for exact and partial slots", () => {
    assert.equal(calculateBookingBillableSlots(60n, 60n), 1n);
    assert.equal(calculateBookingBillableSlots(61n, 60n), 2n);
    assert.equal(calculateBookingBillableSlots(120n, 60n), 2n);
    assert.equal(calculateBookingBillableSlots(1n, 60n), 1n);
    assert.throws(() => calculateBookingBillableSlots(0n, 60n), RangeError);
    assert.throws(() => calculateBookingBillableSlots(60n, 0n), RangeError);
  });

  it("accepts only whole-minute timestamps and the five approved booking states", () => {
    const valid = CreateBookingPayloadSchema.safeParse({
      booking_resource_id: "11111111-1111-4111-8111-111111111111",
      starts_at_utc: "2026-12-29T10:00Z",
      ends_at_utc: "2026-12-29T11:00Z",
      status: "tentative",
    });
    assert.equal(valid.success, true);
    assert.equal(CreateBookingPayloadSchema.safeParse({
      booking_resource_id: "11111111-1111-4111-8111-111111111111",
      starts_at_utc: "2026-12-29T10:00:00Z",
      ends_at_utc: "2026-12-29T11:00Z",
    }).success, false);
    assert.equal(CreateBookingPayloadSchema.safeParse({
      booking_resource_id: "11111111-1111-4111-8111-111111111111",
      starts_at_utc: "2026-12-29T10:00Z",
      ends_at_utc: "2026-12-29T11:00Z",
      status: "checked_out",
    }).success, false);
  });

  it("rejects minor-unit values above the signed INT64 ceiling", () => {
    const base = { resource_code: "ROOM-INT64", name: "INT64 Room", currency_code: "SAR", slot_minutes: 60, tax_category: "exempt" };
    assert.equal(CreateBookingResourcePayloadSchema.safeParse({ ...base, slot_rate_minor: "9223372036854775807" }).success, true);
    assert.equal(CreateBookingResourcePayloadSchema.safeParse({ ...base, slot_rate_minor: "9223372036854775808" }).success, false);
    assert.equal(UpdateBookingResourcePayloadSchema.safeParse({ slot_rate_minor: "9223372036854775808" }).success, false);
  });

  it("enforces exactly one tax source and positive slot_minutes", () => {
    const base = {
      resource_code: "ROOM-1", name: "Meeting Room", currency_code: "SAR",
      slot_rate_minor: "10000", slot_minutes: 60,
    };
    assert.equal(CreateBookingResourcePayloadSchema.safeParse({ ...base, tax_category: "exempt" }).success, true);
    assert.equal(CreateBookingResourcePayloadSchema.safeParse({ ...base, tax_rate_id: "22222222-2222-4222-8222-222222222222" }).success, true);
    assert.equal(CreateBookingResourcePayloadSchema.safeParse({ ...base, tax_category: "exempt", tax_rate_id: "22222222-2222-4222-8222-222222222222" }).success, false);
    assert.equal(CreateBookingResourcePayloadSchema.safeParse({ ...base, tax_category: "exempt", slot_minutes: 0 }).success, false);
    assert.equal(UpdateBookingResourcePayloadSchema.safeParse({ tax_rate_id: null, tax_category: "zero_rated" }).success, true);
    assert.equal(UpdateBookingResourcePayloadSchema.safeParse({ tax_rate_id: "22222222-2222-4222-8222-222222222222" }).success, false);
  });

  it("validates the one-time draft invoice due date and cancellation payload", () => {
    assert.equal(CreateBookingDraftInvoicePayloadSchema.safeParse({ due_date: "2026-12-30" }).success, true);
    assert.equal(CreateBookingDraftInvoicePayloadSchema.safeParse({ due_date: "30-12-2026" }).success, false);
    assert.equal(BookingCancelPayloadSchema.safeParse({ reason: "Customer request" }).success, true);
  });
});
