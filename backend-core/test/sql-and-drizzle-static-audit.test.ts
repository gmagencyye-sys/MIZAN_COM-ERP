import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const migrationsDir = resolve(__dirname, "../src/db/migrations");
const schemaPath = resolve(__dirname, "../src/db/schema.ts");

describe("PostgreSQL Forward-Only Migrations & Drizzle Schema Static Security Audit", () => {
  const sqlFiles = readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const combinedSql = sqlFiles.map((f) => readFileSync(resolve(migrationsDir, f), "utf8")).join("\n");
  const sqlWithoutComments = combinedSql
    .replace(/--[^\n]*/g, "")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  const drizzleSchema = readFileSync(schemaPath, "utf8");

  it("contains zero FLOAT / REAL / DOUBLE PRECISION columns in SQL migrations and Drizzle schema", () => {
    assert.equal(sqlFiles.length, 36);
    assert.ok(sqlFiles.includes("0036_e4_m39_rental_maintenance_records.sql"));
    assert.ok(sqlFiles.includes("0024_e3_commercial_financial_integrity.sql"));
    assert.ok(sqlFiles.includes("0025_m07_m14_m13_e3_final_closure.sql"));
    assert.ok(sqlFiles.includes("0026_e4_m35_m36_cost_centers_and_budgets.sql"));
    assert.ok(sqlFiles.includes("0027_e4_m37_m38_hr_employees_and_payroll.sql"));
    assert.ok(sqlFiles.includes("0028_e4_m39_rental_leases_and_contracts.sql"));
    assert.match(combinedSql, /CREATE TABLE public\.analytical_dimensions/);
    assert.match(combinedSql, /CREATE TABLE public\.budgets/);
    assert.match(combinedSql, /CREATE TABLE public\.quotation_revisions/);
    assert.match(combinedSql, /CREATE TABLE public\.quotation_lines/);
    assert.match(combinedSql, /CREATE TABLE public\.purchase_order_lines/);
    assert.match(combinedSql, /CREATE TABLE public\.recurring_template_runs/);
    assert.match(combinedSql, /CREATE TABLE public\.installment_m28_links/);
    assert.match(combinedSql, /CREATE TABLE public\.rental_installment_collections/);
    assert.match(combinedSql, /CREATE TABLE public\.rental_deposit_transactions/);
    assert.match(combinedSql, /QUOTATION_REVISION_IMMUTABLE/);
    assert.match(combinedSql, /QUOTATION_DOCUMENT_IMMUTABLE/);
    assert.match(combinedSql, /QUOTATION_LINES_FROZEN_AFTER_SENT/);
    assert.equal(/\b(FLOAT|FLOAT4|FLOAT8|REAL|DOUBLE\s+PRECISION|DOUBLE)\b/i.test(sqlWithoutComments), false);
    assert.equal(/\b(real|doublePrecision)\s*\(/.test(drizzleSchema), false);
    assert.match(combinedSql, /chk_item_batches_prod_expiry_dates/);
    assert.match(combinedSql, /chk_notification_prefs_security_alert_in_app_locked/);
  });

  it("enforces CON-09 three NOBYPASSRLS roles, ENABLE+FORCE RLS, REVOKE TRUNCATE, and pinned SECURITY DEFINER search_path", () => {
    assert.match(combinedSql, /CREATE ROLE mizan_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS/);
    assert.match(combinedSql, /CREATE ROLE mizan_internal NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS/);
    assert.match(combinedSql, /CREATE ROLE mizan_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS/);
    assert.match(combinedSql, /ENABLE ROW LEVEL SECURITY/);
    assert.match(combinedSql, /FORCE ROW LEVEL SECURITY/);
    assert.match(combinedSql, /p_rls_media_assets/);
    assert.match(combinedSql, /p_rls_principals_select/);
    assert.match(combinedSql, /p_rls_workspaces_select/);
    assert.match(combinedSql, /p_rls_workspace_memberships_select/);
    assert.match(combinedSql, /p_rls_accounting_entities/);
    assert.match(combinedSql, /p_rls_legal_entities/);
    assert.match(combinedSql, /p_rls_workspace_party_identities/);
    assert.match(combinedSql, /p_rls_onboarding_idempotency/);
    assert.match(combinedSql, /p_rls_universal_modules_registry_select/);
    assert.match(combinedSql, /p_rls_configuration_entries_select/);
    assert.match(combinedSql, /p_rls_quota_usage_ledger/);
    assert.match(combinedSql, /p_rls_registered_devices_select/);
    assert.match(combinedSql, /p_rls_journals/);
    assert.match(combinedSql, /actor_principal_id/);
    assert.match(combinedSql, /REVOKE TRUNCATE ON TABLE/);

    // Every SECURITY DEFINER function must pin search_path = pg_catalog, pg_temp
    const definerMatches = combinedSql.match(/SECURITY DEFINER/g) ?? [];
    const pinnedMatches = combinedSql.match(/SECURITY DEFINER\s+SET search_path = pg_catalog, pg_temp/g) ?? [];
    assert.ok(definerMatches.length >= 14);
    assert.equal(definerMatches.length, pinnedMatches.length, "Every SECURITY DEFINER function must pin search_path");
  });

  it("enforces Append-Only triggers (including AUD-04 exchange_rates, 0010 posted immutability, and 0011 child-line guards), DEFERRABLE balance check, btree_gist, concurrency guards, and security_invoker=true views", () => {
    assert.match(combinedSql, /trg_exchange_rates_append_only/);
    assert.match(combinedSql, /trg_journal_entries_append_only/);
    assert.match(combinedSql, /trg_postings_append_only/);
    assert.match(combinedSql, /trg_audit_logs_append_only/);
    assert.match(combinedSql, /trg_stock_movements_append_only/);
    assert.match(combinedSql, /trg_fx_revaluation_runs_append_only/);
    assert.match(combinedSql, /fn_enforce_posted_document_immutability/);
    assert.match(combinedSql, /fn_stamp_created_xid8/);
    assert.match(combinedSql, /BEFORE INSERT OR UPDATE OR DELETE ON public\.sales_invoice_lines/);
    assert.match(combinedSql, /BEFORE INSERT OR UPDATE OR DELETE ON public\.supplier_invoice_lines/);
    assert.match(combinedSql, /BEFORE INSERT OR UPDATE OR DELETE ON public\.voucher_lines/);
    assert.match(combinedSql, /BEFORE INSERT OR UPDATE OR DELETE ON public\.stock_count_lines/);
    assert.match(combinedSql, /BEFORE INSERT OR UPDATE OR DELETE ON public\.journal_draft_lines/);
    assert.match(combinedSql, /BEFORE INSERT OR UPDATE OR DELETE ON public\.payroll_lines/);
    assert.match(combinedSql, /BEFORE INSERT OR UPDATE OR DELETE ON public\.pos_orders/);
    assert.match(combinedSql, /trg_postings_block_late_insert/);
    assert.match(combinedSql, /trg_a_invoice_payment_allocations_parent_guard/);
    assert.match(combinedSql, /trg_a_goods_receipts_validate_reversal/);
    assert.match(combinedSql, /trg_a_payroll_runs_validate_reversal/);
    assert.match(combinedSql, /CHILD_LINE_REPARENT_FORBIDDEN/);
    assert.match(combinedSql, /ALLOCATION_REQUIRES_POSTED_INVOICE/);
    assert.match(combinedSql, /fn_convert_minor_to_base_numeric/);
    assert.match(combinedSql, /fn_checked_inventory_valuation_bigint/);
    assert.match(combinedSql, /BEFORE TRUNCATE/);
    assert.match(combinedSql, /trg_journal_entry_rules/);
    assert.match(combinedSql, /trg_stock_negative_balance/);
    assert.match(combinedSql, /fn_allocate_document_sequence/);
    assert.match(combinedSql, /fn_append_audit_log/);
    assert.match(combinedSql, /DEFERRABLE INITIALLY DEFERRED/);
    assert.match(combinedSql, /EXCLUDE USING gist/);
    assert.match(combinedSql, /WITH\s*\(\s*security_invoker\s*=\s*true\s*\)/);
  });

  it("mirrors M40 AE-composite foreign keys in Drizzle and includes M39 maintenance safeguards", () => {
    for (const name of [
      "fk_projects_ae_cost_center",
      "fk_projects_ae_party_link",
      "fk_projects_ae_manager_employee",
      "fk_projects_ae_currency",
      "fk_time_entries_ae_project",
      "fk_time_entries_ae_employee",
      "fk_time_entries_ae_currency",
    ]) {
      assert.match(drizzleSchema, new RegExp('name: "' + name + '"'));
      assert.match(combinedSql, new RegExp(name));
    }
    assert.match(drizzleSchema, /foreignColumns: \[projects\.accountingEntityId, projects\.id\]/);
    assert.match(drizzleSchema, /unique\("accounting_entity_party_links_accounting_entity_id_id_key"\)/);
    assert.match(drizzleSchema, /unique\("ledger_accounts_accounting_entity_id_id_key"\)/);
    assert.match(drizzleSchema, /export const rentalMaintenanceRecords = pgTable/);
    assert.match(combinedSql, /CREATE TABLE public\.rental_maintenance_records/);
    assert.match(combinedSql, /FORCE ROW LEVEL SECURITY/);
    assert.match(combinedSql, /RENTAL_MAINTENANCE_FINALIZED/);
    assert.match(combinedSql, /RENTAL_MAINTENANCE_IDENTITY_IMMUTABLE/);
  });

  it("includes Owner Decision 3 mandatory server attribution columns in core financial tables", () => {
    for (const col of [
      "document_number",
      "entity_name_snapshot",
      "legal_entity_name_snapshot",
      "site_code_snapshot",
      "created_by_user_id",
      "created_by_name",
      "created_at_utc",
      "updated_by_user_id",
      "updated_by_name",
      "updated_at_utc",
      "approved_by_user_id",
      "approved_by_name",
      "approved_at_utc",
    ]) {
      assert.ok(combinedSql.includes(col), `Missing mandatory attribution column '${col}' in SQL migrations`);
    }
  });
});
