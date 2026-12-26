import { z } from "zod";
import {
  assertInt64Range,
  divideRoundHalfAwayFromZero,
  parseBigIntMinorString,
} from "../accounting/money-engine.js";

export const ProjectStatusSchema = z.enum([
  "planned",
  "active",
  "on_hold",
  "completed",
  "cancelled",
]);

export const ProjectBillingTypeSchema = z.enum([
  "time_and_materials",
  "fixed_fee",
  "internal",
]);

export const TimeEntryStatusSchema = z.enum([
  "draft",
  "submitted",
  "approved",
  "rejected",
]);

export const NonNegativeMinorStringSchema = z
  .string()
  .regex(/^(0|[1-9]\d*)$/, "Must be a canonical non-negative integer string.");

const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Must be an ISO date (YYYY-MM-DD).");

export const CreateProjectPayloadSchema = z
  .object({
    project_code: z.string().trim().min(1, "project_code is required.").max(64),
    name: z.string().trim().min(1, "name is required.").max(200),
    currency_code: z.string().trim().regex(/^[A-Z]{3,10}$/, "currency_code must be 3-10 uppercase letters."),
    budget_minor: NonNegativeMinorStringSchema.optional().default("0"),
    status: z.enum(["planned", "active"]).optional().default("planned"),
    billing_type: ProjectBillingTypeSchema.optional().default("time_and_materials"),
    party_link_id: z.string().uuid().nullable().optional(),
    cost_center_id: z.string().uuid().nullable().optional(),
    manager_employee_id: z.string().uuid().nullable().optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    start_date: IsoDateSchema.nullable().optional(),
    target_end_date: IsoDateSchema.nullable().optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.start_date && val.target_end_date && val.target_end_date < val.start_date) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["target_end_date"],
        message: "target_end_date must be greater than or equal to start_date.",
      });
    }
    try {
      assertInt64Range(parseBigIntMinorString(val.budget_minor, "budget_minor"));
    } catch (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["budget_minor"],
        message: err instanceof Error ? err.message : "Invalid budget_minor.",
      });
    }
  });

export const UpdateProjectPayloadSchema = z
  .object({
    project_code: z.string().trim().min(1).max(64).optional(),
    name: z.string().trim().min(1).max(200).optional(),
    currency_code: z
      .string()
      .trim()
      .regex(/^[A-Z]{3,10}$/)
      .optional(),
    budget_minor: NonNegativeMinorStringSchema.optional(),
    billing_type: ProjectBillingTypeSchema.optional(),
    party_link_id: z.string().uuid().nullable().optional(),
    cost_center_id: z.string().uuid().nullable().optional(),
    manager_employee_id: z.string().uuid().nullable().optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    start_date: IsoDateSchema.nullable().optional(),
    target_end_date: IsoDateSchema.nullable().optional(),
  })
  .strict()
  .refine((val) => Object.keys(val).length > 0, {
    message: "At least one project field must be provided.",
  })
  .superRefine((val, ctx) => {
    if (val.start_date && val.target_end_date && val.target_end_date < val.start_date) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["target_end_date"],
        message: "target_end_date must be greater than or equal to start_date.",
      });
    }
    if (val.budget_minor !== undefined) {
      try {
        assertInt64Range(parseBigIntMinorString(val.budget_minor, "budget_minor"));
      } catch (err) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["budget_minor"],
          message: err instanceof Error ? err.message : "Invalid budget_minor.",
        });
      }
    }
  });

export const ChangeProjectStatusPayloadSchema = z
  .object({
    target_status: z.enum(["active", "on_hold", "completed", "cancelled"]),
    actual_end_date: IsoDateSchema.nullable().optional(),
    cancellation_reason: z.string().trim().min(1).max(500).nullable().optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.target_status === "cancelled" && !val.cancellation_reason) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["cancellation_reason"],
        message: "cancellation_reason is required when cancelling a project.",
      });
    }
  });

export const CreateTimeEntryPayloadSchema = z
  .object({
    employee_id: z.string().uuid(),
    work_date: IsoDateSchema,
    duration_minutes: z.number().int().positive().max(44_640),
    billable: z.boolean().optional().default(true),
    hourly_rate_minor: NonNegativeMinorStringSchema.optional().default("0"),
    task_name: z.string().trim().max(200).nullable().optional(),
    description: z.string().trim().max(2000).nullable().optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    try {
      const rate = assertInt64Range(parseBigIntMinorString(val.hourly_rate_minor, "hourly_rate_minor"));
      assertInt64Range(divideRoundHalfAwayFromZero(BigInt(val.duration_minutes) * rate, 60n));
    } catch (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["hourly_rate_minor"],
        message: err instanceof Error ? err.message : "Hourly rate / computed amount exceeds INT64 range.",
      });
    }
  });

export const UpdateTimeEntryPayloadSchema = z
  .object({
    employee_id: z.string().uuid().optional(),
    work_date: IsoDateSchema.optional(),
    duration_minutes: z.number().int().positive().max(44_640).optional(),
    billable: z.boolean().optional(),
    hourly_rate_minor: NonNegativeMinorStringSchema.optional(),
    task_name: z.string().trim().max(200).nullable().optional(),
    description: z.string().trim().max(2000).nullable().optional(),
  })
  .strict()
  .refine((val) => Object.keys(val).length > 0, {
    message: "At least one time entry field must be provided.",
  });

export const SubmitTimeEntryPayloadSchema = z.object({}).strict();
export const ApproveTimeEntryPayloadSchema = z.object({}).strict();
export const RejectTimeEntryPayloadSchema = z
  .object({
    rejection_reason: z.string().trim().min(1, "rejection_reason is required.").max(500),
  })
  .strict();

export type ProjectStatus = z.infer<typeof ProjectStatusSchema>;
export type ProjectBillingType = z.infer<typeof ProjectBillingTypeSchema>;
export type TimeEntryStatus = z.infer<typeof TimeEntryStatusSchema>;
export type CreateProjectPayload = z.infer<typeof CreateProjectPayloadSchema>;
export type UpdateProjectPayload = z.infer<typeof UpdateProjectPayloadSchema>;
export type ChangeProjectStatusPayload = z.infer<typeof ChangeProjectStatusPayloadSchema>;
export type CreateTimeEntryPayload = z.infer<typeof CreateTimeEntryPayloadSchema>;
export type UpdateTimeEntryPayload = z.infer<typeof UpdateTimeEntryPayloadSchema>;
export type RejectTimeEntryPayload = z.infer<typeof RejectTimeEntryPayloadSchema>;

/**
 * AUD-09 pure BigInt time-entry amount calculation:
 *   roundHalfAwayFromZero(BigInt(duration_minutes) * BigInt(hourly_rate_minor), 60n)
 * Enforces signed 64-bit BIGINT bounds via assertInt64Range.
 */
export function computeTimeEntryAmountMinor(
  durationMinutes: number,
  hourlyRateMinor: bigint | string
): bigint {
  if (!Number.isInteger(durationMinutes) || durationMinutes <= 0) {
    throw new Error("duration_minutes must be a positive integer.");
  }
  const rate =
    typeof hourlyRateMinor === "bigint"
      ? assertInt64Range(hourlyRateMinor)
      : assertInt64Range(parseBigIntMinorString(hourlyRateMinor, "hourly_rate_minor"));
  if (rate < 0n) {
    throw new Error("hourly_rate_minor must be non-negative.");
  }
  return assertInt64Range(divideRoundHalfAwayFromZero(BigInt(durationMinutes) * rate, 60n));
}
