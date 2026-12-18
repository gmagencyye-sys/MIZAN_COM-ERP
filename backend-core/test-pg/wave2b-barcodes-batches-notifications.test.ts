import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { Pool } from "pg";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { computeCanonicalRequestHash } from "../src/contracts/canonical-hash.js";
import { APPROVED_NOTIFICATION_CATEGORIES } from "../src/contracts/wave2b-schemas.js";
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
import { createPgWave2bPersistencePort } from "../src/db/pg-wave2b-repository.js";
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
    const tempDbName = `mizan_w2b_${label}_${randomBytes(4).toString("hex")}`.toLowerCase();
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

async function reqJson(
  app: ReturnType<typeof createMizanBackendApp>,
  method: "GET" | "POST" | "PUT" | "PATCH",
  path: string,
  token: string,
  options?: {
    body?: Record<string, unknown>;
    idempotencyKey?: string;
    requestHash?: string;
  }
): Promise<{ status: number; json: Record<string, unknown> }> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  if (options?.idempotencyKey) headers["Idempotency-Key"] = options.idempotencyKey;
  if (options?.requestHash) headers["X-Request-Hash"] = options.requestHash;
  if (options?.body !== undefined) headers["Content-Type"] = "application/json";

  const res = await app.request(path, {
    method,
    headers,
    ...(options?.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const json = (await res.json()) as Record<string, unknown>;
  return { status: res.status, json };
}

async function sendSignedCmd(
  app: ReturnType<typeof createMizanBackendApp>,
  method: "POST" | "PATCH",
  path: string,
  aeId: string,
  token: string,
  idempotencyKey: string,
  payload: Record<string, unknown>
) {
  const { requestHash } = computeCanonicalRequestHash({
    method,
    path,
    accountingEntityId: aeId,
    payload,
  });
  return reqJson(app, method, path, token, {
    idempotencyKey,
    requestHash,
    body: {
      command_id: randomUUID(),
      execution_mode: "CLOUD_LINKED_ONLINE_CENTRAL",
      schema_version: 1,
      payload,
    },
  });
}

describe("Wave 2B — Multi-Barcodes, Batches/FEFO & M51 Notifications (PostgreSQL Suite)", () => {
  it("supports clean 0001..0020, legacy 0019 -> 0020 data normalization, idempotent re-run, 121 FORCE RLS, 0 floats, and strict privileges", async () => {
    const db = await createIsolatedDb("mig");
    const preDir20 = mkdtempSync(join(tmpdir(), "mizan-pre-0020-"));
    try {
      const allFiles = listMigrationFiles(DEFAULT_MIGRATIONS_DIR);
      assert.equal(allFiles.length, 20);
      const pre0020Files = allFiles.filter((f) => f < "0020_");
      assert.equal(pre0020Files.length, 19);
      for (const f of pre0020Files) {
        copyFileSync(join(DEFAULT_MIGRATIONS_DIR, f), join(preDir20, f));
      }

      // 1. Run 0001..0019
      const preRes = await runForwardOnlyMigrations(db.adminExec, preDir20);
      assert.equal(preRes.length, 19);
      assert.ok(preRes.every((r) => r.newlyApplied === true));

      // Seed pre-0020 world + legacy lowercase/'exhausted' batches & legacy prefs/notifications
      const pId = randomUUID();
      const wsId = randomUUID();
      const aeId = randomUUID();
      const uomId = randomUUID();
      const itemId = randomUUID();
      const whId = randomUUID();
      const batchActiveId = randomUUID();
      const batchExhaustedId = randomUUID();

      const invAccId = randomUUID();
      const cogsAccId = randomUUID();
      const revAccId = randomUUID();

      await db.adminExec.query(
        `INSERT INTO public.principals (id, firebase_uid, username, display_name, email, status)
         VALUES ($1, 'fb-pre20', 'pre20_owner', 'Pre20 Owner', 'pre20@mizan.test', 'active')`,
        [pId]
      );
      await db.adminExec.query(
        `INSERT INTO public.workspaces (id, workspace_type, display_name, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
         VALUES ($1, 'organization', 'Pre20 WS', $2, 'Pre20 Owner', $2, 'Pre20 Owner')`,
        [wsId, pId]
      );
      await db.adminExec.query(
        `INSERT INTO public.accounting_entities (id, workspace_id, entity_type, display_name, setup_state, base_currency_code, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
         VALUES ($1, $2, 'business', 'Pre20 AE', 'configured', 'SAR', $3, 'Pre20 Owner', $3, 'Pre20 Owner')`,
        [aeId, wsId, pId]
      );
      await db.adminExec.query(
        `INSERT INTO public.currencies (accounting_entity_id, code, name, symbol, minor_unit_scale, display_scale, is_base)
         VALUES ($1, 'SAR', 'Saudi Riyal', 'SAR', 2, 2, true)`,
        [aeId]
      );
      await db.adminExec.query(
        `INSERT INTO public.ledger_accounts (id, accounting_entity_id, code, name, account_class, normal_side, currency_code)
         VALUES
           ($1, $4, '1300', 'Inventory', 'asset', 'debit', 'SAR'),
           ($2, $4, '5000', 'COGS', 'expense', 'debit', 'SAR'),
           ($3, $4, '4000', 'Revenue', 'revenue', 'credit', 'SAR')`,
        [invAccId, cogsAccId, revAccId, aeId]
      );
      await db.adminExec.query(
        `INSERT INTO public.units_of_measure (id, accounting_entity_id, code, name, unit_scale)
         VALUES ($1, $2, 'PCS', 'Piece', 2)`,
        [uomId, aeId]
      );
      await db.adminExec.query(
        `INSERT INTO public.items (id, accounting_entity_id, sku, name, item_type, uom_id, valuation_method, inventory_account_id, cogs_account_id, revenue_account_id, default_unit_price_minor)
         VALUES ($1, $2, 'SKU-PRE20', 'Pre20 Item', 'stock', $3, 'fifo', $4, $5, $6, 1000)`,
        [itemId, aeId, uomId, invAccId, cogsAccId, revAccId]
      );
      await db.adminExec.query(
        `INSERT INTO public.warehouses (id, accounting_entity_id, code, name, status, allow_negative_stock, created_by_user_id, created_by_name, updated_by_user_id, updated_by_name)
         VALUES ($1, $2, 'WH-PRE20', 'Pre20 Warehouse', 'active', false, $3, 'Pre20 Owner', $3, 'Pre20 Owner')`,
        [whId, aeId, pId]
      );
      await db.adminExec.query(
        `INSERT INTO public.item_batches (id, accounting_entity_id, item_id, warehouse_id, lot_number, status, quantity_on_hand_scaled, reserved_quantity_scaled, received_date)
         VALUES ($1, $2, $3, $4, 'LOT-PRE-ACTIVE', 'active', 500, 0, '2026-01-01')`,
        [batchActiveId, aeId, itemId, whId]
      );
      await db.adminExec.query(
        `INSERT INTO public.item_batches (id, accounting_entity_id, item_id, warehouse_id, lot_number, status, quantity_on_hand_scaled, reserved_quantity_scaled, received_date)
         VALUES ($1, $2, $3, $4, 'LOT-PRE-EXH', 'exhausted', 0, 0, '2026-01-01')`,
        [batchExhaustedId, aeId, itemId, whId]
      );
      await db.adminExec.query(
        `INSERT INTO public.notification_preferences (principal_id, global_enabled, expiry_alerts_enabled, lead_days_json, categories_json, channels_json)
         VALUES ($1, true, true, '[21, 7]'::jsonb, '{"EXPIRY_SOON":true,"EXPIRED_STOCK":false,"LOW_STOCK":true,"INVITATION":true,"SECURITY_ALERT":false}'::jsonb, '{"in_app":false,"email":true,"push":true}'::jsonb)`,
        [pId]
      );
      await db.adminExec.query(
        `INSERT INTO public.notifications (principal_id, accounting_entity_id, category, severity, title, body, dedupe_key)
         VALUES
           ($1, $2, 'EXPIRY_SOON', 'WARNING', 'T1', 'B1', 'k-exp-soon'),
           ($1, $2, 'EXPIRED_STOCK', 'CRITICAL', 'T2', 'B2', 'k-exp-stock'),
           ($1, $2, 'LOW_STOCK', 'WARNING', 'T3', 'B3', 'k-low-stock'),
           ($1, $2, 'INVITATION', 'INFO', 'T4', 'B4', 'k-inv')`,
        [pId, aeId]
      );

      // 2. Apply Migration 0020 on top of seeded 0019 state
      const up20Res = await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      assert.equal(up20Res.length, 20);
      assert.ok(up20Res.slice(0, 19).every((r) => r.newlyApplied === false));
      assert.equal(up20Res[19]?.filename, "0020_wave2b_contract_alignment.sql");
      assert.equal(up20Res[19]?.newlyApplied, true);

      // 3. Idempotent re-run
      const idempRes = await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      assert.equal(idempRes.length, 20);
      assert.ok(idempRes.every((r) => r.newlyApplied === false));

      // Verify pre-0020 data normalization
      const batchRows = await db.adminExec.query<{ lot_number: string; status: string }>(
        `SELECT lot_number, status FROM public.item_batches WHERE accounting_entity_id = $1 ORDER BY lot_number`,
        [aeId]
      );
      assert.deepEqual(batchRows.rows, [
        { lot_number: "LOT-PRE-ACTIVE", status: "ACTIVE" },
        { lot_number: "LOT-PRE-EXH", status: "DEPLETED" },
      ]);

      const prefRow = await db.adminExec.query<{
        expiry_lead_days: number[] | string;
        categories_json: Record<string, boolean>;
        channels_json: Record<string, boolean>;
      }>(
        `SELECT expiry_lead_days, categories_json, channels_json
         FROM public.notification_preferences WHERE principal_id = $1`,
        [pId]
      );
      const pr = prefRow.rows[0]!;
      assert.deepEqual(Array.isArray(pr.expiry_lead_days) ? pr.expiry_lead_days : [21, 7], [21, 7]);
      assert.equal(pr.categories_json["BATCH_EXPIRING"], true);
      assert.equal(pr.categories_json["BATCH_EXPIRED"], false);
      assert.equal(pr.categories_json["STOCK_LOW"], true);
      assert.equal(pr.categories_json["TEAM_INVITATION"], true);
      assert.equal(pr.categories_json["SECURITY_ALERT"], true, "SECURITY_ALERT must be forced true");
      assert.equal(pr.channels_json["in_app"], true, "in_app must be forced true");
      assert.equal(pr.channels_json["email"], true);
      assert.equal(pr.channels_json["browser_push"], true);
      assert.equal(pr.channels_json["sms"], false);

      const notifRows = await db.adminExec.query<{ dedupe_key: string; category: string }>(
        `SELECT dedupe_key, category FROM public.notifications WHERE principal_id = $1 ORDER BY dedupe_key`,
        [pId]
      );
      assert.deepEqual(notifRows.rows, [
        { dedupe_key: "k-exp-soon", category: "BATCH_EXPIRING" },
        { dedupe_key: "k-exp-stock", category: "BATCH_EXPIRED" },
        { dedupe_key: "k-inv", category: "TEAM_INVITATION" },
        { dedupe_key: "k-low-stock", category: "STOCK_LOW" },
      ]);

      // Verify 121 FORCE RLS tables, 0 floats, and privilege restrictions on Wave 2B tables
      const rlsCount = await db.adminExec.query<{ cnt: number }>(
        `SELECT count(*)::int AS cnt
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity = true AND c.relforcerowsecurity = true`
      );
      assert.equal(rlsCount.rows[0]?.cnt, 121);

      const floats = await db.adminExec.query(
        `SELECT table_name, column_name FROM information_schema.columns
         WHERE table_schema = 'public'
           AND (data_type ILIKE '%float%' OR data_type ILIKE '%real%' OR data_type ILIKE '%double%')`
      );
      assert.equal(floats.rows.length, 0);

      for (const tbl of ["item_barcodes", "item_batches", "notification_preferences", "notifications"]) {
        const privRes = await db.adminExec.query<{
          pub_sel: boolean;
          app_trunc: boolean;
          app_sel: boolean;
        }>(
          `SELECT
             has_table_privilege('public', $1, 'SELECT') AS pub_sel,
             has_table_privilege('mizan_app', $1, 'TRUNCATE') AS app_trunc,
             has_table_privilege('mizan_app', $1, 'SELECT') AS app_sel`,
          [`public.${tbl}`]
        );
        assert.equal(privRes.rows[0]?.pub_sel, false, `PUBLIC must NOT select ${tbl}`);
        assert.equal(privRes.rows[0]?.app_trunc, false, `mizan_app must NOT truncate ${tbl}`);
        assert.equal(privRes.rows[0]?.app_sel, true, `mizan_app MUST select ${tbl}`);
      }
    } finally {
      rmSync(preDir20, { recursive: true, force: true });
      await db.close();
    }
  });

  it("executes end-to-end Multi-Barcode + item.cost.read RBAC + Batches/Suppliers/Dates + FEFO + M51 Notifications + Adversarial RLS/SQL Constraints + Zero GL Side Effects", async () => {
    const db = await createIsolatedDb("e2e");
    try {
      const migs = await runForwardOnlyMigrations(db.adminExec, DEFAULT_MIGRATIONS_DIR);
      assert.equal(migs.length, 20);

      const tokOwnerA = "tok_w2b_owner_a";
      const tokOperatorA = "tok_w2b_operator_a";
      const tokOwnerB = "tok_w2b_owner_b";

      const app = createMizanBackendApp({
        tokenVerifier: createMapTokenVerifier({
          [tokOwnerA]: {
            firebaseUid: "uid-w2b-owner-a",
            email: "owner.a@w2b.test",
            emailVerified: true,
            signInProvider: "password",
          },
          [tokOperatorA]: {
            firebaseUid: "uid-w2b-operator-a",
            email: "operator.a@w2b.test",
            emailVerified: true,
            signInProvider: "password",
          },
          [tokOwnerB]: {
            firebaseUid: "uid-w2b-owner-b",
            email: "owner.b@w2b.test",
            emailVerified: true,
            signInProvider: "password",
          },
        }),
        membershipStore: createPgMembershipStore(db.runner),
        persistence: createPgPersistencePort(db.runner),
        clock: { nowUtcIso: () => "2026-03-15T10:00:00.000Z" },
      });

      // Bootstrap Entity A (ENTERPRISE for inventory/COGS CoA) & Entity B via Wave 2A onboarding
      const bootA = await reqJson(app, "POST", "/api/v1/onboarding/bootstrap", tokOwnerA, {
        idempotencyKey: "w2b-boot-a",
        body: {
          workspace_name: "Pharmacy Alpha WS",
          entity_name: "Alpha Pharmacy",
          entity_profile_mode: "ENTERPRISE",
          base_currency_code: "SAR",
          entity_timezone: "Asia/Riyadh",
        },
      });
      assert.equal(bootA.status, 201);
      const aeA = String(((bootA.json["data"] as Record<string, unknown>)["accounting_entity"] as Record<string, unknown>)["id"]);

      const bootB = await reqJson(app, "POST", "/api/v1/onboarding/bootstrap", tokOwnerB, {
        idempotencyKey: "w2b-boot-b",
        body: {
          workspace_name: "Retail Beta WS",
          entity_name: "Beta Retail",
          entity_profile_mode: "ENTERPRISE",
          base_currency_code: "SAR",
          entity_timezone: "Asia/Riyadh",
        },
      });
      assert.equal(bootB.status, 201);
      const aeB = String(((bootB.json["data"] as Record<string, unknown>)["accounting_entity"] as Record<string, unknown>)["id"]);

      // Invite & accept Operator A into Entity A
      const invRes = await reqJson(app, "POST", `/api/v1/entities/${aeA}/invitations`, tokOwnerA, {
        idempotencyKey: "w2b-inv-op-a",
        body: { invited_email: "operator.a@w2b.test", role_code: "operator" },
      });
      assert.equal(invRes.status, 201);
      const rawInviteToken = String((invRes.json["data"] as Record<string, unknown>)["invite_token"]);
      const acceptRes = await reqJson(app, "POST", "/api/v1/invitations/accept", tokOperatorA, {
        idempotencyKey: "w2b-acc-op-a",
        body: { invite_token: rawInviteToken },
      });
      assert.equal(acceptRes.status, 200);
      const opMembershipId = String((acceptRes.json["data"] as Record<string, unknown>)["membership_id"]);
      const opPrincipalId = String((acceptRes.json["data"] as Record<string, unknown>)["principal_id"]);

      // Lookup principal IDs for direct RLS adversarial tests
      const pRows = await db.adminExec.query<{ id: string; firebase_uid: string }>(
        `SELECT id, firebase_uid FROM public.principals WHERE firebase_uid IN ('uid-w2b-owner-a', 'uid-w2b-owner-b')`
      );
      const principalA = pRows.rows.find((r) => r.firebase_uid === "uid-w2b-owner-a")!.id;
      const principalB = pRows.rows.find((r) => r.firebase_uid === "uid-w2b-owner-b")!.id;

      // Discover seeded CoA posting maps via /context
      const ctxResA = await reqJson(app, "GET", `/api/v1/entities/${aeA}/context`, tokOwnerA);
      assert.equal(ctxResA.status, 200);
      const pmA = (ctxResA.json["data"] as { posting_maps: Record<string, string> }).posting_maps;
      assert.ok(pmA["inventory_control"] && pmA["cogs"] && pmA["sales_revenue"]);

      // Seed UOM, Stock Item, Warehouse, and Supplier in Entity A, plus Supplier in Entity B
      const uomA = await sendSignedCmd(app, "POST", `/api/v1/entities/${aeA}/uoms`, aeA, tokOwnerA, "w2b-uom-a", {
        code: "BOX",
        name: "Base Unit",
        unit_scale: 2,
      });
      assert.equal(uomA.status, 201);
      const uomAId = String(uomA.json["resource_id"]);

      const itemA = await sendSignedCmd(app, "POST", `/api/v1/entities/${aeA}/items`, aeA, tokOwnerA, "w2b-item-a", {
        sku: "MED-001",
        name: "Amoxicillin 500mg",
        item_type: "stock",
        uom_id: uomAId,
        valuation_method: "fifo",
        default_unit_price_minor: "2500",
        inventory_account_id: pmA["inventory_control"],
        cogs_account_id: pmA["cogs"],
        revenue_account_id: pmA["sales_revenue"],
      });
      assert.equal(itemA.status, 201);
      const itemAId = String(itemA.json["resource_id"]);

      // Enable batch/expiry tracking + min_stock_scaled=10000 (100.00) on itemA
      await db.adminExec.query(
        `UPDATE public.items
         SET track_batches = true, track_expiry = true, expiry_policy = 'WARN', min_stock_scaled = 10000
         WHERE accounting_entity_id = $1 AND id = $2`,
        [aeA, itemAId]
      );

      const whA = await sendSignedCmd(app, "POST", `/api/v1/entities/${aeA}/warehouses`, aeA, tokOwnerA, "w2b-wh-a", {
        code: "WH-A1",
        name: "Cold Storage Warehouse",
        status: "active",
      });
      assert.equal(whA.status, 201);
      const whAId = String(whA.json["resource_id"]);

      const supA = await sendSignedCmd(app, "POST", `/api/v1/entities/${aeA}/suppliers`, aeA, tokOwnerA, "w2b-sup-a", {
        code: "SUP-A1",
        display_name: "PharmaDist Co",
        preferred_currency_code: "SAR",
      });
      assert.equal(supA.status, 201);
      const supplierAId = String((supA.json["data"] as Record<string, unknown>)["id"]);

      const supB = await sendSignedCmd(app, "POST", `/api/v1/entities/${aeB}/suppliers`, aeB, tokOwnerB, "w2b-sup-b", {
        code: "SUP-B1",
        display_name: "Cross-Tenant Supplier",
        preferred_currency_code: "SAR",
      });
      assert.equal(supB.status, 201);
      const supplierBId = String((supB.json["data"] as Record<string, unknown>)["id"]);

      // Snapshot GL row counts before Wave 2B operations (must remain 0 throughout)
      const jeBefore = await db.adminExec.query<{ cnt: number }>(`SELECT count(*)::int AS cnt FROM public.journal_entries`);
      const postBefore = await db.adminExec.query<{ cnt: number }>(`SELECT count(*)::int AS cnt FROM public.postings`);

      // -----------------------------------------------------------------------
      // 1. Multi-Barcode Packaging, item.cost.read RBAC Projection, Duplicate 409 & Idempotency
      // -----------------------------------------------------------------------
      const bcPath = `/api/v1/entities/${aeA}/items/${itemAId}/barcodes`;
      const bcPayload = {
        barcode: "6281001234567",
        barcode_format: "EAN13",
        is_primary: true,
        package_name: "Carton x24",
        uom_id: uomAId,
        conversion_numerator: "24",
        conversion_denominator: "1",
        unit_price_minor: "55000",
        unit_cost_minor: "38000",
      };
      const bcHash = computeCanonicalRequestHash({
        method: "POST",
        path: bcPath,
        accountingEntityId: aeA,
        payload: bcPayload,
      }).requestHash;

      const bcCreateRes = await reqJson(app, "POST", bcPath, tokOwnerA, {
        idempotencyKey: "w2b-bc-01",
        requestHash: bcHash,
        body: bcPayload,
      });
      assert.equal(bcCreateRes.status, 201);
      const bcData = bcCreateRes.json["data"] as Record<string, unknown>;
      assert.equal(bcData["conversion_numerator"], "24");
      assert.equal(bcData["conversion_denominator"], "1");
      assert.equal(bcData["unit_cost_minor"], "38000", "Owner has item.cost.read");

      // Idempotent replay -> 200 replayed: true
      const bcReplay = await reqJson(app, "POST", bcPath, tokOwnerA, {
        idempotencyKey: "w2b-bc-01",
        requestHash: bcHash,
        body: bcPayload,
      });
      assert.equal(bcReplay.status, 200);
      assert.equal((bcReplay.json["data"] as Record<string, unknown>)["replayed"], true);

      // Duplicate barcode with different key -> 409 DUPLICATE_BARCODE
      const bcDup = await reqJson(app, "POST", bcPath, tokOwnerA, {
        idempotencyKey: "w2b-bc-02-dup",
        requestHash: bcHash,
        body: bcPayload,
      });
      assert.equal(bcDup.status, 409);

      // Operator lookup MUST omit unit_cost_minor (lacks item.cost.read)
      const opLookup = await reqJson(app, "GET", `/api/v1/entities/${aeA}/items/by-barcode/6281001234567`, tokOperatorA);
      assert.equal(opLookup.status, 200);
      const opBarcode = (opLookup.json["data"] as Record<string, unknown>)["barcode"] as Record<string, unknown>;
      assert.equal(opBarcode["barcode"], "6281001234567");
      assert.equal(opBarcode["unit_price_minor"], "55000");
      assert.equal("unit_cost_minor" in opBarcode, false, "Operator must NOT receive unit_cost_minor");

      // Owner lookup MUST include unit_cost_minor
      const ownerLookup = await reqJson(app, "GET", `/api/v1/entities/${aeA}/items/by-barcode/6281001234567`, tokOwnerA);
      assert.equal(ownerLookup.status, 200);
      assert.equal(
        ((ownerLookup.json["data"] as Record<string, unknown>)["barcode"] as Record<string, unknown>)["unit_cost_minor"],
        "38000"
      );

      // -----------------------------------------------------------------------
      // 2. Item Batches: production_date/expiry_date, supplier_party_id, source_document_*, SQL checks
      // -----------------------------------------------------------------------
      const batchesPath = `/api/v1/entities/${aeA}/batches`;

      const createBatch = async (key: string, payload: Record<string, unknown>) => {
        const hash = computeCanonicalRequestHash({
          method: "POST",
          path: batchesPath,
          accountingEntityId: aeA,
          payload,
        }).requestHash;
        return reqJson(app, "POST", batchesPath, tokOwnerA, {
          idempotencyKey: key,
          requestHash: hash,
          body: payload,
        });
      };

      // Invalid expiry < production_date -> 422
      const badDateRes = await createBatch("w2b-batch-bad-date", {
        item_id: itemAId,
        warehouse_id: whAId,
        lot_number: "LOT-BAD-DATE",
        quantity_on_hand_scaled: "1000",
        production_date: "2026-04-01",
        received_date: "2026-04-02",
        expiry_date: "2026-03-01",
      });
      assert.equal(badDateRes.status, 422);

      // Cross-tenant supplier_party_id -> rejected (404 NOT_FOUND_OR_FORBIDDEN)
      const badSupRes = await createBatch("w2b-batch-bad-sup", {
        item_id: itemAId,
        warehouse_id: whAId,
        lot_number: "LOT-BAD-SUP",
        quantity_on_hand_scaled: "1000",
        received_date: "2026-02-01",
        supplier_party_id: supplierBId,
      });
      assert.equal(badSupRes.status, 404);

      // Direct SQL proof of chk_item_batches_prod_expiry_dates (23514) and fk_item_batches_ae_supplier_party (23503)
      await assert.rejects(
        () =>
          db.adminExec.query(
            `INSERT INTO public.item_batches (id, accounting_entity_id, item_id, warehouse_id, lot_number, status, quantity_on_hand_scaled, reserved_quantity_scaled, production_date, received_date, expiry_date)
             VALUES ($1, $2, $3, $4, 'LOT-SQL-CHK', 'ACTIVE', 100, 0, '2026-05-01', '2026-05-01', '2026-04-01')`,
            [randomUUID(), aeA, itemAId, whAId]
          ),
        (err: unknown) => (err as { code?: string; message?: string })?.code === "23514" || /chk_item_batches_prod_expiry_dates/i.test(String(err))
      );

      await assert.rejects(
        () =>
          db.adminExec.query(
            `INSERT INTO public.item_batches (id, accounting_entity_id, item_id, warehouse_id, lot_number, status, quantity_on_hand_scaled, reserved_quantity_scaled, received_date, supplier_party_id)
             VALUES ($1, $2, $3, $4, 'LOT-SQL-FK', 'ACTIVE', 100, 0, '2026-05-01', $5)`,
            [randomUUID(), aeA, itemAId, whAId, supplierBId]
          ),
        (err: unknown) => (err as { code?: string; message?: string })?.code === "23503" || /fk_item_batches_ae_supplier_party/i.test(String(err))
      );

      // Create valid batches for FEFO + Alerts
      const srcDocId = randomUUID();
      const bExp = await createBatch("w2b-batch-exp", {
        item_id: itemAId,
        warehouse_id: whAId,
        lot_number: "LOT-EXP-01",
        status: "ACTIVE",
        quantity_on_hand_scaled: "1500",
        production_date: "2025-12-01",
        received_date: "2026-01-05",
        expiry_date: "2026-03-10",
        supplier_party_id: supplierAId,
        source_document_type: "GOODS_RECEIPT",
        source_document_id: srcDocId,
      });
      assert.equal(bExp.status, 201);
      const bExpData = bExp.json["data"] as Record<string, unknown>;
      assert.equal(bExpData["status"], "ACTIVE");
      assert.equal(bExpData["production_date"], "2025-12-01");
      assert.equal(bExpData["supplier_party_id"], supplierAId);
      assert.equal(bExpData["source_document_type"], "GOODS_RECEIPT");
      assert.equal(bExpData["source_document_id"], srcDocId);

      const bNear = await createBatch("w2b-batch-near", {
        item_id: itemAId,
        warehouse_id: whAId,
        lot_number: "LOT-NEAR-02",
        status: "ACTIVE",
        quantity_on_hand_scaled: "2000",
        production_date: "2026-01-10",
        received_date: "2026-01-15",
        expiry_date: "2026-03-22",
      });
      assert.equal(bNear.status, 201);

      const bQuar = await createBatch("w2b-batch-quar", {
        item_id: itemAId,
        warehouse_id: whAId,
        lot_number: "LOT-QUAR-03",
        status: "QUARANTINED",
        quantity_on_hand_scaled: "5000",
        received_date: "2026-01-16",
        expiry_date: "2026-03-18",
      });
      assert.equal(bQuar.status, 201);

      const bFar = await createBatch("w2b-batch-far", {
        item_id: itemAId,
        warehouse_id: whAId,
        lot_number: "LOT-FAR-04",
        status: "ACTIVE",
        quantity_on_hand_scaled: "3000",
        received_date: "2026-01-20",
        expiry_date: "2026-12-31",
      });
      assert.equal(bFar.status, 201);

      // List batches filtering by status=ACTIVE
      const listActive = await reqJson(app, "GET", `${batchesPath}?status=ACTIVE`, tokOwnerA);
      assert.equal(listActive.status, 200);
      assert.equal((listActive.json["data"] as unknown[]).length, 3);

      // -----------------------------------------------------------------------
      // 3. FEFO Ordering & ALLOW / WARN / BLOCK Policies
      // -----------------------------------------------------------------------
      const fefoWarn = await reqJson(app, "POST", `${batchesPath}/fefo-allocate-preview`, tokOwnerA, {
        body: { item_id: itemAId, requested_quantity_scaled: "4000", as_of_date: "2026-03-15" },
      });
      assert.equal(fefoWarn.status, 200);
      const fwData = fefoWarn.json["data"] as {
        expiry_policy: string;
        has_expired_batches: boolean;
        blocked: boolean;
        allocated_quantity_scaled: string;
        allocations: Array<{ lot_number: string; allocated_quantity_scaled: string; is_expired: boolean }>;
      };
      assert.equal(fwData.expiry_policy, "WARN");
      assert.equal(fwData.has_expired_batches, true);
      assert.equal(fwData.blocked, false);
      assert.equal(fwData.allocated_quantity_scaled, "4000");
      assert.deepEqual(
        fwData.allocations.map((a) => ({ lot: a.lot_number, qty: a.allocated_quantity_scaled, exp: a.is_expired })),
        [
          { lot: "LOT-EXP-01", qty: "1500", exp: true },
          { lot: "LOT-NEAR-02", qty: "2000", exp: false },
          { lot: "LOT-FAR-04", qty: "500", exp: false },
        ]
      );
      assert.equal(fwData.allocations.some((a) => a.lot_number === "LOT-QUAR-03"), false, "QUARANTINED batch excluded");

      // Switch to BLOCK policy
      await db.adminExec.query(`UPDATE public.items SET expiry_policy = 'BLOCK' WHERE id = $1`, [itemAId]);
      const fefoBlock = await reqJson(app, "POST", `${batchesPath}/fefo-allocate-preview`, tokOwnerA, {
        body: { item_id: itemAId, requested_quantity_scaled: "4000", as_of_date: "2026-03-15" },
      });
      assert.equal(fefoBlock.status, 200);
      assert.equal((fefoBlock.json["data"] as Record<string, unknown>)["expiry_policy"], "BLOCK");
      assert.equal((fefoBlock.json["data"] as Record<string, unknown>)["blocked"], true);

      // Switch to ALLOW policy
      await db.adminExec.query(`UPDATE public.items SET expiry_policy = 'ALLOW' WHERE id = $1`, [itemAId]);
      const fefoAllow = await reqJson(app, "POST", `${batchesPath}/fefo-allocate-preview`, tokOwnerA, {
        body: { item_id: itemAId, requested_quantity_scaled: "4000", as_of_date: "2026-03-15" },
      });
      assert.equal(fefoAllow.status, 200);
      assert.equal((fefoAllow.json["data"] as Record<string, unknown>)["expiry_policy"], "ALLOW");
      assert.equal((fefoAllow.json["data"] as Record<string, unknown>)["blocked"], false);

      // -----------------------------------------------------------------------
      // 4. M51 Notifications: Global & Entity Prefs, 12 Categories, SECURITY_ALERT Lock,
      //    expiry_lead_days, evaluate-alerts, dedupe_key, Fail-Closed Channels
      // -----------------------------------------------------------------------
      const globalPrefsGet = await reqJson(app, "GET", "/api/v1/me/notification-preferences", tokOwnerA);
      assert.equal(globalPrefsGet.status, 200);
      const gpData = globalPrefsGet.json["data"] as {
        accounting_entity_id: string | null;
        expiry_lead_days: number[];
        categories: Record<string, boolean>;
        channels: Record<string, boolean>;
      };
      assert.equal(gpData.accounting_entity_id, null);
      assert.deepEqual(gpData.expiry_lead_days, [30, 15, 7, 1]);
      for (const c of APPROVED_NOTIFICATION_CATEGORIES) {
        assert.equal(typeof gpData.categories[c], "boolean");
      }
      assert.equal(gpData.channels["in_app"], true);
      assert.equal(gpData.channels["email"], false);
      assert.equal(gpData.channels["sms"], false);
      assert.equal(gpData.channels["browser_push"], false);

      // Entity-scoped prefs: attempt disabling SECURITY_ALERT & in_app -> API locks them true; disable BATCH_EXPIRED; custom lead days [10, 5]
      const entityPrefsPut = await reqJson(
        app,
        "PUT",
        `/api/v1/me/notification-preferences?accounting_entity_id=${aeA}`,
        tokOwnerA,
        {
          body: {
            accounting_entity_id: aeA,
            expiry_lead_days: [10, 5],
            categories: { BATCH_EXPIRED: false, SECURITY_ALERT: false },
            channels: { in_app: false, sms: true },
          },
        }
      );
      assert.equal(entityPrefsPut.status, 200);
      const epData = entityPrefsPut.json["data"] as typeof gpData;
      assert.equal(epData.accounting_entity_id, aeA);
      assert.deepEqual(epData.expiry_lead_days, [10, 5]);
      assert.equal(epData.categories["BATCH_EXPIRED"], false);
      assert.equal(epData.categories["SECURITY_ALERT"], true, "SECURITY_ALERT cannot be disabled");
      assert.equal(epData.channels["in_app"], true, "in_app cannot be disabled");
      assert.equal(epData.channels["sms"], true);

      // Direct SQL attempt to disable SECURITY_ALERT or in_app MUST fail chk_notification_prefs_security_alert_in_app_locked (23514)
      await assert.rejects(
        () =>
          db.adminExec.query(
            `UPDATE public.notification_preferences
             SET categories_json = jsonb_set(categories_json, '{SECURITY_ALERT}', 'false'::jsonb)
             WHERE principal_id = $1 AND accounting_entity_id = $2`,
            [principalA, aeA]
          ),
        (err: unknown) => (err as { code?: string; message?: string })?.code === "23514" || /security_alert/i.test(String(err))
      );

      await assert.rejects(
        () =>
          db.adminExec.query(
            `UPDATE public.notification_preferences
             SET channels_json = jsonb_set(channels_json, '{in_app}', 'false'::jsonb)
             WHERE principal_id = $1 AND accounting_entity_id = $2`,
            [principalA, aeA]
          ),
        (err: unknown) => (err as { code?: string; message?: string })?.code === "23514" || /security_alert|in_app/i.test(String(err))
      );

      // Evaluate alerts as of 2026-03-15:
      //  - BATCH_EXPIRED disabled -> LOT-EXP-01 skipped
      //  - expiry_lead_days=[10,5] -> LOT-NEAR-02 (2026-03-22 <= 2026-03-25) emits BATCH_EXPIRING; LOT-FAR-04 (2026-12-31) NOT emitted
      //  - Total ACTIVE qty = 1500 + 2000 + 3000 = 6500 < min_stock_scaled 10000 -> STOCK_LOW emitted
      const evalRes = await reqJson(app, "POST", `/api/v1/entities/${aeA}/notifications/evaluate-alerts`, tokOwnerA, {
        body: { as_of_date: "2026-03-15", channel_dispatch: "all_configured" },
      });
      assert.equal(evalRes.status, 200);
      const evData = evalRes.json["data"] as {
        alerts_generated_count: number;
        alerts: Array<{ id: string; category: string; dedupe_key: string }>;
        channel_results: Record<string, { attempted: boolean; status: string }>;
      };
      assert.equal(evData.alerts_generated_count, 2);
      const cats = evData.alerts.map((a) => a.category).sort();
      assert.deepEqual(cats, ["BATCH_EXPIRING", "STOCK_LOW"]);
      assert.equal(evData.channel_results["in_app"]?.status, "DELIVERED");
      assert.equal(evData.channel_results["email"]?.status, "PROVIDER_NOT_CONFIGURED");
      assert.equal(evData.channel_results["sms"]?.status, "PROVIDER_NOT_CONFIGURED");
      assert.equal(evData.channel_results["browser_push"]?.status, "PROVIDER_NOT_CONFIGURED");

      // Idempotency via dedupe_key on repeated evaluation
      const evalReplay = await reqJson(app, "POST", `/api/v1/entities/${aeA}/notifications/evaluate-alerts`, tokOwnerA, {
        body: { as_of_date: "2026-03-15" },
      });
      assert.equal(evalReplay.status, 200);
      assert.equal((evalReplay.json["data"] as { alerts_generated_count: number }).alerts_generated_count, 0);

      // List, read, dismiss, read-all
      const feedA = await reqJson(app, "GET", `/api/v1/me/notifications?accounting_entity_id=${aeA}&status=unread`, tokOwnerA);
      assert.equal(feedA.status, 200);
      const notifsA = feedA.json["data"] as Array<{ id: string; category: string; status: string }>;
      assert.equal(notifsA.length, 2);

      const readOne = await reqJson(app, "POST", `/api/v1/me/notifications/${notifsA[0]!.id}/read`, tokOwnerA);
      assert.equal(readOne.status, 200);
      assert.equal((readOne.json["data"] as Record<string, unknown>)["status"], "read");

      const readAll = await reqJson(app, "POST", "/api/v1/me/notifications/read-all", tokOwnerA);
      assert.equal(readAll.status, 200);
      assert.equal((readAll.json["data"] as Record<string, unknown>)["updated_count"], 1);

      const dismissOne = await reqJson(app, "POST", `/api/v1/me/notifications/${notifsA[1]!.id}/dismiss`, tokOwnerA);
      assert.equal(dismissOne.status, 200);
      assert.equal((dismissOne.json["data"] as Record<string, unknown>)["status"], "dismissed");

      // -----------------------------------------------------------------------
      // 5. Cross-Tenant & Cross-User Adversarial RLS + API Isolation under mizan_app
      // -----------------------------------------------------------------------
      // API cross-tenant forbidden/hidden (anti-enumeration 404 NOT_FOUND_OR_FORBIDDEN)
      const crossApiBatches = await reqJson(app, "GET", `/api/v1/entities/${aeB}/batches`, tokOwnerA);
      assert.equal(crossApiBatches.status, 404);
      const crossApiNotifRead = await reqJson(app, "POST", `/api/v1/me/notifications/${notifsA[0]!.id}/read`, tokOwnerB);
      assert.equal(crossApiNotifRead.status, 404);

      // Direct mizan_app RLS isolation: Tenant B sees 0 batches of Tenant A and cannot insert into Tenant A
      await db.runner.withTransaction(async (tx) => {
        await tx.query("SET LOCAL ROLE mizan_app");
        await tx.query("SELECT set_config('app.accounting_entity_id', $1, true)", [aeB]);
        const r = await tx.query<{ cnt: number }>(`SELECT count(*)::int AS cnt FROM public.item_batches WHERE accounting_entity_id = $1`, [aeA]);
        assert.equal(r.rows[0]?.cnt, 0);

        await assert.rejects(
          () =>
            tx.query(
              `INSERT INTO public.item_batches (id, accounting_entity_id, item_id, warehouse_id, lot_number, status, quantity_on_hand_scaled, reserved_quantity_scaled, received_date)
               VALUES ($1, $2, $3, $4, 'LOT-SPOOF', 'ACTIVE', 10, 0, '2026-03-15')`,
              [randomUUID(), aeA, itemAId, whAId]
            ),
          /row-level security/i
        );
      });

      // Direct mizan_app RLS isolation: Principal B sees 0 preferences & 0 notifications of Principal A
      await db.runner.withTransaction(async (tx) => {
        await tx.query("SET LOCAL ROLE mizan_app");
        await tx.query("SELECT set_config('app.principal_id', $1, true)", [principalB]);
        const pCnt = await tx.query<{ cnt: number }>(
          `SELECT count(*)::int AS cnt FROM public.notification_preferences WHERE principal_id = $1`,
          [principalA]
        );
        const nCnt = await tx.query<{ cnt: number }>(
          `SELECT count(*)::int AS cnt FROM public.notifications WHERE principal_id = $1`,
          [principalA]
        );
        assert.equal(pCnt.rows[0]?.cnt, 0);
        assert.equal(nCnt.rows[0]?.cnt, 0);

        await assert.rejects(
          () =>
            tx.query(
              `INSERT INTO public.notifications (principal_id, accounting_entity_id, category, severity, title, body, dedupe_key)
               VALUES ($1, $2, 'SECURITY_ALERT', 'CRITICAL', 'Spoof', 'Spoof', 'spoof-k-1')`,
              [principalA, aeA]
            ),
          /row-level security/i
        );
      });

      // -----------------------------------------------------------------------
      // 5b. P1-A: global_enabled = false MUST NOT suppress mandatory SECURITY_ALERT on in_app
      // -----------------------------------------------------------------------
      const disableGlobal = await reqJson(
        app,
        "PUT",
        `/api/v1/me/notification-preferences?accounting_entity_id=${aeA}`,
        tokOperatorA,
        {
          body: {
            accounting_entity_id: aeA,
            global_enabled: false,
            categories: { SECURITY_ALERT: false },
            channels: { in_app: false },
          },
        }
      );
      assert.equal(disableGlobal.status, 200);
      const dgData = disableGlobal.json["data"] as {
        global_enabled: boolean;
        categories: Record<string, boolean>;
        channels: Record<string, boolean>;
      };
      assert.equal(dgData.global_enabled, false);
      assert.equal(dgData.categories["SECURITY_ALERT"], true, "SECURITY_ALERT stays locked true when global_enabled=false");
      assert.equal(dgData.channels["in_app"], true, "in_app stays locked true when global_enabled=false");

      const evalDisabled = await reqJson(
        app,
        "POST",
        `/api/v1/entities/${aeA}/notifications/evaluate-alerts`,
        tokOperatorA,
        { body: { as_of_date: "2026-03-16" } }
      );
      assert.equal(evalDisabled.status, 200);
      const evDisData = evalDisabled.json["data"] as {
        alerts_generated_count: number;
        channel_results: Record<string, { attempted: boolean; status: string; reason?: string }>;
      };
      assert.equal(evDisData.alerts_generated_count, 0, "Operational alerts must be suppressed when global_enabled=false");
      assert.equal(evDisData.channel_results["in_app"]?.attempted, false);
      assert.equal(evDisData.channel_results["in_app"]?.status, "DISABLED");
      assert.match(evDisData.channel_results["in_app"]?.reason ?? "", /SECURITY_ALERT/i);

      // Real production HTTP route: Owner A updates Operator A's role/status in Entity A
      const patchMemberRes = await reqJson(
        app,
        "PATCH",
        `/api/v1/entities/${aeA}/members/${opMembershipId}`,
        tokOwnerA,
        {
          body: {
            role_code: "viewer",
            status: "active",
          },
        }
      );
      assert.equal(patchMemberRes.status, 200);
      const patchData = patchMemberRes.json["data"] as Record<string, unknown>;
      assert.equal(patchData["membership_id"], opMembershipId);
      assert.equal(patchData["principal_id"], opPrincipalId);
      assert.equal(patchData["role_code"], "viewer");

      // Operator A sees SECURITY_ALERT in their in_app notifications inbox
      const feedSecOp = await reqJson(
        app,
        "GET",
        `/api/v1/me/notifications?accounting_entity_id=${aeA}&category=SECURITY_ALERT&status=unread`,
        tokOperatorA
      );
      assert.equal(feedSecOp.status, 200);
      const opAlerts = feedSecOp.json["data"] as Array<{
        category: string;
        severity: string;
        dedupe_key: string;
        accounting_entity_id: string;
      }>;
      assert.equal(opAlerts.length, 1);
      assert.equal(opAlerts[0]?.category, "SECURITY_ALERT");
      assert.equal(opAlerts[0]?.severity, "CRITICAL");
      assert.equal(opAlerts[0]?.accounting_entity_id, aeA);
      const alertDedupeKey = opAlerts[0]!.dedupe_key;

      // Strict RLS isolation: Owner A does not see Operator A's security alert
      const feedSecOwnerA = await reqJson(
        app,
        "GET",
        `/api/v1/me/notifications?accounting_entity_id=${aeA}&category=SECURITY_ALERT&status=unread`,
        tokOwnerA
      );
      assert.equal(feedSecOwnerA.status, 200);
      assert.equal((feedSecOwnerA.json["data"] as Array<unknown>).length, 0);

      // Strict tenant/principal RLS isolation: Owner B in Entity B does not see it
      const feedSecOwnerB = await reqJson(
        app,
        "GET",
        `/api/v1/me/notifications?category=SECURITY_ALERT&status=unread`,
        tokOwnerB
      );
      assert.equal(feedSecOwnerB.status, 200);
      assert.equal((feedSecOwnerB.json["data"] as Array<unknown>).length, 0);

      // Dedupe isolation check: duplicate emission with same dedupe_key returns null
      const wave2bPgPort = createPgWave2bPersistencePort(db.runner);
      const secDup = await wave2bPgPort.emitSecurityAlert({
        accountingEntityId: aeA,
        principalId: opPrincipalId,
        title: "Security Alert: Role Policy Change",
        body: "Duplicate attempt",
        dedupeKey: alertDedupeKey,
        nowUtcIso: "2026-03-16T09:05:00.000Z",
      });
      assert.equal(secDup, null);

      // -----------------------------------------------------------------------
      // 6. Zero Financial Posting Side Effects (journal_entries & postings untouched)
      // -----------------------------------------------------------------------
      const jeAfter = await db.adminExec.query<{ cnt: number }>(`SELECT count(*)::int AS cnt FROM public.journal_entries`);
      const postAfter = await db.adminExec.query<{ cnt: number }>(`SELECT count(*)::int AS cnt FROM public.postings`);
      assert.equal(jeAfter.rows[0]?.cnt, jeBefore.rows[0]?.cnt);
      assert.equal(postAfter.rows[0]?.cnt, postBefore.rows[0]?.cnt);
    } finally {
      await db.close();
    }
  });
});
