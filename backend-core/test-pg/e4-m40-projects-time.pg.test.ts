import assert from "node:assert/strict";
import { createDecipheriv, createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import { MAX_INT64 } from "../src/accounting/money-engine.js";
import { computeCanonicalRequestHash } from "../src/contracts/canonical-hash.js";
import { DEFAULT_MIGRATIONS_DIR, listMigrationFiles, runForwardOnlyMigrations, type SqlExecutor } from "../src/db/pg-migrator.js";
import {
  createPgMembershipStore,
  createPgPersistencePort,
  withTenantAppTransaction,
} from "../src/db/pg-repository.js";
import { createMizanBackendApp } from "../src/http/app.js";
import type { TokenVerifier, VerifiedTokenClaims } from "../src/security/trusted-context.js";
import { canRunTwoConnectionPgTests, createIsolatedDb as createSharedIsolatedDb } from "./isolated-db.js";
import { assertRecoveryClassification, assertRecoveryContract } from "./idempotency-recovery-helper.js";

const createIsolatedDb = (label: string) =>
  createSharedIsolatedDb("e4_m40", label, { ensureRolesOnPglite: true, maxPoolSize: 10 });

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

async function seedM40World(adminExec: SqlExecutor) {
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
  const siteB = randomUUID();

  const ccA = randomUUID();
  const wsPartyA = randomUUID();
  const customerLinkA = randomUUID();
  const empA1 = randomUUID();
  const empA2 = randomUUID();
  const empB1 = randomUUID();

  await adminExec.query(
    `INSERT INTO public.principals (id, firebase_uid, username, display_name, email, status)
     VALUES
       ($1, 'fb-m40-owner-a', 'm40_owner_a', 'M40 Owner A', 'owner.a@mizan.test', 'active'),
       ($2, 'fb-m40-admin-a', 'm40_admin_a', 'M40 Admin A', 'admin.a@mizan.test', 'active'),
       ($3, 'fb-m40-acct-a',  'm40_acct_a',  'M40 Accountant A', 'acct.a@mizan.test', 'active'),
       ($4, 'fb-m40-op-a',    'm40_op_a',    'M40 Operator A', 'op.a@mizan.test', 'active'),
       ($5, 'fb-m40-view-a',  'm40_view_a',  'M40 Viewer A', 'view.a@mizan.test', 'active'),
       ($6, 'fb-m40-owner-b', 'm40_owner_b', 'M40 Owner B', 'owner.b@mizan.test', 'active')`,
    [ownerA, adminA, acctA, operA, viewA, ownerB]
  );

  await adminExec.query(
    `INSERT INTO public.workspaces (id, workspace_type, display_name, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
     VALUES
       ($1, 'organization', 'M40 WS A', $3, 'M40 Owner A', $3, 'M40 Owner A'),
       ($2, 'organization', 'M40 WS B', $4, 'M40 Owner B', $4, 'M40 Owner B')`,
    [wsA, wsB, ownerA, ownerB]
  );

  await adminExec.query(
    `INSERT INTO public.accounting_entities (id, workspace_id, entity_type, display_name, setup_state, base_currency_code, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
     VALUES
       ($1, $3, 'business', 'M40 Alpha Consulting', 'configured', 'SAR', $5, 'M40 Owner A', $5, 'M40 Owner A'),
       ($2, $4, 'business', 'M40 Beta Consulting',  'configured', 'SAR', $6, 'M40 Owner B', $6, 'M40 Owner B')`,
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
     VALUES ($1, $3, 'HQ', 'HQ Site', true), ($2, $4, 'HQ', 'HQ B', true)`,
    [siteA, siteB, aeA, aeB]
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
     VALUES ($1, $2, 'CC-ENG', 'Engineering Division', true)`,
    [ccA, aeA]
  );

  const arControlA = randomUUID();
  await adminExec.query(
    `INSERT INTO public.ledger_accounts (id, accounting_entity_id, code, name, account_class, normal_side, currency_code, is_postable)
     VALUES ($1, $2, '1200', 'Accounts Receivable Control', 'asset', 'debit', 'SAR', true)`,
    [arControlA, aeA]
  );

  await adminExec.query(
    `INSERT INTO public.workspace_party_identities (id, workspace_id, display_name)
     VALUES ($1, $2, 'Acme Client Co')`,
    [wsPartyA, wsA]
  );

  await adminExec.query(
    `INSERT INTO public.accounting_entity_party_links (
       id, accounting_entity_id, workspace_party_id, party_kind, code, currency_code, control_account_id, is_active
     ) VALUES ($1, $2, $3, 'customer', 'CUST-001', 'SAR', $4, true)`,
    [customerLinkA, aeA, wsPartyA, arControlA]
  );

  await adminExec.query(
    `INSERT INTO public.employees (
       id, accounting_entity_id, employee_code, full_name, cost_center_id,
       currency_code, base_salary_minor, allowances_minor, deductions_minor, hire_date, status
     )
     VALUES
       ($1, $4, 'EMP-001', 'Ali Engineer', $6, 'SAR', 1500000, 200000, 50000, '2026-01-01', 'active'),
       ($2, $4, 'EMP-002', 'Sara Terminated', $6, 'SAR', 1200000, 0, 0, '2026-01-01', 'terminated'),
       ($3, $5, 'EMP-B01', 'Beta Employee', NULL, 'SAR', 1000000, 0, 0, '2026-01-01', 'active')`,
    [empA1, empA2, empB1, aeA, aeB, ccA]
  );

  const tokenVerifier = createMapTokenVerifier({
    "tok-m40-owner-a": { firebaseUid: "fb-m40-owner-a", email: "owner.a@mizan.test", emailVerified: true, signInProvider: "password" },
    "tok-m40-admin-a": { firebaseUid: "fb-m40-admin-a", email: "admin.a@mizan.test", emailVerified: true, signInProvider: "password" },
    "tok-m40-acct-a":  { firebaseUid: "fb-m40-acct-a",  email: "acct.a@mizan.test",  emailVerified: true, signInProvider: "password" },
    "tok-m40-op-a":    { firebaseUid: "fb-m40-op-a",    email: "op.a@mizan.test",    emailVerified: true, signInProvider: "password" },
    "tok-m40-view-a":  { firebaseUid: "fb-m40-view-a",  email: "view.a@mizan.test",  emailVerified: true, signInProvider: "password" },
    "tok-m40-owner-b": { firebaseUid: "fb-m40-owner-b", email: "owner.b@mizan.test", emailVerified: true, signInProvider: "password" },
  });

  return {
    aeA,
    aeB,
    ccA,
    customerLinkA,
    empA1,
    empA2,
    empB1,
    tokenVerifier,
  };
}

describe("PR #14 — Wave E4 Slice 4: M40 Projects & Time Tracking (PostgreSQL + REST)", () => {
  it("applies the complete 36-migration chain idempotently, updates M40 registry, and enforces Fail-Closed 0030 pre-checks", async () => {
    const db = await createIsolatedDb("mig30");
    try {
      const allFiles = listMigrationFiles(DEFAULT_MIGRATIONS_DIR);
      assert.equal(allFiles.length, 44);
      const first = await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      assert.equal(first.length, 44);
      const second = await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      assert.equal(second.length, 44);
      assert.ok(second.every((m) => !m.newlyApplied));

      const regRes = await db.adminExec.query<{
        required_read_permission: string;
        dependencies: unknown;
        is_implemented: boolean;
      }>(
        `SELECT required_read_permission, dependencies, is_implemented
         FROM public.universal_modules_registry WHERE module_code = 'M40'`
      );
      assert.equal(regRes.rows[0]?.required_read_permission, "project.read");
      assert.deepEqual(regRes.rows[0]?.dependencies, ["M35", "M37"]);
      assert.equal(regRes.rows[0]?.is_implemented, true);

      // Verify static Fail-Closed DO block exists in 0030
      const sql0030 = readFileSync(
        resolve(DEFAULT_MIGRATIONS_DIR, "0030_e4_m40_projects_and_time_tracking.sql"),
        "utf8"
      );
      assert.ok(sql0030.includes("RAISE EXCEPTION 'M40_LEGACY_PROJECT_INTEGRITY_INVALID"));
      assert.ok(sql0030.includes("RAISE EXCEPTION 'M40_LEGACY_TIME_ENTRY_INTEGRITY_INVALID"));
    } finally {
      await db.close();
    }
  });

  it("closes full M40 vertical: project CRUD, AUD-09 BigInt, Maker/Checker, SQL freeze, RBAC 5 roles, cost redaction, M56 backup, and 0.00 reconciliations", async () => {
    const db = await createIsolatedDb("full_cycle");
    try {
      await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      const world = await seedM40World(db.adminExec);
      const persistence = createPgPersistencePort(db.runner);
      const membershipStore = createPgMembershipStore(db.runner);
      const app = createMizanBackendApp({
        tokenVerifier: world.tokenVerifier,
        membershipStore,
        persistence,
      });

      // 1. RBAC on GET /projects/assignable-employees
      const empOpRes = await app.request(`/api/v1/entities/${world.aeA}/projects/assignable-employees`, {
        headers: { Authorization: "Bearer tok-m40-op-a" },
      });
      assert.equal(empOpRes.status, 200);
      const empOpJson = (await empOpRes.json()) as { data: { items: Array<Record<string, unknown>> } };
      assert.equal(empOpJson.data.items.length, 1);
      assert.equal(empOpJson.data.items[0]?.["employee_code"], "EMP-001");
      assert.equal("base_salary_minor" in (empOpJson.data.items[0] ?? {}), false);
      assert.equal("allowances_minor" in (empOpJson.data.items[0] ?? {}), false);
      assert.equal("deductions_minor" in (empOpJson.data.items[0] ?? {}), false);

      const empViewRes = await app.request(`/api/v1/entities/${world.aeA}/projects/assignable-employees`, {
        headers: { Authorization: "Bearer tok-m40-view-a" },
      });
      assert.equal(empViewRes.status, 403);

      const empAcctRes = await app.request(`/api/v1/entities/${world.aeA}/projects/assignable-employees`, {
        headers: { Authorization: "Bearer tok-m40-acct-a" },
      });
      assert.equal(empAcctRes.status, 403);

      // 2. Operator cannot create project
      const opCreateProj = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: "/projects",
        token: "tok-m40-op-a",
        payload: {
          project_code: "PRJ-OP",
          name: "Forbidden",
          currency_code: "SAR",
        },
      });
      assert.equal(opCreateProj.status, 403);

      // 3. Owner creates project (default status = planned), duplicate project_code rejected (409)
      const createProjIdem = `idem-proj-${randomUUID()}`;
      const createProjPayload = {
        project_code: "PRJ-2026-01",
        name: "Core ERP Rollout",
        currency_code: "SAR",
        budget_minor: "100000",
        cost_center_id: world.ccA,
        party_link_id: world.customerLinkA,
        manager_employee_id: world.empA1,
        start_date: "2026-01-01",
        target_end_date: "2026-12-31",
      };
      const createProj = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: "/projects",
        token: "tok-m40-owner-a",
        payload: createProjPayload,
        idemKey: createProjIdem,
      });
      assert.equal(createProj.status, 201);
      const proj = (createProj.json["data"] as { project: Record<string, unknown> }).project;
      const projectId = String(proj["id"]);
      assert.equal(proj["status"], "planned");
      assert.equal(typeof proj["budget_minor"], "string");
      assert.equal(proj["budget_minor"], "100000");

      // Idempotency replay & hash conflict
      const replayProj = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: "/projects",
        token: "tok-m40-owner-a",
        payload: createProjPayload,
        idemKey: createProjIdem,
      });
      assert.equal(replayProj.status, 200);

      const conflictHashProj = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: "/projects",
        token: "tok-m40-owner-a",
        payload: { ...createProjPayload, name: "Tampered" },
        idemKey: createProjIdem,
      });
      assert.equal(conflictHashProj.status, 409);

      const dupCodeProj = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: "/projects",
        token: "tok-m40-owner-a",
        payload: createProjPayload,
      });
      assert.equal(dupCodeProj.status, 409);

      // 4. Cannot log time on planned project
      const logOnPlanned = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: `/projects/${projectId}/time-entries`,
        token: "tok-m40-op-a",
        payload: {
          employee_id: world.empA1,
          work_date: "2026-03-01",
          duration_minutes: 45,
          hourly_rate_minor: "10000",
        },
      });
      assert.equal(logOnPlanned.status, 409);

      // 5. Activate project
      const activateRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: `/projects/${projectId}/status`,
        token: "tok-m40-admin-a",
        payload: { target_status: "active" },
      });
      assert.equal(activateRes.status, 200);

      // 6. Cross-entity employee rejected & inactive employee rejected
      const crossEmpRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: `/projects/${projectId}/time-entries`,
        token: "tok-m40-op-a",
        payload: {
          employee_id: world.empB1,
          work_date: "2026-03-01",
          duration_minutes: 60,
          hourly_rate_minor: "10000",
        },
      });
      assert.equal(crossEmpRes.status, 422);

      const inactiveEmpRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: `/projects/${projectId}/time-entries`,
        token: "tok-m40-op-a",
        payload: {
          employee_id: world.empA2,
          work_date: "2026-03-01",
          duration_minutes: 60,
          hourly_rate_minor: "10000",
        },
      });
      assert.equal(inactiveEmpRes.status, 409);

      // 7. Operator logs fractional duration (45m @ 10000 minor/hr = 7500 minor) -> cost redacted for operator!
      const te1Res = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: `/projects/${projectId}/time-entries`,
        token: "tok-m40-op-a",
        payload: {
          employee_id: world.empA1,
          work_date: "2026-03-02",
          duration_minutes: 45,
          billable: true,
          hourly_rate_minor: "10000",
          task_name: "Architecture review",
        },
      });
      assert.equal(te1Res.status, 201);
      const te1 = (te1Res.json["data"] as { entry: Record<string, unknown> }).entry;
      const te1Id = String(te1["id"]);
      assert.equal(te1["status"], "draft");
      assert.equal(te1["hourly_rate_minor"], null);
      assert.equal(te1["computed_amount_minor"], null);

      // INT64 overflow rejected
      const overflowRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: `/projects/${projectId}/time-entries`,
        token: "tok-m40-op-a",
        payload: {
          employee_id: world.empA1,
          work_date: "2026-03-02",
          duration_minutes: 120,
          hourly_rate_minor: MAX_INT64.toString(),
        },
      });
      assert.equal(overflowRes.status, 422);

      // 8. Cannot complete project while draft/submitted time entries remain
      const prematureComplete = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: `/projects/${projectId}/status`,
        token: "tok-m40-owner-a",
        payload: { target_status: "completed" },
      });
      assert.equal(prematureComplete.status, 409);

      // 9. Operator edits draft (90m @ 10001 minor/hr -> 90*10001/60 = 15001.5 -> HALF_AWAY_FROM_ZERO = 15002)
      const te1Edit = await sendSignedCommand({
        app,
        method: "PATCH",
        aeId: world.aeA,
        subPath: `/projects/${projectId}/time-entries/${te1Id}`,
        token: "tok-m40-op-a",
        payload: { duration_minutes: 90, hourly_rate_minor: "10001" },
      });
      assert.equal(te1Edit.status, 200);

      // Submit by operator (Maker)
      const te1Sub = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: `/projects/${projectId}/time-entries/${te1Id}/submit`,
        token: "tok-m40-op-a",
        payload: {},
      });
      assert.equal(te1Sub.status, 200);

      // Operator cannot approve (RBAC 403)
      const opApprove = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: `/projects/${projectId}/time-entries/${te1Id}/approve`,
        token: "tok-m40-op-a",
        payload: {},
      });
      assert.equal(opApprove.status, 403);

      // Owner creates & submits te2, then Owner tries to self-approve -> Maker/Checker 403!
      const te2Res = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: `/projects/${projectId}/time-entries`,
        token: "tok-m40-owner-a",
        payload: {
          employee_id: world.empA1,
          work_date: "2026-03-03",
          duration_minutes: 20,
          billable: false,
          hourly_rate_minor: "100",
        },
      });
      assert.equal(te2Res.status, 201);
      const te2 = (te2Res.json["data"] as { entry: Record<string, unknown> }).entry;
      const te2Id = String(te2["id"]);
      assert.equal(te2["computed_amount_minor"], "33"); // 20*100/60 = 33.33 -> 33

      await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: `/projects/${projectId}/time-entries/${te2Id}/submit`,
        token: "tok-m40-owner-a",
        payload: {},
      });

      const selfApprove = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: `/projects/${projectId}/time-entries/${te2Id}/approve`,
        token: "tok-m40-owner-a",
        payload: {},
      });
      assert.equal(selfApprove.status, 403);

      // Checker (admin) approves te1, rejects te2
      const te1App = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: `/projects/${projectId}/time-entries/${te1Id}/approve`,
        token: "tok-m40-admin-a",
        payload: {},
      });
      assert.equal(te1App.status, 200);
      const approvedTe1 = (te1App.json["data"] as { entry: Record<string, unknown> }).entry;
      assert.equal(approvedTe1["status"], "approved");
      assert.equal(approvedTe1["computed_amount_minor"], "15002");

      const te2Rej = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: `/projects/${projectId}/time-entries/${te2Id}/reject`,
        token: "tok-m40-admin-a",
        payload: { rejection_reason: "Duplicate entry" },
      });
      assert.equal(te2Rej.status, 200);

      // 10. SQL triggers freeze approved time entry against UPDATE and DELETE
      await assert.rejects(
        () =>
          withTenantAppTransaction(db.runner, world.aeA, async (tx) => {
            await tx.query(`UPDATE public.time_entries SET duration_minutes = 1 WHERE id = $1`, [te1Id]);
          }),
        /TIME_ENTRY_APPROVED_IMMUTABLE/
      );
      await assert.rejects(
        () =>
          withTenantAppTransaction(db.runner, world.aeA, async (tx) => {
            await tx.query(`DELETE FROM public.time_entries WHERE id = $1`, [te1Id]);
          }),
        /permission denied|TIME_ENTRY_DELETE_FORBIDDEN/
      );

      // 11. Project detail summary: rejected excluded, BigInt strings, viewer redacted
      const detailOwnerRes = await app.request(`/api/v1/entities/${world.aeA}/projects/${projectId}`, {
        headers: { Authorization: "Bearer tok-m40-owner-a" },
      });
      assert.equal(detailOwnerRes.status, 200);
      const detailOwner = (await detailOwnerRes.json()) as {
        data: { summary: Record<string, unknown> };
      };
      assert.equal(detailOwner.data.summary["total_minutes"], 90);
      assert.equal(detailOwner.data.summary["rejected_count"], 1);
      assert.equal(detailOwner.data.summary["approved_cost_minor"], "15002");
      assert.equal(detailOwner.data.summary["approved_billable_minor"], "15002");
      assert.equal(detailOwner.data.summary["budget_remaining_minor"], "84998");
      assert.equal(detailOwner.data.summary["budget_overrun_minor"], "0");
      // 15002 * 10000 / 100000 = 1500.2 -> 1500
      assert.equal(detailOwner.data.summary["utilization_bps"], "1500");

      const detailViewerRes = await app.request(`/api/v1/entities/${world.aeA}/projects/${projectId}`, {
        headers: { Authorization: "Bearer tok-m40-view-a" },
      });
      assert.equal(detailViewerRes.status, 200);
      const detailViewer = (await detailViewerRes.json()) as {
        data: { summary: Record<string, unknown> };
      };
      assert.equal(detailViewer.data.summary["total_minutes"], 90);
      assert.equal(detailViewer.data.summary["approved_cost_minor"], null);
      assert.equal(detailViewer.data.summary["utilization_bps"], null);

      // 12. Zero-budget project returns utilization_bps = null
      const zeroBudgetRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: "/projects",
        token: "tok-m40-owner-a",
        payload: {
          project_code: "PRJ-ZERO",
          name: "Zero Budget",
          currency_code: "SAR",
          budget_minor: "0",
        },
      });
      assert.equal(zeroBudgetRes.status, 201);
      const zeroProjId = String(
        (zeroBudgetRes.json["data"] as { project: Record<string, unknown> }).project["id"]
      );
      const zeroDetailRes = await app.request(`/api/v1/entities/${world.aeA}/projects/${zeroProjId}`, {
        headers: { Authorization: "Bearer tok-m40-owner-a" },
      });
      const zeroDetail = (await zeroDetailRes.json()) as { data: { summary: Record<string, unknown> } };
      assert.equal(zeroDetail.data.summary["utilization_bps"], null);

      // 13. Complete project now that all time entries are resolved (approved/rejected)
      const completeRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: `/projects/${projectId}/status`,
        token: "tok-m40-owner-a",
        payload: { target_status: "completed", actual_end_date: "2026-03-10" },
      });
      assert.equal(completeRes.status, 200);

      // 14. Five reconciliation views remain 0.00
      const reconRes = await withTenantAppTransaction(db.runner, world.aeA, async (tx) => {
        const r = await tx.query<{ view_name: string; variance: string }>(
          `SELECT 'ar' AS view_name, COALESCE(SUM(ABS(variance_minor)), 0)::text AS variance FROM public.v_reconciliation_ar
           UNION ALL
           SELECT 'ap', COALESCE(SUM(ABS(variance_minor)), 0)::text FROM public.v_reconciliation_ap
           UNION ALL
           SELECT 'cash', COALESCE(SUM(ABS(variance_minor)), 0)::text FROM public.v_reconciliation_cash
           UNION ALL
           SELECT 'inventory', COALESCE(SUM(ABS(variance_minor)), 0)::text FROM public.v_reconciliation_inventory
           UNION ALL
           SELECT 'fixed_assets', COALESCE(SUM(ABS(variance_minor)), 0)::text FROM public.v_reconciliation_fixed_assets`
        );
        return r.rows;
      });
      for (const row of reconRes) {
        assert.equal(row.variance, "0", `Reconciliation view ${row.view_name} must remain 0`);
      }

      // 15. M56 backup includes projects & time_entries and isolates AE B
      const backupRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: "/backup-jobs",
        token: "tok-m40-owner-a",
        payload: { notes: "M40 E4 Snapshot" },
      });
      assert.equal(backupRes.status, 201);
      const backupId = String(backupRes.json["resource_id"]);
      const backupRow = await db.adminExec.query<{ iv_b64: string; auth_tag_b64: string; ciphertext_b64: string }>(
        `SELECT iv_b64, auth_tag_b64, ciphertext_b64 FROM public.backup_jobs WHERE accounting_entity_id = $1 AND id = $2`,
        [world.aeA, backupId]
      );
      assert.equal(backupRow.rows.length, 1);
      const decrypted = decryptM56BackupRow(world.aeA, backupRow.rows[0]!);
      const tables = decrypted["tables"] as Record<string, unknown[]>;
      assert.ok(Array.isArray(tables["projects"]) && tables["projects"].length >= 2);
      assert.ok(Array.isArray(tables["time_entries"]) && tables["time_entries"].length >= 2);
      for (const row of [...tables["projects"], ...tables["time_entries"]] as Array<Record<string, unknown>>) {
        assert.equal(row["accounting_entity_id"], world.aeA);
      }

      // AE B cannot see AE A project
      const crossRead = await app.request(`/api/v1/entities/${world.aeB}/projects/${projectId}`, {
        headers: { Authorization: "Bearer tok-m40-owner-b" },
      });
      assert.equal(crossRead.status, 404);

      // PR-A: idempotency recovery for M40 and M38.
      const recovery = { db, verifier: world.tokenVerifier, tokens: ["tok-m40-owner-a", "tok-m40-admin-a", "tok-m40-acct-a", "tok-m40-op-a", "tok-m40-view-a"], aeId: world.aeA };
      await assertRecoveryContract({ ...recovery, kind: "project", table: "projects", actorRole: "admin", record: "project", costFields: [], downgradeTo: "viewer" });
      await assertRecoveryContract({
        ...recovery, kind: "time_entry", table: "time_entries", actorRole: "admin", record: "entry",
        costFields: ["hourly_rate_minor", "computed_amount_minor"], downgradeTo: "operator",
      });

      const payrollPeriod = randomUUID();
      const [salaryAcc, payableAcc, deductionsAcc] = [randomUUID(), randomUUID(), randomUUID()];
      await db.adminExec.query(
        `INSERT INTO public.fiscal_periods (id, accounting_entity_id, code, name, start_date, end_date, status)
         VALUES ($1, $2, 'PAY-2026', 'Payroll 2026', '2026-01-01', '2099-12-31', 'open')`,
        [payrollPeriod, world.aeA]
      );
      await db.adminExec.query(
        `INSERT INTO public.ledger_accounts (id, accounting_entity_id, code, name, account_class, normal_side, currency_code, is_postable)
         VALUES ($1, $4, '6100', 'Salaries', 'expense', 'debit', 'SAR', true),
                ($2, $4, '2300', 'Payroll Payable', 'liability', 'credit', 'SAR', true),
                ($3, $4, '2310', 'Deductions Payable', 'liability', 'credit', 'SAR', true)`,
        [salaryAcc, payableAcc, deductionsAcc, world.aeA]
      );
      const payrollRes = await sendSignedCommand({
        app, method: "POST", aeId: world.aeA, subPath: "/payroll-runs", token: "tok-m40-acct-a",
        payload: {
          run_code: "PR-A-001", fiscal_period_id: payrollPeriod, currency_code: "SAR", exchange_rate: "1.000000",
          salary_expense_account_id: salaryAcc, payroll_payable_account_id: payableAcc,
          deductions_payable_account_id: deductionsAcc, employee_ids: [world.empA1],
        },
      });
      assert.equal(payrollRes.status, 201, JSON.stringify(payrollRes.json));
      await assertRecoveryContract({
        ...recovery, kind: "payroll_run", table: "payroll_runs", actorRole: "accountant", record: null,
        costFields: ["gross_total_minor", "net_total_minor"], downgradeTo: "operator",
      });
      await assertRecoveryClassification(db, world.aeA, ["project", "time_entry", "payroll_run"]);
    } finally {
      await db.close();
    }
  });

  it("enforces two-connection concurrency safety on approveTimeEntry", async () => {
    if (!canRunTwoConnectionPgTests()) {
      return;
    }
    const db = await createIsolatedDb("concurrency");
    try {
      await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      const world = await seedM40World(db.adminExec);
      const persistence = createPgPersistencePort(db.runner);
      const membershipStore = createPgMembershipStore(db.runner);
      const app = createMizanBackendApp({
        tokenVerifier: world.tokenVerifier,
        membershipStore,
        persistence,
      });

      const projRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: "/projects",
        token: "tok-m40-owner-a",
        payload: {
          project_code: "PRJ-RACE",
          name: "Race Test",
          currency_code: "SAR",
          status: "active",
        },
      });
      const projectId = String((projRes.json["data"] as { project: { id: string } }).project.id);

      const teRes = await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: `/projects/${projectId}/time-entries`,
        token: "tok-m40-op-a",
        payload: {
          employee_id: world.empA1,
          work_date: "2026-03-05",
          duration_minutes: 60,
          hourly_rate_minor: "5000",
        },
      });
      const entryId = String((teRes.json["data"] as { entry: { id: string } }).entry.id);

      await sendSignedCommand({
        app,
        method: "POST",
        aeId: world.aeA,
        subPath: `/projects/${projectId}/time-entries/${entryId}/submit`,
        token: "tok-m40-op-a",
        payload: {},
      });

      const [r1, r2] = await Promise.all([
        sendSignedCommand({
          app,
          method: "POST",
          aeId: world.aeA,
          subPath: `/projects/${projectId}/time-entries/${entryId}/approve`,
          token: "tok-m40-admin-a",
          payload: {},
        }),
        sendSignedCommand({
          app,
          method: "POST",
          aeId: world.aeA,
          subPath: `/projects/${projectId}/time-entries/${entryId}/approve`,
          token: "tok-m40-owner-a",
          payload: {},
        }),
      ]);
      const statuses = [r1.status, r2.status].sort((a, b) => a - b);
      assert.deepEqual(statuses, [200, 409]);
    } finally {
      await db.close();
    }
  });
});
