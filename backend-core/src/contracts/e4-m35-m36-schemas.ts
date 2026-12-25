import { z } from "zod";
import { divideRoundHalfAwayFromZero } from "../accounting/money-engine.js";
import { BigIntMinorStringSchema, CurrencyCodeSchema } from "./domain-schemas.js";

/**
 * MIZAN ERP — Wave E4 Slice 1 Contracts:
 *  - M35: Cost Centers & Analytical Dimensions
 *  - M36: Budgets & Variance Control (Pure BigInt + divideRoundHalfAwayFromZero)
 */

export const NonNegativeBigIntMinorStringSchema = z
  .string()
  .regex(/^\d+$/, "Budgeted amount must be a non-negative 64-bit integer string (no floats).");

// --- M35: Analytical Dimensions & Cost Centers ---

export const CreateDimensionPayloadSchema = z.strictObject({
  code: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(500).optional().default(""),
});
export type CreateDimensionPayload = z.infer<typeof CreateDimensionPayloadSchema>;

export const UpdateDimensionPayloadSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(160).optional(),
    description: z.string().trim().max(500).optional(),
    is_active: z.boolean().optional(),
  })
  .refine(
    (v) => v.name !== undefined || v.description !== undefined || v.is_active !== undefined,
    { message: "At least one field (name, description, is_active) must be provided." }
  );
export type UpdateDimensionPayload = z.infer<typeof UpdateDimensionPayloadSchema>;

export const CreateCostCenterPayloadSchema = z.strictObject({
  code: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(160),
  parent_id: z.string().uuid().nullable().optional(),
  dimension_id: z.string().uuid().nullable().optional(),
  description: z.string().trim().max(500).optional().default(""),
});
export type CreateCostCenterPayload = z.infer<typeof CreateCostCenterPayloadSchema>;

export const UpdateCostCenterPayloadSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(160).optional(),
    parent_id: z.string().uuid().nullable().optional(),
    dimension_id: z.string().uuid().nullable().optional(),
    description: z.string().trim().max(500).optional(),
    is_active: z.boolean().optional(),
  })
  .refine(
    (v) =>
      v.name !== undefined ||
      v.parent_id !== undefined ||
      v.dimension_id !== undefined ||
      v.description !== undefined ||
      v.is_active !== undefined,
    { message: "At least one field must be provided to update cost center." }
  );
export type UpdateCostCenterPayload = z.infer<typeof UpdateCostCenterPayloadSchema>;

export const CostCenterStatusActionPayloadSchema = z.strictObject({
  reason: z.string().trim().max(300).optional(),
});
export type CostCenterStatusActionPayload = z.infer<typeof CostCenterStatusActionPayloadSchema>;

// --- M36: Budgets & Variance Control ---

export const BudgetStatusSchema = z.enum(["draft", "approved", "locked"]);
export type BudgetStatus = z.infer<typeof BudgetStatusSchema>;

export const BudgetEnforcementModeSchema = z.enum(["advisory", "block_over_budget"]);
export type BudgetEnforcementMode = z.infer<typeof BudgetEnforcementModeSchema>;

export const BudgetLineInputSchema = z.strictObject({
  fiscal_period_id: z.string().uuid(),
  account_id: z.string().uuid(),
  cost_center_id: z.string().uuid().nullable().optional(),
  budgeted_minor: NonNegativeBigIntMinorStringSchema,
  notes: z.string().trim().max(300).optional().default(""),
});
export type BudgetLineInput = z.infer<typeof BudgetLineInputSchema>;

export const CreateBudgetPayloadSchema = z.strictObject({
  code: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(160),
  fiscal_year_label: z.string().trim().max(64).optional().default(""),
  currency_code: CurrencyCodeSchema,
  version_no: z.number().int().min(1).optional().default(1),
  enforcement_mode: BudgetEnforcementModeSchema.default("advisory"),
  notes: z.string().trim().max(500).optional().default(""),
  lines: z.array(BudgetLineInputSchema).min(1),
});
export type CreateBudgetPayload = z.infer<typeof CreateBudgetPayloadSchema>;

export const UpdateBudgetPayloadSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(160).optional(),
    fiscal_year_label: z.string().trim().max(64).optional(),
    enforcement_mode: BudgetEnforcementModeSchema.optional(),
    notes: z.string().trim().max(500).optional(),
    lines: z.array(BudgetLineInputSchema).min(1).optional(),
  })
  .refine(
    (v) =>
      v.name !== undefined ||
      v.fiscal_year_label !== undefined ||
      v.enforcement_mode !== undefined ||
      v.notes !== undefined ||
      v.lines !== undefined,
    { message: "At least one field must be provided to update draft budget." }
  );
export type UpdateBudgetPayload = z.infer<typeof UpdateBudgetPayloadSchema>;

export const BudgetTransitionPayloadSchema = z.strictObject({
  reason: z.string().trim().max(300).optional(),
});
export type BudgetTransitionPayload = z.infer<typeof BudgetTransitionPayloadSchema>;

export const BudgetVarianceStatusSchema = z.enum([
  "under_budget",
  "on_budget",
  "over_budget",
  "over_zero_budget",
]);
export type BudgetVarianceStatus = z.infer<typeof BudgetVarianceStatusSchema>;

export interface BudgetLineVarianceMetrics {
  readonly budgeted_minor: string;
  readonly actual_amount_minor: string;
  readonly variance_minor: string;
  readonly utilization_bps: string | null;
  readonly variance_status: BudgetVarianceStatus;
}

/**
 * Pure BigInt variance & utilization calculation (AUD-09 compliant — ZERO JS Number math):
 *  - variance_minor = budgeted_minor - actual_amount_minor
 *    (> 0 under budget, 0 exact, < 0 over budget)
 *  - budgeted === 0n && actual === 0n -> utilization_bps = "0", status = "on_budget"
 *  - budgeted === 0n && actual > 0n   -> utilization_bps = null, status = "over_zero_budget"
 *  - budgeted > 0n                    -> divideRoundHalfAwayFromZero(actual * 10000n, budgeted)
 */
export function computeBudgetVarianceMetrics(params: {
  readonly budgetedMinor: bigint;
  readonly actualAmountMinor: bigint;
}): BudgetLineVarianceMetrics {
  const { budgetedMinor, actualAmountMinor } = params;
  if (budgetedMinor < 0n) {
    throw new Error(`Budgeted minor must be non-negative, got ${budgetedMinor.toString()}`);
  }
  const varianceMinor = budgetedMinor - actualAmountMinor;

  if (budgetedMinor === 0n) {
    if (actualAmountMinor === 0n) {
      return {
        budgeted_minor: "0",
        actual_amount_minor: "0",
        variance_minor: "0",
        utilization_bps: "0",
        variance_status: "on_budget",
      };
    }
    if (actualAmountMinor > 0n) {
      return {
        budgeted_minor: "0",
        actual_amount_minor: actualAmountMinor.toString(),
        variance_minor: varianceMinor.toString(),
        utilization_bps: null,
        variance_status: "over_zero_budget",
      };
    }
    return {
      budgeted_minor: "0",
      actual_amount_minor: actualAmountMinor.toString(),
      variance_minor: varianceMinor.toString(),
      utilization_bps: "0",
      variance_status: "under_budget",
    };
  }

  const utilizationBps = divideRoundHalfAwayFromZero(actualAmountMinor * 10_000n, budgetedMinor);
  const varianceStatus: BudgetVarianceStatus =
    varianceMinor > 0n ? "under_budget" : varianceMinor === 0n ? "on_budget" : "over_budget";

  return {
    budgeted_minor: budgetedMinor.toString(),
    actual_amount_minor: actualAmountMinor.toString(),
    variance_minor: varianceMinor.toString(),
    utilization_bps: utilizationBps.toString(),
    variance_status: varianceStatus,
  };
}

/**
 * Normalizes actual balance sign according to ledger account nature:
 *  - Debit-normal accounts (`asset`, `expense`, `fx_position` / normal_side='debit'): SUM(base_amount_minor)
 *  - Credit-normal accounts (`revenue`, `liability`, `equity` / normal_side='credit'): -SUM(base_amount_minor)
 */
export function getAccountActualSign(accountClass: string, normalSide?: string): bigint {
  if (normalSide === "credit") return -1n;
  if (normalSide === "debit") return 1n;
  if (accountClass === "revenue" || accountClass === "liability" || accountClass === "equity") {
    return -1n;
  }
  return 1n;
}

export const BudgetVarianceLineOutputSchema = z.strictObject({
  id: z.string().uuid(),
  line_no: z.number().int().min(1),
  fiscal_period_id: z.string().uuid(),
  fiscal_period_code: z.string(),
  account_id: z.string().uuid(),
  account_code: z.string(),
  account_name: z.string(),
  account_class: z.string(),
  normal_side: z.string(),
  cost_center_id: z.string().uuid().nullable(),
  cost_center_code: z.string().nullable(),
  cost_center_name: z.string().nullable(),
  budgeted_minor: NonNegativeBigIntMinorStringSchema,
  actual_amount_minor: BigIntMinorStringSchema,
  variance_minor: BigIntMinorStringSchema,
  utilization_bps: BigIntMinorStringSchema.nullable(),
  variance_status: BudgetVarianceStatusSchema,
});
export type BudgetVarianceLineOutput = z.infer<typeof BudgetVarianceLineOutputSchema>;
