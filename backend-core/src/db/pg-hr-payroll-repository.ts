import { randomUUID } from "node:crypto";
import {
  normalizeExchangeRate, parseBigIntMinorString, safeAdd, safeSubtract, validateDoubleEntryPostings,
  type ValidatedPostingLine,
} from "../accounting/money-engine.js";
import { REQUEST_HASH_VERSION } from "../contracts/canonical-hash.js";
import { MizanApiError } from "../contracts/error-catalog.js";
import { projectSensitiveFields } from "../security/permissions.js";
import type { TrustedRequestContext } from "../security/trusted-context.js";
import type { MizanHrPayrollPersistencePort } from "./hr-payroll-port.js";
import { formatDocumentNumber } from "./persistence-port.js";
import { enforceBudgetGuardInTx, type BudgetGuardPostingLine } from "./budget-guard.js";
import {
  allocateSeq, appendAudit, assertOpenFiscalPeriodInTx, buildConversionSafeBaseAmount,
  getBaseCurrencyInTx, getCurrencyScaleInTx, loadPostingMaps, lookupIdempotencyInTx,
  mapP2pPgError, normalizeDate, normalizeIsoTs, resolveAccountChecked, saveIdempotencyInTx,
  type PgTxClient,
} from "./pg-p2p-helpers.js";
import { withTenantAppTransaction, type PgSessionRunner } from "./pg-repository.js";

interface EmployeeRow {
  id: string; employee_code: string; full_name: string; job_title: string | null; department: string | null;
  cost_center_id: string | null; cost_center_active: boolean | null; currency_code: string; base_salary_minor: string;
  allowances_minor: string; deductions_minor: string; hire_date: string; status: string;
}
interface PayrollRunRow {
  id: string; accounting_entity_id: string; fiscal_period_id: string; run_code: string; currency_code: string;
  exchange_rate: string | null; gross_total_minor: string; deductions_total_minor: string; net_total_minor: string;
  status: string; journal_entry_id: string | null; salary_expense_account_id: string | null;
  payroll_payable_account_id: string | null; deductions_payable_account_id: string | null;
  created_by_user_id: string; created_at_utc: unknown;
}
interface LineCalc {
  employeeId: string; baseSalary: bigint; allowances: bigint; gross: bigint; deductions: bigint;
  net: bigint; costCenterId: string | null;
}
interface PayrollJournalLine extends ValidatedPostingLine {
  memo: string;
  costCenterId: string | null;
}
function asMinor(value: unknown, label: string): bigint {
  return parseBigIntMinorString(String(value), label);
}
function conflict(message: string, reason: string): MizanApiError {
  return new MizanApiError("CONFLICT", message, { conflict_reason: reason });
}
function getDisbursementStatus(net: string, paid: string): "unpaid" | "partially_paid" | "paid" {
  const due = BigInt(net);
  const settled = BigInt(paid);
  return settled === 0n ? "unpaid" : settled >= due ? "paid" : "partially_paid";
}
function projectEmployee(row: Record<string, unknown>, role: TrustedRequestContext["actor"]["role_code"]): Record<string, unknown> {
  return projectSensitiveFields(role, {
    ...row,
    base_salary_minor: String(row["base_salary_minor"]),
    allowances_minor: String(row["allowances_minor"]),
    deductions_minor: String(row["deductions_minor"]),
  });
}
function calcEmployee(row: EmployeeRow): LineCalc {
  const baseSalary = asMinor(row.base_salary_minor, "base_salary_minor");
  const allowances = asMinor(row.allowances_minor, "allowances_minor");
  const deductions = asMinor(row.deductions_minor, "deductions_minor");
  const gross = safeAdd(baseSalary, allowances);
  if (deductions > gross) throw new MizanApiError("VALIDATION_FAILED", "Employee deductions exceed gross salary.");
  const net = safeSubtract(gross, deductions);
  if (gross <= 0n || net <= 0n) throw new MizanApiError("VALIDATION_FAILED", "Payroll requires positive gross and net pay for every employee.");
  return { employeeId: row.id, baseSalary, allowances, gross, deductions, net, costCenterId: row.cost_center_id };
}
function sumLines(lines: readonly LineCalc[]) {
  let gross = 0n; let deductions = 0n; let net = 0n;
  for (const l of lines) {
    gross = safeAdd(gross, l.gross);
    deductions = safeAdd(deductions, l.deductions);
    net = safeAdd(net, l.net);
  }
  if (safeAdd(net, deductions) !== gross) throw new MizanApiError("VALIDATION_FAILED", "Payroll totals do not reconcile.");
  return { gross, deductions, net };
}
async function verifyCurrency(tx: PgTxClient, aeId: string, code: string): Promise<void> {
  const r = await tx.query<{ code: string }>(
    `SELECT code FROM public.currencies WHERE accounting_entity_id = $1 AND code = $2 LIMIT 1`, [aeId, code]
  );
  if (!r.rows[0]) throw new MizanApiError("VALIDATION_FAILED", `Currency '${code}' is not configured for this entity.`);
}
async function verifyCostCenter(tx: PgTxClient, aeId: string, id: string | null | undefined): Promise<void> {
  if (!id) return;
  const r = await tx.query<{ is_active: boolean }>(
    `SELECT is_active FROM public.cost_centers WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`, [aeId, id]
  );
  if (!r.rows[0]) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Cost center is outside the accounting entity.");
  if (!r.rows[0].is_active) throw conflict("Inactive cost centers cannot be assigned to employees.", "COST_CENTER_INACTIVE");
}
async function loadPayrollEmployees(
  tx: PgTxClient, aeId: string, ids: readonly string[], currencyCode: string
): Promise<readonly EmployeeRow[]> {
  if (new Set(ids).size !== ids.length) throw new MizanApiError("VALIDATION_FAILED", "Duplicate employees in payroll run.");
  const r = await tx.query<EmployeeRow>(
    `SELECT e.id, e.employee_code, e.full_name, e.job_title, e.department, e.cost_center_id,
            cc.is_active AS cost_center_active, e.currency_code, e.base_salary_minor::text,
            e.allowances_minor::text, e.deductions_minor::text, e.hire_date::text, e.status
     FROM public.employees e
     LEFT JOIN public.cost_centers cc
       ON cc.accounting_entity_id = e.accounting_entity_id AND cc.id = e.cost_center_id
     WHERE e.accounting_entity_id = $1 AND e.id = ANY($2::uuid[])
     ORDER BY e.id ASC FOR UPDATE OF e`, [aeId, ids]
  );
  if (r.rows.length !== ids.length) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "One or more employees are not in this accounting entity.");
  for (const e of r.rows) {
    if (e.status !== "active") throw new MizanApiError("VALIDATION_FAILED", `Employee '${e.employee_code}' is not active.`);
    if (e.currency_code !== currencyCode) throw new MizanApiError("VALIDATION_FAILED", `Employee '${e.employee_code}' currency does not match payroll currency.`);
    if (e.cost_center_id && e.cost_center_active !== true) throw conflict(`Employee '${e.employee_code}' has an inactive cost center.`, "COST_CENTER_INACTIVE");
    calcEmployee(e);
  }
  return r.rows;
}
async function verifyPayrollAccounts(
  tx: PgTxClient, aeId: string, baseCode: string,
  ids: { salary: string; payroll: string; deductions: string }
): Promise<void> {
  if (new Set([ids.salary, ids.payroll, ids.deductions]).size !== 3) {
    throw new MizanApiError("VALIDATION_FAILED", "Payroll posting accounts must be three distinct accounts.");
  }
  const r = await tx.query<{
    id: string; account_class: string; normal_side: string; currency_code: string; is_active: boolean; is_postable: boolean;
  }>(
    `SELECT id, account_class, normal_side, currency_code, is_active, is_postable
     FROM public.ledger_accounts WHERE accounting_entity_id = $1 AND id = ANY($2::uuid[])`, [aeId, [ids.salary, ids.payroll, ids.deductions]]
  );
  if (r.rows.length !== 3 || r.rows.some((a) => !a.is_active || !a.is_postable || a.currency_code !== baseCode)) {
    throw new MizanApiError("VALIDATION_FAILED", "Payroll posting accounts must be active, postable and in base currency.");
  }
  const expense = r.rows.find((a) => a.id === ids.salary);
  const payable = r.rows.find((a) => a.id === ids.payroll);
  const deduction = r.rows.find((a) => a.id === ids.deductions);
  if (!expense || expense.account_class !== "expense" || expense.normal_side !== "debit") {
    throw new MizanApiError("VALIDATION_FAILED", "Salary expense account must be debit-normal expense.");
  }
  if (!payable || payable.account_class !== "liability" || payable.normal_side !== "credit" ||
      !deduction || deduction.account_class !== "liability" || deduction.normal_side !== "credit") {
    throw new MizanApiError("VALIDATION_FAILED", "Payroll and deductions accounts must be credit-normal liabilities.");
  }
  await resolveAccountChecked(tx, aeId, ids.salary, baseCode, "salary_expense_account");
  await resolveAccountChecked(tx, aeId, ids.payroll, baseCode, "payroll_payable_account");
  await resolveAccountChecked(tx, aeId, ids.deductions, baseCode, "deductions_payable_account");
}
async function insertPayrollJournal(
  tx: PgTxClient,
  p: {
    ctx: TrustedRequestContext; periodId: string; date: string; description: string;
    idem: string; hash: string; baseCode: string; lines: readonly PayrollJournalLine[];
    budget?: readonly BudgetGuardPostingLine[]; now: string;
  }
): Promise<{ id: string; number: string }> {
  const validated: ValidatedPostingLine[] = p.lines.map((l) => ({
    accountId: l.accountId, currencyCode: l.currencyCode, amountMinor: l.amountMinor,
    exchangeRate: l.exchangeRate, baseAmountMinor: l.baseAmountMinor, isFxPosition: false,
  }));
  validateDoubleEntryPostings(p.baseCode, validated);
  await enforceBudgetGuardInTx(tx, {
    aeId: p.ctx.entity.accounting_entity_id, fiscalPeriodId: p.periodId, lines: p.budget ?? [],
  });
  const aeId = p.ctx.entity.accounting_entity_id;
  const id = randomUUID();
  const seq = await allocateSeq(tx, aeId, p.ctx.entity.site_code, "JE");
  const entrySeq = await allocateSeq(tx, aeId, "GLOBAL", "JE_ENTRY_NUM");
  const number = formatDocumentNumber("JE", p.ctx.entity.site_code, seq);
  await tx.query(
    `INSERT INTO public.journal_entries (
       id, accounting_entity_id, site_id, document_number, entry_number, fiscal_period_id, entry_date,
       description, idempotency_key, request_hash, request_hash_version, reversal_of_id,
       entity_name_snapshot, legal_entity_id, legal_entity_name_snapshot, site_code_snapshot, site_name_snapshot,
       created_by_user_id, created_by_name, created_by_role, created_at_utc,
       updated_by_user_id, updated_by_name, updated_at_utc, approved_by_user_id, approved_by_name, approved_at_utc
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,NULL,
               $12,$13,$14,$15,$16,$17,$18,$19,$20,$17,$18,$20,$17,$18,$20)`,
    [
      id, aeId, p.ctx.entity.site_id, number, entrySeq.toString(), p.periodId, p.date, p.description,
      p.idem, p.hash, REQUEST_HASH_VERSION, p.ctx.entity.accounting_entity_name,
      p.ctx.entity.legal_entity_id, p.ctx.entity.legal_entity_name, p.ctx.entity.site_code, p.ctx.entity.site_name,
      p.ctx.actor.user_id, p.ctx.actor.display_name, p.ctx.actor.role_code, p.now,
    ]
  );
  for (let i = 0; i < p.lines.length; i++) {
    const l = p.lines[i]!;
    await tx.query(
      `INSERT INTO public.postings (
         accounting_entity_id, journal_entry_id, line_no, account_id, currency_code,
         amount_minor, exchange_rate, base_amount_minor, cost_center_id, memo
       ) VALUES ($1,$2,$3,$4,$5,$6::bigint,$7,$8::bigint,$9,$10)`,
      [aeId, id, i + 1, l.accountId, l.currencyCode, l.amountMinor.toString(),
       l.exchangeRate, l.baseAmountMinor.toString(), l.costCenterId, l.memo]
    );
  }
  return { id, number };
}
function handlePayrollError(err: unknown): never {
  if (err instanceof MizanApiError) throw err;
  const e = err as { code?: string; message?: string; constraint?: string };
  if (e.constraint === "uq_payroll_period_employee_active_claim" || e.message?.includes("PAYROLL_LEGACY_DUPLICATE_PERIOD_EMPLOYEE")) {
    throw conflict("An employee already has an active payroll claim for this fiscal period.", "DUPLICATE_PAYROLL_PERIOD_EMPLOYEE");
  }
  if (e.message?.includes("BUDGET_EXCEEDED")) throw conflict(e.message, "BUDGET_EXCEEDED");
  if (e.message?.includes("PAYROLL_DISBURSEMENT_REQUIRES_POSTED_RUN")) {
    throw conflict("Disbursement requires a posted payroll run.", "PAYROLL_RUN_NOT_POSTED");
  }
  if (e.code === "23505") throw conflict("A unique payroll or idempotency key already exists.", "UNIQUE_VIOLATION");
  if (e.code === "23503") throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "A referenced record was not found in the accounting entity.");
  if (e.code === "42501") throw new MizanApiError("FORBIDDEN", "The database denied this payroll operation.");
  if (e.code === "40001" || e.code === "40P01") throw conflict("A concurrent payroll operation conflicted; safely retry.", "CONCURRENCY_CONFLICT");
  mapP2pPgError(err);
}


export function createPgHrPayrollPersistencePort(runner: PgSessionRunner): MizanHrPayrollPersistencePort {
  return {
    async listEmployees({ ctx, includeInactive }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const r = await tx.query<Record<string, unknown>>(
            `SELECT e.id, e.employee_code, e.full_name, e.job_title, e.department, e.cost_center_id,
                    cc.code AS cost_center_code, e.currency_code, e.base_salary_minor::text,
                    e.allowances_minor::text, e.deductions_minor::text, e.hire_date::text, e.status
             FROM public.employees e
             LEFT JOIN public.cost_centers cc
               ON cc.accounting_entity_id = e.accounting_entity_id AND cc.id = e.cost_center_id
             WHERE e.accounting_entity_id = $1 AND ($2::boolean OR e.status <> 'terminated')
             ORDER BY e.employee_code ASC`,
            [aeId, includeInactive ?? false]
          );
          return r.rows.map((row) => projectEmployee(row, ctx.actor.role_code));
        }, ctx.actor.user_id);
      } catch (err) { handlePayrollError(err); }
    },

    async getEmployee({ ctx, employeeId }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const r = await tx.query<Record<string, unknown>>(
            `SELECT e.id, e.employee_code, e.full_name, e.job_title, e.department, e.cost_center_id,
                    cc.code AS cost_center_code, e.currency_code, e.base_salary_minor::text,
                    e.allowances_minor::text, e.deductions_minor::text, e.hire_date::text, e.status
             FROM public.employees e
             LEFT JOIN public.cost_centers cc
               ON cc.accounting_entity_id = e.accounting_entity_id AND cc.id = e.cost_center_id
             WHERE e.accounting_entity_id = $1 AND e.id = $2 LIMIT 1`,
            [aeId, employeeId]
          );
          const row = r.rows[0];
          return row ? projectEmployee(row, ctx.actor.role_code) : null;
        }, ctx.actor.user_id);
      } catch (err) { handlePayrollError(err); }
    },

    async createEmployee({ ctx, commandId, idempotencyKey, requestHash, payload, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;
          await verifyCurrency(tx, aeId, payload.currency_code);
          await verifyCostCenter(tx, aeId, payload.cost_center_id ?? null);
          const id = randomUUID();
          await tx.query(
            `INSERT INTO public.employees (
               id, accounting_entity_id, employee_code, full_name, cost_center_id, currency_code,
               base_salary_minor, hire_date, status, allowances_minor, deductions_minor, job_title, department
             ) VALUES ($1,$2,$3,$4,$5,$6,$7::bigint,$8,$9,$10::bigint,$11::bigint,$12,$13)`,
            [
              id, aeId, payload.employee_code, payload.full_name, payload.cost_center_id ?? null, payload.currency_code,
              payload.base_salary_minor, payload.hire_date, payload.status, payload.allowances_minor ?? "0",
              payload.deductions_minor ?? "0", payload.job_title ?? null, payload.department ?? null,
            ]
          );
          await appendAudit(tx, {
            aeId, siteId: ctx.entity.site_id, actorUserId: ctx.actor.user_id, actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code, action: "employee.create", entityTable: "employees", entityId: id,
            documentNumber: payload.employee_code, summary: `Created employee ${payload.employee_code}`, requestId: meta.request_id,
          });
          const result = await tx.query<Record<string, unknown>>(
            `SELECT id, employee_code, full_name, job_title, department, cost_center_id, currency_code,
                    base_salary_minor::text, allowances_minor::text, deductions_minor::text, hire_date::text, status
             FROM public.employees WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, id]
          );
          const data = result.rows[0] ? projectEmployee(result.rows[0], ctx.actor.role_code) : null;
          const body = {
            ok: true as const, command_id: commandId, resource_id: id, result_version: 1,
            operation_state: "CLOUD_POSTED" as const, data, meta,
          };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, id, body, ctx.actor.user_id);
          return { statusCode: 201 as const, body };
        }, ctx.actor.user_id);
      } catch (err) { handlePayrollError(err); }
    },

    async updateEmployee({ ctx, employeeId, commandId, idempotencyKey, requestHash, payload, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;
          const current = await tx.query<{ employee_code: string }>(
            `SELECT employee_code FROM public.employees WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, employeeId]
          );
          const row = current.rows[0];
          if (!row) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Employee not found.");
          if (payload.currency_code) await verifyCurrency(tx, aeId, payload.currency_code);
          if (payload.cost_center_id !== undefined) await verifyCostCenter(tx, aeId, payload.cost_center_id);
          const sets: string[] = [];
          const values: unknown[] = [aeId, employeeId];
          const add = (column: string, value: unknown) => {
            values.push(value);
            sets.push(`${column} = $${values.length}`);
          };
          if (payload.full_name !== undefined) add("full_name", payload.full_name);
          if (payload.job_title !== undefined) add("job_title", payload.job_title);
          if (payload.department !== undefined) add("department", payload.department);
          if (payload.cost_center_id !== undefined) add("cost_center_id", payload.cost_center_id);
          if (payload.currency_code !== undefined) add("currency_code", payload.currency_code);
          if (payload.base_salary_minor !== undefined) add("base_salary_minor", payload.base_salary_minor);
          if (payload.allowances_minor !== undefined) add("allowances_minor", payload.allowances_minor);
          if (payload.deductions_minor !== undefined) add("deductions_minor", payload.deductions_minor);
          if (payload.hire_date !== undefined) add("hire_date", payload.hire_date);
          await tx.query(
            `UPDATE public.employees SET ${sets.join(", ")} WHERE accounting_entity_id = $1 AND id = $2`,
            values
          );
          await appendAudit(tx, {
            aeId, siteId: ctx.entity.site_id, actorUserId: ctx.actor.user_id, actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code, action: "employee.update", entityTable: "employees", entityId: employeeId,
            documentNumber: row.employee_code, summary: `Updated employee ${row.employee_code}`, requestId: meta.request_id,
          });
          const result = await tx.query<Record<string, unknown>>(
            `SELECT id, employee_code, full_name, job_title, department, cost_center_id, currency_code,
                    base_salary_minor::text, allowances_minor::text, deductions_minor::text, hire_date::text, status
             FROM public.employees WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, employeeId]
          );
          const body = {
            ok: true as const, command_id: commandId, resource_id: employeeId, result_version: 2,
            operation_state: "CLOUD_POSTED" as const,
            data: result.rows[0] ? projectEmployee(result.rows[0], ctx.actor.role_code) : null, meta,
          };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, employeeId, body, ctx.actor.user_id);
          return { statusCode: 200 as const, body };
        }, ctx.actor.user_id);
      } catch (err) { handlePayrollError(err); }
    },

    async changeEmployeeStatus({ ctx, employeeId, commandId, idempotencyKey, requestHash, payload, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;
          const r = await tx.query<{ employee_code: string; status: string }>(
            `SELECT employee_code, status FROM public.employees WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, employeeId]
          );
          const row = r.rows[0];
          if (!row) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Employee not found.");
          await tx.query(`UPDATE public.employees SET status = $3 WHERE accounting_entity_id = $1 AND id = $2`, [aeId, employeeId, payload.status]);
          await appendAudit(tx, {
            aeId, siteId: ctx.entity.site_id, actorUserId: ctx.actor.user_id, actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code, action: "employee.status.change", entityTable: "employees", entityId: employeeId,
            documentNumber: row.employee_code,
            summary: `Employee ${row.employee_code} status changed ${row.status} -> ${payload.status}: ${payload.reason ?? "No reason"}`,
            requestId: meta.request_id,
          });
          const body = {
            ok: true as const, command_id: commandId, resource_id: employeeId, result_version: 2,
            operation_state: "CLOUD_POSTED" as const,
            data: { id: employeeId, employee_code: row.employee_code, previous_status: row.status, status: payload.status }, meta,
          };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, employeeId, body, ctx.actor.user_id);
          return { statusCode: 200 as const, body };
        }, ctx.actor.user_id);
      } catch (err) { handlePayrollError(err); }
    },

    async listPayrollRuns({ ctx }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const r = await tx.query<Record<string, unknown>>(
            `SELECT pr.id, pr.fiscal_period_id, pr.run_code, pr.currency_code, pr.exchange_rate::text,
                    pr.gross_total_minor::text, pr.deductions_total_minor::text, pr.net_total_minor::text,
                    pr.status, pr.journal_entry_id, pr.created_at_utc,
                    COALESCE((SELECT SUM(a.allocated_minor) FROM public.payroll_disbursement_allocations a
                              WHERE a.accounting_entity_id = pr.accounting_entity_id AND a.payroll_run_id = pr.id),0)::text AS paid_total_minor
             FROM public.payroll_runs pr WHERE pr.accounting_entity_id = $1
             ORDER BY pr.created_at_utc DESC`,
            [aeId]
          );
          return r.rows.map((row) => ({
            ...row, created_at_utc: normalizeIsoTs(row["created_at_utc"]),
            disbursement_status: getDisbursementStatus(String(row["net_total_minor"]), String(row["paid_total_minor"])),
          }));
        }, ctx.actor.user_id);
      } catch (err) { handlePayrollError(err); }
    },

    async getPayrollRun({ ctx, runId }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const head = await tx.query<Record<string, unknown>>(
            `SELECT pr.id, pr.fiscal_period_id, pr.run_code, pr.currency_code, pr.exchange_rate::text,
                    pr.gross_total_minor::text, pr.deductions_total_minor::text, pr.net_total_minor::text,
                    pr.status, pr.journal_entry_id, pr.created_by_user_id, pr.created_at_utc,
                    pr.approved_by_user_id, pr.approved_at_utc, pr.posted_by_user_id, pr.posted_at_utc,
                    pr.cancelled_by_user_id, pr.cancelled_at_utc,
                    COALESCE((SELECT SUM(a.allocated_minor) FROM public.payroll_disbursement_allocations a
                              WHERE a.accounting_entity_id = pr.accounting_entity_id AND a.payroll_run_id = pr.id),0)::text AS paid_total_minor
             FROM public.payroll_runs pr WHERE pr.accounting_entity_id = $1 AND pr.id = $2 LIMIT 1`,
            [aeId, runId]
          );
          const h = head.rows[0];
          if (!h) return null;
          const lines = await tx.query<Record<string, unknown>>(
            `SELECT pl.id, pl.employee_id, e.employee_code, e.full_name AS employee_name, pl.cost_center_id,
                    pl.base_salary_minor::text, pl.allowances_minor::text, pl.gross_minor::text,
                    pl.deductions_minor::text, pl.net_minor::text, pl.is_active,
                    COALESCE((SELECT SUM(a.allocated_minor) FROM public.payroll_disbursement_allocations a
                              WHERE a.accounting_entity_id = pl.accounting_entity_id AND a.payroll_line_id = pl.id),0)::text AS paid_minor
             FROM public.payroll_lines pl
             JOIN public.employees e ON e.accounting_entity_id = pl.accounting_entity_id AND e.id = pl.employee_id
             WHERE pl.accounting_entity_id = $1 AND pl.payroll_run_id = $2
             ORDER BY e.employee_code ASC`,
            [aeId, runId]
          );
          const paid = String(h["paid_total_minor"]);
          return {
            ...h,
            created_at_utc: normalizeIsoTs(h["created_at_utc"]),
            approved_at_utc: h["approved_at_utc"] ? normalizeIsoTs(h["approved_at_utc"]) : null,
            posted_at_utc: h["posted_at_utc"] ? normalizeIsoTs(h["posted_at_utc"]) : null,
            cancelled_at_utc: h["cancelled_at_utc"] ? normalizeIsoTs(h["cancelled_at_utc"]) : null,
            paid_total_minor: paid,
            disbursement_status: getDisbursementStatus(String(h["net_total_minor"]), paid),
            lines: lines.rows.map((line) => ({
              ...line, paid_minor: String(line["paid_minor"]),
              disbursement_status: getDisbursementStatus(String(line["net_minor"]), String(line["paid_minor"])),
            })),
          };
        }, ctx.actor.user_id);
      } catch (err) { handlePayrollError(err); }
    },

    async createPayrollRun({ ctx, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;
          const base = await getBaseCurrencyInTx(tx, aeId);
          const rate = payload.currency_code === base.code ? "1.000000" : normalizeExchangeRate(payload.exchange_rate);
          if (payload.currency_code === base.code && normalizeExchangeRate(payload.exchange_rate) !== "1.000000") {
            throw new MizanApiError("VALIDATION_FAILED", "Base-currency payroll exchange rate must be 1.000000.");
          }
          await getCurrencyScaleInTx(tx, aeId, payload.currency_code);
          const period = await tx.query<{ end_date: unknown }>(
            `SELECT end_date FROM public.fiscal_periods WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, payload.fiscal_period_id]
          );
          if (!period.rows[0]) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Fiscal period not found.");
          await assertOpenFiscalPeriodInTx(tx, aeId, payload.fiscal_period_id, normalizeDate(period.rows[0].end_date));
          const employees = await loadPayrollEmployees(tx, aeId, payload.employee_ids, payload.currency_code);
          const calculations = employees.map(calcEmployee);
          const totals = sumLines(calculations);
          await verifyPayrollAccounts(tx, aeId, base.code, {
            salary: payload.salary_expense_account_id,
            payroll: payload.payroll_payable_account_id,
            deductions: payload.deductions_payable_account_id,
          });
          const id = randomUUID();
          await tx.query(
            `INSERT INTO public.payroll_runs (
               id, accounting_entity_id, fiscal_period_id, run_code, currency_code, exchange_rate,
               gross_total_minor, deductions_total_minor, net_total_minor, status, journal_entry_id,
               created_by_user_id, created_at_utc, salary_expense_account_id, payroll_payable_account_id,
               deductions_payable_account_id, idempotency_key
             ) VALUES ($1,$2,$3,$4,$5,$6,$7::bigint,$8::bigint,$9::bigint,'draft',NULL,$10,$11,$12,$13,$14,$15)`,
            [
              id, aeId, payload.fiscal_period_id, payload.run_code, payload.currency_code, rate,
              totals.gross.toString(), totals.deductions.toString(), totals.net.toString(), ctx.actor.user_id,
              nowUtcIso, payload.salary_expense_account_id, payload.payroll_payable_account_id,
              payload.deductions_payable_account_id, idempotencyKey,
            ]
          );
          for (const line of calculations) {
            await tx.query(
              `INSERT INTO public.payroll_lines (
                 id, accounting_entity_id, payroll_run_id, employee_id, gross_minor, deductions_minor,
                 net_minor, base_salary_minor, allowances_minor, cost_center_id, is_active
               ) VALUES ($1,$2,$3,$4,$5::bigint,$6::bigint,$7::bigint,$8::bigint,$9::bigint,$10,true)`,
              [
                randomUUID(), aeId, id, line.employeeId, line.gross.toString(), line.deductions.toString(),
                line.net.toString(), line.baseSalary.toString(), line.allowances.toString(), line.costCenterId,
              ]
            );
            await tx.query(
              `INSERT INTO public.payroll_period_employee_claims (
                 accounting_entity_id, fiscal_period_id, employee_id, payroll_run_id, is_active
               ) VALUES ($1,$2,$3,$4,true)`,
              [aeId, payload.fiscal_period_id, line.employeeId, id]
            );
          }
          await appendAudit(tx, {
            aeId, siteId: ctx.entity.site_id, actorUserId: ctx.actor.user_id, actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code, action: "payroll_run.create", entityTable: "payroll_runs", entityId: id,
            documentNumber: payload.run_code, summary: `Created draft payroll run ${payload.run_code}`, requestId: meta.request_id,
          });
          const body = {
            ok: true as const, command_id: commandId, resource_id: id, result_version: 1,
            operation_state: "CLOUD_POSTED" as const,
            data: {
              id, fiscal_period_id: payload.fiscal_period_id, run_code: payload.run_code, currency_code: payload.currency_code,
              exchange_rate: rate, gross_total_minor: totals.gross.toString(), deductions_total_minor: totals.deductions.toString(),
              net_total_minor: totals.net.toString(), status: "draft", paid_total_minor: "0", disbursement_status: "unpaid",
              lines: calculations.map((l) => ({
                employee_id: l.employeeId, base_salary_minor: l.baseSalary.toString(), allowances_minor: l.allowances.toString(),
                gross_minor: l.gross.toString(), deductions_minor: l.deductions.toString(), net_minor: l.net.toString(),
              })),
            }, meta,
          };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, id, body, ctx.actor.user_id);
          return { statusCode: 201 as const, body };
        }, ctx.actor.user_id);
      } catch (err) { handlePayrollError(err); }
    },

    async updateDraftPayrollRun({ ctx, runId, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;
          const head = await tx.query<PayrollRunRow>(
            `SELECT * FROM public.payroll_runs WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, runId]
          );
          const run = head.rows[0];
          if (!run) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Payroll run not found.");
          if (run.status !== "draft") throw conflict("Only draft payroll runs may be edited.", "PAYROLL_RUN_IMMUTABLE");
          if (payload.currency_code && payload.currency_code !== run.currency_code && payload.exchange_rate === undefined) {
            throw new MizanApiError("VALIDATION_FAILED", "Changing payroll currency requires an explicit exchange rate.");
          }
          const currency = payload.currency_code ?? run.currency_code;
          const base = await getBaseCurrencyInTx(tx, aeId);
          const rate = currency === base.code ? "1.000000" : normalizeExchangeRate(payload.exchange_rate ?? String(run.exchange_rate ?? ""));
          if (currency === base.code && payload.exchange_rate !== undefined && normalizeExchangeRate(payload.exchange_rate) !== "1.000000") {
            throw new MizanApiError("VALIDATION_FAILED", "Base-currency payroll exchange rate must be 1.000000.");
          }
          await getCurrencyScaleInTx(tx, aeId, currency);
          const oldLines = await tx.query<{ id: string; employee_id: string; is_active: boolean }>(
            `SELECT id, employee_id, is_active FROM public.payroll_lines
             WHERE accounting_entity_id = $1 AND payroll_run_id = $2 ORDER BY employee_id ASC FOR UPDATE`,
            [aeId, runId]
          );
          const activeIds = oldLines.rows.filter((x) => x.is_active).map((x) => x.employee_id);
          const wantedIds = payload.employee_ids ?? activeIds;
          const employees = await loadPayrollEmployees(tx, aeId, wantedIds, currency);
          const calculations = employees.map(calcEmployee);
          const totals = sumLines(calculations);
          const newAccounts = {
            salary: payload.salary_expense_account_id ?? String(run.salary_expense_account_id ?? ""),
            payroll: payload.payroll_payable_account_id ?? String(run.payroll_payable_account_id ?? ""),
            deductions: payload.deductions_payable_account_id ?? String(run.deductions_payable_account_id ?? ""),
          };
          await verifyPayrollAccounts(tx, aeId, base.code, newAccounts);
          const wanted = new Set(wantedIds);
          const removed = oldLines.rows.filter((x) => x.is_active && !wanted.has(x.employee_id)).map((x) => x.employee_id);
          if (removed.length) {
            await tx.query(
              `UPDATE public.payroll_lines SET is_active = false
               WHERE accounting_entity_id = $1 AND payroll_run_id = $2 AND employee_id = ANY($3::uuid[]) AND is_active = true`,
              [aeId, runId, removed]
            );
            await tx.query(
              `UPDATE public.payroll_period_employee_claims
               SET is_active = false, released_at_utc = $4
               WHERE accounting_entity_id = $1 AND payroll_run_id = $2
                 AND employee_id = ANY($3::uuid[]) AND is_active = true`,
              [aeId, runId, removed, nowUtcIso]
            );
          }
          const byEmployee = new Map(oldLines.rows.map((x) => [x.employee_id, x]));
          for (const line of calculations) {
            const prior = byEmployee.get(line.employeeId);
            if (prior) {
              await tx.query(
                `UPDATE public.payroll_lines
                 SET is_active = true, gross_minor = $4::bigint, deductions_minor = $5::bigint, net_minor = $6::bigint,
                     base_salary_minor = $7::bigint, allowances_minor = $8::bigint, cost_center_id = $9
                 WHERE accounting_entity_id = $1 AND payroll_run_id = $2 AND id = $3`,
                [
                  aeId, runId, prior.id, line.gross.toString(), line.deductions.toString(),
                  line.net.toString(), line.baseSalary.toString(), line.allowances.toString(), line.costCenterId,
                ]
              );
            } else {
              await tx.query(
                `INSERT INTO public.payroll_lines (
                   id, accounting_entity_id, payroll_run_id, employee_id, gross_minor, deductions_minor,
                   net_minor, base_salary_minor, allowances_minor, cost_center_id, is_active
                 ) VALUES ($1,$2,$3,$4,$5::bigint,$6::bigint,$7::bigint,$8::bigint,$9::bigint,$10,true)`,
                [
                  randomUUID(), aeId, runId, line.employeeId, line.gross.toString(), line.deductions.toString(),
                  line.net.toString(), line.baseSalary.toString(), line.allowances.toString(), line.costCenterId,
                ]
              );
            }
            const claim = await tx.query<{ id: string }>(
              `SELECT id FROM public.payroll_period_employee_claims
               WHERE accounting_entity_id = $1 AND payroll_run_id = $2 AND employee_id = $3 AND is_active = true LIMIT 1`,
              [aeId, runId, line.employeeId]
            );
            if (!claim.rows[0]) {
              await tx.query(
                `INSERT INTO public.payroll_period_employee_claims (
                   accounting_entity_id, fiscal_period_id, employee_id, payroll_run_id, is_active
                 ) VALUES ($1,$2,$3,$4,true)`,
                [aeId, run.fiscal_period_id, line.employeeId, runId]
              );
            }
          }
          await tx.query(
            `UPDATE public.payroll_runs
             SET currency_code = $3, exchange_rate = $4, gross_total_minor = $5::bigint,
                 deductions_total_minor = $6::bigint, net_total_minor = $7::bigint,
                 salary_expense_account_id = $8, payroll_payable_account_id = $9, deductions_payable_account_id = $10
             WHERE accounting_entity_id = $1 AND id = $2`,
            [
              aeId, runId, currency, rate, totals.gross.toString(), totals.deductions.toString(),
              totals.net.toString(), newAccounts.salary, newAccounts.payroll, newAccounts.deductions,
            ]
          );
          await appendAudit(tx, {
            aeId, siteId: ctx.entity.site_id, actorUserId: ctx.actor.user_id, actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code, action: "payroll_run.update", entityTable: "payroll_runs",
            entityId: runId, documentNumber: run.run_code, summary: `Updated draft payroll run ${run.run_code}`,
            requestId: meta.request_id,
          });
          const body = {
            ok: true as const, command_id: commandId, resource_id: runId, result_version: 2,
            operation_state: "CLOUD_POSTED" as const,
            data: {
              id: runId, run_code: run.run_code, status: "draft", currency_code: currency, exchange_rate: rate,
              gross_total_minor: totals.gross.toString(), deductions_total_minor: totals.deductions.toString(),
              net_total_minor: totals.net.toString(), employee_count: calculations.length,
            }, meta,
          };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, runId, body, ctx.actor.user_id);
          return { statusCode: 200 as const, body };
        }, ctx.actor.user_id);
      } catch (err) { handlePayrollError(err); }
    },

    async transitionPayrollRun({ ctx, runId, commandId, idempotencyKey, requestHash, payload, action, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;
          const head = await tx.query<PayrollRunRow>(
            `SELECT * FROM public.payroll_runs WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, runId]
          );
          const run = head.rows[0];
          if (!run) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Payroll run not found.");
          if (action === "cancel") {
            if (run.status !== "draft" && run.status !== "approved") {
              throw conflict("Posted or cancelled payroll runs cannot be cancelled.", "PAYROLL_RUN_NOT_CANCELLABLE");
            }
            await tx.query(
              `UPDATE public.payroll_period_employee_claims SET is_active = false, released_at_utc = $3
               WHERE accounting_entity_id = $1 AND payroll_run_id = $2 AND is_active = true`,
              [aeId, runId, nowUtcIso]
            );
            await tx.query(
              `UPDATE public.payroll_runs SET status = 'cancelled', cancelled_by_user_id = $3, cancelled_at_utc = $4
               WHERE accounting_entity_id = $1 AND id = $2`,
              [aeId, runId, ctx.actor.user_id, nowUtcIso]
            );
            await appendAudit(tx, {
              aeId, siteId: ctx.entity.site_id, actorUserId: ctx.actor.user_id, actorName: ctx.actor.display_name,
              actorRole: ctx.actor.role_code, action: "payroll_run.cancel", entityTable: "payroll_runs", entityId: runId,
              documentNumber: run.run_code, summary: `Cancelled payroll run ${run.run_code}: ${payload.reason ?? "No reason supplied"}`,
              requestId: meta.request_id,
            });
            const body = {
              ok: true as const, command_id: commandId, resource_id: runId, result_version: 2,
              operation_state: "CLOUD_POSTED" as const, data: { id: runId, status: "cancelled" }, meta,
            };
            await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, runId, body, ctx.actor.user_id);
            return { statusCode: 200 as const, body };
          }
          const lineRes = await tx.query<{ employee_id: string; gross_minor: string; deductions_minor: string; net_minor: string; cost_center_id: string | null }>(
            `SELECT employee_id, gross_minor::text, deductions_minor::text, net_minor::text, cost_center_id
             FROM public.payroll_lines WHERE accounting_entity_id = $1 AND payroll_run_id = $2 AND is_active = true
             ORDER BY employee_id ASC FOR UPDATE`,
            [aeId, runId]
          );
          if (lineRes.rows.length === 0) throw new MizanApiError("VALIDATION_FAILED", "Payroll run requires at least one active line.");
          await loadPayrollEmployees(tx, aeId, lineRes.rows.map((x) => x.employee_id), run.currency_code);
          if (action === "approve") {
            if (run.status !== "draft") throw conflict("Only draft payroll runs may be approved.", "PAYROLL_RUN_NOT_DRAFT");
            if (run.created_by_user_id === ctx.actor.user_id) {
              throw new MizanApiError("FORBIDDEN", "The payroll maker cannot approve their own payroll run.", {
                conflict_reason: "MAKER_CHECKER_SELF_APPROVAL_FORBIDDEN",
              });
            }
            await tx.query(
              `UPDATE public.payroll_runs SET status = 'approved', approved_by_user_id = $3, approved_at_utc = $4
               WHERE accounting_entity_id = $1 AND id = $2`,
              [aeId, runId, ctx.actor.user_id, nowUtcIso]
            );
            await appendAudit(tx, {
              aeId, siteId: ctx.entity.site_id, actorUserId: ctx.actor.user_id, actorName: ctx.actor.display_name,
              actorRole: ctx.actor.role_code, action: "payroll_run.approve", entityTable: "payroll_runs", entityId: runId,
              documentNumber: run.run_code, summary: `Approved payroll run ${run.run_code}`, requestId: meta.request_id,
            });
            const body = {
              ok: true as const, command_id: commandId, resource_id: runId, result_version: 2,
              operation_state: "CLOUD_POSTED" as const,
              data: { id: runId, status: "approved", approved_by_user_id: ctx.actor.user_id, approved_at_utc: nowUtcIso }, meta,
            };
            await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, runId, body, ctx.actor.user_id);
            return { statusCode: 200 as const, body };
          }
          if (action !== "post") throw new MizanApiError("VALIDATION_FAILED", "Unknown payroll transition action.");
          if (run.status !== "approved") throw conflict("Only approved payroll runs may be posted.", "PAYROLL_RUN_NOT_APPROVED");
          const period = await tx.query<{ end_date: unknown }>(
            `SELECT end_date FROM public.fiscal_periods WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, run.fiscal_period_id]
          );
          if (!period.rows[0]) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Payroll fiscal period not found.");
          const date = normalizeDate(period.rows[0].end_date);
          await assertOpenFiscalPeriodInTx(tx, aeId, run.fiscal_period_id, date);
          const base = await getBaseCurrencyInTx(tx, aeId);
          const scale = await getCurrencyScaleInTx(tx, aeId, run.currency_code);
          const rate = run.currency_code === base.code ? "1.000000" : normalizeExchangeRate(String(run.exchange_rate ?? ""));
          const accounts = {
            salary: String(run.salary_expense_account_id ?? ""),
            payroll: String(run.payroll_payable_account_id ?? ""),
            deductions: String(run.deductions_payable_account_id ?? ""),
          };
          await verifyPayrollAccounts(tx, aeId, base.code, accounts);
          const byCostCenter = new Map<string, { amount: bigint; id: string | null }>();
          for (const line of lineRes.rows) {
            const amount = asMinor(line.gross_minor, "gross_minor");
            const key = line.cost_center_id ?? "__NO_CC__";
            const current = byCostCenter.get(key);
            byCostCenter.set(key, { amount: current ? safeAdd(current.amount, amount) : amount, id: line.cost_center_id });
          }
          const journalLines: PayrollJournalLine[] = [];
          const budget: BudgetGuardPostingLine[] = [];
          let grossBase = 0n;
          for (const group of byCostCenter.values()) {
            if (group.amount <= 0n) continue;
            const conversion = buildConversionSafeBaseAmount(group.amount, rate, scale, base.minorUnitScale);
            if (conversion.baseAmountMinor <= 0n) throw new MizanApiError("VALIDATION_FAILED", "Payroll expense conversion rounded to zero base minor units.");
            grossBase = safeAdd(grossBase, conversion.baseAmountMinor);
            journalLines.push({
              accountId: accounts.salary, currencyCode: run.currency_code, amountMinor: group.amount,
              exchangeRate: conversion.normalizedRate, baseAmountMinor: conversion.baseAmountMinor,
              isFxPosition: false, memo: `Payroll ${run.run_code} gross expense`, costCenterId: group.id,
            });
            budget.push({ accountId: accounts.salary, baseAmountMinor: conversion.baseAmountMinor, costCenterId: group.id });
          }
          const netMinor = asMinor(run.net_total_minor, "net_total_minor");
          const deductionMinor = asMinor(run.deductions_total_minor, "deductions_total_minor");
          const netConversion = buildConversionSafeBaseAmount(netMinor, rate, scale, base.minorUnitScale);
          const deductionBase = safeSubtract(grossBase, netConversion.baseAmountMinor);
          if (netConversion.baseAmountMinor <= 0n || deductionBase < 0n || (deductionMinor > 0n && deductionBase <= 0n)) {
            throw new MizanApiError("VALIDATION_FAILED", "Payroll FX rounding cannot produce balanced non-zero liability postings.");
          }
          journalLines.push({
            accountId: accounts.payroll, currencyCode: run.currency_code, amountMinor: -netMinor,
            exchangeRate: netConversion.normalizedRate, baseAmountMinor: -netConversion.baseAmountMinor,
            isFxPosition: false, memo: `Payroll ${run.run_code} net payable`, costCenterId: null,
          });
          if (deductionMinor > 0n) {
            journalLines.push({
              accountId: accounts.deductions, currencyCode: run.currency_code, amountMinor: -deductionMinor,
              exchangeRate: rate, baseAmountMinor: -deductionBase, isFxPosition: false,
              memo: `Payroll ${run.run_code} deductions payable`, costCenterId: null,
            });
          }
          const je = await insertPayrollJournal(tx, {
            ctx, periodId: run.fiscal_period_id, date, description: `Payroll accrual ${run.run_code}`,
            idem: `payroll-je:${idempotencyKey}`, hash: requestHash, baseCode: base.code,
            lines: journalLines, budget, now: nowUtcIso,
          });
          await tx.query(
            `UPDATE public.payroll_runs
             SET status = 'posted', journal_entry_id = $3, posted_by_user_id = $4, posted_at_utc = $5
             WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, runId, je.id, ctx.actor.user_id, nowUtcIso]
          );
          await appendAudit(tx, {
            aeId, siteId: ctx.entity.site_id, actorUserId: ctx.actor.user_id, actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code, action: "payroll_run.post", entityTable: "payroll_runs", entityId: runId,
            documentNumber: run.run_code, summary: `Posted payroll ${run.run_code} as JE ${je.number}`, requestId: meta.request_id,
          });
          const body = {
            ok: true as const, command_id: commandId, resource_id: runId, result_version: 2,
            operation_state: "CLOUD_POSTED" as const,
            data: { id: runId, status: "posted", journal_entry_id: je.id, gross_total_minor: run.gross_total_minor,
              deductions_total_minor: run.deductions_total_minor, net_total_minor: run.net_total_minor }, meta,
          };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, runId, body, ctx.actor.user_id);
          return { statusCode: 200 as const, body };
        }, ctx.actor.user_id);
      } catch (err) { handlePayrollError(err); }
    },

    async disbursePayrollRun({ ctx, runId, commandId, idempotencyKey, requestHash, payload, nowUtcIso, meta }) {
      const aeId = ctx.entity.accounting_entity_id;
      try {
        return await withTenantAppTransaction(runner, aeId, async (tx) => {
          const replay = await lookupIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, ctx.actor.user_id);
          if (replay) return replay;
          await tx.query(`SELECT pg_advisory_xact_lock(hashtext('payroll-disburse:' || $1 || ':' || $2))`, [aeId, runId]);
          const head = await tx.query<PayrollRunRow>(
            `SELECT * FROM public.payroll_runs WHERE accounting_entity_id = $1 AND id = $2 FOR UPDATE`,
            [aeId, runId]
          );
          const run = head.rows[0];
          if (!run) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Payroll run not found.");
          if (run.status !== "posted") throw conflict("Only posted payroll runs may be disbursed.", "PAYROLL_RUN_NOT_POSTED");
          await assertOpenFiscalPeriodInTx(tx, aeId, run.fiscal_period_id, payload.payment_date);
          const lines = await tx.query<{ id: string; employee_id: string; net_minor: string }>(
            `SELECT id, employee_id, net_minor::text FROM public.payroll_lines
             WHERE accounting_entity_id = $1 AND payroll_run_id = $2 AND is_active = true
             ORDER BY id ASC FOR SHARE`,
            [aeId, runId]
          );
          const byId = new Map(lines.rows.map((line) => [line.id, line]));
          const paidRows = await tx.query<{ payroll_line_id: string; paid_minor: string }>(
            `SELECT payroll_line_id, SUM(allocated_minor)::text AS paid_minor
             FROM public.payroll_disbursement_allocations
             WHERE accounting_entity_id = $1 AND payroll_run_id = $2 GROUP BY payroll_line_id`,
            [aeId, runId]
          );
          const paidByLine = new Map(paidRows.rows.map((line) => [line.payroll_line_id, BigInt(line.paid_minor)]));
          let amount = 0n;
          const allocations: Array<{ id: string; employeeId: string; amount: bigint }> = [];
          for (const a of payload.allocations) {
            const line = byId.get(a.payroll_line_id);
            if (!line) throw new MizanApiError("NOT_FOUND_OR_FORBIDDEN", "Allocation payroll line is not in this run.");
            const minor = asMinor(a.amount_minor, "allocation.amount_minor");
            const paidAfter = safeAdd(paidByLine.get(line.id) ?? 0n, minor);
            if (paidAfter > asMinor(line.net_minor, "line.net_minor")) {
              throw conflict("Disbursement exceeds net pay remaining on a payroll line.", "PAYROLL_LINE_OVERPAYMENT");
            }
            paidByLine.set(line.id, paidAfter);
            amount = safeAdd(amount, minor);
            allocations.push({ id: line.id, employeeId: line.employee_id, amount: minor });
          }
          if (amount <= 0n) throw new MizanApiError("VALIDATION_FAILED", "Disbursement must be a positive amount.");
          const runCurrency = run.currency_code;
          const base = await getBaseCurrencyInTx(tx, aeId);
          const scale = await getCurrencyScaleInTx(tx, aeId, runCurrency);
          const payrollRate = runCurrency === base.code ? "1.000000" : normalizeExchangeRate(String(run.exchange_rate ?? ""));
          const cashRate = runCurrency === base.code ? "1.000000" : normalizeExchangeRate(payload.exchange_rate);
          if (runCurrency === base.code && normalizeExchangeRate(payload.exchange_rate) !== "1.000000") {
            throw new MizanApiError("VALIDATION_FAILED", "Base currency disbursement rate must be 1.000000.");
          }

          let treasuryAccount: string;
          let sourceCurrency: string;
          if (payload.payment_source_type === "cash") {
            const r = await tx.query<{ ledger_account_id: string; currency_code: string; is_active: boolean }>(
              `SELECT ledger_account_id, currency_code, is_active FROM public.cash_accounts
               WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`, [aeId, payload.cash_account_id ?? null]
            );
            if (!r.rows[0] || !r.rows[0].is_active) throw new MizanApiError("VALIDATION_FAILED", "Cash account is missing or inactive.");
            treasuryAccount = r.rows[0].ledger_account_id;
            sourceCurrency = r.rows[0].currency_code;
          } else {
            const r = await tx.query<{ ledger_account_id: string; currency_code: string; is_active: boolean }>(
              `SELECT ledger_account_id, currency_code, is_active FROM public.bank_accounts
               WHERE accounting_entity_id = $1 AND id = $2 LIMIT 1`, [aeId, payload.bank_account_id ?? null]
            );
            if (!r.rows[0] || !r.rows[0].is_active) throw new MizanApiError("VALIDATION_FAILED", "Bank account is missing or inactive.");
            treasuryAccount = r.rows[0].ledger_account_id;
            sourceCurrency = r.rows[0].currency_code;
          }
          if (sourceCurrency !== runCurrency) throw new MizanApiError("VALIDATION_FAILED", "Cash/Bank account currency must match payroll currency.");
          const payableAccount = String(run.payroll_payable_account_id ?? "");
          await resolveAccountChecked(tx, aeId, payableAccount, base.code, "payroll_payable_account");
          await resolveAccountChecked(tx, aeId, treasuryAccount, base.code, "treasury_account");
          const cash = buildConversionSafeBaseAmount(amount, cashRate, scale, base.minorUnitScale);
          const carrying = buildConversionSafeBaseAmount(amount, payrollRate, scale, base.minorUnitScale);
          if (cash.baseAmountMinor <= 0n || carrying.baseAmountMinor <= 0n) {
            throw new MizanApiError("VALIDATION_FAILED", "Payroll disbursement conversion rounded to zero.");
          }
          const fxDelta = safeSubtract(cash.baseAmountMinor, carrying.baseAmountMinor);
          const journalLines: PayrollJournalLine[] = [
            {
              accountId: payableAccount, currencyCode: runCurrency, amountMinor: amount,
              exchangeRate: payrollRate, baseAmountMinor: carrying.baseAmountMinor, isFxPosition: false,
              memo: `Payroll ${run.run_code} payable settlement`, costCenterId: null,
            },
            {
              accountId: treasuryAccount, currencyCode: runCurrency, amountMinor: -amount,
              exchangeRate: cash.normalizedRate, baseAmountMinor: -cash.baseAmountMinor, isFxPosition: false,
              memo: `Payroll ${run.run_code} cash/bank disbursement`, costCenterId: null,
            },
          ];
          if (fxDelta !== 0n) {
            const maps = await loadPostingMaps(tx, aeId);
            const fxClearing = maps.get("fx_clearing");
            const realizedFx = maps.get("realized_fx_gain_loss");
            if (!fxClearing || !realizedFx) throw conflict("FX posting maps are required for a different settlement rate.", "POSTING_MAP_MISSING");
            await resolveAccountChecked(tx, aeId, fxClearing, base.code, "fx_clearing");
            await resolveAccountChecked(tx, aeId, realizedFx, base.code, "realized_fx_gain_loss");
            const clearBase = safeSubtract(0n, fxDelta);
            journalLines.push(
              {
                accountId: fxClearing, currencyCode: runCurrency, amountMinor: amount,
                exchangeRate: cash.normalizedRate, baseAmountMinor: cash.baseAmountMinor, isFxPosition: false,
                memo: `Payroll ${run.run_code} FX clearing at settlement rate`, costCenterId: null,
              },
              {
                accountId: fxClearing, currencyCode: runCurrency, amountMinor: -amount,
                exchangeRate: payrollRate, baseAmountMinor: -carrying.baseAmountMinor, isFxPosition: false,
                memo: `Payroll ${run.run_code} FX clearing at carrying rate`, costCenterId: null,
              },
              {
                accountId: fxClearing, currencyCode: base.code, amountMinor: clearBase,
                exchangeRate: "1.000000", baseAmountMinor: clearBase, isFxPosition: false,
                memo: `Payroll ${run.run_code} realized FX clearing`, costCenterId: null,
              },
              {
                accountId: realizedFx, currencyCode: base.code, amountMinor: fxDelta,
                exchangeRate: "1.000000", baseAmountMinor: fxDelta, isFxPosition: false,
                memo: `Payroll ${run.run_code} realized FX gain/loss`, costCenterId: null,
              }
            );
          }
          const paymentId = randomUUID();
          const seq = await allocateSeq(tx, aeId, ctx.entity.site_code, "PAY");
          const paymentNumber = formatDocumentNumber("PAY", ctx.entity.site_code, seq);
          const je = await insertPayrollJournal(tx, {
            ctx, periodId: run.fiscal_period_id, date: payload.payment_date,
            description: `Payroll M28 payment ${paymentNumber}`,
            idem: `payroll-payment-je:${idempotencyKey}`, hash: requestHash, baseCode: base.code,
            lines: journalLines, now: nowUtcIso,
          });
          await tx.query(
            `INSERT INTO public.payments (
               id, accounting_entity_id, site_id, document_number, party_link_id, fiscal_period_id, payment_date,
               currency_code, exchange_rate, amount_minor, base_amount_minor, cash_account_id, bank_account_id,
               payment_method, external_reference, provider_confirmation_status, status, workflow_status, notes,
               idempotency_key, request_hash, version, entity_name_snapshot, legal_entity_id, legal_entity_name_snapshot,
               site_code_snapshot, site_name_snapshot, created_by_user_id, created_by_name, created_by_role, created_at_utc,
               updated_by_user_id, updated_by_name, updated_at_utc
             ) VALUES (
               $1,$2,$3,$4,NULL,$5,$6,$7,$8,$9::bigint,$10::bigint,$11,$12,$13,$14,'not_applicable',
               'draft','draft',NULL,$15,$16,1,$17,$18,$19,$20,$21,$22,$23,$24,$25,$22,$23,$25
             )`,
            [
              paymentId, aeId, ctx.entity.site_id, paymentNumber, run.fiscal_period_id, payload.payment_date,
              runCurrency, cash.normalizedRate, amount.toString(), cash.baseAmountMinor.toString(),
              payload.cash_account_id ?? null, payload.bank_account_id ?? null, payload.payment_method,
              payload.external_reference ?? null, idempotencyKey, requestHash, ctx.entity.accounting_entity_name,
              ctx.entity.legal_entity_id, ctx.entity.legal_entity_name, ctx.entity.site_code, ctx.entity.site_name,
              ctx.actor.user_id, ctx.actor.display_name, ctx.actor.role_code, nowUtcIso,
            ]
          );
          await tx.query(
            `INSERT INTO public.voucher_lines (
               accounting_entity_id, voucher_type, voucher_id, line_no, account_id, amount_minor, memo
             ) VALUES ($1,'payment',$2,1,$3,$4::bigint,$5)`,
            [aeId, paymentId, payableAccount, amount.toString(), `Payroll ${run.run_code} payable voucher`]
          );
          await tx.query(
            `UPDATE public.payments
             SET status = 'posted', workflow_status = 'posted', journal_entry_id = $3,
                 base_amount_minor = $4::bigint, version = version + 1,
                 updated_by_user_id = $5, updated_by_name = $6, updated_at_utc = $7
             WHERE accounting_entity_id = $1 AND id = $2`,
            [aeId, paymentId, je.id, cash.baseAmountMinor.toString(), ctx.actor.user_id, ctx.actor.display_name, nowUtcIso]
          );
          const disbursementId = randomUUID();
          await tx.query(
            `INSERT INTO public.payroll_disbursements (
               id, accounting_entity_id, payroll_run_id, payment_id, idempotency_key,
               currency_code, exchange_rate, amount_minor, base_amount_minor, journal_entry_id,
               created_by_user_id, created_at_utc
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::bigint,$9::bigint,$10,$11,$12)`,
            [
              disbursementId, aeId, runId, paymentId, idempotencyKey, runCurrency, cash.normalizedRate,
              amount.toString(), cash.baseAmountMinor.toString(), je.id, ctx.actor.user_id, nowUtcIso,
            ]
          );
          for (const allocation of allocations) {
            await tx.query(
              `INSERT INTO public.payroll_disbursement_allocations (
                 accounting_entity_id, disbursement_id, payroll_run_id, payroll_line_id, employee_id,
                 allocated_minor, created_by_user_id, created_at_utc
               ) VALUES ($1,$2,$3,$4,$5,$6::bigint,$7,$8)`,
              [aeId, disbursementId, runId, allocation.id, allocation.employeeId, allocation.amount.toString(), ctx.actor.user_id, nowUtcIso]
            );
          }
          await appendAudit(tx, {
            aeId, siteId: ctx.entity.site_id, actorUserId: ctx.actor.user_id, actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code, action: "payment.post", entityTable: "payments", entityId: paymentId,
            documentNumber: paymentNumber, summary: `Posted payroll M28 payment ${paymentNumber}`, requestId: meta.request_id,
          });
          await appendAudit(tx, {
            aeId, siteId: ctx.entity.site_id, actorUserId: ctx.actor.user_id, actorName: ctx.actor.display_name,
            actorRole: ctx.actor.role_code, action: "payroll_run.disburse", entityTable: "payroll_runs", entityId: runId,
            documentNumber: run.run_code, summary: `Disbursed ${amount.toString()} minor units from payroll ${run.run_code}`,
            requestId: meta.request_id,
          });
          const totalPaid = await tx.query<{ total: string }>(
            `SELECT COALESCE(SUM(allocated_minor),0)::text AS total
             FROM public.payroll_disbursement_allocations WHERE accounting_entity_id = $1 AND payroll_run_id = $2`,
            [aeId, runId]
          );
          const paid = totalPaid.rows[0]?.total ?? "0";
          const body = {
            ok: true as const, command_id: commandId, resource_id: runId, result_version: 2,
            operation_state: "CLOUD_POSTED" as const,
            data: {
              id: runId, payment_id: paymentId, payment_document_number: paymentNumber, journal_entry_id: je.id,
              disbursement_amount_minor: amount.toString(), paid_total_minor: paid,
              disbursement_status: getDisbursementStatus(String(run.net_total_minor), paid),
            }, meta,
          };
          await saveIdempotencyInTx(tx, aeId, idempotencyKey, requestHash, runId, body, ctx.actor.user_id);
          return { statusCode: 201 as const, body };
        }, ctx.actor.user_id);
      } catch (err) { handlePayrollError(err); }
    },
  };
}
