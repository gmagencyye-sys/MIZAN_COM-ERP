import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { Pool } from "pg";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { computeCanonicalRequestHash } from "../src/contracts/canonical-hash.js";
import {
  DEFAULT_MIGRATIONS_DIR,
  listMigrationFiles,
  runForwardOnlyMigrations,
  type SqlExecutor,
} from "../src/db/pg-migrator.js";
import {
  createNodePgRunner,
  createPgMembershipStore,
  createPgPersistencePort,
  createSingleExecutorPgRunner,
  type PgSessionRunner,
} from "../src/db/pg-repository.js";
import { createMizanBackendApp } from "../src/http/app.js";
import type { TokenVerifier, VerifiedTokenClaims } from "../src/security/trusted-context.js";

interface IsolatedDb {
  readonly mode: "tcp-pg-pool" | "embedded-pglite";
  readonly adminExec: SqlExecutor;
  readonly runner: PgSessionRunner;
  close(): Promise<void>;
}

async function createIsolatedDb(label: string): Promise<IsolatedDb> {
  const dbUrl = process.env["DATABASE_URL"]?.trim();
  if (dbUrl) {
    const parsed = new URL(dbUrl);
    const tempDbName = `mizan_w3_${label}_${randomBytes(4).toString("hex")}`.toLowerCase();
    const maintUrl = new URL(dbUrl);
    maintUrl.pathname = "/postgres";
    const maintPool = new Pool({ connectionString: maintUrl.toString(), max: 2 });
    await maintPool.query(`
      DO $$
      BEGIN
        BEGIN CREATE ROLE mizan_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
        EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END;
        BEGIN CREATE ROLE mizan_internal NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
        EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END;
        BEGIN CREATE ROLE mizan_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
        EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END;
      END $$;
    `);
    await maintPool.query(`CREATE DATABASE ${tempDbName}`);
    parsed.pathname = `/${tempDbName}`;
    const pool = new Pool({ connectionString: parsed.toString(), max: 10 });
    const runner = createNodePgRunner(pool);
    const adminExec: SqlExecutor = {
      async query(text, params) {
        const res = await pool.query(text, params ? [...params] : undefined);
        return { rows: res.rows, rowCount: res.rowCount };
      },
      async exec(sql) {
        await pool.query(sql);
      },
    };
    return {
      mode: "tcp-pg-pool",
      adminExec,
      runner,
      async close() {
        await pool.end();
        const deadline = Date.now() + 4000;
        while (Date.now() < deadline) {
          const r = await maintPool.query<{ cnt: number }>(
            `SELECT count(*)::int AS cnt FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
            [tempDbName]
          );
          if ((r.rows[0]?.cnt ?? 0) === 0) break;
          await new Promise((res) => setTimeout(res, 50));
        }
        try {
          await maintPool.query(`DROP DATABASE IF EXISTS ${tempDbName} WITH (FORCE)`);
        } finally {
          await maintPool.end();
        }
      },
    };
  }

  const pglite = new PGlite({ extensions: { btree_gist } });
  await pglite.waitReady;
  const adminExec: SqlExecutor = {
    async query(text, params) {
      const res = await pglite.query(text, params ? [...params] : undefined);
      return { rows: res.rows as readonly never[], rowCount: res.affectedRows ?? res.rows.length };
    },
    async exec(sql) {
      await pglite.exec(sql);
    },
  };
  await adminExec.exec(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mizan_owner') THEN
        CREATE ROLE mizan_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mizan_internal') THEN
        CREATE ROLE mizan_internal NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mizan_app') THEN
        CREATE ROLE mizan_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
      END IF;
    END $$;
  `);

  return {
    mode: "embedded-pglite",
    adminExec,
    runner: createSingleExecutorPgRunner(adminExec),
    async close() {
      await pglite.close();
    },
  };
}

function createMapTokenVerifier(claimsMap: Record<string, VerifiedTokenClaims>): TokenVerifier {
  return {
    async verifyBearerToken(token: string) {
      const hit = claimsMap[token];
      if (!hit) throw new Error("UNKNOWN_TEST_TOKEN");
      return hit;
    },
  };
}

describe("Wave 3 — V1.0 Operational Closure (PostgreSQL / PGlite Suite)", () => {
  it("verifies M01, M02, M03, Historical AR/AP Aging + GL Recon, Customer Statement, M45 Maker-Checker, M55 Audit Pagination, and strict RLS with zero new migrations", async () => {
    const db = await createIsolatedDb("closure");
    try {
      // 1. Migrations strictly 0001..0020 (zero new 0021)
      const files = listMigrationFiles(DEFAULT_MIGRATIONS_DIR);
      assert.equal(files.length, 20, "Wave 3 must add zero new SQL migrations");
      const applied = await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      assert.equal(applied.length, 20);
      const rerun = await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      assert.ok(rerun.every((r) => r.newlyApplied === false));

      // Seed principals, workspaces, entities A & B, currencies, legal entities, sites, memberships
      const ownerA = randomUUID();
      const checkerA = randomUUID();
      const viewerA = randomUUID();
      const ownerB = randomUUID();
      const wsA = randomUUID();
      const wsB = randomUUID();
      const aeA = randomUUID();
      const aeB = randomUUID();
      const leA = randomUUID();
      const leB = randomUUID();
      const siteA = randomUUID();
      const siteB = randomUUID();
      const fpA1 = randomUUID();
      const fpA2 = randomUUID();

      await db.adminExec.query(
        `INSERT INTO public.principals (id, firebase_uid, username, display_name, email, status)
         VALUES
           ($1, 'fb-w3-owner-a', 'w3_owner_a', 'Owner A', 'ownera@w3.test', 'active'),
           ($2, 'fb-w3-checker-a', 'w3_checker_a', 'Checker A', 'checkera@w3.test', 'active'),
           ($3, 'fb-w3-viewer-a', 'w3_viewer_a', 'Viewer A', 'viewera@w3.test', 'active'),
           ($4, 'fb-w3-owner-b', 'w3_owner_b', 'Owner B', 'ownerb@w3.test', 'active')`,
        [ownerA, checkerA, viewerA, ownerB]
      );
      await db.adminExec.query(
        `INSERT INTO public.workspaces (id, workspace_type, display_name, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
         VALUES
           ($1, 'organization', 'WS Alpha', $3, 'Owner A', $3, 'Owner A'),
           ($2, 'organization', 'WS Beta', $4, 'Owner B', $4, 'Owner B')`,
        [wsA, wsB, ownerA, ownerB]
      );
      await db.adminExec.query(
        `INSERT INTO public.accounting_entities (id, workspace_id, entity_type, display_name, setup_state, base_currency_code, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
         VALUES
           ($1, $3, 'business', 'Alpha Co', 'configured', 'SAR', $5, 'Owner A', $5, 'Owner A'),
           ($2, $4, 'business', 'Beta Co', 'configured', 'SAR', $6, 'Owner B', $6, 'Owner B')`,
        [aeA, aeB, wsA, wsB, ownerA, ownerB]
      );
      await db.adminExec.query(
        `INSERT INTO public.currencies (accounting_entity_id, code, name, symbol, minor_unit_scale, display_scale, is_base)
         VALUES
           ($1, 'SAR', 'Saudi Riyal', 'SAR', 2, 2, true),
           ($2, 'SAR', 'Saudi Riyal', 'SAR', 2, 2, true)`,
        [aeA, aeB]
      );
      await db.adminExec.query(
        `INSERT INTO public.legal_entities (id, workspace_id, legal_name, country_code)
         VALUES ($1, $3, 'Alpha LLC', 'SA'), ($2, $4, 'Beta LLC', 'SA')`,
        [leA, leB, wsA, wsB]
      );
      await db.adminExec.query(
        `INSERT INTO public.accounting_entity_legal_entity_links (accounting_entity_id, legal_entity_id)
         VALUES ($1, $2), ($3, $4)`,
        [aeA, leA, aeB, leB]
      );
      await db.adminExec.query(
        `INSERT INTO public.sites (id, accounting_entity_id, code, display_name, is_main, is_active)
         VALUES ($1, $3, 'HQ-A', 'HQ Alpha', true, true), ($2, $4, 'HQ-B', 'HQ Beta', true, true)`,
        [siteA, siteB, aeA, aeB]
      );
      await db.adminExec.query(
        `INSERT INTO public.accounting_entity_memberships (accounting_entity_id, principal_id, role_code, status)
         VALUES
           ($1, $3, 'owner', 'active'),
           ($1, $4, 'admin', 'active'),
           ($1, $5, 'viewer', 'active'),
           ($2, $6, 'owner', 'active')`,
        [aeA, aeB, ownerA, checkerA, viewerA, ownerB]
      );

      // Build Hono app backed by REAL Postgres/PGlite runner
      const tokenVerifier = createMapTokenVerifier({
        "tok-owner-a": { firebaseUid: "fb-w3-owner-a", email: "ownera@w3.test", signInProvider: "password" },
        "tok-checker-a": { firebaseUid: "fb-w3-checker-a", email: "checkera@w3.test", signInProvider: "password" },
        "tok-viewer-a": { firebaseUid: "fb-w3-viewer-a", email: "viewera@w3.test", signInProvider: "password" },
        "tok-owner-b": { firebaseUid: "fb-w3-owner-b", email: "ownerb@w3.test", signInProvider: "password" },
      });
      const app = createMizanBackendApp({
        tokenVerifier,
        membershipStore: createPgMembershipStore(db.runner),
        persistence: createPgPersistencePort(db.runner),
        clock: { nowUtcIso: () => "2026-03-01T12:00:00.000Z" },
      });

      async function api(
        method: "GET" | "POST" | "PATCH" | "PUT",
        path: string,
        aeId: string,
        token: string,
        payload?: Record<string, unknown>,
        idemKey?: string,
        expectedVersion?: number
      ) {
        const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
        if (idemKey) headers["Idempotency-Key"] = idemKey;
        if (payload !== undefined) {
          headers["Content-Type"] = "application/json";
          if (method !== "GET") {
            const { requestHash } = computeCanonicalRequestHash({
              method,
              path: path.split("?")[0]!,
              accountingEntityId: aeId,
              payload,
              ...(expectedVersion !== undefined ? { expectedVersion } : {}),
            });
            headers["X-Request-Hash"] = requestHash;
          }
        }
        const res = await app.request(path, {
          method,
          headers,
          ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}),
        });
        const json = (await res.json()) as Record<string, unknown>;
        return { status: res.status, json };
      }

      // 2. M03: Fiscal Periods (create, dup, 23P01 overlap, adjacent)
      const p1 = await api(
        "POST",
        `/api/v1/entities/${aeA}/fiscal-periods`,
        aeA,
        "tok-owner-a",
        { code: "2026-01", name: "Jan 2026", start_date: "2026-01-01", end_date: "2026-01-31" },
        "pg-w3-fp-1"
      );
      assert.equal(p1.status, 201, JSON.stringify(p1.json));
      const periodJanId = ((p1.json["data"] as Record<string, unknown>)["id"]) as string;

      const pDup = await api(
        "POST",
        `/api/v1/entities/${aeA}/fiscal-periods`,
        aeA,
        "tok-owner-a",
        { code: "2026-01", name: "Dup Jan", start_date: "2026-03-01", end_date: "2026-03-31" },
        "pg-w3-fp-dup"
      );
      assert.equal(pDup.status, 409);

      const pOverlap = await api(
        "POST",
        `/api/v1/entities/${aeA}/fiscal-periods`,
        aeA,
        "tok-owner-a",
        { code: "2026-OVL", name: "Overlap", start_date: "2026-01-15", end_date: "2026-02-15" },
        "pg-w3-fp-ovl"
      );
      assert.equal(pOverlap.status, 409);

      const p2 = await api(
        "POST",
        `/api/v1/entities/${aeA}/fiscal-periods`,
        aeA,
        "tok-owner-a",
        { code: "2026-02", name: "Feb 2026", start_date: "2026-02-01", end_date: "2026-02-28" },
        "pg-w3-fp-2"
      );
      assert.equal(p2.status, 201);
      const periodFebId = ((p2.json["data"] as Record<string, unknown>)["id"]) as string;

      // 3. M02: CoA CRUD + Cycle + Deactivate Guard + Posting Maps + RLS Isolation
      const accParent = await api(
        "POST",
        `/api/v1/entities/${aeA}/accounts`,
        aeA,
        "tok-owner-a",
        {
          code: "1000",
          name: "Assets",
          account_class: "asset",
          normal_side: "debit",
          currency_code: "SAR",
          is_postable: false,
        },
        "pg-w3-acc-1000"
      );
      assert.equal(accParent.status, 201, JSON.stringify(accParent.json));
      const parentId = ((accParent.json["data"] as Record<string, unknown>)["id"]) as string;

      const accDup = await api(
        "POST",
        `/api/v1/entities/${aeA}/accounts`,
        aeA,
        "tok-owner-a",
        { code: "1000", name: "Dup", account_class: "asset", normal_side: "debit", currency_code: "SAR" },
        "pg-w3-acc-dup"
      );
      assert.equal(accDup.status, 409);

      const accAr = await api(
        "POST",
        `/api/v1/entities/${aeA}/accounts`,
        aeA,
        "tok-owner-a",
        { code: "1200", name: "AR Control", account_class: "asset", normal_side: "debit", currency_code: "SAR", parent_id: parentId, is_postable: true },
        "pg-w3-acc-1200"
      );
      assert.equal(accAr.status, 201);
      const arId = ((accAr.json["data"] as Record<string, unknown>)["id"]) as string;

      const accCash = await api(
        "POST",
        `/api/v1/entities/${aeA}/accounts`,
        aeA,
        "tok-owner-a",
        { code: "1010", name: "Cash", account_class: "asset", normal_side: "debit", currency_code: "SAR", parent_id: parentId, is_postable: true },
        "pg-w3-acc-1010"
      );
      assert.equal(accCash.status, 201);
      const cashId = ((accCash.json["data"] as Record<string, unknown>)["id"]) as string;

      const accRev = await api(
        "POST",
        `/api/v1/entities/${aeA}/accounts`,
        aeA,
        "tok-owner-a",
        { code: "4000", name: "Sales Revenue", account_class: "revenue", normal_side: "credit", currency_code: "SAR", is_postable: true },
        "pg-w3-acc-4000"
      );
      assert.equal(accRev.status, 201);
      const revId = ((accRev.json["data"] as Record<string, unknown>)["id"]) as string;

      const accExp = await api(
        "POST",
        `/api/v1/entities/${aeA}/accounts`,
        aeA,
        "tok-owner-a",
        { code: "5100", name: "Office Expense", account_class: "expense", normal_side: "debit", currency_code: "SAR", is_postable: true },
        "pg-w3-acc-5100"
      );
      assert.equal(accExp.status, 201);
      const expAccId = ((accExp.json["data"] as Record<string, unknown>)["id"]) as string;

      const accUnused = await api(
        "POST",
        `/api/v1/entities/${aeA}/accounts`,
        aeA,
        "tok-owner-a",
        { code: "5999", name: "Unused Temp", account_class: "expense", normal_side: "debit", currency_code: "SAR", is_postable: true },
        "pg-w3-acc-5999"
      );
      assert.equal(accUnused.status, 201);
      const unusedId = ((accUnused.json["data"] as Record<string, unknown>)["id"]) as string;

      // Self-parent and ancestor cycle detection (409 ACCOUNT_CYCLE_DETECTED)
      const selfCycleErr = await api(
        "PATCH",
        `/api/v1/entities/${aeA}/accounts/${parentId}`,
        aeA,
        "tok-owner-a",
        { expected_version: 1, parent_id: parentId },
        "pg-w3-acc-self-cycle",
        1
      );
      assert.equal(selfCycleErr.status, 409);
      assert.equal(((selfCycleErr.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"], "ACCOUNT_CYCLE_DETECTED");

      const cycleErr = await api(
        "PATCH",
        `/api/v1/entities/${aeA}/accounts/${parentId}`,
        aeA,
        "tok-owner-a",
        { expected_version: 1, parent_id: arId },
        "pg-w3-acc-cycle",
        1
      );
      assert.equal(cycleErr.status, 409);
      assert.equal(((cycleErr.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"], "ACCOUNT_CYCLE_DETECTED");

      // Postable parent rejected on create AND update (409 INVALID_PARENT_ACCOUNT)
      const postableParentCreate = await api(
        "POST",
        `/api/v1/entities/${aeA}/accounts`,
        aeA,
        "tok-owner-a",
        { code: "1210", name: "Child Under Postable", account_class: "asset", normal_side: "debit", currency_code: "SAR", parent_id: arId, is_postable: true },
        "pg-w3-acc-pp-create"
      );
      assert.equal(postableParentCreate.status, 409);
      assert.equal(((postableParentCreate.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"], "INVALID_PARENT_ACCOUNT");

      const postableParentUpdate = await api(
        "PATCH",
        `/api/v1/entities/${aeA}/accounts/${cashId}`,
        aeA,
        "tok-owner-a",
        { expected_version: 1, parent_id: arId },
        "pg-w3-acc-pp-update",
        1
      );
      assert.equal(postableParentUpdate.status, 409);
      assert.equal(((postableParentUpdate.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"], "INVALID_PARENT_ACCOUNT");

      // Marking parent with active child as postable rejected (409 INVALID_PARENT_ACCOUNT)
      const parentBecomePostable = await api(
        "PATCH",
        `/api/v1/entities/${aeA}/accounts/${parentId}`,
        aeA,
        "tok-owner-a",
        { expected_version: 1, is_postable: true },
        "pg-w3-acc-parent-post",
        1
      );
      assert.equal(parentBecomePostable.status, 409);
      assert.equal(((parentBecomePostable.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"], "INVALID_PARENT_ACCOUNT");

      // Posting maps: valid + strict classification policy checks
      const pmAr = await api(
        "PUT",
        `/api/v1/entities/${aeA}/posting-maps/ar_control`,
        aeA,
        "tok-owner-a",
        { account_id: arId, is_active: true },
        "pg-w3-pm-ar"
      );
      assert.equal(pmAr.status, 200);

      // Block setting is_fx_position = true on account referenced by active posting map
      const fxFlagBlocked = await api(
        "PATCH",
        `/api/v1/entities/${aeA}/accounts/${arId}`,
        aeA,
        "tok-owner-a",
        { expected_version: 1, is_fx_position: true },
        "pg-w3-acc-fx-blocked",
        1
      );
      assert.equal(fxFlagBlocked.status, 409);
      assert.equal(((fxFlagBlocked.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"], "ACCOUNT_IN_USE");

      const pmInvalid = await api(
        "PUT",
        `/api/v1/entities/${aeA}/posting-maps/not_a_real_key`,
        aeA,
        "tok-owner-a",
        { account_id: arId, is_active: true },
        "pg-w3-pm-bad"
      );
      assert.equal(pmInvalid.status, 422);

      // Deactivate unused succeeds; deactivate mapped AR fails
      const deactOk = await api(
        "POST",
        `/api/v1/entities/${aeA}/accounts/${unusedId}/deactivate`,
        aeA,
        "tok-owner-a",
        { expected_version: 1, reason: "Not needed" },
        "pg-w3-deact-ok",
        1
      );
      assert.equal(deactOk.status, 200);

      const deactMapped = await api(
        "POST",
        `/api/v1/entities/${aeA}/accounts/${arId}/deactivate`,
        aeA,
        "tok-owner-a",
        { expected_version: 1, reason: "Should fail" },
        "pg-w3-deact-fail",
        1
      );
      assert.equal(deactMapped.status, 409);

      // Cross-entity RLS isolation: Owner B sees zero accounts from Entity A
      const crossRead = await api("GET", `/api/v1/entities/${aeB}/accounts`, aeB, "tok-owner-b");
      assert.equal(crossRead.status, 200);
      assert.equal(((crossRead.json["data"] as Record<string, unknown>)["items"] as unknown[]).length, 0);

      const crossForbidden = await api("GET", `/api/v1/entities/${aeA}/accounts`, aeA, "tok-owner-b");
      assert.ok(crossForbidden.status === 403 || crossForbidden.status === 404);

      // 4. Historical AR Aging + Customer Statement + GL Control Reconciliation + M01 Journal Register
      const wpId = randomUUID();
      const custLinkId = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.workspace_party_identities (id, workspace_id, display_name) VALUES ($1, $2, 'Acme Customer')`,
        [wpId, wsA]
      );
      await db.adminExec.query(
        `INSERT INTO public.accounting_entity_party_links (id, accounting_entity_id, workspace_party_id, party_kind, code, credit_limit_minor, currency_code, control_account_id)
         VALUES ($1, $2, $3, 'customer', 'CUST-001', 100000, 'SAR', $4)`,
        [custLinkId, aeA, wpId, arId]
      );

      // Post JE #1 (Sales Invoice 2026-01-10: DR AR 10000, CR Revenue 10000) + JE #2 (Cash Receipt 2026-02-20: DR Cash 4000, CR AR 4000)
      const jeInvId = randomUUID();
      const jeRcptId = randomUUID();
      const siId = randomUUID();
      const crId = randomUUID();
      const reqHashDummy = "a".repeat(64);

      await db.adminExec.query(
        `WITH je AS (
           INSERT INTO public.journal_entries (
             id, accounting_entity_id, site_id, document_number, entry_number, fiscal_period_id,
             entry_date, description, idempotency_key, request_hash,
             entity_name_snapshot, site_code_snapshot, site_name_snapshot,
             created_by_user_id, created_by_name, created_by_role, updated_by_user_id, updated_by_name
           ) VALUES
             ($1, $3, $4, 'JE-INV-1', 1, $5, '2026-01-10', 'Sales Invoice INV-001', 'seed-je-1', $7, 'Alpha Co', 'HQ-A', 'HQ Alpha', $8, 'Owner A', 'owner', $8, 'Owner A'),
             ($2, $3, $4, 'JE-RCPT-1', 2, $6, '2026-02-20', 'Partial Cash Receipt CR-001', 'seed-je-2', $7, 'Alpha Co', 'HQ-A', 'HQ Alpha', $8, 'Owner A', 'owner', $8, 'Owner A')
           RETURNING id
         )
         INSERT INTO public.postings (accounting_entity_id, journal_entry_id, line_no, account_id, currency_code, amount_minor, exchange_rate, base_amount_minor, memo)
         SELECT $3, id, v.line_no, v.account_id, 'SAR', v.amount_minor, 1.000000, v.amount_minor, v.memo
         FROM je
         JOIN (VALUES
           ($1::uuid, 1, $9::uuid, 10000::bigint, 'AR Invoice'),
           ($1::uuid, 2, $10::uuid, -10000::bigint, 'Sales Rev'),
           ($2::uuid, 1, $11::uuid, 4000::bigint, 'Cash Received'),
           ($2::uuid, 2, $9::uuid, -4000::bigint, 'AR Reduction')
         ) AS v(je_id, line_no, account_id, amount_minor, memo)
           ON v.je_id = je.id`,
        [jeInvId, jeRcptId, aeA, siteA, periodJanId, periodFebId, reqHashDummy, ownerA, arId, revId, cashId]
      );

      await db.adminExec.query(
        `INSERT INTO public.sales_invoices (
           id, accounting_entity_id, site_id, document_number, status, party_link_id, fiscal_period_id,
           issue_date, due_date, currency_code, exchange_rate, subtotal_minor, tax_total_minor, grand_total_minor,
           base_amount_minor, total_cost_minor, journal_entry_id, idempotency_key, request_hash,
           entity_name_snapshot, site_code_snapshot, site_name_snapshot,
           created_by_user_id, created_by_name, created_by_role, updated_by_user_id, updated_by_name
         ) VALUES (
           $1, $2, $3, 'INV-001', 'posted', $4, $5,
           '2026-01-10', '2026-02-09', 'SAR', 1.000000, 10000, 0, 10000,
           10000, 0, $6, 'seed-si-1', $7,
           'Alpha Co', 'HQ-A', 'HQ Alpha',
           $8, 'Owner A', 'owner', $8, 'Owner A'
         )`,
        [siId, aeA, siteA, custLinkId, periodJanId, jeInvId, reqHashDummy, ownerA]
      );
      await db.adminExec.query(
        `INSERT INTO public.cash_receipts (
           id, accounting_entity_id, site_id, document_number, receipt_date,
           currency_code, exchange_rate, amount_minor, base_amount_minor, journal_entry_id,
           party_link_id, fiscal_period_id, idempotency_key, request_hash,
           created_by_user_id, created_by_name, created_by_role, updated_by_user_id, updated_by_name
         ) VALUES (
           $1, $2, $3, 'CR-001', '2026-02-20',
           'SAR', 1.000000, 4000, 4000, $4,
           $5, $6, 'seed-cr-1', $7,
           $8, 'Owner A', 'owner', $8, 'Owner A'
         )`,
        [crId, aeA, siteA, jeRcptId, custLinkId, periodFebId, reqHashDummy, ownerA]
      );
      await db.adminExec.query(
        `INSERT INTO public.invoice_payment_allocations (accounting_entity_id, sales_invoice_id, cash_receipt_id, allocated_minor, created_by_user_id)
         VALUES ($1, $2, $3, 4000, $4)`,
        [aeA, siId, crId, ownerA]
      );

      // Historical aging BEFORE partial receipt (as_of_date = 2026-02-10 => 1 day past due, full 10000 outstanding!)
      const agingBefore = await api(
        "GET",
        `/api/v1/entities/${aeA}/reports/aging?ledger_type=ar&as_of_date=2026-02-10`,
        aeA,
        "tok-owner-a"
      );
      assert.equal(agingBefore.status, 200, JSON.stringify(agingBefore.json));
      const abData = agingBefore.json["data"] as Record<string, unknown>;
      assert.equal(abData["reconciliation_status"], "RECONCILED");
      const abCurr = ((abData["by_currency"] as Array<Record<string, unknown>>)[0])!;
      assert.equal(abCurr["currency_code"], "SAR");
      assert.equal(abCurr["subledger_balance_minor"], "10000");
      assert.equal(abCurr["gl_control_balance_minor"], "10000");
      assert.equal((abCurr["buckets"] as Record<string, string>)["days_1_30"], "10000");

      // Aging AFTER partial receipt (as_of_date = 2026-03-01 => 6000 outstanding, RECONCILED with GL!)
      const agingAfter = await api(
        "GET",
        `/api/v1/entities/${aeA}/reports/aging?ledger_type=ar&as_of_date=2026-03-01`,
        aeA,
        "tok-owner-a"
      );
      assert.equal(agingAfter.status, 200);
      const aaData = agingAfter.json["data"] as Record<string, unknown>;
      assert.equal(aaData["reconciliation_status"], "RECONCILED");
      const aaCurr = ((aaData["by_currency"] as Array<Record<string, unknown>>)[0])!;
      assert.equal(aaCurr["subledger_balance_minor"], "6000");
      assert.equal(aaCurr["gl_control_balance_minor"], "6000");

      // Customer statement (per-currency separated)
      const stmt = await api(
        "GET",
        `/api/v1/entities/${aeA}/customers/${custLinkId}/statement?from_date=2026-01-01&to_date=2026-03-01`,
        aeA,
        "tok-owner-a"
      );
      assert.equal(stmt.status, 200, JSON.stringify(stmt.json));
      const stmtCurrs = ((stmt.json["data"] as Record<string, unknown>)["currencies"]) as Array<Record<string, unknown>>;
      assert.equal(stmtCurrs.length, 1);
      assert.equal(stmtCurrs[0]!["currency_code"], "SAR");
      assert.equal(stmtCurrs[0]!["total_debit_minor"], "10000");
      assert.equal(stmtCurrs[0]!["total_credit_minor"], "4000");
      assert.equal(stmtCurrs[0]!["closing_balance_minor"], "6000");

      // Receivables list
      const recv = await api("GET", `/api/v1/entities/${aeA}/receivables?as_of_date=2026-03-01`, aeA, "tok-owner-a");
      assert.equal(recv.status, 200);
      const recvItems = ((recv.json["data"] as Record<string, unknown>)["items"]) as Array<Record<string, unknown>>;
      assert.equal(recvItems.length, 1);
      assert.equal(recvItems[0]!["outstanding_minor"], "6000");

      // AP Aging endpoint works cleanly
      const apAging = await api("GET", `/api/v1/entities/${aeA}/reports/aging?ledger_type=ap&as_of_date=2026-03-01`, aeA, "tok-owner-a");
      assert.equal(apAging.status, 200);

      // M01 Journal Register search + pagination + detail
      const regPage1 = await api("GET", `/api/v1/entities/${aeA}/journal-entries?limit=1&offset=0`, aeA, "tok-owner-a");
      assert.equal(regPage1.status, 200);
      assert.equal((regPage1.json["data"] as Record<string, unknown>)["total_count"], 2);
      const jeDetailId = (((regPage1.json["data"] as Record<string, unknown>)["items"] as Array<Record<string, unknown>>)[0]!["id"]) as string;

      const jeDetail = await api("GET", `/api/v1/entities/${aeA}/journal-entries/${jeDetailId}`, aeA, "tok-owner-a");
      assert.equal(jeDetail.status, 200);
      assert.equal(((jeDetail.json["data"] as Record<string, unknown>)["lines"] as unknown[]).length, 2);

      // 5. M45 Unified Maker-Checker Approvals Inbox (real submitted expense claim!)
      const expId = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.expenses (
           id, accounting_entity_id, document_number, fiscal_period_id, expense_date,
           expense_account_id, currency_code, amount_minor, tax_minor, status, description, created_by_user_id
         ) VALUES (
           $1, $2, 'EXP-001', $3, '2026-02-15',
           $4, 'SAR', 2500, 0, 'submitted', 'Office Supplies', $5
         )`,
        [expId, aeA, periodFebId, expAccId, ownerA]
      );

      const submitRes = await api(
        "POST",
        `/api/v1/entities/${aeA}/approvals/submit`,
        aeA,
        "tok-owner-a",
        { document_type: "expense_claim", document_id: expId, note: "Please review supplies" },
        "pg-w3-app-sub-1"
      );
      assert.equal(submitRes.status, 201, JSON.stringify(submitRes.json));
      const approvalId = ((submitRes.json["data"] as Record<string, unknown>)["id"]) as string;

      // Maker self-approve blocked (409)
      const selfApprove = await api(
        "POST",
        `/api/v1/entities/${aeA}/approvals/${approvalId}/decide`,
        aeA,
        "tok-owner-a",
        { decision: "approve", note: "Self" },
        "pg-w3-app-self"
      );
      assert.equal(selfApprove.status, 409);

      // Viewer denied (403)
      const viewerApprove = await api(
        "POST",
        `/api/v1/entities/${aeA}/approvals/${approvalId}/decide`,
        aeA,
        "tok-viewer-a",
        { decision: "approve" },
        "pg-w3-app-viewer"
      );
      assert.equal(viewerApprove.status, 403);

      // Checker approves -> updates BOTH approval_instances AND expenses.status
      const checkerApprove = await api(
        "POST",
        `/api/v1/entities/${aeA}/approvals/${approvalId}/decide`,
        aeA,
        "tok-checker-a",
        { decision: "approve", note: "Approved by checker", expected_version: 1 },
        "pg-w3-app-ok",
        1
      );
      assert.equal(checkerApprove.status, 200, JSON.stringify(checkerApprove.json));
      assert.equal((checkerApprove.json["data"] as Record<string, unknown>)["status"], "approved");

      const expCheck = await db.adminExec.query<{ status: string }>(
        `SELECT status FROM public.expenses WHERE id = $1`,
        [expId]
      );
      assert.equal(expCheck.rows[0]?.status, "approved");

      // Duplicate decision rejected (409)
      const dupDecision = await api(
        "POST",
        `/api/v1/entities/${aeA}/approvals/${approvalId}/decide`,
        aeA,
        "tok-checker-a",
        { decision: "reject", note: "Late reject" },
        "pg-w3-app-dup"
      );
      assert.equal(dupDecision.status, 409);

      // 6. M55 Audit Events Pagination (disjoint pages, accurate total_count)
      const audP1 = await api("GET", `/api/v1/entities/${aeA}/audit-events?limit=2&offset=0`, aeA, "tok-owner-a");
      const audP2 = await api("GET", `/api/v1/entities/${aeA}/audit-events?limit=2&offset=2`, aeA, "tok-owner-a");
      assert.equal(audP1.status, 200);
      assert.equal(audP2.status, 200);
      const a1 = audP1.json["data"] as Record<string, unknown>;
      const a2 = audP2.json["data"] as Record<string, unknown>;
      const totalAudit = a1["total_count"] as number;
      assert.ok(totalAudit >= 4, `Expected >= 4 audit events, got ${totalAudit}`);
      assert.equal(a1["limit"], 2);
      assert.equal(a1["offset"], 0);
      assert.equal(a2["offset"], 2);
      const ids1 = new Set(((a1["events"] as Array<Record<string, unknown>>)).map((e) => String(e["id"])));
      const ids2 = ((a2["events"] as Array<Record<string, unknown>>)).map((e) => String(e["id"]));
      for (const id2 of ids2) {
        assert.ok(!ids1.has(id2), "Audit pagination pages must be strictly disjoint");
      }

      void fpA1;
      void fpA2;
    } finally {
      await db.close();
    }
  });

  it("Hardening P0 (15 checks): enforces 30-key posting map policy + committed audit + zero impact, CoA SQL pagination, and M45 concurrency/live-source/fail-closed reject integrity", async () => {
    const db = await createIsolatedDb("hardening");
    try {
      const files = listMigrationFiles(DEFAULT_MIGRATIONS_DIR);
      assert.equal(files.length, 20);
      await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);

      const ownerA = randomUUID();
      const checkerA = randomUUID();
      const ownerB = randomUUID();
      const wsA = randomUUID();
      const wsB = randomUUID();
      const aeA = randomUUID();
      const aeB = randomUUID();
      const leA = randomUUID();
      const leB = randomUUID();
      const siteA = randomUUID();
      const siteB = randomUUID();

      await db.adminExec.query(
        `INSERT INTO public.principals (id, firebase_uid, username, display_name, email, status)
         VALUES
           ($1, 'fb-h-owner-a', 'h_owner_a', 'H Owner A', 'hownera@w3.test', 'active'),
           ($2, 'fb-h-checker-a', 'h_checker_a', 'H Checker A', 'hcheckera@w3.test', 'active'),
           ($3, 'fb-h-owner-b', 'h_owner_b', 'H Owner B', 'hownerb@w3.test', 'active')`,
        [ownerA, checkerA, ownerB]
      );
      await db.adminExec.query(
        `INSERT INTO public.workspaces (id, workspace_type, display_name, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
         VALUES
           ($1, 'organization', 'WS H Alpha', $3, 'H Owner A', $3, 'H Owner A'),
           ($2, 'organization', 'WS H Beta', $4, 'H Owner B', $4, 'H Owner B')`,
        [wsA, wsB, ownerA, ownerB]
      );
      await db.adminExec.query(
        `INSERT INTO public.accounting_entities (id, workspace_id, entity_type, display_name, setup_state, base_currency_code, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
         VALUES
           ($1, $3, 'business', 'Alpha H Co', 'configured', 'SAR', $5, 'H Owner A', $5, 'H Owner A'),
           ($2, $4, 'business', 'Beta H Co', 'configured', 'SAR', $6, 'H Owner B', $6, 'H Owner B')`,
        [aeA, aeB, wsA, wsB, ownerA, ownerB]
      );
      await db.adminExec.query(
        `INSERT INTO public.currencies (accounting_entity_id, code, name, symbol, minor_unit_scale, display_scale, is_base)
         VALUES
           ($1, 'SAR', 'Saudi Riyal', 'SAR', 2, 2, true),
           ($1, 'USD', 'US Dollar', 'USD', 2, 2, false),
           ($2, 'SAR', 'Saudi Riyal', 'SAR', 2, 2, true)`,
        [aeA, aeB]
      );
      await db.adminExec.query(
        `INSERT INTO public.legal_entities (id, workspace_id, legal_name, country_code)
         VALUES ($1, $3, 'Alpha H LLC', 'SA'), ($2, $4, 'Beta H LLC', 'SA')`,
        [leA, leB, wsA, wsB]
      );
      await db.adminExec.query(
        `INSERT INTO public.accounting_entity_legal_entity_links (accounting_entity_id, legal_entity_id)
         VALUES ($1, $2), ($3, $4)`,
        [aeA, leA, aeB, leB]
      );
      await db.adminExec.query(
        `INSERT INTO public.sites (id, accounting_entity_id, code, display_name, is_main, is_active)
         VALUES ($1, $3, 'HQ-HA', 'HQ H Alpha', true, true), ($2, $4, 'HQ-HB', 'HQ H Beta', true, true)`,
        [siteA, siteB, aeA, aeB]
      );
      await db.adminExec.query(
        `INSERT INTO public.accounting_entity_memberships (accounting_entity_id, principal_id, role_code, status)
         VALUES
           ($1, $3, 'owner', 'active'),
           ($1, $4, 'admin', 'active'),
           ($2, $5, 'owner', 'active')`,
        [aeA, aeB, ownerA, checkerA, ownerB]
      );

      const tokenVerifier = createMapTokenVerifier({
        "tok-h-owner-a": { firebaseUid: "fb-h-owner-a", email: "hownera@w3.test", signInProvider: "password" },
        "tok-h-checker-a": { firebaseUid: "fb-h-checker-a", email: "hcheckera@w3.test", signInProvider: "password" },
        "tok-h-owner-b": { firebaseUid: "fb-h-owner-b", email: "hownerb@w3.test", signInProvider: "password" },
      });
      const app = createMizanBackendApp({
        tokenVerifier,
        membershipStore: createPgMembershipStore(db.runner),
        persistence: createPgPersistencePort(db.runner),
        clock: { nowUtcIso: () => "2026-03-01T12:00:00.000Z" },
      });

      async function api(
        method: "GET" | "POST" | "PATCH" | "PUT",
        path: string,
        aeId: string,
        token: string,
        payload?: Record<string, unknown>,
        idemKey?: string,
        expectedVersion?: number
      ) {
        const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
        if (idemKey) headers["Idempotency-Key"] = idemKey;
        if (payload !== undefined) {
          headers["Content-Type"] = "application/json";
          if (method !== "GET") {
            const { requestHash } = computeCanonicalRequestHash({
              method,
              path: path.split("?")[0]!,
              accountingEntityId: aeId,
              payload,
              ...(expectedVersion !== undefined ? { expectedVersion } : {}),
            });
            headers["X-Request-Hash"] = requestHash;
          }
        }
        const res = await app.request(path, {
          method,
          headers,
          ...(payload !== undefined ? { body: JSON.stringify(payload) } : {}),
        });
        const json = (await res.json()) as Record<string, unknown>;
        return { status: res.status, json };
      }

      async function createAcc(code: string, name: string, account_class: string, normal_side: string, opts?: { currency_code?: string; is_postable?: boolean; is_fx_position?: boolean; parent_id?: string }) {
        const r = await api(
          "POST",
          `/api/v1/entities/${aeA}/accounts`,
          aeA,
          "tok-h-owner-a",
          {
            code,
            name,
            account_class,
            normal_side,
            currency_code: opts?.currency_code ?? "SAR",
            is_postable: opts?.is_postable ?? true,
            is_fx_position: opts?.is_fx_position ?? false,
            ...(opts?.parent_id ? { parent_id: opts.parent_id } : {}),
          },
          `h-acc-${code}`
        );
        assert.equal(r.status, 201, `Failed creating ${code}: ${JSON.stringify(r.json)}`);
        return ((r.json["data"] as Record<string, unknown>)["id"]) as string;
      }

      // Create minimal account per (account_class, normal_side) signature + header + foreign + fx_position
      const hdrAsset = await createAcc("1000", "Assets Header", "asset", "debit", { is_postable: false });
      const assetDr = await createAcc("1100", "Asset Debit", "asset", "debit", { parent_id: hdrAsset });
      const assetCr = await createAcc("1900", "Accumulated Depr", "asset", "credit", { parent_id: hdrAsset });
      const liabCr = await createAcc("2100", "Liability Credit", "liability", "credit");
      const eqCr = await createAcc("3100", "Retained Earnings", "equity", "credit");
      const revCr = await createAcc("4100", "Sales Revenue", "revenue", "credit");
      const revDr = await createAcc("4200", "Sales Returns", "revenue", "debit");
      const expDr = await createAcc("5100", "Expense Debit", "expense", "debit");
      const expCr = await createAcc("5200", "Purchase Allowance", "expense", "credit");
      const fxPosAcc = await createAcc("1180", "FX Position EUR/USD", "asset", "debit", { is_fx_position: true });
      const usdAcc = await createAcc("1190", "USD Bank", "asset", "debit", { currency_code: "USD" });

      // (1) & (2) Reject wrong class, wrong normal_side, FX position, and foreign currency
      const badCases: Array<{ key: string; acc: string; label: string }> = [
        { key: "sales_revenue", acc: assetDr, label: "sales_revenue->asset" },
        { key: "ar_control", acc: expDr, label: "ar_control->expense" },
        { key: "sales_revenue", acc: revDr, label: "sales_revenue->contra-revenue(debit)" },
        { key: "ar_control", acc: assetCr, label: "ar_control->contra-asset(credit)" },
        { key: "cash_control", acc: fxPosAcc, label: "cash_control->fx_position" },
        { key: "bank_control", acc: usdAcc, label: "bank_control->USD(non-base)" },
      ];
      for (const bc of badCases) {
        const res = await api(
          "PUT",
          `/api/v1/entities/${aeA}/posting-maps/${bc.key}`,
          aeA,
          "tok-h-owner-a",
          { account_id: bc.acc, is_active: true },
          `h-bad-pm-${bc.label}`
        );
        assert.equal(res.status, 422, `Expected 422 for ${bc.label}, got ${res.status}`);
        assert.equal(
          ((res.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"],
          "INVALID_POSTING_MAP_ACCOUNT",
          bc.label
        );
      }

      // (3) Zero financial impact AND committed posting_map.rejected audit rows
      const countsAfterReject = await db.adminExec.query<{ pm: number; je: number; po: number; aud: number }>(
        `SELECT
           (SELECT count(*)::int FROM public.posting_maps WHERE accounting_entity_id = $1) AS pm,
           (SELECT count(*)::int FROM public.journal_entries WHERE accounting_entity_id = $1) AS je,
           (SELECT count(*)::int FROM public.postings WHERE accounting_entity_id = $1) AS po,
           (SELECT count(*)::int FROM public.audit_logs WHERE accounting_entity_id = $1 AND action = 'posting_map.rejected') AS aud`,
        [aeA]
      );
      assert.equal(countsAfterReject.rows[0]?.pm, 0);
      assert.equal(countsAfterReject.rows[0]?.je, 0);
      assert.equal(countsAfterReject.rows[0]?.po, 0);
      assert.equal(countsAfterReject.rows[0]?.aud, badCases.length);

      // (4) ALL 30 canonical posting map keys succeed with valid accounts
      const validMappings: ReadonlyArray<readonly [string, string]> = [
        ["ar_control", assetDr],
        ["inventory_control", assetDr],
        ["cash_control", assetDr],
        ["bank_control", assetDr],
        ["tax_input", assetDr],
        ["fixed_asset_control", assetDr],
        ["cip_control", assetDr],
        ["fx_clearing", assetDr],
        ["accumulated_depreciation", assetCr],
        ["ap_control", liabCr],
        ["grni_control", liabCr],
        ["tax_output", liabCr],
        ["expense_payable", liabCr],
        ["retained_earnings", eqCr],
        ["sales_revenue", revCr],
        ["inventory_gain", revCr],
        ["interest_income", revCr],
        ["sales_returns", revDr],
        ["cogs", expDr],
        ["purchase_expense", expDr],
        ["purchase_price_variance", expDr],
        ["depreciation_expense", expDr],
        ["inventory_variance", expDr],
        ["inventory_loss", expDr],
        ["bank_charges", expDr],
        ["purchase_allowance", expCr],
        ["fx_gain_loss", revCr],
        ["realized_fx_gain_loss", expDr],
        ["unrealized_fx_gain_loss", revCr],
        ["asset_disposal_gain_loss", expDr],
      ];
      assert.equal(validMappings.length, 30);
      for (const [k, accId] of validMappings) {
        const res = await api(
          "PUT",
          `/api/v1/entities/${aeA}/posting-maps/${k}`,
          aeA,
          "tok-h-owner-a",
          { account_id: accId, is_active: true },
          `h-ok-pm-${k}`
        );
        assert.equal(res.status, 200, `Expected 200 for ${k}: ${JSON.stringify(res.json)}`);
      }

      // (5) & (6) Hierarchy 3-node cycle check (A -> B -> C, then C -> A blocked with 409)
      const hA = await createAcc("8000", "Hdr A", "asset", "debit", { is_postable: false });
      const hB = await createAcc("8100", "Hdr B", "asset", "debit", { is_postable: false, parent_id: hA });
      const hC = await createAcc("8200", "Hdr C", "asset", "debit", { is_postable: false, parent_id: hB });
      const cyc3 = await api(
        "PATCH",
        `/api/v1/entities/${aeA}/accounts/${hA}`,
        aeA,
        "tok-h-owner-a",
        { expected_version: 1, parent_id: hC },
        "h-cyc3-check",
        1
      );
      assert.equal(cyc3.status, 409);
      assert.equal(((cyc3.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"], "ACCOUNT_CYCLE_DETECTED");

      // (7) True SQL Pagination + filters on GET /accounts
      const accP1 = await api("GET", `/api/v1/entities/${aeA}/accounts?limit=2&offset=0&is_postable=true`, aeA, "tok-h-owner-a");
      const accP2 = await api("GET", `/api/v1/entities/${aeA}/accounts?limit=2&offset=2&is_postable=true`, aeA, "tok-h-owner-a");
      assert.equal(accP1.status, 200);
      assert.equal(accP2.status, 200);
      const ap1 = accP1.json["data"] as Record<string, unknown>;
      const ap2 = accP2.json["data"] as Record<string, unknown>;
      assert.equal(ap1["limit"], 2);
      assert.equal(ap1["offset"], 0);
      assert.equal(ap2["offset"], 2);
      assert.equal(ap1["total_count"], 10);
      const codes1 = (ap1["items"] as Array<Record<string, unknown>>).map((i) => String(i["code"]));
      const codes2 = (ap2["items"] as Array<Record<string, unknown>>).map((i) => String(i["code"]));
      assert.deepEqual([...codes1, ...codes2], ["1100", "1180", "1190", "1900"]);

      const accHdrOnly = await api("GET", `/api/v1/entities/${aeA}/accounts?is_postable=false&account_class=asset&search=Hdr`, aeA, "tok-h-owner-a");
      assert.equal(accHdrOnly.status, 200);
      assert.equal(((accHdrOnly.json["data"] as Record<string, unknown>)["total_count"]), 3);

      // Seed fiscal period + supplier + customer + documents for M45 tests (8..15)
      const fpRes = await api(
        "POST",
        `/api/v1/entities/${aeA}/fiscal-periods`,
        aeA,
        "tok-h-owner-a",
        { code: "2026-02", name: "Feb 2026", start_date: "2026-02-01", end_date: "2026-02-28" },
        "h-fp-2026-02"
      );
      assert.equal(fpRes.status, 201);
      const fpId = ((fpRes.json["data"] as Record<string, unknown>)["id"]) as string;

      const wpSup = randomUUID();
      const supLink = randomUUID();
      await db.adminExec.query(
        `INSERT INTO public.workspace_party_identities (id, workspace_id, display_name) VALUES ($1, $2, 'Vendor H')`,
        [wpSup, wsA]
      );
      await db.adminExec.query(
        `INSERT INTO public.accounting_entity_party_links (id, accounting_entity_id, workspace_party_id, party_kind, code, credit_limit_minor, currency_code, control_account_id)
         VALUES ($1, $2, $3, 'supplier', 'SUP-H1', 100000, 'SAR', $4)`,
        [supLink, aeA, wpSup, liabCr]
      );

      // Seed live pending documents WITHOUT approval_instances rows
      const expSubmitted1 = randomUUID(); // approve flow
      const expSubmitted2 = randomUUID(); // reject flow
      const expDraft = randomUUID();      // non-pending flow
      const expDirect = randomUUID();     // direct domain_document decision
      const supInvPending = randomUUID(); // unsupported reject flow
      const remPending = randomUUID();    // remittance_change_request reject supported
      const fxPropPending = randomUUID(); // exchange_rate_proposal reject supported
      const reqHashDummy = "b".repeat(64);

      await db.adminExec.query(
        `INSERT INTO public.expenses (
           id, accounting_entity_id, document_number, fiscal_period_id, expense_date,
           expense_account_id, currency_code, amount_minor, tax_minor, status, description, created_by_user_id
         ) VALUES
           ($1, $5, 'EXP-H1', $6, '2026-02-10', $7, 'SAR', 1500, 0, 'submitted', 'Travel 1', $8),
           ($2, $5, 'EXP-H2', $6, '2026-02-11', $7, 'SAR', 2000, 0, 'submitted', 'Travel 2', $8),
           ($3, $5, 'EXP-H3-DRF', $6, '2026-02-12', $7, 'SAR', 500, 0, 'draft', 'Draft Only', $8),
           ($4, $5, 'EXP-H4-DIR', $6, '2026-02-13', $7, 'SAR', 900, 0, 'submitted', 'Direct Decide', $8)`,
        [expSubmitted1, expSubmitted2, expDraft, expDirect, aeA, fpId, expDr, ownerA]
      );

      await db.adminExec.query(
        `INSERT INTO public.supplier_invoices (
           id, accounting_entity_id, site_id, document_number, status, workflow_status, party_link_id, fiscal_period_id,
           issue_date, due_date, currency_code, exchange_rate, subtotal_minor, tax_total_minor, grand_total_minor,
           idempotency_key, request_hash, entity_name_snapshot,
           created_by_user_id, created_by_name, created_by_role, updated_by_user_id, updated_by_name
         ) VALUES (
           $1, $2, $3, 'PINV-H1', 'draft', 'matched', $4, $5,
           '2026-02-14', '2026-03-14', 'SAR', 1.000000, 3000, 0, 3000,
           'h-pinv-1', $6, 'Alpha H Co',
           $7, 'H Owner A', 'owner', $7, 'H Owner A'
         )`,
        [supInvPending, aeA, siteA, supLink, fpId, reqHashDummy, ownerA]
      );

      await db.adminExec.query(
        `INSERT INTO public.supplier_remittance_change_requests (
           id, accounting_entity_id, party_link_id, status, reason, requested_by_user_id, requested_by_name
         ) VALUES ($1, $2, $3, 'pending', 'New IBAN', $4, 'H Owner A')`,
        [remPending, aeA, supLink, ownerA]
      );

      await db.adminExec.query(
        `INSERT INTO public.exchange_rate_proposals (
           id, accounting_entity_id, document_number, from_currency, to_currency, effective_date, proposed_rate,
           source, status, proposed_by_user_id, proposed_by_name, idempotency_key, request_hash
         ) VALUES (
           $1, $2, 'FXP-H1', 'USD', 'SAR', '2026-02-15', 3.750000,
           'manual', 'pending', $3, 'H Owner A', 'h-fxp-1', $4
         )`,
        [fxPropPending, aeA, ownerA, reqHashDummy]
      );

      // (8) Live pending domain_documents surfaced in inbox WITHOUT approval_instances + SQL pagination + RLS
      const inboxP1 = await api("GET", `/api/v1/entities/${aeA}/approvals?limit=2&offset=0`, aeA, "tok-h-owner-a");
      const inboxP2 = await api("GET", `/api/v1/entities/${aeA}/approvals?limit=2&offset=2`, aeA, "tok-h-owner-a");
      assert.equal(inboxP1.status, 200);
      assert.equal(inboxP2.status, 200);
      const ip1 = inboxP1.json["data"] as Record<string, unknown>;
      const ip2 = inboxP2.json["data"] as Record<string, unknown>;
      assert.equal(ip1["total_count"], 6, "Should surface all 6 live pending docs (excluding draft EXP-H3-DRF)");
      const idsP1 = new Set((ip1["items"] as Array<Record<string, unknown>>).map((x) => String(x["id"])));
      const idsP2 = (ip2["items"] as Array<Record<string, unknown>>).map((x) => String(x["id"]));
      for (const id2 of idsP2) assert.ok(!idsP1.has(id2), "Approvals pagination pages must be strictly disjoint");

      const inboxB = await api("GET", `/api/v1/entities/${aeB}/approvals`, aeB, "tok-h-owner-b");
      assert.equal(inboxB.status, 200);
      assert.equal(((inboxB.json["data"] as Record<string, unknown>)["total_count"]), 0, "Owner B must see zero approvals from Entity A");

      // Verify supports_reject metadata on all items
      const inboxAll = await api("GET", `/api/v1/entities/${aeA}/approvals?limit=50&offset=0`, aeA, "tok-h-owner-a");
      const allItems = ((inboxAll.json["data"] as Record<string, unknown>)["items"]) as Array<Record<string, unknown>>;
      const byDoc = new Map(allItems.map((i) => [String(i["document_id"]), i]));
      assert.equal(byDoc.get(supInvPending)?.["supports_reject"], false);
      assert.ok(typeof byDoc.get(supInvPending)?.["reject_block_reason"] === "string");
      assert.equal(byDoc.get(expSubmitted1)?.["supports_reject"], true);
      assert.equal(byDoc.get(remPending)?.["supports_reject"], true);
      assert.equal(byDoc.get(fxPropPending)?.["supports_reject"], true);

      // (9) Concurrent duplicate submitApprovalRequest -> exactly one 201 and one 409 APPROVAL_ALREADY_PENDING
      const [conc1, conc2] = await Promise.all([
        api("POST", `/api/v1/entities/${aeA}/approvals/submit`, aeA, "tok-h-owner-a", { document_type: "expense_claim", document_id: expSubmitted1, note: "Race 1" }, "h-race-1"),
        api("POST", `/api/v1/entities/${aeA}/approvals/submit`, aeA, "tok-h-owner-a", { document_type: "expense_claim", document_id: expSubmitted1, note: "Race 2" }, "h-race-2"),
      ]);
      const statuses = [conc1.status, conc2.status].sort((a, b) => a - b);
      assert.deepEqual(statuses, [201, 409], `Expected [201, 409], got ${JSON.stringify([conc1, conc2])}`);
      const conflictRes = conc1.status === 409 ? conc1 : conc2;
      assert.equal(((conflictRes.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"], "APPROVAL_ALREADY_PENDING");
      const winnerRes = conc1.status === 201 ? conc1 : conc2;
      const app1Id = ((winnerRes.json["data"] as Record<string, unknown>)["id"]) as string;

      const aiCount = await db.adminExec.query<{ cnt: number }>(
        `SELECT count(*)::int AS cnt FROM public.approval_instances WHERE accounting_entity_id = $1 AND entity_id = $2 AND status = 'pending'`,
        [aeA, expSubmitted1]
      );
      assert.equal(aiCount.rows[0]?.cnt, 1);

      // (10) Missing / cross-AE document on submitApprovalRequest -> 404
      const missingSub = await api("POST", `/api/v1/entities/${aeA}/approvals/submit`, aeA, "tok-h-owner-a", { document_type: "expense_claim", document_id: randomUUID(), note: "Missing" }, "h-sub-miss");
      assert.equal(missingSub.status, 404);
      const crossSub = await api("POST", `/api/v1/entities/${aeB}/approvals/submit`, aeB, "tok-h-owner-b", { document_type: "expense_claim", document_id: expSubmitted1, note: "Cross AE" }, "h-sub-cross");
      assert.equal(crossSub.status, 404);

      // (11) Non-pending document (draft) on submitApprovalRequest -> 409 DOCUMENT_NOT_PENDING_APPROVAL
      const draftSub = await api("POST", `/api/v1/entities/${aeA}/approvals/submit`, aeA, "tok-h-owner-a", { document_type: "expense_claim", document_id: expDraft, note: "Draft" }, "h-sub-draft");
      assert.equal(draftSub.status, 409);
      assert.equal(((draftSub.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"], "DOCUMENT_NOT_PENDING_APPROVAL");

      // (12) Fail-closed reject on unsupported type (supplier_invoice) + real approve & real reject on supported types
      const supRejectDirect = await api(
        "POST",
        `/api/v1/entities/${aeA}/approvals/${supInvPending}/decide`,
        aeA,
        "tok-h-checker-a",
        { decision: "reject", note: "Cannot reject AP bill here" },
        "h-sup-rej-blocked"
      );
      assert.equal(supRejectDirect.status, 409);
      assert.equal(((supRejectDirect.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"], "REJECTION_NOT_SUPPORTED");
      const supStatusCheck = await db.adminExec.query<{ status: string; workflow_status: string }>(
        `SELECT status, workflow_status FROM public.supplier_invoices WHERE id = $1`,
        [supInvPending]
      );
      assert.equal(supStatusCheck.rows[0]?.status, "draft");
      assert.equal(supStatusCheck.rows[0]?.workflow_status, "matched");

      // Real reject on expense_claim (via direct domain_document decision)
      const expReject = await api(
        "POST",
        `/api/v1/entities/${aeA}/approvals/${expSubmitted2}/decide`,
        aeA,
        "tok-h-checker-a",
        { decision: "reject", note: "Missing receipt" },
        "h-exp-rej-ok"
      );
      assert.equal(expReject.status, 200, JSON.stringify(expReject.json));
      assert.equal((expReject.json["data"] as Record<string, unknown>)["status"], "rejected");

      // (14) Self-approval, stale expected_version, approve, and duplicate decision
      const selfApp = await api("POST", `/api/v1/entities/${aeA}/approvals/${app1Id}/decide`, aeA, "tok-h-owner-a", { decision: "approve" }, "h-self-app");
      assert.equal(selfApp.status, 409);
      assert.equal(((selfApp.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"], "SELF_APPROVAL_FORBIDDEN");

      const staleVer = await api("POST", `/api/v1/entities/${aeA}/approvals/${app1Id}/decide`, aeA, "tok-h-checker-a", { decision: "approve", expected_version: 99 }, "h-stale-ver", 99);
      assert.equal(staleVer.status, 409);
      assert.equal((staleVer.json["error"] as Record<string, unknown>)["code"], "STALE_VERSION");

      const approveOk = await api("POST", `/api/v1/entities/${aeA}/approvals/${app1Id}/decide`, aeA, "tok-h-checker-a", { decision: "approve", note: "Looks good", expected_version: 1 }, "h-app1-ok", 1);
      assert.equal(approveOk.status, 200, JSON.stringify(approveOk.json));
      assert.equal((approveOk.json["data"] as Record<string, unknown>)["status"], "approved");

      const dupDec = await api("POST", `/api/v1/entities/${aeA}/approvals/${app1Id}/decide`, aeA, "tok-h-checker-a", { decision: "reject", note: "Too late" }, "h-app1-dup");
      assert.equal(dupDec.status, 409);
      assert.equal(((dupDec.json["error"] as Record<string, unknown>)["details"] as Record<string, unknown>)["conflict_reason"], "APPROVAL_ALREADY_DECIDED");

      // (13) Source document state synced when transitioned outside M45
      const remSub = await api("POST", `/api/v1/entities/${aeA}/approvals/submit`, aeA, "tok-h-owner-a", { document_type: "remittance_change_request", document_id: remPending, note: "IBAN review" }, "h-rem-sub");
      assert.equal(remSub.status, 201);
      const remAppId = ((remSub.json["data"] as Record<string, unknown>)["id"]) as string;
      await db.adminExec.query(
        `UPDATE public.supplier_remittance_change_requests
         SET status = 'rejected', reviewed_by_user_id = $2, reviewed_by_name = 'H Checker A', reviewed_at_utc = now(), review_note = 'External reject'
         WHERE id = $1`,
        [remPending, checkerA]
      );
      const remDetail = await api("GET", `/api/v1/entities/${aeA}/approvals/${remAppId}`, aeA, "tok-h-owner-a");
      assert.equal(remDetail.status, 200);
      assert.equal((remDetail.json["data"] as Record<string, unknown>)["status"], "rejected");

      // (15) Direct domain_document approve + zero duplicate journal_entries / postings
      const directDec = await api("POST", `/api/v1/entities/${aeA}/approvals/${expDirect}/decide`, aeA, "tok-h-checker-a", { decision: "approve", note: "Direct approve" }, "h-exp-dir-ok");
      assert.equal(directDec.status, 200, JSON.stringify(directDec.json));
      const directReplay = await api("POST", `/api/v1/entities/${aeA}/approvals/${expDirect}/decide`, aeA, "tok-h-checker-a", { decision: "approve", note: "Direct approve" }, "h-exp-dir-ok");
      assert.equal(directReplay.status, 200);

      const glCounts = await db.adminExec.query<{ je: number; po: number }>(
        `SELECT
           (SELECT count(*)::int FROM public.journal_entries WHERE accounting_entity_id = $1) AS je,
           (SELECT count(*)::int FROM public.postings WHERE accounting_entity_id = $1) AS po`,
        [aeA]
      );
      assert.equal(glCounts.rows[0]?.je, 0, "Approving expense claims without posting must not create duplicate/unrequested JEs");
      assert.equal(glCounts.rows[0]?.po, 0);
    } finally {
      await db.close();
    }
  });
});
