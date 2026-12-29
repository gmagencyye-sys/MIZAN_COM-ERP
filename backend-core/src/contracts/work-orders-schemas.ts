import { z } from "zod";
import {
  assertInt64Range,
  parseBigIntMinorString,
} from "../accounting/money-engine.js";

export const WorkOrderTypeSchema = z.enum([
  "preventive",
  "corrective",
  "inspection",
  "calibration",
  "general",
]);

export const WorkOrderPrioritySchema = z.enum([
  "low",
  "medium",
  "high",
  "critical",
]);

export const WorkOrderStatusSchema = z.enum([
  "open",
  "in_progress",
  "completed",
  "cancelled",
]);

export const NonNegativeMinorStringSchema = z
  .string()
  .regex(/^(0|[1-9]\d*)$/, "Must be a canonical non-negative integer string.");

const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Must be an ISO date (YYYY-MM-DD).");

export const CreateWorkOrderPayloadSchema = z
  .object({
    work_order_number: z.string().trim().min(1, "work_order_number is required.").max(64),
    title: z.string().trim().min(1, "title is required.").max(200),
    work_order_type: WorkOrderTypeSchema.optional().default("corrective"),
    priority: WorkOrderPrioritySchema.optional().default("medium"),
    description: z.string().trim().max(2000).nullable().optional(),
    scheduled_date: IsoDateSchema,
    currency_code: z
      .string()
      .trim()
      .regex(/^[A-Z]{3,10}$/, "currency_code must be 3-10 uppercase letters."),
    estimated_cost_minor: NonNegativeMinorStringSchema.optional().default("0"),
    project_id: z.string().uuid().nullable().optional(),
    fixed_asset_id: z.string().uuid().nullable().optional(),
    assigned_employee_id: z.string().uuid().nullable().optional(),
    cost_center_id: z.string().uuid().nullable().optional(),
    site_id: z.string().uuid().nullable().optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    try {
      assertInt64Range(parseBigIntMinorString(val.estimated_cost_minor, "estimated_cost_minor"));
    } catch (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["estimated_cost_minor"],
        message: err instanceof Error ? err.message : "Invalid estimated_cost_minor.",
      });
    }
  });

export const UpdateWorkOrderPayloadSchema = z
  .object({
    work_order_number: z.string().trim().min(1).max(64).optional(),
    title: z.string().trim().min(1).max(200).optional(),
    work_order_type: WorkOrderTypeSchema.optional(),
    priority: WorkOrderPrioritySchema.optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    scheduled_date: IsoDateSchema.optional(),
    currency_code: z
      .string()
      .trim()
      .regex(/^[A-Z]{3,10}$/, "currency_code must be 3-10 uppercase letters.")
      .optional(),
    estimated_cost_minor: NonNegativeMinorStringSchema.optional(),
    actual_cost_minor: NonNegativeMinorStringSchema.optional(),
    project_id: z.string().uuid().nullable().optional(),
    fixed_asset_id: z.string().uuid().nullable().optional(),
    cost_center_id: z.string().uuid().nullable().optional(),
    site_id: z.string().uuid().nullable().optional(),
  })
  .strict()
  .refine((val) => Object.keys(val).length > 0, {
    message: "At least one work order field must be provided.",
  })
  .superRefine((val, ctx) => {
    if (val.estimated_cost_minor !== undefined) {
      try {
        assertInt64Range(parseBigIntMinorString(val.estimated_cost_minor, "estimated_cost_minor"));
      } catch (err) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["estimated_cost_minor"],
          message: err instanceof Error ? err.message : "Invalid estimated_cost_minor.",
        });
      }
    }
    if (val.actual_cost_minor !== undefined) {
      try {
        assertInt64Range(parseBigIntMinorString(val.actual_cost_minor, "actual_cost_minor"));
      } catch (err) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["actual_cost_minor"],
          message: err instanceof Error ? err.message : "Invalid actual_cost_minor.",
        });
      }
    }
  });

export const AssignWorkOrderPayloadSchema = z
  .object({
    employee_id: z.string().uuid(),
  })
  .strict();

export const StartWorkOrderPayloadSchema = z.object({}).strict();

export const CompleteWorkOrderPayloadSchema = z
  .object({
    actual_cost_minor: NonNegativeMinorStringSchema.optional(),
    completion_notes: z.string().trim().max(2000).nullable().optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.actual_cost_minor === undefined) return;
    try {
      assertInt64Range(parseBigIntMinorString(val.actual_cost_minor, "actual_cost_minor"));
    } catch (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["actual_cost_minor"],
        message: err instanceof Error ? err.message : "Invalid actual_cost_minor.",
      });
    }
  });

export const CancelWorkOrderPayloadSchema = z
  .object({
    cancellation_reason: z
      .string()
      .trim()
      .min(1, "cancellation_reason is required.")
      .max(500),
    actual_cost_minor: NonNegativeMinorStringSchema.optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.actual_cost_minor === undefined) return;
    try {
      assertInt64Range(parseBigIntMinorString(val.actual_cost_minor, "actual_cost_minor"));
    } catch (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["actual_cost_minor"],
        message: err instanceof Error ? err.message : "Invalid actual_cost_minor.",
      });
    }
  });

export const RecordWorkOrderActualCostPayloadSchema = z
  .object({ actual_cost_minor: NonNegativeMinorStringSchema })
  .strict()
  .superRefine((val, ctx) => {
    try {
      assertInt64Range(parseBigIntMinorString(val.actual_cost_minor, "actual_cost_minor"));
    } catch (err) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["actual_cost_minor"],
        message: err instanceof Error ? err.message : "Invalid actual_cost_minor.",
      });
    }
  });

const CostTotalMinorSchema = z.string().regex(/^-?(0|[1-9]\d*)$/).nullable();

/** Cost totals for one currency. Minor units of different currencies are never added together. */
export const WorkOrderCurrencyTotalsSchema = z
  .object({
    currency_code: z.string().regex(/^[A-Z]{3,10}$/),
    total_estimated_cost_minor: CostTotalMinorSchema,
    total_actual_cost_minor: CostTotalMinorSchema,
    total_cost_variance_minor: CostTotalMinorSchema,
  })
  .strict();

export const WorkOrderOngoingCurrencyTotalsSchema = z
  .object({
    currency_code: z.string().regex(/^[A-Z]{3,10}$/),
    open_count: z.number().int().nonnegative(),
    in_progress_count: z.number().int().nonnegative(),
    total_estimated_cost_minor: CostTotalMinorSchema,
    total_actual_cost_minor: CostTotalMinorSchema,
    indicative_cost_variance_minor: CostTotalMinorSchema,
  })
  .strict();

export const WorkOrderCancelledCurrencyActualsSchema = z
  .object({
    currency_code: z.string().regex(/^[A-Z]{3,10}$/),
    cancelled_count: z.number().int().nonnegative(),
    actual_spent_minor: CostTotalMinorSchema,
  })
  .strict();

export const WorkOrderSummarySchema = z
  .object({
    open_count: z.number().int().nonnegative(),
    in_progress_count: z.number().int().nonnegative(),
    completed_count: z.number().int().nonnegative(),
    cancelled_count: z.number().int().nonnegative(),
    completed_pending_pricing_count: z.number().int().nonnegative(),
    cost_currency_code: z.string().regex(/^[A-Z]{3,10}$/).nullable(),
    totals_by_currency: z.array(WorkOrderCurrencyTotalsSchema),
    ongoing_totals_by_currency: z.array(WorkOrderOngoingCurrencyTotalsSchema),
    cancelled_actuals_by_currency: z.array(WorkOrderCancelledCurrencyActualsSchema),
    total_estimated_cost_minor: CostTotalMinorSchema,
    total_actual_cost_minor: CostTotalMinorSchema,
    total_cost_variance_minor: CostTotalMinorSchema,
  })
  .strict();

export type WorkOrderCurrencyTotals = z.infer<typeof WorkOrderCurrencyTotalsSchema>;
export type WorkOrderSummary = z.infer<typeof WorkOrderSummarySchema>;
export type WorkOrderType = z.infer<typeof WorkOrderTypeSchema>;
export type WorkOrderPriority = z.infer<typeof WorkOrderPrioritySchema>;
export type WorkOrderStatus = z.infer<typeof WorkOrderStatusSchema>;
export type CreateWorkOrderPayload = z.infer<typeof CreateWorkOrderPayloadSchema>;
export type UpdateWorkOrderPayload = z.infer<typeof UpdateWorkOrderPayloadSchema>;
export type AssignWorkOrderPayload = z.infer<typeof AssignWorkOrderPayloadSchema>;
export type CompleteWorkOrderPayload = z.infer<typeof CompleteWorkOrderPayloadSchema>;
export type CancelWorkOrderPayload = z.infer<typeof CancelWorkOrderPayloadSchema>;

/**
 * AUD-09 pure BigInt cost variance calculation:
 *   actual_cost_minor - estimated_cost_minor
 * May be positive (overrun), negative (savings), or zero.
 * Enforces signed 64-bit BIGINT bounds via assertInt64Range.
 */
export function computeWorkOrderCostVarianceMinor(
  actualCostMinor: bigint | string,
  estimatedCostMinor: bigint | string
): bigint {
  const actual =
    typeof actualCostMinor === "bigint"
      ? actualCostMinor
      : parseBigIntMinorString(actualCostMinor, "actual_cost_minor");
  const estimated =
    typeof estimatedCostMinor === "bigint"
      ? estimatedCostMinor
      : parseBigIntMinorString(estimatedCostMinor, "estimated_cost_minor");
  assertInt64Range(actual);
  assertInt64Range(estimated);
  return assertInt64Range(actual - estimated);
}
