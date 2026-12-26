import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { DEFAULT_MIGRATIONS_DIR, runForwardOnlyMigrations } from "../src/db/pg-migrator.js";
import { canRunTwoConnectionPgTests, createIsolatedDb } from "./isolated-db.js";

describe("Wave E4 Slice 2 — M37 Employees + M38 Payroll / M28 PostgreSQL integrity", () => {
  it("applies Migration 0027, keeps 151 FORCE RLS tables, and remains forward-only/idempotent", async () => {
    const db = await createIsolatedDb("m37_m38_migration");
    try {
      const first = await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      assert.equal(first.length,  29);
      const rls = await db.adminExec.query<{ cnt: number }>(
        `SELECT count(*)::int AS cnt
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind = 'r'
           AND c.relrowsecurity = true AND c.relforcerowsecurity = true`
      );
      assert.equal(rls.rows[0]?.cnt, 151);

      const newTables = [
        "payroll_period_employee_claims",
        "payroll_disbursements",
        "payroll_disbursement_allocations",
      ];
      const rlsChecks = await db.adminExec.query<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(
        `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relname = ANY($1::text[]) ORDER BY c.relname`,
        [newTables]
      );
      assert.equal(rlsChecks.rows.length, 3);
      for (const row of rlsChecks.rows) {
        assert.equal(row.relrowsecurity, true);
        assert.equal(row.relforcerowsecurity, true);
      }

      const checks = await db.adminExec.query<{ conname: string; convalidated: boolean }>(
        `SELECT conname, convalidated FROM pg_constraint
         WHERE conname IN (
           'chk_payroll_lines_gross_equals_salary_and_allowances',
           'chk_payroll_lines_net_equals_gross_less_deductions'
         ) ORDER BY conname`
      );
      assert.equal(checks.rows.length, 2);
      assert.ok(checks.rows.every((row) => row.convalidated === false), "legacy algebra checks must be NOT VALID");

      const sql = readFileSync(DEFAULT_MIGRATIONS_DIR + "/0027_e4_m37_m38_hr_employees_and_payroll.sql", "utf8");
      assert.ok(sql.indexOf("SET cost_center_id = NULL") < sql.indexOf("ADD CONSTRAINT fk_employees_ae_cost_center"));
      assert.ok(sql.includes("CHECK (gross_minor = base_salary_minor + allowances_minor) NOT VALID"));
      assert.ok(sql.includes("CHECK (net_minor = gross_minor - deductions_minor) NOT VALID"));
      assert.ok(sql.includes("CREATE UNIQUE INDEX uq_payroll_period_employee_active_claim"));
      assert.ok(sql.includes("REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.payroll_disbursements"));
      assert.ok(sql.includes("REVOKE UPDATE, DELETE, TRUNCATE ON TABLE public.payroll_disbursement_allocations"));

      const second = await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      assert.equal(second.length,  29);
      assert.ok(second.every((m) => m.newlyApplied === false));
    } finally {
      await db.close();
    }
  });

  it("prevents duplicate employee-period payroll claims, permits release/reclaim, and preserves 0012 posted immutability", async () => {
    const db = await createIsolatedDb("m37_m38_claims");
    try {
      await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      const owner = randomUUID();
      const workspace = randomUUID();
      const ae = randomUUID();
      const site = randomUUID();
      const period = randomUUID();
      const employee = randomUUID();
      const runA = randomUUID();
      const runB = randomUUID();
      const runPosted = randomUUID();
      const linePosted = randomUUID();

      await db.adminExec.query(
        `INSERT INTO public.principals (id, firebase_uid, username, display_name, email, status)
         VALUES ($1, $2, 'payroll_owner', 'Payroll Owner', 'payroll-owner@mizan.test', 'active')`,
        [owner, `fb-payroll-${owner}`]
      );
      await db.adminExec.query(
        `INSERT INTO public.workspaces (
           id, workspace_type, display_name, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name
         ) VALUES ($1, 'organization', 'Payroll Workspace', $2, 'Payroll Owner', $2, 'Payroll Owner')`,
        [workspace, owner]
      );
      await db.adminExec.query(
        `INSERT INTO public.accounting_entities (
           id, workspace_id, entity_type, display_name, setup_state, base_currency_code,
           created_by_user_id, created_by_name, updated_by_user_id, updated_by_name
         ) VALUES ($1,$2,'business','Payroll Entity','configured','SAR',$3,'Payroll Owner',$3,'Payroll Owner')`,
        [ae, workspace, owner]
      );
      await db.adminExec.query(
        `INSERT INTO public.accounting_entity_memberships (accounting_entity_id, principal_id, role_code, status)
         VALUES ($1,$2,'owner','active')`,
        [ae, owner]
      );
      await db.adminExec.query(
        `INSERT INTO public.sites (id, accounting_entity_id, code, display_name, is_active)
         VALUES ($1,$2,'HQ','Head Office',true)`,
        [site, ae]
      );
      await db.adminExec.query(
        `INSERT INTO public.currencies (accounting_entity_id, code, name, symbol, minor_unit_scale, display_scale, is_base)
         VALUES ($1,'SAR','Saudi Riyal','SAR',2,2,true)`,
        [ae]
      );
      await db.adminExec.query(
        `INSERT INTO public.fiscal_periods (id, accounting_entity_id, code, name, start_date, end_date, status)
         VALUES ($1,$2,'2026-01','January 2026','2026-01-01','2026-01-31','open')`,
        [period, ae]
      );
      await db.adminExec.query(
        `INSERT INTO public.employees (
           id, accounting_entity_id, employee_code, full_name, currency_code, base_salary_minor, hire_date, status
         ) VALUES ($1,$2,'EMP-001','Payroll Employee','SAR',10000,'2025-01-01','active')`,
        [employee, ae]
      );
      const insertRun = async (id: string, code: string, status = "draft") => {
        await db.adminExec.query(
          `INSERT INTO public.payroll_runs (
             id, accounting_entity_id, fiscal_period_id, run_code, currency_code,
             gross_total_minor, deductions_total_minor, net_total_minor, status, created_by_user_id
           ) VALUES ($1,$2,$3,$4,'SAR',10000,0,10000,$5,$6)`,
          [id, ae, period, code, status, owner]
        );
      };
      await insertRun(runA, "PR-CLAIM-A");
      await insertRun(runB, "PR-CLAIM-B");
      await db.adminExec.query(
        `INSERT INTO public.payroll_lines (
           id, accounting_entity_id, payroll_run_id, employee_id, gross_minor, deductions_minor,
           net_minor, base_salary_minor, allowances_minor, is_active
         ) VALUES ($1,$2,$3,$4,10000,0,10000,10000,0,true)`,
        [randomUUID(), ae, runA, employee]
      );
      await db.adminExec.query(
        `INSERT INTO public.payroll_period_employee_claims (
           accounting_entity_id, fiscal_period_id, employee_id, payroll_run_id, is_active
         ) VALUES ($1,$2,$3,$4,true)`,
        [ae, period, employee, runA]
      );
      await assert.rejects(
        db.adminExec.query(
          `INSERT INTO public.payroll_period_employee_claims (
             accounting_entity_id, fiscal_period_id, employee_id, payroll_run_id, is_active
           ) VALUES ($1,$2,$3,$4,true)`,
          [ae, period, employee, runB]
        ),
        (error: unknown) => (error as { code?: string }).code === "23505"
      );
      await db.adminExec.query(
        `UPDATE public.payroll_period_employee_claims
         SET is_active = false, released_at_utc = now()
         WHERE accounting_entity_id = $1 AND payroll_run_id = $2 AND employee_id = $3`,
        [ae, runA, employee]
      );
      await db.adminExec.query(
        `INSERT INTO public.payroll_period_employee_claims (
           accounting_entity_id, fiscal_period_id, employee_id, payroll_run_id, is_active
         ) VALUES ($1,$2,$3,$4,true)`,
        [ae, period, employee, runB]
      );

      await insertRun(runPosted, "PR-POSTED");
      await db.adminExec.query(
        `INSERT INTO public.payroll_lines (
           id, accounting_entity_id, payroll_run_id, employee_id, gross_minor, deductions_minor,
           net_minor, base_salary_minor, allowances_minor, is_active
         ) VALUES ($1,$2,$3,$4,10000,0,10000,10000,0,true)`,
        [linePosted, ae, runPosted, employee]
      );
      await db.adminExec.query(
        `UPDATE public.payroll_runs SET status = 'posted' WHERE accounting_entity_id = $1 AND id = $2`,
        [ae, runPosted]
      );
      await assert.rejects(
        db.adminExec.query(
          `UPDATE public.payroll_runs SET status = 'cancelled' WHERE accounting_entity_id = $1 AND id = $2`,
          [ae, runPosted]
        ),
        (error: unknown) => String((error as Error).message).includes("POSTED_DOCUMENT_IMMUTABLE")
      );
      await assert.rejects(
        db.adminExec.query(
          `UPDATE public.payroll_lines SET net_minor = 9000 WHERE accounting_entity_id = $1 AND id = $2`,
          [ae, linePosted]
        ),
        (error: unknown) => String((error as Error).message).includes("POSTED_DOCUMENT_IMMUTABLE")
      );
      await assert.rejects(
        db.adminExec.query(
          `DELETE FROM public.payroll_lines WHERE accounting_entity_id = $1 AND id = $2`,
          [ae, linePosted]
        ),
        (error: unknown) => String((error as Error).message).includes("POSTED_DOCUMENT_IMMUTABLE")
      );
    } finally {
      await db.close();
    }
  });

  it("serializes concurrent employee-period claims on two independent PostgreSQL connections", { skip: !canRunTwoConnectionPgTests() }, async () => {
    const db = await createIsolatedDb("m37_m38_two_conn", { maxPoolSize: 4 });
    assert.ok(db.pool, "Two-connection claim race requires a TCP PostgreSQL pool.");
    let first: import("pg").PoolClient | undefined;
    let second: import("pg").PoolClient | undefined;
    try {
      await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      const owner = randomUUID();
      const workspace = randomUUID();
      const ae = randomUUID();
      const period = randomUUID();
      const employee = randomUUID();
      const runA = randomUUID();
      const runB = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.principals (id, firebase_uid, username, display_name, email)
         VALUES ($1,$2,'race_owner','Race Owner','race-owner@mizan.test')`,
        [owner, `fb-race-${owner}`]
      );
      await db.adminExec.query(
        `INSERT INTO public.workspaces (id, workspace_type, display_name, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
         VALUES ($1,'organization','Race Workspace',$2,'Race Owner',$2,'Race Owner')`,
        [workspace, owner]
      );
      await db.adminExec.query(
        `INSERT INTO public.accounting_entities (
           id, workspace_id, entity_type, display_name, setup_state, base_currency_code,
           created_by_user_id, created_by_name, updated_by_user_id, updated_by_name
         ) VALUES ($1,$2,'business','Race Entity','configured','SAR',$3,'Race Owner',$3,'Race Owner')`,
        [ae, workspace, owner]
      );
      await db.adminExec.query(
        `INSERT INTO public.currencies (accounting_entity_id, code, name, symbol, minor_unit_scale, display_scale, is_base)
         VALUES ($1,'SAR','Saudi Riyal','SAR',2,2,true)`,
        [ae]
      );
      await db.adminExec.query(
        `INSERT INTO public.fiscal_periods (id, accounting_entity_id, code, name, start_date, end_date, status)
         VALUES ($1,$2,'2026-01','January 2026','2026-01-01','2026-01-31','open')`,
        [period, ae]
      );
      await db.adminExec.query(
        `INSERT INTO public.employees (id, accounting_entity_id, employee_code, full_name, currency_code, base_salary_minor, hire_date)
         VALUES ($1,$2,'EMP-RACE','Race Employee','SAR',10000,'2025-01-01')`,
        [employee, ae]
      );
      for (const [id, code] of [[runA, "RACE-A"], [runB, "RACE-B"]] as const) {
        await db.adminExec.query(
          `INSERT INTO public.payroll_runs (
             id, accounting_entity_id, fiscal_period_id, run_code, currency_code,
             gross_total_minor, deductions_total_minor, net_total_minor, status, created_by_user_id
           ) VALUES ($1,$2,$3,$4,'SAR',10000,0,10000,'draft',$5)`,
          [id, ae, period, code, owner]
        );
      }
      first = await db.pool.connect();
      second = await db.pool.connect();
      await first.query("BEGIN");
      await second.query("BEGIN");
      await first.query(
        `INSERT INTO public.payroll_period_employee_claims (accounting_entity_id, fiscal_period_id, employee_id, payroll_run_id)
         VALUES ($1,$2,$3,$4)`,
        [ae, period, employee, runA]
      );
      const secondInsert = second.query(
        `INSERT INTO public.payroll_period_employee_claims (accounting_entity_id, fiscal_period_id, employee_id, payroll_run_id)
         VALUES ($1,$2,$3,$4)`,
        [ae, period, employee, runB]
      ).then(() => null, (error: unknown) => error);
      await new Promise<void>((resolve) => setTimeout(resolve, 20));
      await first.query("COMMIT");
      const error = await secondInsert;
      assert.ok(error, "second independent connection must lose the unique-index race");
      assert.equal((error as { code?: string }).code, "23505");
      await second.query("ROLLBACK");
    } finally {
      if (first) first.release();
      if (second) second.release();
      await db.close();
    }
  });
});
