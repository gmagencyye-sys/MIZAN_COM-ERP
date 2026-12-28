import { z } from "zod";
import { parseBigIntMinorString } from "../accounting/money-engine.js";
import {
  CurrencyCodeSchema,
  IsoDateSchema,
  PositiveFxRateStringSchema,
} from "./domain-schemas.js";
import { MizanApiError } from "./error-catalog.js";

/** M39 contracts: every monetary input is a decimal BIGINT minor-unit string. */
export const NonNegativeRentalMinorSchema = z
  .string()
  .regex(/^\d+$/, "Amount must be a non-negative BIGINT minor-unit string.");

export const PositiveRentalMinorSchema = z
  .string()
  .regex(/^[1-9]\d*$/, "Amount must be a positive BIGINT minor-unit string.");

export const RentalAssetStatusSchema = z.enum(["available", "leased", "maintenance", "retired"]);
export const RentalAssetMutableStatusSchema = z.enum(["available", "maintenance", "retired"]);
export const LeaseTypeSchema = z.enum(["operating", "lease_to_own"]);
export const BillingFrequencySchema = z.enum(["monthly", "quarterly", "semiannual", "annual", "custom"]);
export const RentalContractStatusSchema = z.enum(["draft", "active", "closed", "terminated"]);
export const RentalInstallmentStatusSchema = z.enum(["due", "partial", "paid", "waived"]);

export const RentalMaintenanceTypeSchema = z.enum(["preventive", "corrective", "inspection", "repair", "other"]);
export const RentalMaintenanceStatusSchema = z.enum(["planned", "in_progress", "completed", "cancelled"]);

export const CreateRentalMaintenanceRecordPayloadSchema = z.strictObject({
  record_code: z.string().trim().min(1).max(80),
  maintenance_type: RentalMaintenanceTypeSchema,
  title: z.string().trim().min(2).max(180),
  maintenance_date: IsoDateSchema,
  description: z.string().trim().max(2000).nullable().optional(),
  vendor_name: z.string().trim().max(180).nullable().optional(),
  expense_amount_minor: NonNegativeRentalMinorSchema.optional().default("0"),
});

export const UpdateRentalMaintenanceRecordPayloadSchema = z
  .strictObject({
    maintenance_type: RentalMaintenanceTypeSchema.optional(),
    title: z.string().trim().min(2).max(180).optional(),
    maintenance_date: IsoDateSchema.optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    vendor_name: z.string().trim().max(180).nullable().optional(),
    expense_amount_minor: NonNegativeRentalMinorSchema.optional(),
    completion_notes: z.string().trim().max(2000).nullable().optional(),
    status: RentalMaintenanceStatusSchema.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one maintenance record field must be provided.",
  });


export const CreateRentalAssetPayloadSchema = z.strictObject({
  asset_code: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(160),
  asset_category: z.string().trim().min(1).max(80),
  currency_code: CurrencyCodeSchema,
  standard_rate_minor: NonNegativeRentalMinorSchema,
  description: z.string().trim().max(500).nullable().optional(),
  location: z.string().trim().max(200).nullable().optional(),
  cost_center_id: z.string().uuid().nullable().optional(),
  fixed_asset_id: z.string().uuid().nullable().optional(),
});

export const UpdateRentalAssetPayloadSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(160).optional(),
    asset_category: z.string().trim().min(1).max(80).optional(),
    currency_code: CurrencyCodeSchema.optional(),
    standard_rate_minor: NonNegativeRentalMinorSchema.optional(),
    description: z.string().trim().max(500).nullable().optional(),
    location: z.string().trim().max(200).nullable().optional(),
    cost_center_id: z.string().uuid().nullable().optional(),
    fixed_asset_id: z.string().uuid().nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one rental asset field must be provided.",
  });

export const ChangeRentalAssetStatusPayloadSchema = z.strictObject({
  status: RentalAssetMutableStatusSchema,
  reason: z.string().trim().min(2).max(300).optional(),
});

export const CustomInstallmentScheduleItemSchema = z.strictObject({
  due_date: IsoDateSchema,
  amount_due_minor: PositiveRentalMinorSchema,
});

export const CreateRentalLeaseContractPayloadSchema = z
  .strictObject({
    rental_asset_id: z.string().uuid(),
    party_link_id: z.string().uuid(),
    contract_number: z.string().trim().min(2).max(80),
    lease_type: LeaseTypeSchema.optional().default("operating"),
    billing_frequency: BillingFrequencySchema.optional().default("monthly"),
    start_date: IsoDateSchema,
    end_date: IsoDateSchema,
    first_due_date: IsoDateSchema.optional(),
    installment_count: z.number().int().min(1).max(360),
    currency_code: CurrencyCodeSchema,
    exchange_rate: PositiveFxRateStringSchema,
    periodic_rent_minor: PositiveRentalMinorSchema,
    security_deposit_minor: NonNegativeRentalMinorSchema.optional().default("0"),
    down_payment_minor: NonNegativeRentalMinorSchema.optional().default("0"),
    balloon_payment_minor: NonNegativeRentalMinorSchema.optional().default("0"),
    guarantor_name: z.string().trim().max(160).nullable().optional(),
    guarantor_phone: z.string().trim().max(64).nullable().optional(),
    cost_center_id: z.string().uuid().nullable().optional(),
    rental_receivable_account_id: z.string().uuid(),
    rental_revenue_account_id: z.string().uuid(),
    security_deposit_liability_account_id: z.string().uuid(),
    deposit_forfeiture_income_account_id: z.string().uuid().nullable().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
    custom_schedule: z.array(CustomInstallmentScheduleItemSchema).min(1).max(360).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.end_date < v.start_date) {
      ctx.addIssue({
        code: "custom",
        path: ["end_date"],
        message: "end_date must be on or after start_date.",
      });
    }
    const firstDue = v.first_due_date ?? v.start_date;
    if (firstDue < v.start_date || firstDue > v.end_date) {
      ctx.addIssue({
        code: "custom",
        path: ["first_due_date"],
        message: "first_due_date must fall within [start_date, end_date].",
      });
    }
    if (v.lease_type === "operating" && BigInt(v.balloon_payment_minor) > 0n) {
      ctx.addIssue({
        code: "custom",
        path: ["balloon_payment_minor"],
        message: "balloon_payment_minor is only permitted on lease_to_own contracts.",
      });
    }
    if (v.billing_frequency === "custom") {
      if (!v.custom_schedule) {
        ctx.addIssue({
          code: "custom",
          path: ["custom_schedule"],
          message: "custom_schedule is required when billing_frequency is 'custom'.",
        });
      } else {
        if (v.custom_schedule.length !== v.installment_count) {
          ctx.addIssue({
            code: "custom",
            path: ["custom_schedule"],
            message: "custom_schedule length must equal installment_count.",
          });
        }
        let prev = "";
        v.custom_schedule.forEach((item, idx) => {
          if (item.due_date < v.start_date || item.due_date > v.end_date) {
            ctx.addIssue({
              code: "custom",
              path: ["custom_schedule", idx, "due_date"],
              message: "Custom installment due_date must fall within [start_date, end_date].",
            });
          }
          if (prev && item.due_date < prev) {
            ctx.addIssue({
              code: "custom",
              path: ["custom_schedule", idx, "due_date"],
              message: "Custom installment due dates must be in ascending order.",
            });
          }
          prev = item.due_date;
        });
      }
    } else if (v.custom_schedule !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["custom_schedule"],
        message: "custom_schedule is only allowed when billing_frequency is 'custom'.",
      });
    }
  });

export const UpdateDraftRentalContractPayloadSchema = z
  .strictObject({
    rental_asset_id: z.string().uuid().optional(),
    party_link_id: z.string().uuid().optional(),
    contract_number: z.string().trim().min(2).max(80).optional(),
    lease_type: LeaseTypeSchema.optional(),
    billing_frequency: BillingFrequencySchema.optional(),
    start_date: IsoDateSchema.optional(),
    end_date: IsoDateSchema.optional(),
    first_due_date: IsoDateSchema.optional(),
    installment_count: z.number().int().min(1).max(360).optional(),
    currency_code: CurrencyCodeSchema.optional(),
    exchange_rate: PositiveFxRateStringSchema.optional(),
    periodic_rent_minor: PositiveRentalMinorSchema.optional(),
    security_deposit_minor: NonNegativeRentalMinorSchema.optional(),
    down_payment_minor: NonNegativeRentalMinorSchema.optional(),
    balloon_payment_minor: NonNegativeRentalMinorSchema.optional(),
    guarantor_name: z.string().trim().max(160).nullable().optional(),
    guarantor_phone: z.string().trim().max(64).nullable().optional(),
    cost_center_id: z.string().uuid().nullable().optional(),
    rental_receivable_account_id: z.string().uuid().optional(),
    rental_revenue_account_id: z.string().uuid().optional(),
    security_deposit_liability_account_id: z.string().uuid().optional(),
    deposit_forfeiture_income_account_id: z.string().uuid().nullable().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
    custom_schedule: z.array(CustomInstallmentScheduleItemSchema).min(1).max(360).nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one draft contract field must be provided.",
  });

export const ActivateRentalContractPayloadSchema = z.strictObject({
  notes: z.string().trim().max(500).optional(),
});

export const CollectRentalDepositPayloadSchema = z
  .strictObject({
    fiscal_period_id: z.string().uuid(),
    receipt_date: IsoDateSchema,
    amount_minor: PositiveRentalMinorSchema,
    exchange_rate: PositiveFxRateStringSchema,
    payment_source_type: z.enum(["cash", "bank"]),
    cash_account_id: z.string().uuid().nullable().optional(),
    bank_account_id: z.string().uuid().nullable().optional(),
    reference: z.string().trim().max(160).nullable().optional(),
    notes: z.string().trim().max(500).nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.payment_source_type === "cash" && (!v.cash_account_id || v.bank_account_id)) {
      ctx.addIssue({
        code: "custom",
        path: ["cash_account_id"],
        message: "cash_account_id is required and bank_account_id must be empty for cash receipt.",
      });
    }
    if (v.payment_source_type === "bank" && (!v.bank_account_id || v.cash_account_id)) {
      ctx.addIssue({
        code: "custom",
        path: ["bank_account_id"],
        message: "bank_account_id is required and cash_account_id must be empty for bank receipt.",
      });
    }
  });

export const SettleRentalDepositPayloadSchema = z
  .strictObject({
    fiscal_period_id: z.string().uuid(),
    settlement_date: IsoDateSchema,
    exchange_rate: PositiveFxRateStringSchema,
    refund_minor: NonNegativeRentalMinorSchema.optional().default("0"),
    forfeit_minor: NonNegativeRentalMinorSchema.optional().default("0"),
    payment_source_type: z.enum(["cash", "bank"]).nullable().optional(),
    cash_account_id: z.string().uuid().nullable().optional(),
    bank_account_id: z.string().uuid().nullable().optional(),
    payment_method: z.enum(["cash", "bank_transfer", "cheque", "card", "other"]).optional().default("cash"),
    external_reference: z.string().trim().max(160).nullable().optional(),
    notes: z.string().trim().max(500).nullable().optional(),
  })
  .superRefine((v, ctx) => {
    const refund = BigInt(v.refund_minor);
    const forfeit = BigInt(v.forfeit_minor);
    if (refund + forfeit <= 0n) {
      ctx.addIssue({
        code: "custom",
        path: ["refund_minor"],
        message: "At least one of refund_minor or forfeit_minor must be positive.",
      });
    }
    if (refund > 0n) {
      if (v.payment_source_type === "cash") {
        if (!v.cash_account_id || v.bank_account_id) {
          ctx.addIssue({
            code: "custom",
            path: ["cash_account_id"],
            message: "cash_account_id is required and bank_account_id must be empty for cash refund.",
          });
        }
      } else if (v.payment_source_type === "bank") {
        if (!v.bank_account_id || v.cash_account_id) {
          ctx.addIssue({
            code: "custom",
            path: ["bank_account_id"],
            message: "bank_account_id is required and cash_account_id must be empty for bank refund.",
          });
        }
      } else {
        ctx.addIssue({
          code: "custom",
          path: ["payment_source_type"],
          message: "payment_source_type ('cash' or 'bank') is required when refund_minor > 0.",
        });
      }
    }
  });

export const CloseRentalContractPayloadSchema = z.strictObject({
  next_asset_status: RentalAssetMutableStatusSchema.optional().default("available"),
  notes: z.string().trim().max(500).optional(),
});

export const TerminateRentalContractPayloadSchema = z.strictObject({
  termination_reason: z.string().trim().min(2).max(500),
  next_asset_status: RentalAssetMutableStatusSchema.optional().default("available"),
});

export const AccrueRentalInstallmentPayloadSchema = z.strictObject({
  fiscal_period_id: z.string().uuid(),
  accrual_date: IsoDateSchema,
  exchange_rate: PositiveFxRateStringSchema,
  notes: z.string().trim().max(500).nullable().optional(),
});

export const CollectRentalInstallmentPayloadSchema = z
  .strictObject({
    fiscal_period_id: z.string().uuid(),
    receipt_date: IsoDateSchema,
    amount_minor: PositiveRentalMinorSchema,
    exchange_rate: PositiveFxRateStringSchema,
    payment_source_type: z.enum(["cash", "bank"]),
    cash_account_id: z.string().uuid().nullable().optional(),
    bank_account_id: z.string().uuid().nullable().optional(),
    reference: z.string().trim().max(160).nullable().optional(),
    notes: z.string().trim().max(500).nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.payment_source_type === "cash" && (!v.cash_account_id || v.bank_account_id)) {
      ctx.addIssue({
        code: "custom",
        path: ["cash_account_id"],
        message: "cash_account_id is required and bank_account_id must be empty for cash collection.",
      });
    }
    if (v.payment_source_type === "bank" && (!v.bank_account_id || v.cash_account_id)) {
      ctx.addIssue({
        code: "custom",
        path: ["bank_account_id"],
        message: "bank_account_id is required and cash_account_id must be empty for bank collection.",
      });
    }
  });

export const WaiveRentalInstallmentPayloadSchema = z.strictObject({
  reason: z.string().trim().min(2).max(500),
});

export type CreateRentalAssetPayload = z.infer<typeof CreateRentalAssetPayloadSchema>;
export type UpdateRentalAssetPayload = z.infer<typeof UpdateRentalAssetPayloadSchema>;
export type ChangeRentalAssetStatusPayload = z.infer<typeof ChangeRentalAssetStatusPayloadSchema>;
export type CustomInstallmentScheduleItem = z.infer<typeof CustomInstallmentScheduleItemSchema>;
export type CreateRentalLeaseContractPayload = z.infer<typeof CreateRentalLeaseContractPayloadSchema>;
export type UpdateDraftRentalContractPayload = z.infer<typeof UpdateDraftRentalContractPayloadSchema>;
export type ActivateRentalContractPayload = z.infer<typeof ActivateRentalContractPayloadSchema>;
export type CollectRentalDepositPayload = z.infer<typeof CollectRentalDepositPayloadSchema>;
export type SettleRentalDepositPayload = z.infer<typeof SettleRentalDepositPayloadSchema>;
export type CloseRentalContractPayload = z.infer<typeof CloseRentalContractPayloadSchema>;
export type TerminateRentalContractPayload = z.infer<typeof TerminateRentalContractPayloadSchema>;
export type AccrueRentalInstallmentPayload = z.infer<typeof AccrueRentalInstallmentPayloadSchema>;
export type CollectRentalInstallmentPayload = z.infer<typeof CollectRentalInstallmentPayloadSchema>;
export type WaiveRentalInstallmentPayload = z.infer<typeof WaiveRentalInstallmentPayloadSchema>;
export type CreateRentalMaintenanceRecordPayload = z.infer<typeof CreateRentalMaintenanceRecordPayloadSchema>;
export type UpdateRentalMaintenanceRecordPayload = z.infer<typeof UpdateRentalMaintenanceRecordPayloadSchema>;

// =============================================================================
// Deterministic Rental Installment Schedule Generator (Pure Integer / UTC Date)
// =============================================================================

export interface ScheduledRentalInstallment {
  readonly installment_no: number;
  readonly due_date: string;
  readonly amount_due_minor: bigint;
}

const ISO_DATE_PARTS_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

export function addMonthsClampedUtc(isoDate: string, monthsToAdd: number): string {
  const m = ISO_DATE_PARTS_REGEX.exec(isoDate);
  if (!m) {
    throw new MizanApiError("VALIDATION_FAILED", `Invalid ISO date '${isoDate}'.`);
  }
  const baseYear = Number.parseInt(m[1]!, 10);
  const baseMonth = Number.parseInt(m[2]!, 10);
  const baseDay = Number.parseInt(m[3]!, 10);

  const totalMonths = baseYear * 12 + (baseMonth - 1) + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth0 = totalMonths % 12;
  const daysInMonth = new Date(Date.UTC(targetYear, targetMonth0 + 1, 0)).getUTCDate();
  const clampedDay = Math.min(baseDay, daysInMonth);

  const yyyy = String(targetYear).padStart(4, "0");
  const mm = String(targetMonth0 + 1).padStart(2, "0");
  const dd = String(clampedDay).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

const STEP_MONTHS_BY_FREQUENCY: Readonly<Record<"monthly" | "quarterly" | "semiannual" | "annual", number>> = {
  monthly: 1,
  quarterly: 3,
  semiannual: 6,
  annual: 12,
};

export function buildDeterministicRentalSchedule(input: {
  readonly leaseType: "operating" | "lease_to_own";
  readonly billingFrequency: "monthly" | "quarterly" | "semiannual" | "annual" | "custom";
  readonly startDate: string;
  readonly endDate: string;
  readonly firstDueDate: string;
  readonly installmentCount: number;
  readonly periodicRentMinor: bigint;
  readonly balloonPaymentMinor: bigint;
  readonly customSchedule?: readonly CustomInstallmentScheduleItem[] | null;
}): readonly ScheduledRentalInstallment[] {
  if (input.endDate < input.startDate) {
    throw new MizanApiError("VALIDATION_FAILED", "end_date must be on or after start_date.");
  }
  if (input.firstDueDate < input.startDate || input.firstDueDate > input.endDate) {
    throw new MizanApiError("VALIDATION_FAILED", "first_due_date must fall within [start_date, end_date].");
  }
  if (!Number.isInteger(input.installmentCount) || input.installmentCount < 1) {
    throw new MizanApiError("VALIDATION_FAILED", "installment_count must be an integer >= 1.");
  }
  if (input.periodicRentMinor <= 0n) {
    throw new MizanApiError("VALIDATION_FAILED", "periodic_rent_minor must be positive.");
  }
  if (input.balloonPaymentMinor < 0n) {
    throw new MizanApiError("VALIDATION_FAILED", "balloon_payment_minor cannot be negative.");
  }
  if (input.leaseType === "operating" && input.balloonPaymentMinor > 0n) {
    throw new MizanApiError("VALIDATION_FAILED", "balloon_payment_minor is only permitted for lease_to_own contracts.");
  }

  const rows: ScheduledRentalInstallment[] = [];

  if (input.billingFrequency === "custom") {
    const custom = input.customSchedule;
    if (!custom || custom.length !== input.installmentCount) {
      throw new MizanApiError(
        "VALIDATION_FAILED",
        "custom_schedule is required and its length must equal installment_count."
      );
    }
    let prevDate = "";
    for (let i = 0; i < custom.length; i++) {
      const item = custom[i]!;
      if (item.due_date < input.startDate || item.due_date > input.endDate) {
        throw new MizanApiError(
          "VALIDATION_FAILED",
          `custom_schedule[${i}].due_date must fall within [${input.startDate}, ${input.endDate}].`
        );
      }
      if (prevDate && item.due_date < prevDate) {
        throw new MizanApiError(
          "VALIDATION_FAILED",
          "custom_schedule due_date values must be in ascending order."
        );
      }
      prevDate = item.due_date;
      const amt = parseBigIntMinorString(item.amount_due_minor, `custom_schedule[${i}].amount_due_minor`);
      if (amt <= 0n) {
        throw new MizanApiError("VALIDATION_FAILED", `custom_schedule[${i}].amount_due_minor must be positive.`);
      }
      rows.push({
        installment_no: i + 1,
        due_date: item.due_date,
        amount_due_minor: amt,
      });
    }
  } else {
    const stepMonths = STEP_MONTHS_BY_FREQUENCY[input.billingFrequency];
    for (let i = 0; i < input.installmentCount; i++) {
      const dueDate = addMonthsClampedUtc(input.firstDueDate, i * stepMonths);
      if (dueDate > input.endDate) {
        throw new MizanApiError(
          "VALIDATION_FAILED",
          `installment_count (${input.installmentCount}) exceeds contract end_date (${input.endDate}) for billing_frequency '${input.billingFrequency}'.`
        );
      }
      rows.push({
        installment_no: i + 1,
        due_date: dueDate,
        amount_due_minor: input.periodicRentMinor,
      });
    }
    const nextCycleDate = addMonthsClampedUtc(input.firstDueDate, input.installmentCount * stepMonths);
    if (nextCycleDate <= input.endDate) {
      throw new MizanApiError(
        "VALIDATION_FAILED",
        `installment_count (${input.installmentCount}) does not cover the full contract window [${input.firstDueDate}, ${input.endDate}] for billing_frequency '${input.billingFrequency}' (next cycle ${nextCycleDate} <= end_date).`
      );
    }
  }

  if (input.leaseType === "lease_to_own" && input.balloonPaymentMinor > 0n) {
    rows.push({
      installment_no: rows.length + 1,
      due_date: input.endDate,
      amount_due_minor: input.balloonPaymentMinor,
    });
  }

  return rows;
}
