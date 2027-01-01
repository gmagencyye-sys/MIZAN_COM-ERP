import assert from "node:assert/strict";
import { createDecipheriv, createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import { computeCanonicalRequestHash } from "../src/contracts/canonical-hash.js";
import { WorkOrderSummarySchema } from "../src/contracts/work-orders-schemas.js";
import {
  DEFAULT_MIGRATIONS_DIR,
  listMigrationFiles,
  runForwardOnlyMigrations,
  type SqlExecutor,
} from "../src/db/pg-migrator.js";
import {
  createPgMembershipStore,
  createPgPersistencePort,
} from "../src/db/pg-repository.js";
import { createMizanBackendApp } from "../src/http/app.js";
import type { TokenVerifier, VerifiedTokenClaims } from "../src/security/trusted-context.js";
import {
  canRunTwoConnectionPgTests,
  createIsolatedDb as createSharedIsolatedDb,
} from "./isolated-db.js";
import { assertRecoveryClassification, assertRecoveryContract } from "./idempotency-recovery-helper.js";

const createIsolatedDb = (label: string) =>
  createSharedIsolatedDb("e4_m41", label, { ensureRolesOnPglite: true, maxPoolSize: 10 });

function createMapTokenVerifier(claimsMap: Record<string, VerifiedTokenClaims>): TokenVerifier {
  return {
    async verifyBearerToken(token: string) {
      const hit = claimsMap[token];
      if (!hit) throw new Error("UNKNOWN_TEST_TOKEN");
      return hit;
    },
  };
}

async function sendSignedCommand(params: {
  app: ReturnType<typeof createMizanBackendApp>;
  method: "POST" | "PATCH";
  aeId: string;
  subPath: string;
  token: string;
  payload: unknown;
  idemKey?: string;
  overrideHash?: string;
}) {
  const path = `/api/v1/entities/${params.aeId}${params.subPath}`;
  const { requestHash } = computeCanonicalRequestHash({
    method: params.method,
    path,
    accountingEntityId: params.aeId,
    payload: params.payload,
  });
  const res = await params.app.request(path, {
    method: params.method,
    headers: {
      Authorization: `Bearer ${params.token}`,
      "Content-Type": "application/json",
      "Idempotency-Key": params.idemKey ?? `idem-${randomUUID()}`,
      "X-Request-Hash": params.overrideHash ?? requestHash,
    },
    body: JSON.stringify({
      command_id: randomUUID(),
      execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL",
      schema_version: 1,
      payload: params.payload,
    }),
  });
  const text = await res.text();
  return { status: res.status, json: JSON.parse(text) as Record<string, unknown> };
}

function decryptM56BackupRow(
  aeId: string,
  row: { iv_b64: string; auth_tag_b64: string; ciphertext_b64: string }
): Record<string, unknown> {
  const configured = process.env["MIZAN_BACKUP_ENC_KEY"]?.trim();
  const key = createHash("sha256")
    .update(configured && configured.length > 0 ? configured : "mizan-e3-isolated-test-backup-key-v1", "utf8")
    .digest();
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(row.iv_b64, "base64"));
  decipher.setAAD(Buffer.from(aeId, "utf8"));
  decipher.setAuthTag(Buffer.from(row.auth_tag_b64, "base64"));
  const utf8 = Buffer.concat([
    decipher.update(Buffer.from(row.ciphertext_b64, "base64")),
    decipher.final(),
  ]).toString("utf8");
  return JSON.parse(utf8) as Record<string, unknown>;
}

async function seedM41World(adminExec: SqlExecutor) {
  const ownerA = randomUUID();
  const adminA = randomUUID();
  const acctA = randomUUID();
  const operA = randomUUID();
  const viewA = randomUUID();
  const ownerB = randomUUID();

  const wsA = randomUUID();
  const wsB = randomUUID();
  const aeA = randomUUID();
  const aeB = randomUUID();
  const siteA = randomUUID();
  const siteInactiveA = randomUUID();
  const siteB = randomUUID();

  const ccA = randomUUID();
  const ccInactiveA = randomUUID();
  const ccB = randomUUID();

  const empA1 = randomUUID();
  const empAInactive = randomUUID();
  const empB1 = randomUUID();

  const assetActiveA = randomUUID();
  const assetDraftA = randomUUID();
  const assetDisposedA = randomUUID();
  const assetActiveB = randomUUID();

  const projectActiveA = randomUUID();
  const projectCancelledA = randomUUID();
  const projectActiveB = randomUUID();

  await adminExec.query(
    `INSERT INTO public.principals (id, firebase_uid, username, display_name, email, status)
     VALUES
       ($1, 'fb-m41-owner-a', 'm41_owner_a', 'M41 Owner A', 'owner.a@mizan.test', 'active'),
       ($2, 'fb-m41-admin-a', 'm41_admin_a', 'M41 Admin A', 'admin.a@mizan.test', 'active'),
       ($3, 'fb-m41-acct-a',  'm41_acct_a',  'M41 Accountant A', 'acct.a@mizan.test', 'active'),
       ($4, 'fb-m41-op-a',    'm41_op_a',    'M41 Operator A', 'op.a@mizan.test', 'active'),
       ($5, 'fb-m41-view-a',  'm41_view_a',  'M41 Viewer A', 'view.a@mizan.test', 'active'),
       ($6, 'fb-m41-owner-b', 'm41_owner_b', 'M41 Owner B', 'owner.b@mizan.test', 'active')`,
    [ownerA, adminA, acctA, operA, viewA, ownerB]
  );

  await adminExec.query(
    `INSERT INTO public.workspaces (id, workspace_type, display_name, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
     VALUES
       ($1, 'organization', 'M41 WS A', $3, 'M41 Owner A', $3, 'M41 Owner A'),
       ($2, 'organization', 'M41 WS B', $4, 'M41 Owner B', $4, 'M41 Owner B')`,
    [wsA, wsB, ownerA, ownerB]
  );

  await adminExec.query(
    `INSERT INTO public.accounting_entities (id, workspace_id, entity_type, display_name, setup_state, base_currency_code, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
     VALUES
       ($1, $3, 'business', 'M41 Alpha Facilities', 'configured', 'SAR', $5, 'M41 Owner A', $5, 'M41 Owner A'),
       ($2, $4, 'business', 'M41 Beta Facilities',  'configured', 'SAR', $6, 'M41 Owner B', $6, 'M41 Owner B')`,
    [aeA, aeB, wsA, wsB, ownerA, ownerB]
  );

  await adminExec.query(
    `INSERT INTO public.accounting_entity_memberships (accounting_entity_id, principal_id, role_code, status)
     VALUES
       ($1, $3, 'owner', 'active'),
       ($1, $4, 'admin', 'active'),
       ($1, $5, 'accountant', 'active'),
       ($1, $6, 'operator', 'active'),
       ($1, $7, 'viewer', 'active'),
       ($2, $8, 'owner', 'active')`,
    [aeA, aeB, ownerA, adminA, acctA, operA, viewA, ownerB]
  );

  await adminExec.query(
    `INSERT INTO public.sites (id, accounting_entity_id, code, display_name, is_active)
     VALUES
       ($1, $4, 'HQ', 'HQ Site A', true),
       ($2, $4, 'OLD', 'Closed Site A', false),
       ($3, $5, 'HQ', 'HQ Site B', true)`,
    [siteA, siteInactiveA, siteB, aeA, aeB]
  );

  await adminExec.query(
    `INSERT INTO public.currencies (accounting_entity_id, code, name, symbol, minor_unit_scale, display_scale, is_base)
     VALUES
       ($1, 'SAR', 'Saudi Riyal', 'SAR', 2, 2, true),
       ($1, 'USD', 'US Dollar', 'USD', 2, 2, false),
       ($2, 'SAR', 'Saudi Riyal', 'SAR', 2, 2, true)`,
    [aeA, aeB]
  );

  await adminExec.query(
    `INSERT INTO public.cost_centers (id, accounting_entity_id, code, name, is_active)
     VALUES
       ($1, $4, 'CC-MAINT', 'Maintenance Ops', true),
       ($2, $4, 'CC-OLD', 'Retired Cost Center', false),
       ($3, $5, 'CC-B', 'Beta Cost Center', true)`,
    [ccA, ccInactiveA, ccB, aeA, aeB]
  );

  await adminExec.query(
    `INSERT INTO public.employees (
       id, accounting_entity_id, employee_code, full_name, cost_center_id,
       currency_code, base_salary_minor, allowances_minor, deductions_minor, hire_date, status
     )
     VALUES
       ($1, $4, 'EMP-M01', 'Tariq Technician', $6, 'SAR', 950000, 150000, 25000, '2026-01-01', 'active'),
       ($2, $4, 'EMP-M02', 'Nadia Inactive', $6, 'SAR', 800000, 0, 0, '2026-01-01', 'terminated'),
       ($3, $5, 'EMP-B01', 'Beta Tech', NULL, 'SAR', 700000, 0, 0, '2026-01-01', 'active')`,
    [empA1, empAInactive, empB1, aeA, aeB, ccA]
  );

  await adminExec.query(
    `INSERT INTO public.fixed_assets (
       id, accounting_entity_id, asset_code, name, acquisition_date, currency_code,
       acquisition_cost_minor, salvage_value_minor, useful_life_months, status, created_by_user_id
     )
     VALUES
       ($1, $5, 'FA-GEN-01', 'Diesel Generator 500kVA', '2026-01-15', 'SAR', 5000000, 500000, 120, 'active', $7),
       ($2, $5, 'FA-DRF-02', 'Draft Chiller', '2026-02-01', 'SAR', 2000000, 0, 60, 'draft', $7),
       ($3, $5, 'FA-DSP-03', 'Disposed Pump', '2025-01-01', 'SAR', 1000000, 0, 48, 'disposed', $7),
       ($4, $6, 'FA-B-01', 'Beta Compressor', '2026-01-15', 'SAR', 3000000, 0, 60, 'active', $8)`,
    [assetActiveA, assetDraftA, assetDisposedA, assetActiveB, aeA, aeB, ownerA, ownerB]
  );

  await adminExec.query(
    `INSERT INTO public.projects (
       id, accounting_entity_id, project_code, name, currency_code, budget_minor, status, created_by_user_id, updated_by_user_id
     )
     VALUES
       ($1, $4, 'PRJ-A1', 'Plant Overhaul', 'SAR', 1000000, 'active', $6, $6),
       ($2, $4, 'PRJ-A2', 'Cancelled Project', 'SAR', 500000, 'cancelled', $6, $6),
       ($3, $5, 'PRJ-B1', 'Beta Project', 'SAR', 500000, 'active', $7, $7)`,
    [projectActiveA, projectCancelledA, projectActiveB, aeA, aeB, ownerA, ownerB]
  );

  const tokenVerifier = createMapTokenVerifier({
    "tok-m41-owner-a": { firebaseUid: "fb-m41-owner-a", email: "owner.a@mizan.test", emailVerified: true, signInProvider: "password" },
    "tok-m41-admin-a": { firebaseUid: "fb-m41-admin-a", email: "admin.a@mizan.test", emailVerified: true, signInProvider: "password" },
    "tok-m41-acct-a":  { firebaseUid: "fb-m41-acct-a",  email: "acct.a@mizan.test",  emailVerified: true, signInProvider: "password" },
    "tok-m41-op-a":    { firebaseUid: "fb-m41-op-a",    email: "op.a@mizan.test",    emailVerified: true, signInProvider: "password" },
    "tok-m41-view-a":  { firebaseUid: "fb-m41-view-a",  email: "view.a@mizan.test",  emailVerified: true, signInProvider: "password" },
    "tok-m41-owner-b": { firebaseUid: "fb-m41-owner-b", email: "owner.b@mizan.test", emailVerified: true, signInProvider: "password" },
  });

  return {
    ownerA,
    adminA,
    operA,
    viewA,
    aeA,
    aeB,
    siteA,
    siteInactiveA,
    siteB,
    ccA,
    ccInactiveA,
    ccB,
    empA1,
    empAInactive,
    empB1,
    assetActiveA,
    assetDraftA,
    assetDisposedA,
    assetActiveB,
    projectActiveA,
    projectCancelledA,
    projectActiveB,
    tokenVerifier,
  };
}

describe("PR #15 — Wave E4 Slice 5: M41 Work Orders & Maintenance (PostgreSQL + REST)", () => {
  it("applies the complete 39-migration chain idempotently, updates M41 registry, preserves 152 FORCE RLS, and enforces Fail-Closed 0031 pre-checks", async () => {
    const db = await createIsolatedDb("mig31");
    try {
      const allFiles = listMigrationFiles(DEFAULT_MIGRATIONS_DIR);
      assert.equal(allFiles.length, 43);
      const first = await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      assert.equal(first.length, 43);
      const second = await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      assert.equal(second.length, 43);
      assert.ok(second.every((m) => !m.newlyApplied));

      const rlsRes = await db.adminExec.query<{ cnt: string }>(
        `SELECT count(*)::text AS cnt
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity = true AND c.relforcerowsecurity = true`
      );
      assert.equal(Number(rlsRes.rows[0]?.cnt), 152);

      const regRes = await db.adminExec.query<{
        required_read_permission: string;
        dependencies: unknown;
        is_implemented: boolean;
      }>(
        `SELECT required_read_permission, dependencies, is_implemented
         FROM public.universal_modules_registry WHERE module_code = 'M41'`
      );
      assert.equal(regRes.rows[0]?.required_read_permission, "work_order.read");
      assert.deepEqual(regRes.rows[0]?.dependencies, ["M32", "M37"]);
      assert.equal(regRes.rows[0]?.is_implemented, true);

      // Verify static Fail-Closed DO block exists in 0031
      const sql0031 = readFileSync(
        resolve(DEFAULT_MIGRATIONS_DIR, "0031_e4_m41_work_orders_maintenance.sql"),
        "utf8"
      );
      assert.ok(sql0031.includes("RAISE EXCEPTION 'M41_LEGACY_WORK_ORDER_INTEGRITY_INVALID"));
      assert.ok(sql0031.includes("RAISE EXCEPTION 'M41_REGISTRY_PRECONDITION_FAILED"));
    } finally {
      await db.close();
    }

    // Dynamic fail-closed precheck test: bad legacy row in work_orders aborts 0031
    const failDb = await createIsolatedDb("fail_0031");
    try {
      const files0030 = listMigrationFiles(DEFAULT_MIGRATIONS_DIR).slice(0, 30);
      const execSql = failDb.adminExec.exec;
      if (!execSql) throw new Error("SqlExecutor.exec is required");
      for (const f of files0030) {
        const sql = readFileSync(resolve(DEFAULT_MIGRATIONS_DIR, f), "utf8");
        await execSql(sql);
      }
      const pId = randomUUID();
      const wsId = randomUUID();
      const aeId = randomUUID();
      await failDb.adminExec.query(
        `INSERT INTO public.principals (id, firebase_uid, username, display_name, email, status)
         VALUES ($1, 'fb-bad', 'bad_user', 'Bad User', 'bad@mizan.test', 'active')`,
        [pId]
      );
      await failDb.adminExec.query(
        `INSERT INTO public.workspaces (id, workspace_type, display_name, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
         VALUES ($1, 'organization', 'Bad WS', $2, 'Bad User', $2, 'Bad User')`,
        [wsId, pId]
      );
      await failDb.adminExec.query(
        `INSERT INTO public.accounting_entities (id, workspace_id, entity_type, display_name, setup_state, base_currency_code, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
         VALUES ($1, $2, 'business', 'Bad AE', 'configured', 'SAR', $3, 'Bad User', $3, 'Bad User')`,
        [aeId, wsId, pId]
      );
      // Insert work_order with unregistered currency_code 'XYZ'
      await failDb.adminExec.query(
        `INSERT INTO public.work_orders (accounting_entity_id, work_order_number, title, scheduled_date, estimated_cost_minor, currency_code, status)
         VALUES ($1, 'WO-BAD-1', 'Bad Currency', '2026-05-01', 100, 'XYZ', 'open')`,
        [aeId]
      );
      const sql0031 = readFileSync(
        resolve(DEFAULT_MIGRATIONS_DIR, "0031_e4_m41_work_orders_maintenance.sql"),
        "utf8"
      );
      await assert.rejects(
        () => execSql(sql0031),
        /M41_LEGACY_WORK_ORDER_INTEGRITY_INVALID/
      );
    } finally {
      await failDb.close();
    }
  });

  it("verifies M41 backend/REST/PostgreSQL slice: lifecycle, AUD-09 variance, SQL freeze, RBAC 5 roles, cost redaction, tenant isolation, M56 snapshot, and 0 reconciliations", async () => {
    const db = await createIsolatedDb("full_cycle");
    try {
      await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      const w = await seedM41World(db.adminExec);
      const assertZeroReconciliations = async () => db.runner.withTransaction(async (tx) => {
        await tx.query("SELECT set_config('app.accounting_entity_id', $1, true)", [w.aeA]);
        for (const view of ["v_reconciliation_ar", "v_reconciliation_ap", "v_reconciliation_inventory", "v_reconciliation_cash", "v_reconciliation_fixed_assets"]) {
          const rows = (await tx.query<{ variance_minor: string }>(`SELECT variance_minor::text FROM public.${view}`)).rows;
          assert.ok(rows.length > 0, `${view} must return reconciliation rows`);
          assert.ok(rows.every((row) => row.variance_minor === "0"), `${view} must remain 0.00`);
        }
      });
      const app = createMizanBackendApp({
        tokenVerifier: w.tokenVerifier,
        membershipStore: createPgMembershipStore(db.runner),
        persistence: createPgPersistencePort(db.runner),
      });

      // 1. RBAC on lookup-options: viewer & accountant -> 403; operator -> 200 (minimal safe fields only)
      const viewLookup = await app.request(`/api/v1/entities/${w.aeA}/work-orders/lookup-options`, {
        headers: { Authorization: "Bearer tok-m41-view-a" },
      });
      assert.equal(viewLookup.status, 403);

      const acctLookup = await app.request(`/api/v1/entities/${w.aeA}/work-orders/lookup-options`, {
        headers: { Authorization: "Bearer tok-m41-acct-a" },
      });
      assert.equal(acctLookup.status, 403);

      const opLookup = await app.request(`/api/v1/entities/${w.aeA}/work-orders/lookup-options`, {
        headers: { Authorization: "Bearer tok-m41-op-a" },
      });
      assert.equal(opLookup.status, 200);
      const lookupBody = (await opLookup.json()) as {
        data: {
          employees: Record<string, unknown>[];
          fixed_assets: Record<string, unknown>[];
          cost_centers: Record<string, unknown>[];
        };
      };
      assert.equal(lookupBody.data.employees.length, 1);
      assert.equal(lookupBody.data.employees[0]?.["employee_code"], "EMP-M01");
      assert.equal("base_salary_minor" in (lookupBody.data.employees[0] ?? {}), false);
      assert.equal(lookupBody.data.fixed_assets.length, 1);
      assert.equal(lookupBody.data.fixed_assets[0]?.["asset_code"], "FA-GEN-01");
      assert.equal("acquisition_cost_minor" in (lookupBody.data.fixed_assets[0] ?? {}), false);
      assert.equal(lookupBody.data.cost_centers.length, 1);
      assert.equal(lookupBody.data.cost_centers[0]?.["code"], "CC-MAINT");

      // 2. Reject ineligible links (draft/disposed fixed asset, inactive employee, inactive cost center, inactive site, cancelled project, cross-AE refs)
      for (const badPayload of [
        { work_order_number: "WO-BAD-FA1", title: "T", scheduled_date: "2026-05-01", currency_code: "SAR", fixed_asset_id: w.assetDraftA },
        { work_order_number: "WO-BAD-FA2", title: "T", scheduled_date: "2026-05-01", currency_code: "SAR", fixed_asset_id: w.assetDisposedA },
        { work_order_number: "WO-BAD-EMP", title: "T", scheduled_date: "2026-05-01", currency_code: "SAR", assigned_employee_id: w.empAInactive },
        { work_order_number: "WO-BAD-CC", title: "T", scheduled_date: "2026-05-01", currency_code: "SAR", cost_center_id: w.ccInactiveA },
        { work_order_number: "WO-BAD-SITE", title: "T", scheduled_date: "2026-05-01", currency_code: "SAR", site_id: w.siteInactiveA },
        { work_order_number: "WO-BAD-PRJ", title: "T", scheduled_date: "2026-05-01", currency_code: "SAR", project_id: w.projectCancelledA },
      ]) {
        const badRes = await sendSignedCommand({
          app,
          method: "POST",
          aeId: w.aeA,
          subPath: "/work-orders",
          token: "tok-m41-op-a",
          payload: badPayload,
        });
        assert.equal(badRes.status, 409, `Expected 409 for ${badPayload.work_order_number}`);
      }

      // Cross-AE references rejected with 422
      for (const crossPayload of [
        { work_order_number: "WO-X-FA", title: "T", scheduled_date: "2026-05-01", currency_code: "SAR", fixed_asset_id: w.assetActiveB },
        { work_order_number: "WO-X-EMP", title: "T", scheduled_date: "2026-05-01", currency_code: "SAR", assigned_employee_id: w.empB1 },
        { work_order_number: "WO-X-CC", title: "T", scheduled_date: "2026-05-01", currency_code: "SAR", cost_center_id: w.ccB },
        { work_order_number: "WO-X-SITE", title: "T", scheduled_date: "2026-05-01", currency_code: "SAR", site_id: w.siteB },
        { work_order_number: "WO-X-PRJ", title: "T", scheduled_date: "2026-05-01", currency_code: "SAR", project_id: w.projectActiveB },
        { work_order_number: "WO-X-CUR", title: "T", scheduled_date: "2026-05-01", currency_code: "EUR" },
      ]) {
        const crossRes = await sendSignedCommand({
          app,
          method: "POST",
          aeId: w.aeA,
          subPath: "/work-orders",
          token: "tok-m41-op-a",
          payload: crossPayload,
        });
        assert.equal(crossRes.status, 422, `Expected 422 for ${crossPayload.work_order_number}`);
      }

      // Snapshot financial, inventory-movement and M28 cash-payment tables before the M41 lifecycle.
      // Names are confirmed in backend-core/src/db/schema.ts: journal_entries, postings,
      // item_batch_movements and payments (M28 Cash Receipts & Payments).
      const sideEffectsBeforeResult = await db.adminExec.query<{ journal_entries: string; postings: string; item_batch_movements: string; payments: string; }>(`SELECT
        (SELECT count(*)::text FROM public.journal_entries) AS journal_entries,
        (SELECT count(*)::text FROM public.postings) AS postings,
        (SELECT count(*)::text FROM public.item_batch_movements) AS item_batch_movements,
        (SELECT count(*)::text FROM public.payments) AS payments`);
      const sideEffectsBefore = sideEffectsBeforeResult.rows[0];
      assert.ok(sideEffectsBefore, "Before counts must be captured before M41 starts");

      // 3. Operator is denied a non-zero estimate; owner creates WO-001 for field execution by operator.
      const createIdem = `idem-create-${randomUUID()}`;
      const createPayload = {
        work_order_number: "WO-2026-001",
        title: "Generator 500kVA Overhaul",
        work_order_type: "preventive",
        priority: "high",
        description: "Annual preventive maintenance",
        scheduled_date: "2026-05-10",
        currency_code: "SAR",
        estimated_cost_minor: "12000",
        project_id: w.projectActiveA,
        fixed_asset_id: w.assetActiveA,
        cost_center_id: w.ccA,
        site_id: w.siteA,
      };
      const operatorCostCreate = await sendSignedCommand({
        app, method: "POST", aeId: w.aeA, subPath: "/work-orders", token: "tok-m41-op-a",
        payload: { ...createPayload, work_order_number: "WO-2026-OP-COST-REJECT" },
      });
      assert.equal(operatorCostCreate.status, 403, "operator cannot create a non-zero estimated cost without report.cost_margin.read");
      const deniedCreateCount = await db.adminExec.query<{ cnt: string }>(
        `SELECT count(*)::text AS cnt FROM public.work_orders WHERE accounting_entity_id = $1 AND work_order_number = 'WO-2026-OP-COST-REJECT'`,
        [w.aeA]
      );
      assert.equal(deniedCreateCount.rows[0]?.cnt, "0", "403 create must not write a work order");

      const createRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/work-orders",
        token: "tok-m41-owner-a",
        payload: createPayload,
        idemKey: createIdem,
      });
      assert.equal(createRes.status, 201);
      const wo1 = (createRes.json["data"] as { work_order: Record<string, unknown> }).work_order;
      const wo1Id = String(wo1["id"]);
      assert.equal(wo1["status"], "open");
      assert.equal(wo1["estimated_cost_minor"], "12000");
      assert.equal(wo1["actual_cost_minor"], null);
      assert.equal(wo1["cost_variance_minor"], null);

      // Idempotency replay returns 200; hash mismatch returns 422
      const replayRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/work-orders",
        token: "tok-m41-owner-a",
        payload: createPayload,
        idemKey: createIdem,
      });
      assert.equal(replayRes.status, 200);

      const badHashRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/work-orders",
        token: "tok-m41-owner-a",
        payload: createPayload,
        idemKey: createIdem,
        overrideHash: "0".repeat(64),
      });
      assert.equal(badHashRes.status, 422);

      // Duplicate work_order_number -> 409
      const dupNumRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/work-orders",
        token: "tok-m41-owner-a",
        payload: createPayload,
      });
      assert.equal(dupNumRes.status, 409);

      // 4. Assign (keeps status = 'open'), Start (-> 'in_progress'), Complete (actual_cost_minor = "13500" -> variance "+1500")
      const assignRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/work-orders/${wo1Id}/assign`,
        token: "tok-m41-op-a",
        payload: { employee_id: w.empA1 },
      });
      assert.equal(assignRes.status, 200);
      assert.equal((assignRes.json["data"] as { work_order: Record<string, unknown> }).work_order["status"], "open");
      assert.equal(
        (assignRes.json["data"] as { work_order: Record<string, unknown> }).work_order["assigned_employee_id"],
        w.empA1
      );

      const startRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/work-orders/${wo1Id}/start`,
        token: "tok-m41-op-a",
        payload: {},
      });
      assert.equal(startRes.status, 200);
      assert.equal(
        (startRes.json["data"] as { work_order: Record<string, unknown> }).work_order["status"],
        "in_progress"
      );

      const deniedFieldCost = await sendSignedCommand({
        app, method: "POST", aeId: w.aeA, subPath: `/work-orders/${wo1Id}/complete`,
        token: "tok-m41-op-a", payload: { actual_cost_minor: "13500", completion_notes: "Must be denied." },
      });
      assert.equal(deniedFieldCost.status, 403, "operator field completion cannot submit financial actuals");

      const deniedPatchEstimated = await sendSignedCommand({
        app, method: "PATCH", aeId: w.aeA, subPath: `/work-orders/${wo1Id}`,
        token: "tok-m41-op-a", payload: { estimated_cost_minor: "13000" },
      });
      assert.equal(deniedPatchEstimated.status, 403);
      const deniedPatchActual = await sendSignedCommand({
        app, method: "PATCH", aeId: w.aeA, subPath: `/work-orders/${wo1Id}`,
        token: "tok-m41-op-a", payload: { actual_cost_minor: "100" },
      });
      assert.equal(deniedPatchActual.status, 403);

      const completeRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/work-orders/${wo1Id}/complete`,
        token: "tok-m41-op-a",
        payload: { completion_notes: "Filters & oil replaced." },
      });
      assert.equal(completeRes.status, 200);
      const fieldCompleted = (completeRes.json["data"] as { work_order: Record<string, unknown> }).work_order;
      assert.equal(fieldCompleted["status"], "completed");
      assert.equal(fieldCompleted["actual_cost_minor"], null, "field completion leaves actual cost unknown");

      const deniedPrice = await sendSignedCommand({
        app, method: "POST", aeId: w.aeA, subPath: `/work-orders/${wo1Id}/actual-cost`,
        token: "tok-m41-op-a", payload: { actual_cost_minor: "13500" },
      });
      assert.equal(deniedPrice.status, 403, "operator cannot price a finalized work order without report.cost_margin.read");
      const negativePrice = await sendSignedCommand({
        app, method: "POST", aeId: w.aeA, subPath: `/work-orders/${wo1Id}/actual-cost`,
        token: "tok-m41-owner-a", payload: { actual_cost_minor: "-1" },
      });
      assert.equal(negativePrice.status, 422);
      const overflowPrice = await sendSignedCommand({
        app, method: "POST", aeId: w.aeA, subPath: `/work-orders/${wo1Id}/actual-cost`,
        token: "tok-m41-owner-a", payload: { actual_cost_minor: "9223372036854775808" },
      });
      assert.equal(overflowPrice.status, 422);

      const priceIdem = `idem-price-${randomUUID()}`;
      const priceRes = await sendSignedCommand({
        app, method: "POST", aeId: w.aeA, subPath: `/work-orders/${wo1Id}/actual-cost`,
        token: "tok-m41-owner-a", payload: { actual_cost_minor: "13500" }, idemKey: priceIdem,
      });
      assert.equal(priceRes.status, 200);
      const priceReplay = await sendSignedCommand({
        app, method: "POST", aeId: w.aeA, subPath: `/work-orders/${wo1Id}/actual-cost`,
        token: "tok-m41-owner-a", payload: { actual_cost_minor: "13500" }, idemKey: priceIdem,
      });
      assert.equal(priceReplay.status, 200, "identical pricing idempotency replay returns cached success");
      const changedPriceReplay = await sendSignedCommand({
        app, method: "POST", aeId: w.aeA, subPath: `/work-orders/${wo1Id}/actual-cost`,
        token: "tok-m41-owner-a", payload: { actual_cost_minor: "13501" }, idemKey: priceIdem,
      });
      assert.equal(changedPriceReplay.status, 409, "same actual-cost idempotency key with a changed amount must conflict");
      const crossTenantPrice = await sendSignedCommand({
        app, method: "POST", aeId: w.aeB, subPath: `/work-orders/${wo1Id}/actual-cost`,
        token: "tok-m41-owner-b", payload: { actual_cost_minor: "13500" },
      });
      assert.equal(crossTenantPrice.status, 404, "another tenant cannot price or discover this work order");
      const crossTenantUnchanged = await db.adminExec.query<{ actual_cost_minor: string | null }>(
        `SELECT actual_cost_minor::text FROM public.work_orders WHERE accounting_entity_id = $1 AND id = $2`,
        [w.aeA, wo1Id]
      );
      assert.equal(crossTenantUnchanged.rows[0]?.actual_cost_minor, "13500", "cross-tenant request must not modify the source row");
      const actualCostAudit = await db.adminExec.query<{ action: string; summary: string }>(
        `SELECT action, summary FROM public.audit_logs
         WHERE accounting_entity_id = $1 AND entity_table = 'work_orders' AND entity_id = $2::uuid
           AND action = 'work_order.actual_cost_recorded'
         ORDER BY created_at_utc DESC LIMIT 1`,
        [w.aeA, wo1Id]
      );
      assert.equal(actualCostAudit.rows[0]?.action, "work_order.actual_cost_recorded");
      assert.match(actualCostAudit.rows[0]?.summary ?? "", /actual_cost_minor=13500/);
      const secondPrice = await sendSignedCommand({
        app, method: "POST", aeId: w.aeA, subPath: `/work-orders/${wo1Id}/actual-cost`,
        token: "tok-m41-admin-a", payload: { actual_cost_minor: "13501" },
      });
      assert.equal(secondPrice.status, 409, "second pricing attempt with a new key is rejected");

      // Owner reads detail -> sees exact AUD-09 cost_variance_minor = "1500"
      const ownerDetail = await app.request(`/api/v1/entities/${w.aeA}/work-orders/${wo1Id}`, {
        headers: { Authorization: "Bearer tok-m41-owner-a" },
      });
      assert.equal(ownerDetail.status, 200);
      const ownerWo1 = ((await ownerDetail.json()) as { data: { work_order: Record<string, unknown> } }).data
        .work_order;
      assert.equal(ownerWo1["estimated_cost_minor"], "12000");
      assert.equal(ownerWo1["actual_cost_minor"], "13500");
      assert.equal(ownerWo1["actual_cost_recorded"], true);
      assert.equal(ownerWo1["cost_variance_minor"], "1500");

      // M41 lifecycle must not create accounting, inventory movement or M28 cash payment rows.
      const sideEffectsAfterResult = await db.adminExec.query<{ journal_entries: string; postings: string; item_batch_movements: string; payments: string; }>(`SELECT
        (SELECT count(*)::text FROM public.journal_entries) AS journal_entries,
        (SELECT count(*)::text FROM public.postings) AS postings,
        (SELECT count(*)::text FROM public.item_batch_movements) AS item_batch_movements,
        (SELECT count(*)::text FROM public.payments) AS payments`);
      const sideEffectsAfter = sideEffectsAfterResult.rows[0];
      assert.ok(sideEffectsAfter, "After counts must be captured after M41 completion");
      assert.deepEqual(sideEffectsAfter, sideEffectsBefore, "M41 must create zero journal, posting, inventory-movement or M28 payment rows");
      for (const table of ["journal_entries", "postings", "item_batch_movements", "payments"] as const) assert.equal(BigInt(sideEffectsAfter[table]) - BigInt(sideEffectsBefore[table]), 0n, `${table} Before/After delta must be 0`);

      // Viewer reads detail -> cost fields redacted to null
      const viewDetail = await app.request(`/api/v1/entities/${w.aeA}/work-orders/${wo1Id}`, {
        headers: { Authorization: "Bearer tok-m41-view-a" },
      });
      assert.equal(viewDetail.status, 200);
      const viewWo1 = ((await viewDetail.json()) as { data: { work_order: Record<string, unknown> } }).data
        .work_order;
      assert.equal(viewWo1["estimated_cost_minor"], null);
      assert.equal(viewWo1["actual_cost_minor"], null);
      assert.equal(viewWo1["actual_cost_recorded"], true, "non-sensitive recorded flag distinguishes hidden amounts from pending pricing");
      assert.equal(viewWo1["cost_variance_minor"], null);

      // 5. Completed row immutability: REST PATCH -> 409, SQL UPDATE & DELETE blocked
      const patchFrozen = await sendSignedCommand({
        app,
        method: "PATCH",
        aeId: w.aeA,
        subPath: `/work-orders/${wo1Id}`,
        token: "tok-m41-owner-a",
        payload: { title: "Tamper" },
      });
      assert.equal(patchFrozen.status, 409);

      await assert.rejects(
        () => db.adminExec.query(`UPDATE public.work_orders SET title = 'Tamper' WHERE id = $1`, [wo1Id]),
        /WORK_ORDER_FINALIZED_IMMUTABLE/
      );
      await assert.rejects(
        () => db.adminExec.query(`DELETE FROM public.work_orders WHERE id = $1`, [wo1Id]),
        /WORK_ORDER_DELETE_FORBIDDEN/
      );

      // 6. Cancel path: operator gets 403, admin gets 200 and freezes row
      const createRes2 = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/work-orders",
        token: "tok-m41-admin-a",
        payload: {
          work_order_number: "WO-2026-002",
          title: "Inspection To Cancel",
          work_order_type: "inspection",
          priority: "low",
          scheduled_date: "2026-05-15",
          currency_code: "SAR",
          estimated_cost_minor: "5000",
        },
      });
      assert.equal(createRes2.status, 201);
      const wo2Id = String((createRes2.json["data"] as { work_order: Record<string, unknown> }).work_order["id"]);

      const opCancel = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/work-orders/${wo2Id}/cancel`,
        token: "tok-m41-op-a",
        payload: { cancellation_reason: "Not allowed to cancel", actual_cost_minor: "500" },
      });
      assert.equal(opCancel.status, 403, "actual-cost payload must not bypass work_order.cancel");

      const negativeCancel = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/work-orders/${wo2Id}/cancel`,
        token: "tok-m41-admin-a",
        payload: { cancellation_reason: "Invalid negative amount", actual_cost_minor: "-1" },
      });
      assert.equal(negativeCancel.status, 422);
      const overflowCancel = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/work-orders/${wo2Id}/cancel`,
        token: "tok-m41-admin-a",
        payload: { cancellation_reason: "Invalid signed-64 overflow", actual_cost_minor: "9223372036854775808" },
      });
      assert.equal(overflowCancel.status, 422);

      const crossTenantCancel = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeB,
        subPath: `/work-orders/${wo2Id}/cancel`,
        token: "tok-m41-owner-b",
        payload: { cancellation_reason: "Cross-tenant attempt", actual_cost_minor: "999" },
      });
      assert.equal(crossTenantCancel.status, 404, "tenant B cannot cancel or write cost on tenant A's work order");

      const cancelEffectsBeforeResult = await db.adminExec.query<{ journal_entries: string; postings: string; item_batch_movements: string; payments: string; }>(`SELECT
        (SELECT count(*)::text FROM public.journal_entries) AS journal_entries,
        (SELECT count(*)::text FROM public.postings) AS postings,
        (SELECT count(*)::text FROM public.item_batch_movements) AS item_batch_movements,
        (SELECT count(*)::text FROM public.payments) AS payments`);
      const cancelEffectsBefore = cancelEffectsBeforeResult.rows[0];
      assert.ok(cancelEffectsBefore);

      const cancelPayload = { cancellation_reason: "Superseded by WO-2026-001", actual_cost_minor: "750" };
      const cancelIdempotencyKey = `idem-cancel-${randomUUID()}`;
      const adminCancel = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/work-orders/${wo2Id}/cancel`,
        token: "tok-m41-admin-a",
        payload: cancelPayload,
        idemKey: cancelIdempotencyKey,
      });
      assert.equal(adminCancel.status, 200);
      const adminCancelledRecord = (adminCancel.json["data"] as { work_order: Record<string, unknown> }).work_order;
      assert.equal(adminCancelledRecord["status"], "cancelled");
      assert.equal(adminCancelledRecord["actual_cost_minor"], "750");

      const cancelReplay = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/work-orders/${wo2Id}/cancel`,
        token: "tok-m41-admin-a",
        payload: cancelPayload,
        idemKey: cancelIdempotencyKey,
      });
      assert.equal(cancelReplay.status, 200, "identical cancellation payload replays idempotently");
      const cancelChangedAmountReplay = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: `/work-orders/${wo2Id}/cancel`,
        token: "tok-m41-admin-a",
        payload: { ...cancelPayload, actual_cost_minor: "751" },
        idemKey: cancelIdempotencyKey,
      });
      assert.equal(cancelChangedAmountReplay.status, 409, "changed actual_cost_minor conflicts with the same idempotency key");

      const cancelAudit = await db.adminExec.query<{ action: string; summary: string }>(
        `SELECT action, summary FROM public.audit_logs
         WHERE accounting_entity_id = $1 AND entity_table = 'work_orders' AND entity_id = $2::uuid
         ORDER BY created_at_utc DESC LIMIT 1`,
        [w.aeA, wo2Id]
      );
      assert.equal(cancelAudit.rows[0]?.action, "work_order.cancelled");
      assert.match(cancelAudit.rows[0]?.summary ?? "", /actual_cost_minor=750/);

      const cancelEffectsAfterResult = await db.adminExec.query<{ journal_entries: string; postings: string; item_batch_movements: string; payments: string; }>(`SELECT
        (SELECT count(*)::text FROM public.journal_entries) AS journal_entries,
        (SELECT count(*)::text FROM public.postings) AS postings,
        (SELECT count(*)::text FROM public.item_batch_movements) AS item_batch_movements,
        (SELECT count(*)::text FROM public.payments) AS payments`);
      assert.deepEqual(cancelEffectsAfterResult.rows[0], cancelEffectsBefore, "cancel with actual spend creates no GL journal/posting, inventory movement, or cash payment");
      await assertZeroReconciliations();

      // Cancelled rows are immutable through REST and direct PostgreSQL writes.
      const patchCancelled = await sendSignedCommand({
        app,
        method: "PATCH",
        aeId: w.aeA,
        subPath: `/work-orders/${wo2Id}`,
        token: "tok-m41-owner-a",
        payload: { title: "Tamper cancelled" },
      });
      assert.equal(patchCancelled.status, 409);

      await assert.rejects(
        () => db.adminExec.query("UPDATE public.work_orders SET title = 'Tamper cancelled' WHERE id = $1", [wo2Id]),
        /WORK_ORDER_FINALIZED_IMMUTABLE/
      );
      await assert.rejects(
        () => db.adminExec.query("DELETE FROM public.work_orders WHERE id = $1", [wo2Id]),
        /WORK_ORDER_DELETE_FORBIDDEN/
      );

      // AE B cannot read AE A's work orders
      const crossList = await app.request(`/api/v1/entities/${w.aeB}/work-orders`, {
        headers: { Authorization: "Bearer tok-m41-owner-b" },
      });
      assert.equal(crossList.status, 200);
      const crossBody = (await crossList.json()) as { data: { items: unknown[] } };
      assert.equal(crossBody.data.items.length, 0);

      // Accountant can read work orders with cost fields, but cannot create/cancel (403)
      const acctList = await app.request(`/api/v1/entities/${w.aeA}/work-orders`, {
        headers: { Authorization: "Bearer tok-m41-acct-a" },
      });
      assert.equal(acctList.status, 200);
      const acctBody = (await acctList.json()) as {
        data: { items: Record<string, unknown>[]; summary: Record<string, unknown> };
      };
      assert.equal(acctBody.data.items.length, 2);
      assert.equal(acctBody.data.summary["open_count"], 0);
      assert.equal(acctBody.data.summary["completed_count"], 1);
      assert.equal(acctBody.data.summary["completed_pending_pricing_count"], 0);
      assert.equal(acctBody.data.summary["cancelled_count"], 1);
      assert.equal(acctBody.data.summary["total_estimated_cost_minor"], "12000");
      assert.equal(acctBody.data.summary["total_actual_cost_minor"], "13500");
      assert.equal(acctBody.data.summary["total_cost_variance_minor"], "1500");
      assert.deepEqual(acctBody.data.summary["cancelled_actuals_by_currency"], [
        { currency_code: "SAR", cancelled_count: 1, actual_spent_minor: "750" },
      ]);

      const acctCreate = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/work-orders",
        token: "tok-m41-acct-a",
        payload: {
          work_order_number: "WO-ACCT-DENY",
          title: "Should 403",
          scheduled_date: "2026-05-16",
          currency_code: "SAR",
        },
      });
      assert.equal(acctCreate.status, 403);

      // 7. M56 dynamic snapshot includes work_orders with strict AE A/B isolation
      const backupRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/backup-jobs",
        token: "tok-m41-owner-a",
        payload: { notes: "M41 E4 Snapshot" },
      });
      assert.equal(backupRes.status, 201);
      const backupId = String(backupRes.json["resource_id"]);
      const backupRows = await db.adminExec.query<{
        iv_b64: string;
        auth_tag_b64: string;
        ciphertext_b64: string;
      }>(
        `SELECT iv_b64, auth_tag_b64, ciphertext_b64
         FROM public.backup_jobs WHERE accounting_entity_id = $1 AND id = $2`,
        [w.aeA, backupId]
      );
      assert.equal(backupRows.rows.length, 1);
      const snapshot = decryptM56BackupRow(w.aeA, backupRows.rows[0]!);
      const tables = snapshot["tables"] as Record<string, unknown[]>;
      assert.ok(Array.isArray(tables["work_orders"]));
      assert.equal(tables["work_orders"].length, 2);

      // 8. All 5 reconciliation views remain 0
      await assertZeroReconciliations();

      // 9. M41 decision: official variance is completed-only; ongoing and cancelled spend stay separate.
      const readSummary = async (token: string, query: string) => {
        const res = await app.request(`/api/v1/entities/${w.aeA}/work-orders?${query}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        assert.equal(res.status, 200);
        return WorkOrderSummarySchema.parse(((await res.json()) as { data: { summary: unknown } }).data.summary);
      };
      const createCalibration = async (number: string, currency: string, estimated: string) => {
        const res = await sendSignedCommand({
          app,
          method: "POST",
          aeId: w.aeA,
          subPath: "/work-orders",
          token: "tok-m41-owner-a",
          payload: {
            work_order_number: number,
            title: `Calibration ${currency}`,
            work_order_type: "calibration",
            scheduled_date: "2026-05-25",
            currency_code: currency,
            estimated_cost_minor: estimated,
          },
        });
        assert.equal(res.status, 201);
        return String((res.json["data"] as { work_order: { id: string } }).work_order.id);
      };
      const completeCalibration = async (id: string, actual: string) => {
        const res = await sendSignedCommand({
          app,
          method: "POST",
          aeId: w.aeA,
          subPath: `/work-orders/${id}/complete`,
          token: "tok-m41-owner-a",
          payload: { actual_cost_minor: actual, completion_notes: "Completed cost variance fixture." },
        });
        assert.equal(res.status, 200);
      };
      const startCalibration = async (id: string) => {
        const res = await sendSignedCommand({
          app,
          method: "POST",
          aeId: w.aeA,
          subPath: `/work-orders/${id}/start`,
          token: "tok-m41-owner-a",
          payload: {},
        });
        assert.equal(res.status, 200);
      };
      const cancelCalibration = async (id: string, actualCostMinor?: string) => {
        const res = await sendSignedCommand({
          app,
          method: "POST",
          aeId: w.aeA,
          subPath: `/work-orders/${id}/cancel`,
          token: "tok-m41-owner-a",
          payload: {
            cancellation_reason: "Cancelled after incurred spend.",
            ...(actualCostMinor === undefined ? {} : { actual_cost_minor: actualCostMinor }),
          },
        });
        assert.equal(res.status, 200);
      };

      const empty = await readSummary("tok-m41-owner-a", "work_order_type=calibration");
      assert.equal(empty.cost_currency_code, null);
      assert.deepEqual(empty.totals_by_currency, []);
      assert.deepEqual(empty.ongoing_totals_by_currency, []);
      assert.deepEqual(empty.cancelled_actuals_by_currency, []);
      assert.equal(empty.total_estimated_cost_minor, "0");

      const completedSarId = await createCalibration("WO-CUR-SAR-COMPLETE", "SAR", "9007199254740993");
      await completeCalibration(completedSarId, "9007199254741993");
      const completeCostAudit = await db.adminExec.query<{ action: string; summary: string }>(
        `SELECT action, summary FROM public.audit_logs
         WHERE accounting_entity_id = $1 AND entity_table = 'work_orders' AND entity_id = $2::uuid
         ORDER BY created_at_utc DESC LIMIT 1`, [w.aeA, completedSarId]
      );
      assert.equal(completeCostAudit.rows[0]?.action, "work_order.completed");
      assert.match(completeCostAudit.rows[0]?.summary ?? "", /actual_cost_minor NULL -> 9007199254741993/);
      const completedUsdId = await createCalibration("WO-CUR-USD-COMPLETE", "USD", "1200");
      await completeCalibration(completedUsdId, "1500");
      const partiallyPricedSarId = await createCalibration("WO-CUR-SAR-OPEN-PRICED", "SAR", "1000");
      const partialPricePatch = await sendSignedCommand({
        app, method: "PATCH", aeId: w.aeA, subPath: `/work-orders/${partiallyPricedSarId}`,
        token: "tok-m41-owner-a", payload: { actual_cost_minor: "500" },
      });
      assert.equal(partialPricePatch.status, 200);
      const patchCostAudit = await db.adminExec.query<{ action: string; summary: string }>(
        `SELECT action, summary FROM public.audit_logs
         WHERE accounting_entity_id = $1 AND entity_table = 'work_orders' AND entity_id = $2::uuid
         ORDER BY created_at_utc DESC LIMIT 1`, [w.aeA, partiallyPricedSarId]
      );
      assert.equal(patchCostAudit.rows[0]?.action, "work_order.updated");
      assert.match(patchCostAudit.rows[0]?.summary ?? "", /actual_cost_minor NULL -> 500/);
      await createCalibration("WO-CUR-SAR-OPEN-UNPRICED", "SAR", "1000");
      const inProgressUsdId = await createCalibration("WO-CUR-USD-PROGRESS", "USD", "2500");
      await startCalibration(inProgressUsdId);
      const cancelledSarId = await createCalibration("WO-CUR-SAR-CANCELLED", "SAR", "2000");
      await cancelCalibration(cancelledSarId, "750");
      const cancelledUsdId = await createCalibration("WO-CUR-USD-CANCELLED-NO-COST", "USD", "3000");
      await cancelCalibration(cancelledUsdId);

      const mixed = await readSummary("tok-m41-owner-a", "work_order_type=calibration");
      assert.equal(mixed.cost_currency_code, null);
      assert.equal(mixed.total_estimated_cost_minor, null);
      assert.equal(mixed.total_actual_cost_minor, null);
      assert.equal(mixed.total_cost_variance_minor, null);
      assert.deepEqual(mixed.totals_by_currency, [
        { currency_code: "SAR", total_estimated_cost_minor: "9007199254740993", total_actual_cost_minor: "9007199254741993", total_cost_variance_minor: "1000" },
        { currency_code: "USD", total_estimated_cost_minor: "1200", total_actual_cost_minor: "1500", total_cost_variance_minor: "300" },
      ]);
      assert.deepEqual(mixed.ongoing_totals_by_currency, [
        { currency_code: "SAR", open_count: 2, in_progress_count: 0, total_estimated_cost_minor: "2000", total_actual_cost_minor: "500", indicative_cost_variance_minor: null },
        { currency_code: "USD", open_count: 0, in_progress_count: 1, total_estimated_cost_minor: "2500", total_actual_cost_minor: null, indicative_cost_variance_minor: null },
      ]);
      assert.deepEqual(mixed.cancelled_actuals_by_currency, [
        { currency_code: "SAR", cancelled_count: 1, actual_spent_minor: "750" },
      ]);

      const redacted = await readSummary("tok-m41-view-a", "work_order_type=calibration");
      assert.equal(redacted.total_estimated_cost_minor, null);
      assert.deepEqual(redacted.totals_by_currency, [
        { currency_code: "SAR", total_estimated_cost_minor: null, total_actual_cost_minor: null, total_cost_variance_minor: null },
        { currency_code: "USD", total_estimated_cost_minor: null, total_actual_cost_minor: null, total_cost_variance_minor: null },
      ]);
      assert.deepEqual(redacted.ongoing_totals_by_currency, [
        { currency_code: "SAR", open_count: 2, in_progress_count: 0, total_estimated_cost_minor: null, total_actual_cost_minor: null, indicative_cost_variance_minor: null },
        { currency_code: "USD", open_count: 0, in_progress_count: 1, total_estimated_cost_minor: null, total_actual_cost_minor: null, indicative_cost_variance_minor: null },
      ]);
      assert.deepEqual(redacted.cancelled_actuals_by_currency, [
        { currency_code: "SAR", cancelled_count: 1, actual_spent_minor: null },
      ]);

      // Omitting actual_cost_minor at finalization must preserve a previously stored value.
      const preserveCreate = await sendSignedCommand({
        app, method: "POST", aeId: w.aeA, subPath: "/work-orders", token: "tok-m41-owner-a",
        payload: { work_order_number: "WO-PRESERVE-COMPLETE", title: "Preserve actual on completion", scheduled_date: "2026-05-22", currency_code: "SAR", estimated_cost_minor: "1000" },
      });
      assert.equal(preserveCreate.status, 201);
      const preserveId = String((preserveCreate.json["data"] as { work_order: Record<string, unknown> }).work_order["id"]);
      const preservePatch = await sendSignedCommand({
        app, method: "PATCH", aeId: w.aeA, subPath: `/work-orders/${preserveId}`, token: "tok-m41-owner-a",
        payload: { actual_cost_minor: "500" },
      });
      assert.equal(preservePatch.status, 200);
      const preserveStart = await sendSignedCommand({
        app, method: "POST", aeId: w.aeA, subPath: `/work-orders/${preserveId}/start`, token: "tok-m41-op-a", payload: {},
      });
      assert.equal(preserveStart.status, 200);
      const preserveComplete = await sendSignedCommand({
        app, method: "POST", aeId: w.aeA, subPath: `/work-orders/${preserveId}/complete`, token: "tok-m41-op-a",
        payload: { completion_notes: "Keep prior actual." },
      });
      assert.equal(preserveComplete.status, 200);
      const preservedAfterComplete = await db.adminExec.query<{ actual_cost_minor: string }>(
        `SELECT actual_cost_minor::text FROM public.work_orders WHERE id = $1`, [preserveId]
      );
      assert.equal(preservedAfterComplete.rows[0]?.actual_cost_minor, "500");

      const preserveCancelCreate = await sendSignedCommand({
        app, method: "POST", aeId: w.aeA, subPath: "/work-orders", token: "tok-m41-owner-a",
        payload: { work_order_number: "WO-PRESERVE-CANCEL", title: "Preserve actual on cancel", scheduled_date: "2026-05-22", currency_code: "SAR", estimated_cost_minor: "1000" },
      });
      assert.equal(preserveCancelCreate.status, 201);
      const preserveCancelId = String((preserveCancelCreate.json["data"] as { work_order: Record<string, unknown> }).work_order["id"]);
      const preserveCancelPatch = await sendSignedCommand({
        app, method: "PATCH", aeId: w.aeA, subPath: `/work-orders/${preserveCancelId}`, token: "tok-m41-owner-a",
        payload: { actual_cost_minor: "750" },
      });
      assert.equal(preserveCancelPatch.status, 200);
      const preserveCancel = await sendSignedCommand({
        app, method: "POST", aeId: w.aeA, subPath: `/work-orders/${preserveCancelId}/cancel`, token: "tok-m41-admin-a",
        payload: { cancellation_reason: "Cancelled without changing saved actual." },
      });
      assert.equal(preserveCancel.status, 200);
      assert.equal((preserveCancel.json["data"] as { work_order: Record<string, unknown> }).work_order["actual_cost_minor"], "750");

      const cancelledPendingCreate = await sendSignedCommand({
        app, method: "POST", aeId: w.aeA, subPath: "/work-orders", token: "tok-m41-owner-a",
        payload: { work_order_number: "WO-CANCEL-PENDING-PRICE", title: "Cancelled pending actual price", work_order_type: "calibration", scheduled_date: "2026-05-22", currency_code: "SAR", estimated_cost_minor: "1000" },
      });
      assert.equal(cancelledPendingCreate.status, 201);
      const cancelledPendingId = String((cancelledPendingCreate.json["data"] as { work_order: Record<string, unknown> }).work_order["id"]);
      const cancelledWithoutActual = await sendSignedCommand({
        app, method: "POST", aeId: w.aeA, subPath: `/work-orders/${cancelledPendingId}/cancel`, token: "tok-m41-admin-a",
        payload: { cancellation_reason: "Cancelled before actual spend was known." },
      });
      assert.equal(cancelledWithoutActual.status, 200);
      assert.equal((cancelledWithoutActual.json["data"] as { work_order: Record<string, unknown> }).work_order["actual_cost_minor"], null);
      const cancelledPrice = await sendSignedCommand({
        app, method: "POST", aeId: w.aeA, subPath: `/work-orders/${cancelledPendingId}/actual-cost`, token: "tok-m41-owner-a",
        payload: { actual_cost_minor: "1200" },
      });
      assert.equal(cancelledPrice.status, 200);
      const cancelledPriceRow = (cancelledPrice.json["data"] as { work_order: Record<string, unknown> }).work_order;
      assert.equal(cancelledPriceRow["status"], "cancelled");
      assert.equal(cancelledPriceRow["actual_cost_minor"], "1200");
      const cancelledAfterPricing = await readSummary("tok-m41-owner-a", "");
      assert.ok(cancelledAfterPricing.cancelled_actuals_by_currency.some(
        (row) => row.currency_code === "SAR" && row.cancelled_count === 4 && row.actual_spent_minor === "3450"
      ), "cancelled actuals must include four cancelled work orders: three saved 750 actuals and deferred 1200 actual cost");
      await assertZeroReconciliations();

      // PR-A: idempotency recovery.
      await assertRecoveryContract({
        db, verifier: w.tokenVerifier, tokens: ["tok-m41-owner-a", "tok-m41-admin-a", "tok-m41-acct-a", "tok-m41-op-a", "tok-m41-view-a"], aeId: w.aeA,
        kind: "work_order", table: "work_orders", actorRole: "admin", record: "work_order",
        costFields: ["estimated_cost_minor"], downgradeTo: "operator",
      });
      await assertRecoveryClassification(db, w.aeA, ["work_order"]);
    } finally {
      await db.close();
    }
  });

  it("serializes concurrent complete vs cancel on 2 independent PostgreSQL clients (1 succeeds, 1 gets 409)", async (t) => {
    if (!canRunTwoConnectionPgTests()) {
      t.skip("NOT_VERIFIED — local PostgreSQL endpoint unavailable");
      return;
    }
    const db = await createSharedIsolatedDb("e4_m41", "race", {
      ensureRolesOnPglite: true,
      maxPoolSize: 10,
    });
    try {
      await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      const w = await seedM41World(db.adminExec);
      const app = createMizanBackendApp({
        tokenVerifier: w.tokenVerifier,
        membershipStore: createPgMembershipStore(db.runner),
        persistence: createPgPersistencePort(db.runner),
      });

      const createRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: w.aeA,
        subPath: "/work-orders",
        token: "tok-m41-owner-a",
        payload: {
          work_order_number: "WO-RACE-001",
          title: "Concurrency Race WO",
          scheduled_date: "2026-05-20",
          currency_code: "SAR",
          estimated_cost_minor: "5000",
        },
      });
      assert.equal(createRes.status, 201);
      const woId = String((createRes.json["data"] as { work_order: Record<string, unknown> }).work_order["id"]);

      const [rComplete, rCancel] = await Promise.all([
        sendSignedCommand({
          app,
          method: "POST",
          aeId: w.aeA,
          subPath: `/work-orders/${woId}/complete`,
          token: "tok-m41-owner-a",
          payload: { actual_cost_minor: "5200", completion_notes: "Race complete" },
        }),
        sendSignedCommand({
          app,
          method: "POST",
          aeId: w.aeA,
          subPath: `/work-orders/${woId}/cancel`,
          token: "tok-m41-admin-a",
          payload: { cancellation_reason: "Race cancel" },
        }),
      ]);

      const statuses = [rComplete.status, rCancel.status].sort();
      assert.deepEqual(statuses, [200, 409]);
    } finally {
      await db.close();
    }
  });
});


describe("PR #28 — M41 migration 0037 upgrade and finalized-row SQL guard", () => {
  it("upgrades pre-0037 open/in-progress zero sentinels to NULL under FORCE RLS while preserving finalized legacy values", async () => {
    const db = await createIsolatedDb("m41_0037_upgrade");
    const tempDir = mkdtempSync(resolve(tmpdir(), "mizan-m41-0036-"));
    const migrationRole = `m41_migration_${randomUUID().replace(/-/g, "")}`;
    try {
      for (const filename of listMigrationFiles(DEFAULT_MIGRATIONS_DIR).filter((name) => name < "0037")) {
        writeFileSync(resolve(tempDir, filename), readFileSync(resolve(DEFAULT_MIGRATIONS_DIR, filename), "utf8"), "utf8");
      }
      const appliedBefore = await runForwardOnlyMigrations(db.adminExec, tempDir);
      assert.equal(appliedBefore.length, 36);
      const world = await seedM41World(db.adminExec);
      const ids = [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()];
      await db.adminExec.query(
        `INSERT INTO public.work_orders (
           id, accounting_entity_id, work_order_number, title, scheduled_date,
           estimated_cost_minor, currency_code, status, actual_cost_minor
         ) VALUES
           ($1, $6, 'M41-0037-OPEN', 'Open sentinel', '2026-12-01', 100, 'SAR', 'open', 0),
           ($2, $6, 'M41-0037-PROGRESS', 'Progress sentinel', '2026-12-01', 100, 'SAR', 'in_progress', 0),
           ($3, $6, 'M41-0037-COMPLETED', 'Completed legacy', '2026-12-01', 100, 'SAR', 'completed', 0),
           ($4, $6, 'M41-0037-CANCELLED', 'Cancelled legacy', '2026-12-01', 100, 'SAR', 'cancelled', 0),
           ($5, $6, 'M41-0037-OPEN-NONZERO', 'Open known amount', '2026-12-01', 100, 'SAR', 'open', 17)`,
        [...ids, world.aeA]
      );
      const rls = await db.adminExec.query<{ force_rls: boolean }>(
        `SELECT c.relforcerowsecurity AS force_rls
         FROM pg_class c WHERE c.oid = 'public.work_orders'::regclass`
      );
      assert.equal(rls.rows[0]?.force_rls, true, "work_orders must remain FORCE ROW LEVEL SECURITY before upgrade");
      await db.adminExec.query(`CREATE ROLE ${migrationRole} NOLOGIN NOSUPERUSER NOBYPASSRLS`);
      await db.adminExec.query(`GRANT ${migrationRole} TO CURRENT_USER`);
      await db.adminExec.query(`GRANT USAGE, CREATE ON SCHEMA public TO ${migrationRole}`);
      await db.adminExec.query(`GRANT SELECT, INSERT ON public.schema_migrations TO ${migrationRole}`);
      await db.adminExec.query(`ALTER TABLE public.work_orders OWNER TO ${migrationRole}`);
      await db.adminExec.query(`ALTER FUNCTION public.fn_guard_work_order_immutability() OWNER TO ${migrationRole}`);
      writeFileSync(resolve(tempDir, "0037_e4_m41_nullable_actual_cost.sql"), readFileSync(resolve(DEFAULT_MIGRATIONS_DIR, "0037_e4_m41_nullable_actual_cost.sql"), "utf8"), "utf8");
      const migrationClient = db.pool ? await db.pool.connect() : null;
      const migrationExec: SqlExecutor = migrationClient ? {
        async query<Row = Record<string, unknown>>(sql: string, params?: readonly unknown[]) {
          const result = await migrationClient.query(sql, params ? [...params] : undefined);
          return { rows: result.rows as Row[], rowCount: result.rowCount };
        },
        async exec(sql: string) { await migrationClient.query(sql); },
      } : db.adminExec;
      try {
        await migrationExec.query(`SET ROLE ${migrationRole}`);
        const roleFlags = await migrationExec.query<{ rolsuper: boolean; rolbypassrls: boolean; current_role: string }>(
          `SELECT r.rolsuper, r.rolbypassrls, current_user AS current_role FROM pg_roles r WHERE r.rolname = current_user`
        );
        assert.equal(roleFlags.rows[0]?.rolsuper, false, "migration role must be NOSUPERUSER");
        assert.equal(roleFlags.rows[0]?.rolbypassrls, false, "migration role must be NOBYPASSRLS");
        assert.equal(roleFlags.rows[0]?.current_role, migrationRole);
        const appliedAfter = await runForwardOnlyMigrations(migrationExec, tempDir);
        assert.equal(appliedAfter.length, 37, "the upgraded database must contain the pre-0038 37-migration history");
        assert.deepEqual(appliedAfter.filter((item) => item.newlyApplied).map((item) => item.filename), ["0037_e4_m41_nullable_actual_cost.sql"]);
      } finally {
        await migrationExec.query("RESET ROLE");
        migrationClient?.release();
      }
      const rows = await db.adminExec.query<{ id: string; actual_cost_minor: string | null }>(
        `SELECT id, actual_cost_minor::text FROM public.work_orders WHERE id = ANY($1::uuid[])`,
        [ids]
      );
      const byId = new Map(rows.rows.map((row) => [row.id, row.actual_cost_minor]));
      assert.equal(byId.get(ids[0]!), null);
      assert.equal(byId.get(ids[1]!), null);
      assert.equal(byId.get(ids[2]!), "0", "completed legacy zero must remain unchanged");
      assert.equal(byId.get(ids[3]!), "0", "cancelled legacy zero must remain unchanged");
      assert.equal(byId.get(ids[4]!), "17", "non-zero open actual must remain unchanged");
      const forceAfter = await db.adminExec.query<{ force_rls: boolean }>(
        `SELECT c.relforcerowsecurity AS force_rls
         FROM pg_class c WHERE c.oid = 'public.work_orders'::regclass`
      );
      assert.equal(forceAfter.rows[0]?.force_rls, true, "0037 must restore FORCE ROW LEVEL SECURITY after the rewrite");
    } finally {
      await db.adminExec.query("ALTER TABLE public.work_orders OWNER TO CURRENT_USER").catch(() => undefined);
      await db.adminExec.query("ALTER FUNCTION public.fn_guard_work_order_immutability() OWNER TO CURRENT_USER").catch(() => undefined);
      await db.adminExec.query(`REVOKE SELECT, INSERT ON public.schema_migrations FROM ${migrationRole}`).catch(() => undefined);
      await db.adminExec.query(`REVOKE USAGE, CREATE ON SCHEMA public FROM ${migrationRole}`).catch(() => undefined);
      await db.adminExec.query(`REVOKE ${migrationRole} FROM CURRENT_USER`).catch(() => undefined);
      await db.adminExec.query(`DROP ROLE IF EXISTS ${migrationRole}`).catch(() => undefined);
      rmSync(tempDir, { recursive: true, force: true });
      await db.close();
    }
  });

  it("permits only the NULL-to-priced transition on a finalized row and rejects other columns, repricing, and deletion", async () => {
    const db = await createIsolatedDb("m41_0037_final_sql_guard");
    try {
      await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      const world = await seedM41World(db.adminExec);
      const id = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.work_orders (
           id, accounting_entity_id, work_order_number, title, scheduled_date,
           estimated_cost_minor, currency_code, status, actual_cost_minor
         ) VALUES ($1, $2, 'M41-0037-SQL-GUARD', 'SQL guard', '2026-12-01', 100, 'SAR', 'completed', NULL)`,
        [id, world.aeA]
      );
      await assert.rejects(
        db.adminExec.query(
          `UPDATE public.work_orders
           SET title = 'forbidden title', actual_cost_minor = 120,
               updated_by_user_id = $2, updated_at_utc = now()
           WHERE id = $1`,
          [id, world.ownerA]
        ),
        /WORK_ORDER_FINALIZED_IMMUTABLE/
      );
      await db.adminExec.query(
        `UPDATE public.work_orders
         SET actual_cost_minor = 120, updated_by_user_id = $2, updated_at_utc = now()
         WHERE id = $1`,
        [id, world.ownerA]
      );
      await assert.rejects(
        db.adminExec.query(
          `UPDATE public.work_orders
           SET actual_cost_minor = 121, updated_by_user_id = $2, updated_at_utc = now()
           WHERE id = $1`,
          [id, world.ownerA]
        ),
        /WORK_ORDER_FINALIZED_IMMUTABLE/
      );
      await assert.rejects(
        db.adminExec.query(`DELETE FROM public.work_orders WHERE id = $1`, [id]),
        /WORK_ORDER_DELETE_FORBIDDEN/
      );
    } finally {
      await db.close();
    }
  });
});
