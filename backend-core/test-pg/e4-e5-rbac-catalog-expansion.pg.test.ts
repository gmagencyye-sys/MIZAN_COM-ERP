import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_MIGRATIONS_DIR, runForwardOnlyMigrations } from "../src/db/pg-migrator.js";
import { createIsolatedDb } from "./isolated-db.js";

describe("PR #13 — E4/E5 RBAC registry alignment migration 0029", () => {
  it("applies the guarded 12-module permission crosswalk, updates M48 label, and is idempotent", async () => {
    const db = await createIsolatedDb("pr13_rbac_registry");
    try {
      const first = await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      assert.equal(first.length, 29);
      assert.equal(first[28]?.newlyApplied, true);

      const codes = ["M38", "M40", "M41", "M42", "M43", "M44", "M46", "M50", "M53", "M54", "M59", "M60", "M47", "M49"];
      const rows = await db.adminExec.query<{ module_code: string; required_read_permission: string }>(
        `SELECT module_code, required_read_permission
         FROM public.universal_modules_registry
         WHERE module_code = ANY($1::text[])
         ORDER BY module_code`,
        [codes]
      );
      assert.deepEqual(rows.rows, [
        { module_code: "M38", required_read_permission: "payroll_run.read" },
        { module_code: "M40", required_read_permission: "project.read" },
        { module_code: "M41", required_read_permission: "work_order.read" },
        { module_code: "M42", required_read_permission: "bom.read" },
        { module_code: "M43", required_read_permission: "production_order.read" },
        { module_code: "M44", required_read_permission: "booking.read" },
        { module_code: "M46", required_read_permission: "crm_lead.read" },
        { module_code: "M47", required_read_permission: "site.read" },
        { module_code: "M49", required_read_permission: "attachment.read" },
        { module_code: "M50", required_read_permission: "approval_workflow.read" },
        { module_code: "M53", required_read_permission: "custom_report.read" },
        { module_code: "M54", required_read_permission: "e_invoice.read" },
        { module_code: "M59", required_read_permission: "print_layout.read" },
        { module_code: "M60", required_read_permission: "printer_profile.read" },
      ]);

      const m48 = await db.adminExec.query<{ name_en: string; name_ar: string }>(
        `SELECT name_en, name_ar FROM public.universal_modules_registry WHERE module_code = 'M48'`
      );
      assert.deepEqual(m48.rows, [{ name_en: "Roles & Permissions", name_ar: "الأدوار والصلاحيات" }]);

      const second = await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      assert.equal(second.length, 29);
      assert.ok(second.every((migration) => migration.newlyApplied === false));
    } finally {
      await db.close();
    }
  });
});
