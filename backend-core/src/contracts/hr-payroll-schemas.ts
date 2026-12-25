import { z } from "zod";
import {
  CurrencyCodeSchema,
  IsoDateSchema,
  PositiveFxRateStringSchema,
} from "./domain-schemas.js";

/** M37/M38 contracts: every monetary input is a decimal BIGINT minor-unit string. */
export const NonNegativePayrollMinorSchema = z
  .string()
  .regex(/^\d+$/, "Amount must be a non-negative BIGINT minor-unit string.");

export const EmployeeStatusSchema = z.enum(["active", "on_leave", "suspended", "terminated"]);

export const CreateEmployeePayloadSchema = z.strictObject({
  employee_code: z.string().trim().min(1).max(64),
  full_name: z.string().trim().min(1).max(160),
  job_title: z.string().trim().max(160).nullable().optional(),
  department: z.string().trim().max(160).nullable().optional(),
  cost_center_id: z.string().uuid().nullable().optional(),
  currency_code: CurrencyCodeSchema,
  base_salary_minor: NonNegativePayrollMinorSchema,
  allowances_minor: NonNegativePayrollMinorSchema.optional().default("0"),
  deductions_minor: NonNegativePayrollMinorSchema.optional().default("0"),
  hire_date: IsoDateSchema,
  status: EmployeeStatusSchema.optional().default("active"),
});

export const UpdateEmployeePayloadSchema = z
  .strictObject({
    full_name: z.string().trim().min(1).max(160).optional(),
    job_title: z.string().trim().max(160).nullable().optional(),
    department: z.string().trim().max(160).nullable().optional(),
    cost_center_id: z.string().uuid().nullable().optional(),
    currency_code: CurrencyCodeSchema.optional(),
    base_salary_minor: NonNegativePayrollMinorSchema.optional(),
    allowances_minor: NonNegativePayrollMinorSchema.optional(),
    deductions_minor: NonNegativePayrollMinorSchema.optional(),
    hire_date: IsoDateSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one employee field must be provided.",
  });

export const ChangeEmployeeStatusPayloadSchema = z.strictObject({
  status: EmployeeStatusSchema,
  reason: z.string().trim().min(2).max(300).optional(),
});

export const CreatePayrollRunPayloadSchema = z
  .strictObject({
    run_code: z.string().trim().min(1).max(64),
    fiscal_period_id: z.string().uuid(),
    currency_code: CurrencyCodeSchema,
    exchange_rate: PositiveFxRateStringSchema,
    salary_expense_account_id: z.string().uuid(),
    payroll_payable_account_id: z.string().uuid(),
    deductions_payable_account_id: z.string().uuid(),
    employee_ids: z.array(z.string().uuid()).min(1).max(500),
  })
  .superRefine((value, ctx) => {
    if (new Set(value.employee_ids).size !== value.employee_ids.length) {
      ctx.addIssue({
        code: "custom",
        path: ["employee_ids"],
        message: "An employee may appear only once in a payroll run.",
      });
    }
  });

export const UpdateDraftPayrollRunPayloadSchema = z
  .strictObject({
    currency_code: CurrencyCodeSchema.optional(),
    exchange_rate: PositiveFxRateStringSchema.optional(),
    salary_expense_account_id: z.string().uuid().optional(),
    payroll_payable_account_id: z.string().uuid().optional(),
    deductions_payable_account_id: z.string().uuid().optional(),
    employee_ids: z.array(z.string().uuid()).min(1).max(500).optional(),
  })
  .superRefine((value, ctx) => {
    if (Object.keys(value).length === 0) {
      ctx.addIssue({ code: "custom", message: "At least one draft payroll field must be provided." });
    }
    if (value.employee_ids && new Set(value.employee_ids).size !== value.employee_ids.length) {
      ctx.addIssue({
        code: "custom",
        path: ["employee_ids"],
        message: "An employee may appear only once in a payroll run.",
      });
    }
  });

export const PayrollTransitionPayloadSchema = z.strictObject({
  reason: z.string().trim().min(2).max(500).optional(),
});

export const PayrollDisbursementAllocationSchema = z.strictObject({
  payroll_line_id: z.string().uuid(),
  amount_minor: z.string().regex(/^[1-9]\d*$/, "Allocation must be a positive BIGINT minor-unit string."),
});

export const DisbursePayrollPayloadSchema = z
  .strictObject({
    payment_date: IsoDateSchema,
    exchange_rate: PositiveFxRateStringSchema,
    payment_source_type: z.enum(["cash", "bank"]),
    cash_account_id: z.string().uuid().nullable().optional(),
    bank_account_id: z.string().uuid().nullable().optional(),
    payment_method: z.enum(["cash", "bank_transfer", "cheque", "card", "other"]),
    external_reference: z.string().trim().max(160).nullable().optional(),
    allocations: z.array(PayrollDisbursementAllocationSchema).min(1).max(500),
  })
  .superRefine((value, ctx) => {
    if (value.payment_source_type === "cash" && (!value.cash_account_id || value.bank_account_id)) {
      ctx.addIssue({
        code: "custom",
        path: ["cash_account_id"],
        message: "cash_account_id is required and bank_account_id must be empty for cash disbursement.",
      });
    }
    if (value.payment_source_type === "bank" && (!value.bank_account_id || value.cash_account_id)) {
      ctx.addIssue({
        code: "custom",
        path: ["bank_account_id"],
        message: "bank_account_id is required and cash_account_id must be empty for bank disbursement.",
      });
    }
    const lineIds = value.allocations.map((item) => item.payroll_line_id);
    if (new Set(lineIds).size !== lineIds.length) {
      ctx.addIssue({
        code: "custom",
        path: ["allocations"],
        message: "A payroll line may appear only once in a single disbursement.",
      });
    }
  });

export type CreateEmployeePayload = z.infer<typeof CreateEmployeePayloadSchema>;
export type UpdateEmployeePayload = z.infer<typeof UpdateEmployeePayloadSchema>;
export type ChangeEmployeeStatusPayload = z.infer<typeof ChangeEmployeeStatusPayloadSchema>;
export type CreatePayrollRunPayload = z.infer<typeof CreatePayrollRunPayloadSchema>;
export type UpdateDraftPayrollRunPayload = z.infer<typeof UpdateDraftPayrollRunPayloadSchema>;
export type PayrollTransitionPayload = z.infer<typeof PayrollTransitionPayloadSchema>;
export type DisbursePayrollPayload = z.infer<typeof DisbursePayrollPayloadSchema>;
