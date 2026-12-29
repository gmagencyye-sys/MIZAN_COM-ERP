import { z } from "zod";

const MAX_INT64_MINOR = 9223372036854775807n;
const MinorStringSchema = z.string()
  .regex(/^(0|[1-9][0-9]*)$/, "Must be a non-negative integer minor-unit string.")
  .refine((value) => /^(0|[1-9][0-9]*)$/.test(value) && BigInt(value) <= MAX_INT64_MINOR,
    "Amount exceeds the signed 64-bit BIGINT maximum.");
const UtcMinuteSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/, "Timestamp must be an ISO-8601 whole-minute timestamp without seconds.");
const TaxCategorySchema = z.enum(["exempt", "zero_rated", "out_of_scope"]);

export const CreateBookingResourcePayloadSchema = z.strictObject({
  resource_code: z.string().trim().min(2).max(40),
  name: z.string().trim().min(2).max(160),
  currency_code: z.string().trim().regex(/^[A-Z]{3,6}$/),
  slot_rate_minor: MinorStringSchema,
  slot_minutes: z.number().int().positive().max(1440).default(60),
  tax_rate_id: z.string().uuid().optional(),
  tax_category: TaxCategorySchema.optional(),
}).superRefine((v, ctx) => {
  if ((v.tax_rate_id !== undefined) === (v.tax_category !== undefined)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tax_rate_id"], message: "Exactly one of tax_rate_id or tax_category is required." });
  }
});
export type CreateBookingResourcePayload = z.infer<typeof CreateBookingResourcePayloadSchema>;

export const UpdateBookingResourcePayloadSchema = z.strictObject({
  name: z.string().trim().min(2).max(160).optional(),
  currency_code: z.string().trim().regex(/^[A-Z]{3,6}$/).optional(),
  slot_rate_minor: MinorStringSchema.optional(),
  slot_minutes: z.number().int().positive().max(1440).optional(),
  tax_rate_id: z.string().uuid().nullable().optional(),
  tax_category: TaxCategorySchema.nullable().optional(),
}).superRefine((v, ctx) => {
  if (Object.keys(v).length === 0) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "At least one booking resource field is required." });
  if (v.tax_rate_id !== undefined || v.tax_category !== undefined) {
    if (v.tax_rate_id === undefined || v.tax_category === undefined) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tax_rate_id"], message: "When changing tax policy, provide both tax_rate_id and tax_category so one can be explicitly cleared." });
    } else {
      const hasRate = v.tax_rate_id !== null;
      const hasCategory = v.tax_category !== null;
      if (hasRate === hasCategory) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["tax_rate_id"], message: "Exactly one of tax_rate_id or tax_category is required." });
    }
  }
});
export type UpdateBookingResourcePayload = z.infer<typeof UpdateBookingResourcePayloadSchema>;

export const CreateBookingPayloadSchema = z.strictObject({
  booking_resource_id: z.string().uuid(),
  party_link_id: z.string().uuid().optional(),
  starts_at_utc: UtcMinuteSchema,
  ends_at_utc: UtcMinuteSchema,
  status: z.enum(["tentative", "confirmed"]).default("confirmed"),
}).refine((v) => Date.parse(v.ends_at_utc) > Date.parse(v.starts_at_utc), {
  path: ["ends_at_utc"], message: "ends_at_utc must be after starts_at_utc."
});
export type CreateBookingPayload = z.infer<typeof CreateBookingPayloadSchema>;

export const UpdateBookingPayloadSchema = z.strictObject({
  booking_resource_id: z.string().uuid().optional(),
  party_link_id: z.string().uuid().nullable().optional(),
  starts_at_utc: UtcMinuteSchema.optional(),
  ends_at_utc: UtcMinuteSchema.optional(),
  status: z.literal("confirmed").optional(),
}).refine((v) => Object.keys(v).length > 0, "At least one booking field must be supplied.");
export type UpdateBookingPayload = z.infer<typeof UpdateBookingPayloadSchema>;

export const BookingCancelPayloadSchema = z.strictObject({
  reason: z.string().trim().max(300).optional(),
});
export type BookingCancelPayload = z.infer<typeof BookingCancelPayloadSchema>;

export const CreateBookingDraftInvoicePayloadSchema = z.strictObject({
  due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "due_date must be an ISO calendar date."),
  notes: z.string().trim().max(1000).optional(),
});
export type CreateBookingDraftInvoicePayload = z.infer<typeof CreateBookingDraftInvoicePayloadSchema>;

export function calculateBookingBillableSlots(durationMinutes: bigint, slotMinutes: bigint): bigint {
  if (durationMinutes <= 0n) throw new RangeError("durationMinutes must be positive.");
  if (slotMinutes <= 0n) throw new RangeError("slotMinutes must be positive.");
  return (durationMinutes + slotMinutes - 1n) / slotMinutes;
}
