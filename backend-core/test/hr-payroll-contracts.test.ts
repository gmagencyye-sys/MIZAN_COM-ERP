import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ChangeEmployeeStatusPayloadSchema,
  CreateEmployeePayloadSchema,
  CreatePayrollRunPayloadSchema,
  DisbursePayrollPayloadSchema,
  UpdateDraftPayrollRunPayloadSchema,
} from "../src/contracts/hr-payroll-schemas.js";
import { hasPermission, projectSensitiveFields } from "../src/security/permissions.js";

const EMPLOYEE_A = "00000000-0000-4000-8000-000000000101";
const EMPLOYEE_B = "00000000-0000-4000-8000-000000000102";
const PERIOD = "00000000-0000-4000-8000-000000000201";
const EXPENSE = "00000000-0000-4000-8000-000000000301";
const PAYABLE = "00000000-0000-4000-8000-000000000302";
const DEDUCTIONS = "00000000-0000-4000-8000-000000000303";
const LINE = "00000000-0000-4000-8000-000000000401";
const CASH = "00000000-0000-4000-8000-000000000501";
const BANK = "00000000-0000-4000-8000-000000000502";

describe("M37/M38 contracts — BIGINT money, lifecycle and M28 allocations", () => {
  it("requires an explicit currency and serializes employee compensation as BIGINT strings", () => {
    const valid = CreateEmployeePayloadSchema.parse({
      employee_code: "EMP-001",
      full_name: "Sample Employee",
      currency_code: "SAR",
      base_salary_minor: "250000",
      allowances_minor: "15000",
      deductions_minor: "5000",
      hire_date: "2026-01-01",
    });
    assert.equal(valid.allowances_minor, "15000");
    assert.equal(valid.deductions_minor, "5000");
    assert.equal(CreateEmployeePayloadSchema.safeParse({
      employee_code: "EMP-002",
      full_name: "Missing Currency",
      base_salary_minor: "100000",
      hire_date: "2026-01-01",
    }).success, false);
    assert.equal(CreateEmployeePayloadSchema.safeParse({
      employee_code: "EMP-003",
      full_name: "Numeric Money",
      currency_code: "SAR",
      base_salary_minor: 100000,
      hire_date: "2026-01-01",
    }).success, false);
    assert.equal(CreateEmployeePayloadSchema.safeParse({
      employee_code: "EMP-004",
      full_name: "Float Money",
      currency_code: "SAR",
      base_salary_minor: "100.50",
      hire_date: "2026-01-01",
    }).success, false);
  });

  it("accepts the four canonical employee statuses and rejects unknown statuses", () => {
    for (const status of ["active", "on_leave", "suspended", "terminated"] as const) {
      assert.equal(ChangeEmployeeStatusPayloadSchema.safeParse({ status }).success, true);
    }
    assert.equal(ChangeEmployeeStatusPayloadSchema.safeParse({ status: "dismissed" }).success, false);
  });

  it("rejects duplicate employee IDs in a payroll run and requires the complete posting account map", () => {
    const base = {
      run_code: "PAY-2026-01",
      fiscal_period_id: PERIOD,
      currency_code: "SAR",
      exchange_rate: "1.000000",
      salary_expense_account_id: EXPENSE,
      payroll_payable_account_id: PAYABLE,
      deductions_payable_account_id: DEDUCTIONS,
    };
    assert.equal(CreatePayrollRunPayloadSchema.safeParse({ ...base, employee_ids: [EMPLOYEE_A, EMPLOYEE_B] }).success, true);
    assert.equal(CreatePayrollRunPayloadSchema.safeParse({ ...base, employee_ids: [EMPLOYEE_A, EMPLOYEE_A] }).success, false);
    assert.equal(CreatePayrollRunPayloadSchema.safeParse({
      ...base,
      employee_ids: [EMPLOYEE_A],
      salary_expense_account_id: undefined,
    }).success, false);
    assert.equal(UpdateDraftPayrollRunPayloadSchema.safeParse({ employee_ids: [EMPLOYEE_A, EMPLOYEE_A] }).success, false);
    assert.equal(UpdateDraftPayrollRunPayloadSchema.safeParse({}).success, false);
  });

  it("requires exactly one cash or bank account and positive line allocations for M28 disbursements", () => {
    const common = {
      payment_date: "2026-01-31",
      exchange_rate: "1.000000",
      payment_method: "bank_transfer",
      allocations: [{ payroll_line_id: LINE, amount_minor: "120000" }],
    };
    assert.equal(DisbursePayrollPayloadSchema.safeParse({
      ...common, payment_source_type: "cash", cash_account_id: CASH,
    }).success, true);
    assert.equal(DisbursePayrollPayloadSchema.safeParse({
      ...common, payment_source_type: "bank", bank_account_id: BANK,
    }).success, true);
    assert.equal(DisbursePayrollPayloadSchema.safeParse({
      ...common, payment_source_type: "cash", cash_account_id: CASH, bank_account_id: BANK,
    }).success, false);
    assert.equal(DisbursePayrollPayloadSchema.safeParse({
      ...common, payment_source_type: "bank", bank_account_id: BANK,
      allocations: [{ payroll_line_id: LINE, amount_minor: "0" }],
    }).success, false);
    assert.equal(DisbursePayrollPayloadSchema.safeParse({
      ...common, payment_source_type: "bank", bank_account_id: BANK,
      allocations: [{ payroll_line_id: LINE, amount_minor: 120000 }],
    }).success, false);
  });

  it("does not expose employee or payroll compensation unless all three margin permissions are present", () => {
    const sensitive = {
      id: EMPLOYEE_A,
      base_salary_minor: "250000",
      allowances_minor: "15000",
      deductions_minor: "5000",
      gross_minor: "265000",
      net_minor: "260000",
    };
    for (const role of ["owner", "admin", "accountant"] as const) {
      assert.equal(hasPermission(role, "report.cost_margin.read"), true);
      const view = projectSensitiveFields(role, sensitive);
      assert.equal(view["base_salary_minor"], "250000");
      assert.equal(view["net_minor"], "260000");
    }
    for (const role of ["operator", "viewer"] as const) {
      const view = projectSensitiveFields(role, sensitive);
      for (const key of ["base_salary_minor", "allowances_minor", "deductions_minor", "gross_minor", "net_minor"]) {
        assert.equal(key in view, false, role + " must not see " + key);
      }
    }
    assert.equal(hasPermission("owner", "sales_invoice.margin.read"), true);
    assert.equal(hasPermission("owner", "item.cost.read"), true);
  });
});
